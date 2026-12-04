// Shared by the landing page (landing.js) and the map (app.js): labels, budget
// years and the money rules, so both pages count the same way.

const STATUS = {
  complete:    { label: "Complete",        color: "--ok" },
  in_progress: { label: "In progress",     color: "--prog" },
  funded:      { label: "Funded",          color: "--fund" },
  deferred:    { label: "Deferred or cut", color: "--cut" },
  planned:     { label: "Planned",         color: "--fund" },
};

const LEVELS = { municipal: "Municipal", district: "District", provincial: "Provincial", national: "National" };

// FY: the budget year the totals, ward shading and cluster table show.
// CHANGE_FY: the year whose mid-year adjustments budget gives "added" and "cut".
// Move CHANGE_FY on once that year's adjustments budget is in the data.
// Set per municipality in data/municipalities.csv (window.MUNI comes from its data file).
// The landing page shows several municipalities and uses the first live one's years.
const FY = window.MUNI?.fy || (window.MUNIS || []).find((m) => m.status === "live")?.fy || "2026/27";
const CHANGE_FY = window.MUNI?.changeFy || (window.MUNIS || []).find((m) => m.status === "live")?.changeFy || "2025/26";

// ---------- helpers ----------
function fmt(n) {
  if (n == null || isNaN(n)) return "–";
  if (n < 0) return "−" + fmt(-n);
  const a = Math.abs(n);
  if (a >= 1e9) return "R" + (n / 1e9).toFixed(2).replace(/\.?0+$/, "") + "bn";
  if (a >= 1e6) return "R" + (n / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, "") + "m";
  if (a >= 1e3) return "R" + Math.round(n / 1e3) + "k";
  return "R" + Math.round(n);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function moneyChange(p) {
  const rows = (p.budget || []).filter((r) => r.adjusted != null);
  if (!rows.length) return { kind: "none", delta: 0 };
  const orig = rows.reduce((s, r) => s + (+r.original || 0), 0);
  const adj = rows.reduce((s, r) => s + (+r.adjusted || 0), 0);
  if (orig === 0 && adj > 0) return { kind: "new", delta: adj };
  if (adj > orig) return { kind: "more", delta: adj - orig };
  if (adj < orig) return { kind: "cut", delta: adj - orig, zero: adj === 0 };
  return { kind: "same", delta: 0 };
}

function deltaText(m) {
  if (m.kind === "more") return "+" + fmt(m.delta);
  if (m.kind === "new") return "New " + fmt(m.delta);
  if (m.kind === "cut") return m.zero ? "Cut to R0" : "−" + fmt(-m.delta);
  return "";
}

function parseWards(text) {
  const out = new Set();
  for (const part of String(text || "").split(/[,;]/)) {
    const m = part.match(/(\d+)\s*(?:to|-|–)\s*(\d+)/);
    if (m) for (let w = +m[1]; w <= +m[2]; w++) out.add(w);
    else for (const n of part.match(/\d+/g) || []) out.add(+n);
  }
  return out;
}
const projectWards = (p) => { const w = parseWards(p.ward); if (p.mapWard) w.add(p.mapWard); return w; };

const firms = (p) => [...(p.contractor || []), ...(p.consultant || [])];

// Adjusted amount where the adjustments budget gives one, otherwise original.
const yearBudget = (p, fy) => (p.budget || []).filter((r) => r.fy === fy).reduce((t, r) => t + (r.adjusted != null ? +r.adjusted || 0 : +r.original || 0), 0);
