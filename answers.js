// Smart answers: plain-language answers to questions like "Is money well spent
// in Ga-Dikgale?" or "Which projects are late in ward 32?", written from the
// site's own data with sources. No AI and no server: the question type and the
// place are recognised by rules, and every sentence comes from the figures.
// Needs shared.js and data/projects.js; loads data/details.js when first asked.

const Answers = (() => {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const fmtDate = (d) => { const [y, m, day] = String(d || "").split("-"); return [day ? +day : "", m ? MONTHS[+m - 1] : "", y].filter(Boolean).join(" "); };
  const norm = (s) => " " + String(s || "").toLowerCase().replace(/\bga[\s-]+/g, "").replace(/[^a-z0-9]+/g, " ").trim() + " ";

  // Question types, checked in this order. The first match wins.
  const INTENTS = [
    ["value", /\b(well spent|good use|value for money|worth it|wasted?|wasting|money (going|gone)|where (did|does|is) (the |our |my )?(money|rands?)|where.*rands? went)\b/],
    ["why_changed", /\b(why .*(more money|extra money|top.?up|increase|cut|reduced|less money|budget (go|went|was) (up|down))|more money|top.?ups?|budget (increase|cut)s?)\b/],
    ["late", /\b(late|delay(ed|s)?|behind|on time|stuck|slow|stalled|why (is|are)|not (done|finished|complete))\b/],
    ["who_built", /\b(who (built|is building|builds|got the (tender|contract))|contractor|awarded|tender|company|companies|consultant)\b/],
    ["who_resp", /\b(councillor|councilor|who is responsible|responsible|accountable|mayor|manager|mec|who (do|can) i (contact|ask|complain))\b/],
    ["spent", /\b(spent|spend|spending|expenditure|paid)\b/],
    ["budget", /\b(budget|budgeted|allocated|how much money|how much)\b/],
    ["list", /\b(what|which|list|show|any) (projects?|roads?|water|clinics?|schools?)\b/],
  ];
  const QUESTION = /\?|^(is|are|was|were|how|what|which|who|why|when|where|did|does|do|has|have|show|list|tell|any)\b/i;

  // Words that are part of the question, not the place.
  const STOP = new Set(("a an the in at on of for to by from and or is are was were be been being has have had do does did " +
    "how what which who whom why when where much many money rand rands r well spent spend spending expenditure paid budget budgeted " +
    "allocated good use value worth wasted waste wasting going gone went late delay delayed delays behind time stuck slow stalled " +
    "not done finished complete completed built building build builds got get tender tenders contract contracts contractor contractors " +
    "awarded company companies consultant responsible accountable councillor councilor mayor manager mec contact ask complain can i we " +
    "my our your their there it its this that these those any all show list tell me us please project projects past last year years " +
    "this current so far now ever over area village town place municipality local our why cut cuts reduced " +
    "increase increased extra more less need needed needs top up topup topups went go goes moved").split(" "));
  const GENERIC = new Set("road roads water scheme rws clinic clinics school schools bridge bridges street streets".split(" "));

  let indexed = null;
  function index(projects) {
    if (indexed) return indexed;
    // Areas (clusters) are matched separately, so they stay out of the village words.
    indexed = projects.map((p) => ({ p, hay: norm([p.name, p.short, p.village, p.implementer].join(" ")) }));
    return indexed;
  }

  // Find the place the question is about: a ward, a cluster, or village/project words.
  const liveMunis = () => (window.MUNIS || []).filter((m) => m.status === "live");
  const muniOf = (code) => liveMunis().find((m) => m.code === code);
  // The one municipality all these projects are in, or "" when they span several.
  const commonMuni = (list) => { const c = [...new Set(list.map((p) => p.muni))]; return c.length === 1 ? c[0] : ""; };
  const withM = (link, code) => (code ? { m: code, ...link } : link);

  function scope(q, projects, muniLabel) {
    const ward = q.match(/\bward\s*(\d{1,2})\b/i);
    if (ward) {
      const w = +ward[1];
      const list = projects.filter((p) => projectWards(p).has(w));
      const codes = [...new Set(list.map((p) => p.muni))];
      // Ward numbers repeat between municipalities: ask which one.
      if (codes.length > 1) return { ambiguousWard: w, codes };
      return { label: "ward " + w + (muniLabel ? ", " + muniLabel : codes.length && liveMunis().length > 1 ? ", " + muniOf(codes[0]).name : ""),
        link: withM({ ward: w }, codes[0]), list, wards: [w], muni: codes[0] || "", askedWard: w };
    }
    const nq = norm(q);
    for (const c of window.CLUSTERS || []) {
      if (nq.includes(norm(c.name))) {
        const list = projects.filter((p) => (!c.muni || p.muni === c.muni) && (p.clusters || []).includes(c.name));
        return { label: c.name, link: withM({ cluster: c.name }, c.muni), list, wards: c.wards, muni: c.muni || commonMuni(list) };
      }
    }
    const tokens = nq.trim().split(" ").filter((t) => t.length > 2 && !STOP.has(t));
    const place = tokens.filter((t) => !GENERIC.has(t));
    const use = place.length ? place : tokens;
    // No place named: answer for everything (in the named municipality, if any).
    if (!use.length) {
      const code = commonMuni(projects);
      return { label: muniLabel || (code ? muniOf(code).name : "all the municipalities on this site"), link: withM({}, code), list: projects, wards: [], muni: code };
    }
    const idx = index(projects);
    let list = idx.filter((e) => use.every((t) => e.hay.includes(" " + t))).map((e) => e.p);
    if (!list.length) {
      const longest = use.slice().sort((a, b) => b.length - a.length)[0];
      list = idx.filter((e) => e.hay.includes(" " + longest)).map((e) => e.p);
    }
    if (!list.length) return { label: use.join(" "), list: [], link: { q: use.join(" ") }, wards: [], muni: "" };
    const words = q.replace(/[?.!,]/g, " ").split(/\s+/).filter((w) => use.includes(norm(w).trim()));
    const label = words.length ? words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") : use.join(" ");
    const wards = [...new Set(list.flatMap((p) => [...projectWards(p)]))];
    const code = commonMuni(list);
    return { label, link: withM({ q: use.join(" ") }, code), list, wards, muni: code };
  }

  // ---------- facts about a set of projects ----------
  const by = (list, status) => list.filter((p) => p.status === status);
  function latestSpend(list) {
    // The newest reporting date any project in the list has, and the totals at that date.
    const dates = [...new Set(list.flatMap((p) => (p.spending || []).map((s) => s.date)))].sort();
    return dates.reverse().map((date) => {
      const rows = list.flatMap((p) => (p.spending || []).filter((s) => s.date === date).map((s) => ({ ...s, p })));
      const per = {};
      for (const r of rows) {
        per[r.p.id] ||= { p: r.p, spent: 0, budget: 0, src: r };
        per[r.p.id].spent += r.spent || 0;
        per[r.p.id].budget += r.budget || 0;
      }
      const items = Object.values(per);
      return { date, items, spent: items.reduce((t, i) => t + i.spent, 0), budget: items.reduce((t, i) => t + i.budget, 0) };
    });
  }
  // Share of the municipal financial year (1 July to 30 June) gone by a date.
  function yearGone(date) {
    const d = new Date(date + "T00:00:00");
    const start = new Date((d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1) + "-07-01T00:00:00");
    return Math.min(1, Math.max(0, (d - start) / (365 * 864e5)));
  }
  const pct = (a, b) => (b > 0 ? Math.round((100 * a) / b) : null);
  const projLink = (p) => `<a href="map.html?${p.muni ? "m=" + p.muni + "&" : ""}p=${encodeURIComponent(p.id)}">${esc(p.short || p.name)}</a>`;
  const src = (label, url, page) => (url ? { label: label + (page ? ", p." + page : ""), url } : null);

  // ---------- answers ----------
  function value(s) {
    const L = s.list, out = [], sources = [];
    const done = by(L, "complete"), prog = by(L, "in_progress"), stalled = by(L, "deferred");
    const notYet = L.length - done.length - prog.length - stalled.length;
    const spends = latestSpend(L);
    const now = spends.find((x) => x.date >= "2026-07-01");
    let lead = `${L.length} project${L.length > 1 ? "s" : ""} in ${esc(s.label)}: ${done.length} complete, ${prog.length} under way, ${notYet} funded or planned, ${stalled.length} deferred or cut.`;
    if (now && now.budget > 0) {
      const p = pct(now.spent, now.budget), g = Math.round(100 * yearGone(now.date));
      const pace = p < g - 10 ? "behind the pace of the year" : p > g + 10 ? "ahead of the pace of the year" : "roughly in step with the year";
      out.push(`<b>This year:</b> projects with spending figures had spent <b>${fmt(now.spent)} of ${fmt(now.budget)} (${p}%)</b> by ${fmtDate(now.date)}, with ${g}% of the financial year gone. That is ${pace}.`);
      const slow = now.items.filter((i) => i.budget > 0 && pct(i.spent, i.budget) < g - 20).sort((a, b) => b.budget - a.budget).slice(0, 4);
      if (slow.length) out.push(`Slowest spenders: ${slow.map((i) => `${projLink(i.p)} (${pct(i.spent, i.budget)}% of ${fmt(i.budget)})`).join(", ")}.`);
      sources.push(src(now.items[0].src.source, now.items[0].src.url));
    }
    const last = spends.find((x) => x.date < "2026-07-01");
    if (last && last.spent > 0) {
      out.push(`<b>Last full year on record</b> (to ${fmtDate(last.date)}): ${fmt(last.spent)} spent on ${last.items.length} project${last.items.length > 1 ? "s" : ""}${last.budget > 0 ? ` against budgets of ${fmt(last.budget)} (${pct(last.spent, last.budget)}%)` : ""}.`);
      sources.push(src(last.items[0].src.source, last.items[0].src.url));
    }
    if (done.length) out.push(`<b>Finished:</b> ${done.slice(0, 6).map(projLink).join(", ")}${done.length > 6 ? ` and ${done.length - 6} more` : ""}.`);
    const behind = L.filter((p) => (p.delays || []).length).sort((a, b) => b.delays.length - a.delays.length);
    if (behind.length) {
      out.push(`<b>Behind target</b> in at least one report: ${behind.length} project${behind.length > 1 ? "s" : ""}. Most often: ${behind.slice(0, 4).map((p) => `${projLink(p)} (${p.delays.length} report${p.delays.length > 1 ? "s" : ""}, ${esc(topCategory(p.delays))})`).join(", ")}.`);
      for (const p of behind.slice(0, 2)) { const d = newest(p.delays); sources.push(src(d.source_label, d.source_url, d.page)); }
    }
    if (stalled.length) out.push(`<b>Deferred or cut:</b> ${stalled.slice(0, 5).map(projLink).join(", ")}${stalled.length > 5 ? ` and ${stalled.length - 5} more` : ""}.`);
    const disputed = L.filter((p) => p.dataIssue);
    if (disputed.length) out.push(`<b>Figures that don't add up</b> between documents: ${disputed.slice(0, 4).map(projLink).join(", ")}${disputed.length > 4 ? ` and ${disputed.length - 4} more` : ""}.`);
    out.push(`<i>What the documents can't tell us:</i> whether the work on site matches what was paid for. If you live nearby, <a href="about.html#corrections">tell us what you see</a>.`);
    return { lead, body: out, sources };
  }

  function spent(s) {
    const spends = latestSpend(s.list), sources = [];
    if (!spends.length) return { lead: `We don't have spending figures for projects in ${esc(s.label)} yet, only budgets.`, body: [budget(s).lead], sources };
    const body = spends.slice(0, 2).map((x) => {
      sources.push(src(x.items[0].src.source, x.items[0].src.url));
      const top = x.items.sort((a, b) => b.spent - a.spent).slice(0, 5).filter((i) => i.spent > 0);
      return `<b>To ${fmtDate(x.date)}:</b> ${fmt(x.spent)} spent on ${x.items.length} project${x.items.length > 1 ? "s" : ""}${x.budget > 0 ? ` (${pct(x.spent, x.budget)}% of their ${fmt(x.budget)} budget)` : ""}.${top.length ? " Biggest: " + top.map((i) => `${projLink(i.p)} ${fmt(i.spent)}`).join(", ") + "." : ""}`;
    });
    const many = s.wards.length === 1 && s.list.some((p) => projectWards(p).size > 1);
    if (many) body.push("<i>Projects that cover several wards are counted in full here.</i>");
    return { lead: `Money spent on projects in ${esc(s.label)}, from the municipality's own reports:`, body, sources };
  }

  function budget(s) {
    const total = s.list.reduce((t, p) => t + yearBudget(p, FY), 0);
    const prev = s.list.reduce((t, p) => t + yearBudget(p, CHANGE_FY), 0);
    const top = s.list.filter((p) => yearBudget(p, FY) > 0).sort((a, b) => yearBudget(b, FY) - yearBudget(a, FY)).slice(0, 5);
    return {
      lead: `${esc(s.label)}: ${fmt(total)} budgeted for ${FY} across ${s.list.length} projects (${fmt(prev)} in ${CHANGE_FY}).`,
      body: top.length ? [`Largest for ${FY}: ${top.map((p) => `${projLink(p)} ${fmt(yearBudget(p, FY))}`).join(", ")}.`] : [],
      sources: [],
    };
  }

  function late(s) {
    const body = [], sources = [];
    const withReason = s.list.filter((p) => (p.delays || []).length).sort((a, b) => b.delays.length - a.delays.length);
    for (const p of withReason.slice(0, 6)) {
      const d = newest(p.delays);
      body.push(`${projLink(p)}, behind in ${p.delays.length} report${p.delays.length > 1 ? "s" : ""}. Latest (${esc(d.period)}): ${esc(d.reason_as_stated)}`);
      sources.push(src(d.source_label, d.source_url, d.page));
    }
    if (withReason.length > 6) body.push(`<i>and ${withReason.length - 6} more; open them on the map.</i>`);
    const cats = {};
    for (const p of withReason) for (const d of p.delays) cats[d.category] = (cats[d.category] || 0) + 1;
    const top = Object.entries(cats).filter(([c]) => c !== "none stated" && c !== "other").sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (top.length) body.unshift(`<b>Most common stated reasons:</b> ${top.map(([c, n]) => `${esc(c)} (${n})`).join(", ")}${cats["none stated"] ? `; no reason given ${cats["none stated"]} times` : ""}.`);
    const today = new Date().toISOString().slice(0, 7);
    const overdue = s.list.filter((p) => p.due && p.due < today && p.status !== "complete");
    if (overdue.length) body.push(`<b>Past their planned finish date:</b> ${overdue.map((p) => `${projLink(p)} (due ${esc(p.due)})`).join(", ")}.`);
    const stalled = by(s.list, "deferred");
    if (stalled.length) body.push(`<b>Deferred or cut</b>, so not moving at all: ${stalled.slice(0, 6).map(projLink).join(", ")}${stalled.length > 6 ? ` and ${stalled.length - 6} more` : ""}.`);
    const lead = withReason.length || overdue.length
      ? `${withReason.length + overdue.length} project${withReason.length + overdue.length > 1 ? "s" : ""} in ${esc(s.label)} ${withReason.length + overdue.length > 1 ? "are" : "is"} behind. Reasons are given in the municipality's own words; where none is given, the report gave none.`
      : `No project in ${esc(s.label)} is reported behind target in the latest reports.${stalled.length ? "" : " That only covers projects the reports track."}`;
    return { lead, body, sources };
  }

  function whoBuilt(s) {
    const body = [], sources = [];
    for (const p of s.list) {
      const firms = (p.contracts || []).filter((c) => c.role !== "implementing agent");
      if (firms.length) {
        body.push(`${projLink(p)}: ${firms.map((c) => `${esc(c.firm)} (${c.role}${c.likely ? ", probable match" : ""})`).join("; ")}`);
        sources.push(src(firms[0].source, firms[0].url, firms[0].page));
      } else if ((p.contractor || []).length) body.push(`${projLink(p)}: ${p.contractor.map(esc).join("; ")}`);
    }
    const none = s.list.length - body.length;
    return {
      lead: body.length ? `Companies named in award documents for projects in ${esc(s.label)}:` : `No contractor is named in the documents we checked for projects in ${esc(s.label)}.`,
      body: body.slice(0, 10).concat(none > 0 && body.length ? [`<i>${none} other project${none > 1 ? "s have" : " has"} no award in the documents we checked.</i>`] : []),
      sources,
    };
  }

  function whoResp(s) {
    const people = (window.PEOPLE_BY_MUNI || {})[s.muni] || window.PEOPLE || { councillors: {}, officials: [] };
    const muniName = (muniOf(s.muni) || {}).name || "Polokwane";
    const body = [], sources = [];
    // "Councillor for ward 30" means today's ward 30. Otherwise use the wards the
    // projects are in on the boundaries councillors were elected on.
    const want = s.askedWard ? [s.askedWard] : [...new Set(s.list.flatMap((p) => p.cWards || [...projectWards(p)]))];
    const wards = want.filter((w) => people.councillors[String(w)]).sort((a, b) => a - b).slice(0, 8);
    for (const w of wards) { const c = people.councillors[String(w)]; body.push(`<b>Ward ${w} councillor:</b> ${esc(c.councillor)}${c.party ? ` (${esc(c.party)})` : ""}`); sources.push(src(c.source_label, c.source_url)); }
    const roles = people.officials.filter((o) => o.implementer === muniName + " Municipality" && /mayor|municipal manager/i.test(o.role));
    for (const o of roles) { body.push(`<b>${esc(o.role)}:</b> ${esc(o.name)}`); sources.push(src(o.source_label, o.source_url)); }
    return { lead: `Who answers for projects in ${esc(s.label)}. Each project's page also names the department head responsible.`, body, sources };
  }

  function list(s) {
    const order = ["in_progress", "funded", "planned", "complete", "deferred"];
    const body = order.map((st) => [st, by(s.list, st)]).filter(([, l]) => l.length)
      .map(([st, l]) => `<b>${STATUS[st].label} (${l.length}):</b> ${l.slice(0, 6).map(projLink).join(", ")}${l.length > 6 ? ` and ${l.length - 6} more` : ""}`);
    return { lead: `${s.list.length} projects in ${esc(s.label)}:`, body, sources: [] };
  }

  function whyChanged(s) {
    const body = [], sources = [];
    const rows = s.list.flatMap((p) => (p.budgetReasons || []).map((r) => ({ ...r, p })))
      .sort((a, b) => Math.abs(b.change || 0) - Math.abs(a.change || 0));
    for (const r of rows.slice(0, 6)) {
      body.push(`${projLink(r.p)} ${r.change != null ? `<b>${r.change > 0 ? "+" : ""}${fmt(r.change)}</b> ` : ""}(${esc(r.fy)}): ${esc(r.reason_as_stated)}`);
      sources.push(src(r.source_label, r.source_url, r.page));
    }
    const changed = s.list.filter((p) => { const m = moneyChange(p); return m.kind === "more" || m.kind === "new" || m.kind === "cut"; });
    const explained = new Set(rows.map((r) => r.p.id));
    const silent = changed.filter((p) => !explained.has(p.id));
    if (silent.length) body.push(`<b>No reason published</b> for ${silent.length} other budget change${silent.length > 1 ? "s" : ""} in ${esc(s.label)}, e.g. ${silent.slice(0, 3).map((p) => `${projLink(p)} (${deltaText(moneyChange(p))})`).join(", ")}.`);
    return {
      lead: rows.length ? `Why budgets in ${esc(s.label)} went up, down or moved, as the documents state it:` : `The documents give no reason for budget changes in ${esc(s.label)}.`,
      body, sources,
    };
  }
  function topCategory(ds) {
    const c = {}; for (const d of ds) if (d.category !== "none stated") c[d.category] = (c[d.category] || 0) + 1;
    return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || "no reason given";
  }
  const newest = (ds) => ds.slice().sort((a, b) => b.period.localeCompare(a.period))[0];

  const RUN = { value, late, who_built: whoBuilt, who_resp: whoResp, spent, budget, list, why_changed: whyChanged };

  function isQuestion(q) {
    const t = q.trim().toLowerCase();
    return QUESTION.test(t) || INTENTS.some(([, re]) => re.test(t));
  }

  // Returns { html, link } or null when the question can't be answered here.
  function answer(q, projects) {
    const t = q.trim().toLowerCase();
    const intent = (INTENTS.find(([, re]) => re.test(t)) || ["value"])[0];
    // A municipality named in the question limits the answer to it.
    let named = null, rest = q;
    for (const m of liveMunis()) {
      const re = new RegExp("\\b" + m.name.replace(/[-\s]+/g, "[-\\s]+") + "(\\s+(local\\s+)?municipality)?\\b", "i");
      if (re.test(rest)) { named = m; rest = rest.replace(re, " "); }
    }
    const pool = named ? projects.filter((p) => p.muni === named.code) : projects;
    const s = scope(rest, pool, named ? named.name : "");
    if (s && s.ambiguousWard) {
      const opts = s.codes.map((c) => { const m = muniOf(c); const qq = q.replace(/\?\s*$/, "") + " in " + m.name + "?";
        return `<a href="?ask=${encodeURIComponent(qq)}">${esc(m.name)}</a>`; }).join(" or ");
      return { html: `<p class="ans-lead">There is a ward ${s.ambiguousWard} in more than one municipality. Which one: ${opts}?</p>` };
    }
    if (!s) return { html: `<p class="ans-lead">Which area do you mean? Add a village, area or ward, for example: <i>"Is money well spent in Mankweng?"</i> or <i>"Which projects are late in ward 32?"</i></p>` };
    if (!s.list.length) return { html: `<p class="ans-lead">We couldn't find projects for "${esc(s.label)}". Try another spelling, a nearby village or the ward number.</p>` };
    const r = RUN[intent](s);
    // Ward numbers in the documents are the ones from before the November 2026 redraw.
    if (s.askedWard && intent !== "who_resp" && (muniOf(s.muni) || {}).wardsRedrawn !== false)
      r.body.push("<i>Ward numbers follow the budget documents, which still use the wards drawn before the November 2026 elections.</i>");
    const seen = new Set();
    const srcs = r.sources.filter((x) => x && !seen.has(x.url + x.label) && seen.add(x.url + x.label)).slice(0, 6);
    const mapHref = "map.html?" + new URLSearchParams(s.link);
    return {
      link: mapHref,
      html: `<p class="ans-lead">${r.lead}</p>
        ${r.body.length ? `<ul class="ans-body">${r.body.map((b) => `<li>${b}</li>`).join("")}</ul>` : ""}
        <p class="ans-actions"><a class="ans-map" href="${mapHref}">See these ${s.list.length} projects on the map →</a></p>
        ${srcs.length ? `<p class="ans-src">Sources: ${srcs.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join(" · ")}</p>` : ""}
        <p class="ans-note">Written from the figures on this site, not by an AI. It reports what the documents say.</p>`,
    };
  }

  return { isQuestion, answer };
})();
