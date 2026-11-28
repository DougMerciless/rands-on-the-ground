#!/usr/bin/env python3
"""List documents the publishers in tools/watch.json uploaded since the last check.

    python3 tools/check_sources.py                    # new since the last run
    python3 tools/check_sources.py --since 2026-10-20 # new since a date (WordPress sites)
    python3 tools/check_sources.py --dry-run          # do not update tools/sources_seen.json

Writes a Markdown report to new_documents.md (empty when there is nothing new) and
remembers what it saw in tools/sources_seen.json. Uses the Python standard library only.
A site that fails is reported and skipped; it does not stop the run.
"""
import argparse
import datetime as dt
import html
import json
import re
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WATCH = ROOT / "tools" / "watch.json"
STATE = ROOT / "tools" / "sources_seen.json"
REPORT = ROOT / "new_documents.md"
DOC = re.compile(r"\.(pdf|docx?|xlsx?|zip)(\?|$)", re.I)
UA = {"User-Agent": "Mozilla/5.0 (compatible; projects-map-source-check)"}


_contexts = {}


def tls_context(intermediate_url):
    """Normal certificate checking, plus one intermediate certificate the site
    fails to send. The intermediate comes from the address its issuer publishes
    (the certificate's "CA Issuers" field) and is only trusted if it chains to a
    root the system already trusts, so checking stays fully on."""
    if intermediate_url not in _contexts:
        with urllib.request.urlopen(urllib.request.Request(intermediate_url, headers=UA), timeout=60) as r:
            der = r.read()
        ctx = ssl.create_default_context()
        ctx.load_verify_locations(cadata=der)
        _contexts[intermediate_url] = ctx
    return _contexts[intermediate_url]


def get(url, timeout=60, intermediate=None):
    req = urllib.request.Request(url, headers=UA)
    ctx = tls_context(intermediate) if intermediate else None
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
        return r.read().decode("utf-8", "replace")


def wordpress(src, after):
    """Uploads from the site's media list, newest first, back to `after`."""
    out, page = [], 1
    while page <= 20:
        q = urllib.parse.urlencode({"per_page": 100, "page": page, "orderby": "date", "order": "desc",
                                    "after": after + "T00:00:00", "_fields": "date,source_url,title"})
        try:
            items = json.loads(get(f"{src['url']}/wp-json/wp/v2/media?{q}"))
        except urllib.error.HTTPError as e:
            if e.code == 400 and page > 1:  # past the last page
                break
            raise
        for it in items:
            title = html.unescape((it.get("title") or {}).get("rendered") or "")
            out.append({"url": it["source_url"], "date": it["date"][:10], "title": title})
        if len(items) < 100:
            break
        page += 1
    return out


def page_links(src):
    text = get(src["url"], intermediate=src.get("intermediate"))
    out = []
    for href in re.findall(r'href=["\']([^"\']+)["\']', text, re.I):
        url = urllib.parse.urljoin(src["url"], html.unescape(href))
        if DOC.search(url):
            name = urllib.parse.unquote(url.rsplit("/", 1)[-1])
            out.append({"url": url, "date": "", "title": name})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--since", help="YYYY-MM-DD: report WordPress uploads after this date")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    watch = json.loads(WATCH.read_text(encoding="utf-8"))
    state = json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {"last_run": "", "seen": []}
    seen = set(state["seen"])
    today = dt.date.today().isoformat()
    # Overlap a week with the last run, so uploads dated late are not missed.
    if args.since:
        after = args.since
    elif state["last_run"]:
        after = (dt.date.fromisoformat(state["last_run"]) - dt.timedelta(days=7)).isoformat()
    else:
        after = (dt.date.today() - dt.timedelta(days=30)).isoformat()
    relevant = re.compile(watch["relevant"], re.I)

    sections, failures, new_seen, n_rel, n_other = [], [], set(), 0, 0
    for src in watch["sources"]:
        try:
            docs = wordpress(src, after) if src["type"] == "wordpress" else page_links(src)
        except Exception as e:  # noqa: BLE001 - one site failing must not stop the others
            failures.append(f"- {src['name']}: {type(e).__name__}: {e}")
            continue
        skip = re.compile(src["skip"], re.I) if src.get("skip") else None
        fresh = [d for d in docs if d["url"] not in seen and not (skip and skip.search(d["url"]))]
        new_seen.update(d["url"] for d in docs)
        if src["type"] == "page" and not state["last_run"] and not args.since:
            continue  # first run: take the page as it is now as the baseline
        rel = [d for d in fresh if relevant.search(d["title"] + " " + d["url"])]
        other = len(fresh) - len(rel)
        n_rel += len(rel)
        n_other += other
        if rel or other:
            lines = [f"### {src['name']}", ""]
            lines += [f"- [ ] {d['date'] + ' · ' if d['date'] else ''}[{d['title'] or d['url']}]({d['url']})" for d in rel]
            if other:
                lines.append(f"- {other} other new file(s) that look unrelated (tender adverts, notices and so on)")
            sections.append("\n".join(lines))

    report = ""
    if n_rel or failures:
        report = (f"Documents found by the weekly source check on {today} (uploads since {after}).\n\n"
                  "Tick each one once it is read into the data, or note why it is not needed. "
                  "See docs/how-it-works.md, \"How to add new data\".\n\n" + "\n\n".join(sections))
        if failures:
            report += "\n\n### Sites that could not be checked\n\n" + "\n".join(failures)
    REPORT.write_text(report, encoding="utf-8")
    print(f"{n_rel} relevant new document(s), {n_other} other new file(s), {len(failures)} site(s) failed")
    for f in failures:
        print(f, file=sys.stderr)

    if not args.dry_run:
        state = {"last_run": today, "seen": sorted(seen | new_seen)}
        STATE.write_text(json.dumps(state, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
