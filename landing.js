// Landing page: one search box that jumps into the map, the headline figures,
// and the list of municipalities. Reads every live municipality's data/m/<code>.js
// (combined into window.PROJECTS and window.CLUSTERS by index.html); money rules come from shared.js.

const projects = window.PROJECTS || [];
const clusters = window.CLUSTERS || [];
const $ = (id) => document.getElementById(id);
const mapLink = (params) => "map.html" + (params ? "?" + new URLSearchParams(params) : "");

// Limpopo's local municipalities (data/municipalities.csv). Only live ones link to the map.
const MUNIS = window.MUNIS || [];
const LIVE = MUNIS.filter((m) => m.status === "live");
const muniName = (code) => (MUNIS.find((m) => m.code === code) || {}).name || code;
const severalLive = LIVE.length > 1;
const DISTRICTS = [...new Set(MUNIS.map((m) => m.district))].map((d) => [d, MUNIS.filter((m) => m.district === d)]);

// ---------- headline figures ----------
function renderStats() {
  let total = 0, more = 0, cut = 0, cutSum = 0;
  for (const p of projects) {
    total += yearBudget(p, FY);
    const m = moneyChange(p);
    if (m.kind === "more" || m.kind === "new") more++;
    if (m.kind === "cut") { cut++; cutSum += -m.delta; }
  }
  const stat = (href, big, small, cls = "") =>
    `<a class="land-stat ${cls}" href="${href}"><b>${big}</b><span>${small}</span></a>`;
  $("landStats").innerHTML =
    stat(mapLink(), projects.length, "projects we're keeping an eye on") +
    stat(mapLink({ sort: "budget" }), fmt(total), `promised for ${FY}`) +
    stat(mapLink({ money: "more" }), "▲ " + more, `got a top-up mid-${CHANGE_FY}`, "more") +
    stat(mapLink({ money: "cut" }), "▼ " + cut, `got the chop mid-${CHANGE_FY}: ${fmt(cutSum)} gone`, "cut");
}

// ---------- municipalities ----------
function renderMunis() {
  const coming = DISTRICTS.map(([d, ms]) => [d, ms.filter((m) => m.status !== "live").map((m) => m.name)]).filter(([, ms]) => ms.length);
  const nComing = coming.reduce((n, [, ms]) => n + ms.length, 0);
  $("landMunis").innerHTML = LIVE.map((m) => {
    const mine = projects.filter((p) => p.muni === m.code);
    const total = mine.reduce((t, p) => t + yearBudget(p, m.fy), 0);
    const nClusters = clusters.filter((c) => c.muni === m.code).length;
    return `
    <a class="land-muni" href="${mapLink({ m: m.code })}">
      <span><b>${esc(m.name)}</b><small>${esc(m.district)} District · ${nClusters ? nClusters + " clusters · " : ""}${m.wards} wards</small></span>
      <span class="land-muni-fig"><b>${mine.length}</b><small>projects · ${fmt(total)} in ${esc(m.fy)}</small></span>
      <span class="land-go" aria-hidden="true">→</span>
    </a>`;
  }).join("") + `
    <details class="land-coming">
      <summary>${nComing} more Limpopo municipalities are next in the queue</summary>
      ${coming.map(([d, ms]) => `<p><b>${d}</b> ${ms.join(" · ")}</p>`).join("")}
    </details>`;
}

// ---------- latest data ----------
function renderUpdated() {
  const last = projects.map((p) => p.lastSeen || "").sort().at(-1);
  const month = last ? new Date(last + "-01T00:00:00").toLocaleDateString("en-ZA", { month: "long", year: "numeric" }) : "";
  $("landUpdated").innerHTML = `<p>${month ? `The newest document in here is from <b>${month}</b>. ` : ""}We check for new budgets and reports every week, so you don't have to.
    <a href="https://github.com/DougMerciless/rands-on-the-ground/blob/main/docs/how-it-works.md" target="_blank" rel="noopener">How the map works and where the data comes from</a>.</p>`;
}

// ---------- search with suggestions ----------
function buildIndex() {
  const out = [];
  // Ward numbers repeat between municipalities, so a ward is "municipality + number".
  const wardCount = {};
  for (const p of projects) for (const w of projectWards(p)) { const k = p.muni + ":" + w; wardCount[k] = (wardCount[k] || 0) + 1; }
  for (const k of Object.keys(wardCount).sort((a, b) => a.localeCompare(b, "en", { numeric: true }))) {
    const [code, w] = [k.split(":")[0], +k.split(":")[1]];
    const c = clusters.find((x) => x.muni === code && x.wards.includes(w));
    const where = [severalLive ? muniName(code) : "", c ? c.name : ""].filter(Boolean).join(" · ");
    out.push({ kind: "Ward", label: "Ward " + w, meta: `${wardCount[k]} projects${where ? " · " + where : ""}`, href: mapLink({ m: code, ward: w }), key: "ward " + w });
  }
  for (const c of clusters) {
    const n = projects.filter((p) => p.muni === c.muni && (p.clusters || []).includes(c.name)).length;
    out.push({ kind: "Area", label: c.name, meta: `${n} projects${severalLive ? " · " + muniName(c.muni) : ""} · wards ${c.wards.join(", ")}`, href: mapLink({ m: c.muni, cluster: c.name }), key: c.name.toLowerCase() });
  }
  if (severalLive) for (const m of LIVE) {
    out.push({ kind: "Area", label: m.name, meta: `${m.projects} projects · ${m.district} District`, href: mapLink({ m: m.code }), key: m.name.toLowerCase() });
  }
  const villages = {};
  for (const p of projects) {
    for (const v of String(p.village || "").split(/,|;| and /)) {
      const name = v.replace(/\(.*?\)/g, "").trim();
      const isArea = clusters.some((c) => c.name.toLowerCase() === name.toLowerCase());
      if (name.length > 2 && !isArea && !/^ward|cluster|villages$|various|municipal/i.test(name)) villages[name] = (villages[name] || 0) + 1;
    }
  }
  for (const [v, n] of Object.entries(villages)) {
    out.push({ kind: "Place", label: v, meta: `${n} project${n > 1 ? "s" : ""}`, href: mapLink({ q: v }), key: v.toLowerCase() });
  }
  for (const p of projects) {
    out.push({ kind: "Project", label: p.short || p.name, meta: `${p.sector}${p.ward ? " · ward " + p.ward : ""}`, href: mapLink({ p: p.id }),
      key: [p.name, p.short, p.village, ...(p.contractor || [])].join(" ").toLowerCase() });
  }
  return out;
}

function initSearch() {
  const index = buildIndex();
  const input = $("landQ"), list = $("landSuggest");
  let hits = [], active = -1;

  const show = () => {
    list.innerHTML = hits.map((h, i) => `<li role="option" id="opt${i}" aria-selected="${i === active}">
      <a href="${h.href}"><span class="land-kind">${h.kind}</span><span class="land-lbl">${esc(h.label)}</span><span class="land-meta">${esc(h.meta)}</span></a></li>`).join("");
    list.classList.toggle("hidden", !hits.length);
    input.setAttribute("aria-expanded", String(!!hits.length));
    input.setAttribute("aria-activedescendant", active >= 0 ? "opt" + active : "");
  };
  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    active = -1;
    // A question gets an answer on Search/Enter, not place suggestions.
    if (!q || Answers.isQuestion(q)) { hits = []; return show(); }
    const ward = q.match(/^(?:ward\s*)?(\d{1,2})$/);
    const terms = q.split(/\s+/);
    const rank = { Ward: 0, Area: 1, Place: 2, Project: 3 };
    hits = index
      .filter((e) => ward ? e.key === "ward " + ward[1] || (e.kind === "Project" && e.meta.includes("ward " + ward[1])) : terms.every((t) => e.key.includes(t)))
      .sort((a, b) => rank[a.kind] - rank[b.kind] || (b.key.startsWith(q) - a.key.startsWith(q)) || a.label.localeCompare(b.label))
      .slice(0, 8);
    show();
  });
  input.addEventListener("keydown", (e) => {
    if (!hits.length) return;
    if (e.key === "ArrowDown") { active = (active + 1) % hits.length; show(); e.preventDefault(); }
    if (e.key === "ArrowUp") { active = (active - 1 + hits.length) % hits.length; show(); e.preventDefault(); }
    if (e.key === "Escape") { hits = []; show(); }
  });
  $("landSearch").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (q && Answers.isQuestion(q) && active < 0) return ask(q);
    if (active >= 0 && hits[active]) location.href = hits[active].href;
    else if (hits.length === 1) location.href = hits[0].href;
    else location.href = q ? mapLink({ q }) : mapLink();
  });
  document.addEventListener("click", (e) => { if (!$("landSearch").contains(e.target)) { hits = []; show(); } });
}

// ---------- smart answers ----------
// Spending, delays, awards and people are in data/details.js: load it on the first question.
let details = null;
function loadDetails() {
  // One details file per live municipality; people (councillors) are per municipality too.
  details ||= Promise.all(LIVE.map((m) => new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = window.MUNI_DATA[m.code].detailsUrl;
    s.onload = () => resolve(m.code);
    s.onerror = () => reject(new Error("could not load the details for " + m.name));
    document.head.appendChild(s);
  }))).then(() => {
    const D = window.MUNI_DETAILS || {};
    for (const p of projects) Object.assign(p, D[p.muni]?.details?.[p.id] || {});
    window.PEOPLE_BY_MUNI = Object.fromEntries(Object.entries(D).map(([code, d]) => [code, d.people]));
  }).catch((e) => { details = null; throw e; });
  return details;
}
async function ask(q) {
  const box = $("landAnswer");
  box.classList.remove("hidden");
  box.innerHTML = '<p class="hint">Looking through the documents…</p>';
  try {
    await loadDetails();
    const a = Answers.answer(q, projects);
    box.innerHTML = `<p class="ans-q">${esc(q)}</p>${a.html}`;
  } catch (err) {
    box.innerHTML = `<p class="ans-lead">Sorry, the data did not load (${esc(err.message)}). Try again in a moment.</p>`;
  }
  try { history.replaceState(null, "", "?ask=" + encodeURIComponent(q)); } catch (e) { /* file:// */ }
}
function initAsk() {
  for (const a of document.querySelectorAll("[data-ask]")) {
    a.onclick = (e) => { e.preventDefault(); $("landQ").value = a.dataset.ask; ask(a.dataset.ask); };
  }
  // A shared answer link: ?ask=...
  const q = new URLSearchParams(location.search).get("ask");
  if (q) { $("landQ").value = q; ask(q); }
}

// ---------- dark / light ----------
function initMode() {
  const sun = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const moon = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';
  const root = document.documentElement;
  const current = () => root.getAttribute("data-theme-mode") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const paint = () => { $("modeIcon").innerHTML = current() === "dark" ? sun : moon; };
  $("modeToggle").onclick = () => {
    const next = current() === "dark" ? "light" : "dark";
    root.setAttribute("data-theme-mode", next);
    try { localStorage.setItem("dikgale_mode", next); } catch (e) { /* private mode */ }
    paint();
  };
  paint();
}

renderStats();
renderMunis();
renderUpdated();
initSearch();
initAsk();
initMode();
