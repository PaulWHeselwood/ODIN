/* ODIN data layer: loads the prepared JSON and computes area figures. */
"use strict";

const ODIN = window.ODIN = window.ODIN || {};

ODIN.CRIMES = [
  ["anti-social-behaviour", "Anti-social behaviour", "📢"],
  ["bicycle-theft", "Bicycle theft", "🚲"],
  ["burglary", "Burglary", "🏠"],
  ["criminal-damage-arson", "Criminal damage and arson", "🔥"],
  ["drugs", "Drugs", "💊"],
  ["other-theft", "Other theft", "👜"],
  ["possession-of-weapons", "Possession of weapons", "🔪"],
  ["public-order", "Public order", "⚠️"],
  ["robbery", "Robbery", "🗡️"],
  ["shoplifting", "Shoplifting", "🛒"],
  ["theft-from-the-person", "Theft from the person", "👛"],
  ["vehicle-crime", "Vehicle crime", "🚗"],
  ["violent-crime", "Violence and sexual offences", "👊"],
  ["other-crime", "Other crime", "📁"],
];
ODIN.crimeName = id => (ODIN.CRIMES.find(c => c[0] === id) || [id, id])[1];
ODIN.NO_DATA_FORCES = { "greater-manchester": "Greater Manchester Police does not publish crime data to police.uk, so ODIN has no crime figures for this force area." };

const cache = {};
ODIN.load = function (path) {
  if (!cache[path]) {
    cache[path] = fetch(path).then(r => {
      if (!r.ok) throw new Error(`${path}: ${r.status}`);
      return r.json();
    });
  }
  return cache[path];
};

ODIN.monthLabel = m => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
};
ODIN.fmt = (n, dp = 0) => n == null || Number.isNaN(n) ? "–" :
  Number(n).toLocaleString("en-GB", { minimumFractionDigits: dp, maximumFractionDigits: dp });
ODIN.pct = (n, dp = 1) => n == null || Number.isNaN(n) ? "–" : `${ODIN.fmt(n, dp)}%`;

/* Sum a ward grid set for month indexes and a category index. */
function sumGrids(grids, mIdx, cIdx) {
  let t = 0;
  for (const g of grids) for (const m of mIdx) t += cIdx == null ? g[m].reduce((a, b) => a + b, 0) : g[m][cIdx];
  return t;
}
function seriesGrids(grids, months, cIdx) {
  return months.map((_, m) => sumGrids(grids, [m], cIdx));
}

/* Months: selected period and the comparison periods (previous period, same period last year). */
ODIN.periods = function (months, sel) {
  const idx = [];
  months.forEach((m, i) => { if (m >= sel.from && m <= sel.to) idx.push(i); });
  const n = idx.length;
  const first = idx[0];
  const prev = first - n >= 0 ? Array.from({ length: n }, (_, k) => first - n + k) : null;
  const yearAgo = first - 12 >= 0 ? idx.map(i => i - 12) : null;
  return { idx, prev, yearAgo, n };
};

/* Everything the report needs for one selection. */
ODIN.compute = async function (sel) {
  const { crime, force, la, ward } = sel;
  const [areas, nat, crimeF, ctxF, ctxN] = await Promise.all([
    ODIN.load("data/geo/areas.json"), ODIN.load("data/crime/national.json"),
    ODIN.load(`data/crime/${force}.json`).catch(() => null), ODIN.load(`data/context/${force}.json`),
    ODIN.load("data/context/national.json"),
  ]);
  const months = nat.months;
  const cIdx = nat.cats.indexOf(crime);
  const per = ODIN.periods(months, sel);
  const level = ward ? "ward" : la ? "la" : "force";
  const fo = areas.forces[force];
  const forceWards = fo.las.flatMap(l => areas.las[l].wards);
  const areaWards = ward ? [ward] : la ? areas.las[la].wards : forceWards;
  const wardGrid = w => (crimeF && crimeF.wards[w]) || null;
  const gridsOf = ws => ws.map(wardGrid).filter(Boolean);
  const aGrids = gridsOf(areaWards);
  const fGrids = gridsOf(forceWards);

  // comparator: force (for LA / ward) or England & Wales without GMP (for force)
  let cmpGrids, cmpName, cmpPop;
  const natForces = Object.keys(nat.forces).filter(f => !ODIN.NO_DATA_FORCES[f]);
  if (level === "force") {
    cmpGrids = natForces.map(f => nat.forces[f]);
    cmpName = "England and Wales";
    cmpPop = natForces.reduce((s, f) => s + (ctxN.forces[f] ? ctxN.forces[f].pop : 0), 0);
  } else {
    cmpGrids = fGrids;
    cmpName = fo.name;
    cmpPop = ctxF.force_profile.pop;
  }
  const prof = level === "force" ? ctxF.force_profile : level === "la" ? ctxF.las[la] : ctxF.wards[ward];
  const cmpProf = level === "force" ? ctxN.ew : ctxF.force_profile;
  const name = level === "force" ? fo.name : level === "la" ? areas.las[la].name : areas.wards[ward].name;
  const pop = prof ? prof.pop : null;

  const count = (g, idx, c = cIdx) => idx ? sumGrids(g, idx, c) : null;
  const a = {
    count: count(aGrids, per.idx), prev: count(aGrids, per.prev), yearAgo: count(aGrids, per.yearAgo),
    all: count(aGrids, per.idx, null),
  };
  const c = {
    count: count(cmpGrids, per.idx), prev: count(cmpGrids, per.prev), yearAgo: count(cmpGrids, per.yearAgo),
    all: count(cmpGrids, per.idx, null),
  };
  const annual = 12 / per.n;
  a.rate = pop ? a.count / pop * 1000 : null;
  a.rateAnnual = a.rate != null ? a.rate * annual : null;
  c.rate = cmpPop ? c.count / cmpPop * 1000 : null;
  c.rateAnnual = c.rate != null ? c.rate * annual : null;
  a.share = a.all ? a.count / a.all * 100 : null;
  c.share = c.all ? c.count / c.all * 100 : null;

  // monthly trend (whole 24-month window), rates per 1,000
  const trend = {
    months, area: seriesGrids(aGrids, months, cIdx), cmp: seriesGrids(cmpGrids, months, cIdx),
    areaRate: null, cmpRate: null,
  };
  trend.areaRate = pop ? trend.area.map(v => v / pop * 1000) : null;
  trend.cmpRate = cmpPop ? trend.cmp.map(v => v / cmpPop * 1000) : null;

  // crime mix in the period
  const mix = nat.cats.map((cat, i) => ({
    cat, area: sumGrids(aGrids, per.idx, i), cmp: sumGrids(cmpGrids, per.idx, i),
  }));

  // sub-areas: wards in the area (or LAs in the force), ranked by rate
  let subs = [];
  if (level === "force") {
    subs = fo.las.map(l => {
      const g = gridsOf(areas.las[l].wards);
      const p = ctxF.las[l] ? ctxF.las[l].pop : null;
      const n = sumGrids(g, per.idx, cIdx);
      return { code: l, name: areas.las[l].name, type: "la", count: n, pop: p, rate: p ? n / p * 1000 : null };
    });
  }
  const wardsForRank = level === "ward" ? areas.las[areas.wards[ward].la].wards : areaWards;
  const wardRows = wardsForRank.map(w => {
    const g = wardGrid(w);
    const p = ctxF.wards[w] ? ctxF.wards[w].pop : null;
    const n = g ? sumGrids([g], per.idx, cIdx) : 0;
    return { code: w, name: areas.wards[w].name, la: areas.las[areas.wards[w].la].name, type: "ward",
             count: n, pop: p, rate: p ? n / p * 1000 : null };
  });
  // concentration: share of the area's crime in the top 10% of its wards
  const sortedW = wardRows.filter(r => areaWards.includes(r.code)).sort((x, y) => y.count - x.count);
  const topN = Math.max(1, Math.round(sortedW.length * 0.1));
  const topShare = a.count ? sortedW.slice(0, topN).reduce((s, r) => s + r.count, 0) / a.count * 100 : null;

  // seasonality (by calendar month over the whole window)
  const byCalMonth = Array(12).fill(0);
  months.forEach((m, i) => { byCalMonth[Number(m.slice(5)) - 1] += trend.area[i]; });

  // data quality: months where a force published nothing
  const gaps = months.filter(m => !(nat.published[m] || []).includes(force));

  return {
    sel, level, name, force: fo, forceName: fo.name, cmpName, months, per, pop, cmpPop, a, c, trend, mix,
    subs, wardRows, areaWards, topShare, topN, wardCount: sortedW.length, byCalMonth, gaps, prof, cmpProf,
    ctxSources: ctxN.sources, crimeSource: nat.source, areas, laName: la ? areas.las[la].name : null,
    noData: ODIN.NO_DATA_FORCES[force] || (crimeF ? null : "No crime data for this force area."),
    popYear: ctxN.pop_year,
  };
};

/* Google Scholar Boolean search for a crime type (or New Build) and a place.
   Google Scholar accepts quoted phrases, OR and brackets, and cuts queries at 256 characters. */
ODIN.SCHOLAR_TERMS = {
  "anti-social-behaviour": ['"anti-social behaviour"', '"antisocial behavior"', "disorder", "nuisance"],
  "bicycle-theft": ['"bicycle theft"', '"bike theft"', '"cycle theft"'],
  "burglary": ["burglary", '"break-in"', '"residential burglary"'],
  "criminal-damage-arson": ["vandalism", '"criminal damage"', "arson", "graffiti"],
  "drugs": ['"drug market"', '"drug dealing"', '"county lines"', '"drug-related crime"'],
  "other-theft": ["theft", '"metal theft"', '"property crime"'],
  "possession-of-weapons": ['"knife crime"', '"weapon carrying"', '"gun crime"'],
  "public-order": ['"public order"', '"night-time economy"', '"alcohol-related disorder"'],
  "robbery": ["robbery", "mugging", '"street robbery"'],
  "shoplifting": ["shoplifting", '"retail theft"', '"retail crime"'],
  "theft-from-the-person": ["pickpocketing", '"theft from the person"', '"snatch theft"'],
  "vehicle-crime": ['"vehicle crime"', '"car theft"', '"theft from vehicles"'],
  "violent-crime": ['"violent crime"', '"violence reduction"', "assault", '"domestic abuse"'],
  "other-crime": ["fraud", '"cyber crime"', "scam"],
};
ODIN.scholar = function (crime, d) {
  const FORCE_PLACES = { "Metropolitan Police Service": ["London"], "City of London": ["London"], "Devon & Cornwall": ["Devon", "Cornwall"],
    "Avon and Somerset": ["Bristol", "Somerset"], "Thames Valley": ["Oxfordshire", "Berkshire"], "West Mercia": ["Worcestershire", "Shropshire"] };
  const wales = /Wales|Gwent|Dyfed/.test(d.forceName);
  const forcePl = FORCE_PLACES[d.forceName] || [d.forceName];
  const places = [];
  if (d.level === "ward") places.push(d.name, d.laName);
  else if (d.level === "la") places.push(d.name);
  places.push(...forcePl);
  const q = s => /\s|-/.test(s) ? `"${s}"` : s;
  const group = xs => xs.length > 1 ? `(${xs.join(" OR ")})` : xs[0];
  const topic = crime === "new-build"
    ? [group(['"crime prevention through environmental design"', "CPTED", '"secured by design"', '"designing out crime"']),
       group(['"new development"', "housing", "residential", '"urban design"'])]
    : [group(ODIN.SCHOLAR_TERMS[crime] || [crime]), group(["prevention", "intervention", "evaluation", '"problem-oriented policing"'])];
  const build = (pl, topicParts) => [...topicParts, group(pl.map(q))].join(" ");
  // local: the place names first, then the country; trimmed to fit the 256-character limit
  let pl = [...new Set(places)].concat([wales ? "Wales" : "England", "UK"]);
  let local = build(pl, topic);
  while (local.length > 256 && pl.length > 2) { pl.splice(pl.length - 3, 1); local = build(pl, topic); }
  let t = topic.slice();
  if (local.length > 256) { t = [topic[0]]; local = build(pl, t); }
  const wider = build(["UK", "Britain", wales ? "Wales" : "England"], topic);
  const url = s => "https://scholar.google.com/scholar?hl=en&as_sdt=0%2C5&q=" + encodeURIComponent(s);
  return { local, wider: wider.length <= 256 ? wider : build(["UK", "Britain"], [topic[0]]), url };
};
ODIN.scholarHTML = function (s, esc) {
  const row = (label, text) => `<div class="scholar-row"><div class="scholar-label">${label}</div>
    <textarea readonly rows="2" aria-label="${label} Google Scholar search">${esc(text)}</textarea>
    <div class="scholar-actions"><button type="button" class="linkish" data-copy="${esc(text)}">Copy</button>
    <a class="linkish" href="${esc(s.url(text))}" target="_blank" rel="noopener">Open in Google Scholar</a></div></div>`;
  return `<h3>Find more research (Google Scholar)</h3>
    <p class="guide">Paste this Boolean search into Google Scholar, or open it directly. Results are not checked by ODIN: read the source and judge the evidence before you use it.</p>
    ${row("UK research", s.wider)}`;
};
ODIN.wireCopy = function (root) {
  root.querySelectorAll("[data-copy]").forEach(b => b.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "Copied ✓"; }
    catch (e) { const ta = b.closest(".scholar-row").querySelector("textarea"); ta.select(); b.textContent = "Press Ctrl+C"; }
    setTimeout(() => { b.textContent = "Copy"; }, 2500);
  }));
};

/* Unique report reference: PREFIX-YYYYMMDD-HHMM-XXXX (local date and time plus four random characters). */
ODIN.makeRef = function (prefix) {
  const n = new Date(), z = v => String(v).padStart(2, "0");
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // no 0/O or 1/I
  const rnd = new Uint32Array(4); (window.crypto || window.msCrypto).getRandomValues(rnd);
  const tail = Array.from(rnd, v => abc[v % abc.length]).join("");
  return `${prefix}-${n.getFullYear()}${z(n.getMonth() + 1)}${z(n.getDate())}-${z(n.getHours())}${z(n.getMinutes())}-${tail}`;
};

/* Private record of reports created. Sends what the report covers (never who made it) to the Google Sheet
   named in ODIN.CONFIG.logUrl. Fire and forget: a failure never stops the report. */
ODIN.logReport = function (ref, type, d) {
  ODIN.rememberReport(ref, type, d);
  const url = ODIN.CONFIG && ODIN.CONFIG.logUrl;
  if (!url || !d || !d.sel) return;
  const per = d.per, m = d.months || [];
  const rec = {
    ref, type, created: new Date().toISOString(),
    crime: type === "New Build" ? "" : ODIN.crimeName(d.sel.crime),
    level: { force: "Force", la: "Local authority", ward: "Ward" }[d.level] || d.level,
    area: d.name || "", areaCode: d.sel.ward || d.sel.la || d.sel.force || "",
    localAuthority: d.level === "ward" ? (d.laName || "") : d.level === "la" ? d.name : "",
    force: d.forceName || "",
    from: per ? m[per.idx[0]] : "", to: per ? m[per.idx[per.idx.length - 1]] : "", months: per ? per.n : "",
  };
  try {
    fetch(url, { method: "POST", mode: "no-cors", keepalive: true, headers: { "Content-Type": "text/plain;charset=utf-8" },
                 body: JSON.stringify(rec) }).catch(() => {});
  } catch (e) { /* logging must never break a report */ }
};

/* Reports built on this device, so the evaluation page can find them again (kept only in this browser). */
ODIN.recentReports = function () {
  try { return JSON.parse(localStorage.getItem("odin.reports") || "[]"); } catch (e) { return []; }
};
ODIN.rememberReport = function (ref, type, d) {
  if (!d || !d.sel) return;
  try {
    const list = ODIN.recentReports().filter(r => r.ref !== ref);
    const place = d.level === "ward" ? `${d.name} ward (${d.laName}, ${d.forceName})` : d.level === "la" ? `${d.name} (${d.forceName})` : d.name;
    list.unshift({ ref, type, created: new Date().toISOString(), place, level: d.level,
                   sel: { crime: type === "New Build" ? null : d.sel.crime, force: d.sel.force, la: d.sel.la || null, ward: d.sel.ward || null } });
    localStorage.setItem("odin.reports", JSON.stringify(list.slice(0, 50)));
  } catch (e) { /* private mode or storage full: fine */ }
};
ODIN.evaluateUrl = ref => new URL(`evaluate.html?ref=${encodeURIComponent(ref)}`, location.href).href;
