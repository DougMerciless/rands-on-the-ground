#!/usr/bin/env python3
"""Build the site's data files from the CSV files.

Edit the CSVs in a spreadsheet, then run:
    python3 tools/build_data.py

data/municipalities.csv  one row per municipality: code (MDB, e.g. LIM354), name, district,
                         status (live or coming), fy and change_fy for live ones
data/wards/<code>.geojson  ward boundaries the budget documents use, per municipality (property "ward")
data/wards/<code>.2026.geojson  optional: the newer boundaries councillors were elected on (Nov 2026);
                         each project's councillor is found from these by location
data/projects.csv      one row per project; `municipality` = code from municipalities.csv
data/budget_lines.csv  one row per year or funding source, linked by project_id
data/history.csv       optional: what each budget or plan document said, over time
data/routes.geojson    optional: road lines, one feature per project (properties.project_id)
data/clusters.csv      optional: each municipality's clusters (areas) and their wards (municipality,cluster,wards,source)
data/contracts.csv     optional: who each project was awarded to, one row per award, with source and page
data/councillors.csv   optional: ward councillor per municipality and ward, with source
data/spending.csv      optional: money spent to a date per project (period_end, spent, budget), with source
data/budget_change_reasons.csv optional: why a budget went up, down or moved, as stated
data/delay_reasons.csv optional: why a project is behind target, as the publisher states it
data/officials.csv     optional: public office holders accountable per implementer (and department), with source

A project with no lat/lon and no route, in exactly one ward, gets a "ward" pin:
a point inside that ward. Pins in the same ward are spread out so they don't stack.

Amounts are rands excluding VAT. Leave `adjusted` empty for planned years.

Output: data/munis.js (the list of municipalities, loaded by every page) and, per
live municipality, data/m/<code>.js (projects), data/m/<code>.wards.js (boundaries)
and data/m/<code>.details.js (history, sources, awards, spending, reasons, people).
data/projects.json holds every project, for anyone who wants the whole dataset.
"""
import csv
import hashlib
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
STATUSES = {"complete", "in_progress", "funded", "deferred", "planned"}
LEVELS = {"municipal", "district", "provincial", "national"}
PINS = {"site", "village", "route"}  # "ward" is set by this script, not the CSV
CONTRACT_ROLES = {"contractor", "consultant", "implementing agent"}


def num(value, field, where):
    value = (value or "").replace(" ", "").replace(",", "").replace("R", "")
    if value == "":
        return None
    try:
        return float(value) if "." in value else int(value)
    except ValueError:
        sys.exit(f"{where}: '{field}' is not a number: {value!r}")


def split_names(text):
    """'A (Pty) Ltd; B cc' -> ['A (Pty) Ltd', 'B cc']"""
    return [n.strip() for n in (text or "").split(";") if n.strip()]


def parse_sources(text):
    sources = []
    for part in (text or "").split(";"):
        part = part.strip()
        if not part:
            continue
        label, sep, url = part.rpartition("|")
        sources.append({"label": label.strip() if sep else "", "url": url.strip()})
    return sources


def parse_wards(text):
    """'24, 29 to 33' -> {24, 29, 30, 31, 32, 33}. Same rule as parseWards in app.js."""
    out = set()
    for part in re.split(r"[,;]", text or ""):
        m = re.search(r"(\d+)\s*(?:to|-|–)\s*(\d+)", part)
        if m:
            out.update(range(int(m[1]), int(m[2]) + 1))
        else:
            out.update(int(n) for n in re.findall(r"\d+", part))
    return out


def point_in_ring(x, y, ring):
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def ward_at(wards, lat, lon):
    """Ward number whose boundary contains the point, or None."""
    for f in wards["features"]:
        g = f["geometry"]
        for poly in g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]:
            if point_in_ring(lon, lat, poly[0]) and not any(point_in_ring(lon, lat, h) for h in poly[1:]):
                return f["properties"]["ward"]
    return None


def ward_anchor(feature):
    """A point well inside the ward: the grid point farthest from the boundary.
    The centroid can fall outside a ward with a concave shape."""
    g = feature["geometry"]
    polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    outer = max((p[0] for p in polys), key=len)
    xs, ys = [x for x, _ in outer], [y for _, y in outer]
    best, best_d = None, -1.0
    steps = 40
    for i in range(1, steps):
        for j in range(1, steps):
            x = min(xs) + (max(xs) - min(xs)) * i / steps
            y = min(ys) + (max(ys) - min(ys)) * j / steps
            if not point_in_ring(x, y, outer):
                continue
            d = min((x - vx) ** 2 + (y - vy) ** 2 for vx, vy in outer)
            if d > best_d:
                best, best_d = (y, x), d
    return best


def place_ward_pins(projects, wards):
    """Pin each unplaced single-ward project inside its ward, on a spiral round
    the ward's anchor point so that pins in the same ward don't stack."""
    by_ward = {}
    for p in projects.values():
        ws = [w for w in parse_wards(p["ward"]) if 1 <= w <= len(wards["features"])]
        if p["lat"] is None and len(ws) == 1:
            by_ward.setdefault(ws[0], []).append(p)
    features = {f["properties"]["ward"]: f for f in wards["features"]}
    for w, group in by_ward.items():
        lat0, lon0 = ward_anchor(features[w])
        k = 0
        for p in sorted(group, key=lambda p: p["id"]):
            while True:
                r, a = 0.0025 * k ** 0.5, k * 2.39996  # about 280 m apart, golden angle
                lat, lon = round(lat0 + r * math.sin(a), 5), round(lon0 + r * math.cos(a), 5)
                k += 1
                if ward_at(wards, lat, lon) == w or k > 200:
                    break
            p["lat"], p["lon"], p["pin"], p["mapWard"] = lat, lon, "ward", w


def stamp_versions():
    """Add ?v=<hash> to the files the pages load, so browsers fetch a new copy
    after each change instead of mixing a cached app.js with new data."""
    files = ["style.css", "shared.js", "app.js", "landing.js", "answers.js", "data/munis.js"]
    digest = hashlib.sha1(b"".join((ROOT / f).read_bytes() for f in files)).hexdigest()[:8]
    for page in ("index.html", "map.html", "about.html"):
        path = ROOT / page
        html = path.read_text(encoding="utf-8")
        for f in files:
            html = re.sub(r'(["\'])' + re.escape(f) + r'(\?v=[0-9a-f]*)?(["\'])', rf"\g<1>{f}?v={digest}\g<3>", html)
        path.write_text(html, encoding="utf-8")


def ward_overlaps(old, new, steps=30, min_share=0.05):
    """For each ward in `old`, the wards in `new` that cover at least `min_share`
    of it, largest first. Estimated from a grid of points inside the old ward."""
    out = {}
    for f in old["features"]:
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        outer = max((p[0] for p in polys), key=len)
        xs, ys = [x for x, _ in outer], [y for _, y in outer]
        counts, total = {}, 0
        for i in range(steps):
            for j in range(steps):
                x = min(xs) + (max(xs) - min(xs)) * (i + 0.5) / steps
                y = min(ys) + (max(ys) - min(ys)) * (j + 0.5) / steps
                if ward_at(old, y, x) != f["properties"]["ward"]:
                    continue
                total += 1
                w = ward_at(new, y, x)
                if w is not None:
                    counts[w] = counts.get(w, 0) + 1
        out[f["properties"]["ward"]] = [w for w, n in sorted(counts.items(), key=lambda kv: -kv[1]) if total and n / total >= min_share]
    return out


def load_munis():
    munis = {}
    with open(DATA / "municipalities.csv", newline="", encoding="utf-8") as f:
        for i, row in enumerate(csv.DictReader(f), start=2):
            m = {k: (row.get(k) or "").strip() for k in ("code", "name", "district", "status", "fy", "change_fy", "website")}
            if not re.fullmatch(r"[A-Z]{2,3}\d{3}", m["code"]):
                sys.exit(f"municipalities.csv line {i}: code must look like LIM354, got {m['code']!r}")
            if m["status"] not in ("live", "coming"):
                sys.exit(f"municipalities.csv line {i}: status must be live or coming")
            if m["status"] == "live":
                if not (m["fy"] and m["change_fy"]):
                    sys.exit(f"municipalities.csv line {i}: a live municipality needs fy and change_fy")
                wpath = DATA / "wards" / f"{m['code']}.geojson"
                if not wpath.exists():
                    sys.exit(f"municipalities.csv line {i}: a live municipality needs {wpath.relative_to(ROOT)}")
                m["wards"] = json.loads(wpath.read_text(encoding="utf-8"))
                # Councillors are elected on the newest ward boundaries, which can differ
                # from the ones the budget documents still use (wards were redrawn for
                # the November 2026 elections).
                cpath2 = DATA / "wards" / f"{m['code']}.2026.geojson"
                m["cwards"] = json.loads(cpath2.read_text(encoding="utf-8")) if cpath2.exists() else m["wards"]
            munis[m["code"]] = m
    return munis


def main():
    munis = load_munis()
    live = {c: m for c, m in munis.items() if m["status"] == "live"}
    projects = {}
    with open(DATA / "projects.csv", newline="", encoding="utf-8") as f:
        for i, row in enumerate(csv.DictReader(f), start=2):
            where = f"projects.csv line {i}"
            pid = (row.get("id") or "").strip()
            if not pid:
                sys.exit(f"{where}: id is empty")
            if pid in projects:
                sys.exit(f"{where}: duplicate id {pid!r}")
            status = (row.get("status") or "").strip()
            if status not in STATUSES:
                sys.exit(f"{where}: status must be one of {sorted(STATUSES)}, got {status!r}")
            level = (row.get("level") or "").strip()
            if level not in LEVELS:
                sys.exit(f"{where}: level must be one of {sorted(LEVELS)}, got {level!r}")
            lat = num(row.get("lat"), "lat", where)
            lon = num(row.get("lon"), "lon", where)
            if (lat is None) != (lon is None):
                sys.exit(f"{where}: give both lat and lon, or neither")
            pin = (row.get("pin") or "").strip()
            if pin and pin not in PINS:
                sys.exit(f"{where}: pin must be one of {sorted(PINS)} or empty, got {pin!r}")
            mc = (row.get("municipality") or "").strip()
            if mc not in live:
                sys.exit(f"{where}: municipality must be a live code from municipalities.csv, got {mc!r}")
            wards = live[mc]["wards"]
            projects[pid] = {
                "id": pid,
                "muni": mc,
                "name": row["name"].strip(),
                "short": (row.get("short") or "").strip(),
                "sector": (row.get("sector") or "Other").strip(),
                "status": status,
                "statusNote": (row.get("status_note") or "").strip(),
                "progress": (row.get("progress") or "").strip(),
                "due": (row.get("due") or "").strip(),
                "dataIssue": (row.get("data_issue") or "").strip(),
                "implementer": (row.get("implementer") or "").strip(),
                "contractor": split_names(row.get("contractor")),
                "consultant": split_names(row.get("consultant")),
                "contractNote": (row.get("contract_note") or "").strip(),
                "level": level,
                "ward": (row.get("ward") or "").strip(),
                "village": (row.get("village") or "").strip(),
                "lat": lat,
                "lon": lon,
                "pin": pin or ("site" if lat is not None else ""),
                "route": None,
                "note": (row.get("note") or "").strip(),
                "sources": parse_sources(row.get("sources")),
                "budget": [],
                "history": [],
                "mapWard": ward_at(wards, lat, lon) if lat is not None else None,
            }
            # Warn (don't stop) when the pin is outside the ward the CSV names.
            mw, listed = projects[pid]["mapWard"], projects[pid]["ward"]
            if mw is not None and listed and mw not in parse_wards(listed):
                print(f"warning: {where}: {pid} is in ward {listed!r} but its pin falls in ward {mw}")

    with open(DATA / "budget_lines.csv", newline="", encoding="utf-8") as f:
        for i, row in enumerate(csv.DictReader(f), start=2):
            where = f"budget_lines.csv line {i}"
            pid = (row.get("project_id") or "").strip()
            if pid not in projects:
                sys.exit(f"{where}: unknown project_id {pid!r}")
            projects[pid]["budget"].append({
                "fy": row["fy"].strip(),
                "original": num(row.get("original"), "original", where) or 0,
                "adjusted": num(row.get("adjusted"), "adjusted", where),
                "label": (row.get("label") or "").strip(),
            })

    routes = DATA / "routes.geojson"
    if routes.exists():
        for i, feat in enumerate(json.loads(routes.read_text(encoding="utf-8"))["features"]):
            where = f"routes.geojson feature {i}"
            pid = (feat.get("properties") or {}).get("project_id")
            if pid not in projects:
                sys.exit(f"{where}: unknown project_id {pid!r}")
            g = feat["geometry"]
            if g["type"] not in ("LineString", "MultiLineString"):
                sys.exit(f"{where}: geometry must be LineString or MultiLineString, got {g['type']}")
            lines = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
            # [[lat, lon], ...] per line, rounded to about 1 m.
            route = [[[round(y, 5), round(x, 5)] for x, y, *_ in line] for line in lines]
            p = projects[pid]
            p["route"] = (p["route"] or []) + route
            p["routeNote"] = (feat["properties"].get("note") or "").strip()
            if p["lat"] is None:
                # No pin given: put it on the middle of the longest line.
                y, x = max(route, key=len)[len(max(route, key=len)) // 2]
                p["lat"], p["lon"], p["mapWard"] = y, x, ward_at(live[p["muni"]]["wards"], y, x)
            p["pin"] = "route"

    for code, m in live.items():
        place_ward_pins({k: p for k, p in projects.items() if p["muni"] == code}, m["wards"])

    hist = DATA / "history.csv"
    if hist.exists():
        with open(hist, newline="", encoding="utf-8") as f:
            for i, row in enumerate(csv.DictReader(f), start=2):
                where = f"history.csv line {i}"
                pid = (row.get("project_id") or "").strip()
                if pid not in projects:
                    print(f"warning: {where}: skipping unknown project_id {pid!r}")
                    continue
                projects[pid]["history"].append({
                    "date": (row.get("date") or "").strip(),
                    "document": (row.get("document") or "").strip(),
                    "fy": (row.get("fy") or "").strip(),
                    "amount": num(row.get("amount"), "amount", where),
                    "vat": (row.get("vat") or "").strip(),
                    "progress": (row.get("progress") or "").strip(),
                    "note": (row.get("note") or "").strip(),
                })
        for p in projects.values():
            p["history"].sort(key=lambda h: (h["date"], h["fy"]))

    # Who was it awarded to: one row per award, from bid lists and reports.
    contracts_path = DATA / "contracts.csv"
    for p in projects.values():
        p["contracts"] = []
    if contracts_path.exists():
        with open(contracts_path, newline="", encoding="utf-8") as f:
            for i, row in enumerate(csv.DictReader(f), start=2):
                where = f"contracts.csv line {i}"
                pid = (row.get("project_id") or "").strip()
                if pid not in projects:
                    sys.exit(f"{where}: unknown project_id {pid!r}")
                role = (row.get("role") or "").strip()
                if role not in CONTRACT_ROLES:
                    sys.exit(f"{where}: role must be one of {sorted(CONTRACT_ROLES)}, got {role!r}")
                conf = (row.get("confidence") or "").strip()
                if conf not in ("exact", "likely"):
                    sys.exit(f"{where}: confidence must be exact or likely, got {conf!r}")
                firm = (row.get("firm") or "").strip()
                if not firm or not (row.get("source_url") or "").strip():
                    sys.exit(f"{where}: needs a firm and a source_url")
                p = projects[pid]
                p["contracts"].append({
                    "role": role, "firm": firm,
                    "tender": (row.get("tender_no") or "").strip(),
                    "date": (row.get("award_date") or "").strip(),
                    "value": num(row.get("contract_value"), "contract_value", where),
                    "vat": (row.get("vat") or "").strip(),
                    "period": (row.get("contract_period") or "").strip(),
                    "source": (row.get("source_label") or "").strip(),
                    "url": row["source_url"].strip(),
                    "page": (row.get("page") or "").strip(),
                    "likely": conf == "likely",
                    "note": (row.get("match_note") or "").strip(),
                })
                # Firms found this way also feed the contractor filter.
                key = "consultant" if role == "consultant" else "contractor"
                if role != "implementing agent" and firm not in p[key]:
                    p[key].append(firm)
        for p in projects.values():
            p["contracts"].sort(key=lambda c: c["date"], reverse=True)

    # Money actually spent to a date, per project (several rows for one date are
    # separate funding lines and are added together on the page).
    for p in projects.values():
        p["spending"], p["delays"] = [], []
    sp = DATA / "spending.csv"
    if sp.exists():
        with open(sp, newline="", encoding="utf-8") as f:
            for i, row in enumerate(csv.DictReader(f), start=2):
                where = f"spending.csv line {i}"
                pid = (row.get("project_id") or "").strip()
                if pid not in projects:
                    sys.exit(f"{where}: unknown project_id {pid!r}")
                projects[pid]["spending"].append({
                    "date": (row.get("period_end") or "").strip(),
                    "spent": num(row.get("spent"), "spent", where),
                    "budget": num(row.get("budget"), "budget", where),
                    "vat": (row.get("vat") or "").strip(),
                    "source": (row.get("source_label") or "").strip(),
                    "url": (row.get("source_url") or "").strip(),
                    "page": (row.get("page") or "").strip(),
                })
    # Why a project is behind target, in the publisher's own words.
    dl = DATA / "delay_reasons.csv"
    if dl.exists():
        with open(dl, newline="", encoding="utf-8") as f:
            for i, row in enumerate(csv.DictReader(f), start=2):
                where = f"delay_reasons.csv line {i}"
                pid = (row.get("project_id") or "").strip()
                if pid not in projects:
                    sys.exit(f"{where}: unknown project_id {pid!r}")
                projects[pid]["delays"].append({k: (row.get(k) or "").strip() for k in
                                                ("period", "reason_as_stated", "category", "source_label", "source_url", "page")})

    # Why a project's budget went up, down or moved, as the documents state it.
    for p in projects.values():
        p["budgetReasons"] = []
    br = DATA / "budget_change_reasons.csv"
    if br.exists():
        with open(br, newline="", encoding="utf-8") as f:
            for i, row in enumerate(csv.DictReader(f), start=2):
                where = f"budget_change_reasons.csv line {i}"
                pid = (row.get("project_id") or "").strip()
                if pid not in projects:
                    sys.exit(f"{where}: unknown project_id {pid!r}")
                rec = {k: (row.get(k) or "").strip() for k in
                       ("fy", "direction", "reason_as_stated", "category", "source_label", "source_url", "page")}
                rec["change"] = num(row.get("amount_change"), "amount_change", where)
                projects[pid]["budgetReasons"].append(rec)

    # Who is accountable: ward councillors and office holders, by role.
    councillors = {code: {} for code in live}
    officials = []
    cpath_people = DATA / "councillors.csv"
    if cpath_people.exists():
        with open(cpath_people, newline="", encoding="utf-8") as f:
            for i, row in enumerate(csv.DictReader(f), start=2):
                where = f"councillors.csv line {i}"
                w = (row.get("ward") or "").strip()
                mc = (row.get("municipality") or "").strip()
                if mc not in live:
                    sys.exit(f"{where}: municipality must be a live code, got {mc!r}")
                if not w.isdigit() or not (row.get("councillor") or "").strip() or not (row.get("source_url") or "").strip():
                    sys.exit(f"{where}: needs a ward number, a councillor and a source_url")
                councillors[mc][w] = {k: (row.get(k) or "").strip() for k in
                                            ("councillor", "party", "term", "source_label", "source_url", "checked")}
    opath = DATA / "officials.csv"
    if opath.exists():
        implementers = {p["implementer"] for p in projects.values()}
        with open(opath, newline="", encoding="utf-8") as f:
            for i, row in enumerate(csv.DictReader(f), start=2):
                where = f"officials.csv line {i}"
                rec = {k: (row.get(k) or "").strip() for k in
                       ("implementer", "department", "sectors", "role", "name", "since", "source_label", "source_url", "checked")}
                if not rec["role"] or not rec["name"] or not rec["source_url"]:
                    sys.exit(f"{where}: needs a role, a name and a source_url")
                if rec["implementer"] not in implementers:
                    print(f"warning: {where}: no project has implementer {rec['implementer']!r}")
                rec["sectors"] = [x.strip() for x in rec["sectors"].split(";") if x.strip()]
                officials.append(rec)

    # Councillor wards: the newest-boundary wards each project is in. A pin on the
    # site or village gives one ward; a project known only by its (old) ward
    # number gets every new ward that covers part of that old ward.
    for code, m in live.items():
        same = m["cwards"] is m["wards"]
        overlaps = None if same else ward_overlaps(m["wards"], m["cwards"])
        for p in projects.values():
            if p["muni"] != code:
                continue
            listed = [w for w in parse_wards(p["ward"]) if 1 <= w <= len(m["wards"]["features"])]
            if same:
                p["cWards"] = sorted(set(listed) | ({p["mapWard"]} if p["mapWard"] else set()))
            elif p["lat"] is not None and p["pin"] in ("site", "village", "route"):
                w = ward_at(m["cwards"], p["lat"], p["lon"])
                p["cWards"] = [w] if w else []
            else:
                olds = listed or ([p["mapWard"]] if p["mapWard"] else [])
                p["cWards"] = list(dict.fromkeys(w for o in olds[:6] for w in overlaps.get(o, [])))
        m["redrawn"] = not same

    # Clusters: each project gets the clusters its wards (or its pin's ward) fall in.
    clusters = {code: [] for code in live}
    cpath = DATA / "clusters.csv"
    if cpath.exists():
        with open(cpath, newline="", encoding="utf-8") as f:
            for i, row in enumerate(csv.DictReader(f), start=2):
                name = (row.get("cluster") or "").strip()
                mc = (row.get("municipality") or "").strip()
                wards_in = parse_wards(row.get("wards"))
                if mc not in live or not name or not wards_in:
                    sys.exit(f"clusters.csv line {i}: needs a live municipality code, a cluster name and its wards")
                clusters[mc].append({"name": name, "wards": sorted(wards_in), "source": (row.get("source") or "").strip()})
    for p in projects.values():
        ws = parse_wards(p["ward"]) | ({p["mapWard"]} if p["mapWard"] else set())
        p["clusters"] = [c["name"] for c in clusters[p["muni"]] if ws & set(c["wards"])]

    out = DATA / "projects.json"
    out.write_text(json.dumps(list(projects.values()), indent=2, ensure_ascii=False), encoding="utf-8")

    # Per municipality: projects (loaded with the page), boundaries, and details
    # (history, sources, awards, spending, reasons, people; loaded when needed).
    # They are scripts, so the pages also work when opened from file://.
    # Each file registers itself under its code, so a page can load several.
    DETAIL_KEYS = ("history", "sources", "contracts", "spending", "delays", "budgetReasons")
    js = lambda v: json.dumps(v, separators=(",", ":"), ensure_ascii=False)
    digest = lambda text: hashlib.sha1(text.encode("utf-8")).hexdigest()[:8]
    for old in (DATA / "m").glob("*.js"):
        old.unlink()
    (DATA / "m").mkdir(exist_ok=True)
    index, project_muni = [], {}
    for code, m in munis.items():
        entry = {k: m[k] for k in ("code", "name", "district", "status", "website")}
        if m["status"] == "live":
            mine = [p for p in projects.values() if p["muni"] == code]
            implementers = {p["implementer"] for p in mine}
            people = {"councillors": councillors[code], "officials": [o for o in officials if o["implementer"] in implementers]}
            details_js = (f"window.MUNI_DETAILS = window.MUNI_DETAILS || {{}};\n"
                          f"window.MUNI_DETAILS[{js(code)}] = {{details: {js({p['id']: {k: p[k] for k in DETAIL_KEYS} for p in mine})}, "
                          f"people: {js(people)}}};\n"
                          f"window.DETAILS = window.MUNI_DETAILS[{js(code)}].details;\nwindow.PEOPLE = window.MUNI_DETAILS[{js(code)}].people;\n")
            (DATA / "m" / f"{code}.details.js").write_text(details_js, encoding="utf-8")
            wards_js = "window.WARDS = " + js(m["wards"]) + ";\n"
            (DATA / "m" / f"{code}.wards.js").write_text(wards_js, encoding="utf-8")
            meta = {"code": code, "name": m["name"], "district": m["district"], "fy": m["fy"], "changeFy": m["change_fy"],
                    "wards": len(m["wards"]["features"]), "wardsRedrawn": m["redrawn"]}
            slim = [{k: v for k, v in p.items() if k not in DETAIL_KEYS}
                    | {"lastSeen": max((h["date"] for h in p["history"]), default="")} for p in mine]
            data_js = (f"window.MUNI_DATA = window.MUNI_DATA || {{}};\n"
                       f"window.MUNI_DATA[{js(code)}] = {{muni: {js(meta)}, projects: {js(slim)}, clusters: {js(clusters[code])}, "
                       f"detailsUrl: {js(f'data/m/{code}.details.js?v=' + digest(details_js))}}};\n")
            (DATA / "m" / f"{code}.js").write_text(data_js, encoding="utf-8")
            entry |= {"fy": m["fy"], "changeFy": m["change_fy"], "projects": len(mine), "wards": meta["wards"],
                      "dataUrl": f"data/m/{code}.js?v={digest(data_js)}", "wardsUrl": f"data/m/{code}.wards.js?v={digest(wards_js)}"}
            project_muni[code] = [p["id"] for p in mine]
        index.append(entry)
    (DATA / "munis.js").write_text(
        f"window.MUNIS = {js(index)};\nwindow.DEFAULT_MUNI = {js(next(iter(live)))};\nwindow.PROJECT_MUNI = {js(project_muni)};\n",
        encoding="utf-8")
    stamp_versions()
    print(f"Wrote {len(projects)} projects in {len(live)} live municipalit{'y' if len(live) == 1 else 'ies'} "
          f"to data/munis.js, data/m/ and {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
