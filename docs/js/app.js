/* ODIN user interface: selections, maps and the run button. */
"use strict";
(function () {
  const $ = s => document.querySelector(s);
  const state = { crime: null, months: 12, from: null, to: null, force: "", la: "", ward: "" };
  let areas, nat, ctxN, allMonths;
  let map, layer, tiles;
  const RAMP = ["#e8f1fc", "#c3dbf7", "#94bff0", "#5f9ee6", "#2f7bd6", "#1a5aa8", "#0f3c75"];

  function setRoute() {
    const done = [!!state.crime, !!state.from, !!state.force, true, false];
    document.querySelectorAll(".route li").forEach((li, i) => {
      li.classList.toggle("done", done[i]);
      li.classList.toggle("current", !done[i] && done.slice(0, i).every(Boolean));
    });
    const nb = state.crime === "new-build";
    const ok = state.crime && state.force && (nb || !ODIN.NO_DATA_FORCES[state.force]);
    $("#run").disabled = !ok;
    $("#run").textContent = nb ? "Build the New Build Research Report" : "Build the OSARA plan";
    $("#run-note").textContent = !state.crime ? "Choose a crime type." : !state.force ? "Choose a police force area."
      : (!nb && ODIN.NO_DATA_FORCES[state.force]) || `Ready: ${nb ? "New Build Research Report" : levelName() + " report"} for ${placeName()}.`;
  }
  const levelName = () => state.ward ? "Ward" : state.la ? "Local authority" : "Force";
  const placeName = () => state.ward ? areas.wards[state.ward].name : state.la ? areas.las[state.la].name
    : state.force ? areas.forces[state.force].name : "";

  /* ---------- step 1: crime tiles ---------- */
  function buildTiles() {
    const box = $("#crime-tiles");
    const all = () => document.querySelectorAll("#crime-tiles .tile");
    for (const [id, name, ico, special] of ODIN.CRIMES.concat([[...ODIN.NEW_BUILD, true]])) {
      const b = document.createElement("button");
      b.className = "tile"; b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", "false");
      b.dataset.crime = id;
      b.innerHTML = special ? `<span class="ico" aria-hidden="true">${ico}</span><span><strong>Research a new development</strong><small>New Build Research Report: area profile and CPTED research, outside the OSARA plan</small></span>`
        : `<span class="ico" aria-hidden="true">${ico}</span><span>${name}</span>`;
      if (special) b.classList.add("special");
      b.addEventListener("click", () => {
        state.crime = id;
        all().forEach(t => t.setAttribute("aria-checked", String(t === b)));
        setRoute(); paintMap();
      });
      box.appendChild(b);
    }
  }

  /* ---------- step 2: period ---------- */
  function setPeriod(n) {
    const last = allMonths.length - 1;
    if (n === "custom") {
      $("#custom-range").hidden = false;
      state.from = $("#from-month").value; state.to = $("#to-month").value;
      if (state.from > state.to) [state.from, state.to] = [state.to, state.from];
    } else {
      $("#custom-range").hidden = true;
      state.months = Number(n);
      state.to = allMonths[last];
      state.from = allMonths[last - state.months + 1];
    }
    const per = ODIN.periods(allMonths, state);
    $("#period-note").textContent = `${ODIN.monthLabel(state.from)} to ${ODIN.monthLabel(state.to)} (${per.n} months). ` +
      `police.uk data runs to ${ODIN.monthLabel(allMonths[last])}; it is published about two months after the month ends.`;
    setRoute(); paintMap();
  }
  function buildPeriod() {
    for (const sel of [$("#from-month"), $("#to-month")]) {
      sel.innerHTML = allMonths.map(m => `<option value="${m}">${ODIN.monthLabel(m)}</option>`).join("");
      sel.addEventListener("change", () => setPeriod("custom"));
    }
    $("#from-month").value = allMonths[allMonths.length - 12];
    $("#to-month").value = allMonths[allMonths.length - 1];
    document.querySelectorAll("#period-tabs button").forEach(b => b.addEventListener("click", () => {
      document.querySelectorAll("#period-tabs button").forEach(x => x.setAttribute("aria-selected", String(x === b)));
      setPeriod(b.dataset.months);
    }));
    setPeriod(12);
  }

  /* ---------- step 3: place ---------- */
  function fillSelect(sel, items, blank) {
    sel.innerHTML = `<option value="">${blank}</option>` + items.map(([v, t]) => `<option value="${v}">${t}</option>`).join("");
  }
  function buildPlace() {
    fillSelect($("#force-select"), Object.entries(areas.forces).map(([id, f]) => [id, f.name]), "Choose a force…");
    $("#force-select").addEventListener("change", e => chooseForce(e.target.value));
    $("#la-select").addEventListener("change", e => chooseLA(e.target.value));
    $("#ward-select").addEventListener("change", e => chooseWard(e.target.value));
  }
  function chooseForce(f) {
    state.force = f; state.la = ""; state.ward = "";
    $("#force-select").value = f;
    const la = $("#la-select"), wd = $("#ward-select");
    if (f) {
      fillSelect(la, areas.forces[f].las.map(c => [c, areas.las[c].name]), "Whole force area");
      la.disabled = false;
    } else { fillSelect(la, [], "Whole force area"); la.disabled = true; }
    fillSelect(wd, [], "Whole local authority"); wd.disabled = true;
    summary(); setRoute(); drawMap();
  }
  function chooseLA(c) {
    state.la = c; state.ward = "";
    $("#la-select").value = c;
    const wd = $("#ward-select");
    if (c) {
      fillSelect(wd, areas.las[c].wards.map(w => [w, areas.wards[w].name]), "Whole local authority");
      wd.disabled = false;
    } else { fillSelect(wd, [], "Whole local authority"); wd.disabled = true; }
    summary(); setRoute(); drawMap();
  }
  function chooseWard(w) {
    state.ward = w; $("#ward-select").value = w;
    summary(); setRoute(); drawMap();
  }
  function summary() {
    if (!state.force) { $("#place-summary").innerHTML = ""; return; }
    const cmp = state.la ? `compared with ${areas.forces[state.force].name}` : "compared with England and Wales";
    $("#place-summary").innerHTML = `<span class="level">${levelName()} report</span> ${placeName()}, ${cmp}.` +
      (ODIN.NO_DATA_FORCES[state.force] ? `<p class="note">${ODIN.NO_DATA_FORCES[state.force]}</p>` : "");
  }

  /* ---------- map ---------- */
  function initMap() {
    map = L.map("map", { zoomSnap: 0.25, scrollWheelZoom: false }).setView([52.8, -1.8], 6);
    tiles = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 17, attribution: "© OpenStreetMap contributors · Boundaries © ONS",
    }).addTo(map);
    map.on("focus", () => map.scrollWheelZoom.enable());
    map.on("blur", () => map.scrollWheelZoom.disable());
  }
  let rateLookup = {};
  async function computeRates(level, codes) {
    rateLookup = {};
    if (!state.crime || !state.from) return;
    const per = ODIN.periods(allMonths, state);
    const ci = nat.cats.indexOf(state.crime);
    const sum = (g) => per.idx.reduce((s, m) => s + (ci < 0 ? g[m].reduce((a, b) => a + b, 0) : g[m][ci]), 0);
    if (level === "force") {
      for (const f of codes) {
        if (!nat.forces[f] || ODIN.NO_DATA_FORCES[f] || !ctxN.forces[f]) continue;
        rateLookup[f] = sum(nat.forces[f]) / ctxN.forces[f].pop * 1000;
      }
      return;
    }
    const [cf, xf] = await Promise.all([ODIN.load(`data/crime/${state.force}.json`).catch(() => null),
      ODIN.load(`data/context/${state.force}.json`)]);
    if (!cf) return;
    for (const code of codes) {
      const wards = level === "la" ? areas.las[code].wards : [code];
      const n = wards.reduce((s, w) => s + (cf.wards[w] ? sum(cf.wards[w]) : 0), 0);
      const p = level === "la" ? (xf.las[code] || {}).pop : (xf.wards[code] || {}).pop;
      if (p) rateLookup[code] = n / p * 1000;
    }
  }
  function colourFor(v, breaks) {
    if (v == null) return "#d9d2c3";
    let i = 0; while (i < breaks.length && v > breaks[i]) i++;
    return RAMP[Math.min(i, RAMP.length - 1)];
  }
  function quantiles(vals) {
    const s = vals.filter(v => v != null).sort((a, b) => a - b);
    if (!s.length) return [];
    return [1, 2, 3, 4, 5, 6].map(k => s[Math.min(s.length - 1, Math.floor(s.length * k / 7))]);
  }
  let drawToken = 0;
  async function drawMap() {
    const token = ++drawToken;
    let gj, level, codes, selected;
    if (!state.force) {
      gj = await ODIN.load("data/geo/forces.geojson"); level = "force";
      codes = gj.features.map(f => f.properties.id); selected = null;
    } else {
      gj = await ODIN.load(`data/geo/${state.force}.geojson`);
      level = state.la ? "ward" : "la";
      const feats = gj.features.filter(f => f.properties.level === level &&
        (level === "la" || f.properties.la === state.la));
      gj = { type: "FeatureCollection", features: feats };
      codes = feats.map(f => f.properties.id);
      selected = state.ward || null;
    }
    await computeRates(level, codes);
    if (token !== drawToken) return;
    const breaks = quantiles(Object.values(rateLookup));
    if (layer) layer.remove();
    layer = L.geoJSON(gj, {
      style: f => ({
        color: f.properties.id === selected ? "#8c2f1b" : "#5d5040", weight: f.properties.id === selected ? 3 : 0.8,
        fillColor: colourFor(rateLookup[f.properties.id], breaks), fillOpacity: state.crime ? 0.72 : 0.25,
      }),
      onEachFeature: (f, l) => {
        const r = rateLookup[f.properties.id];
        l.bindTooltip(`<strong>${f.properties.name}</strong>` + (r != null && state.crime
          ? `<br>${mapCrimeName()}: ${ODIN.fmt(r, 2)} per 1,000 people` : ""), { sticky: true });
        l.on("click", () => {
          if (level === "force") chooseForce(f.properties.id);
          else if (level === "la") chooseLA(f.properties.id);
          else chooseWard(f.properties.id);
        });
      },
    }).addTo(map);
    const target = selected ? layer.getLayers().find(l => l.feature.properties.id === selected) : null;
    map.fitBounds((target || layer).getBounds(), { padding: [12, 12], maxZoom: level === "force" ? 7 : 13 });
    const per = state.from ? ODIN.periods(allMonths, state) : null;
    $("#map-legend").innerHTML = state.crime && breaks.length ? `<div>${mapCrimeName()} per 1,000 people, ` +
      `${per.n} months, by ${level === "force" ? "force area" : level === "la" ? "local authority" : "ward"}</div>` +
      `<div class="ramp">${RAMP.map(c => `<span style="background:${c}"></span>`).join("")}</div>` +
      `<div class="ends"><span>lower</span><span>higher</span></div>` : "Choose a crime type to shade the map by crime rate.";
  }
  const paintMap = () => { if (areas) drawMap(); };
  const mapCrimeName = () => state.crime === "new-build" ? "All crime and ASB" : ODIN.crimeName(state.crime);

  /* ---------- step 4 + run ---------- */
  async function buildKB() {
    try {
      const cat = await ODIN.load("kb/catalogue.json");
      const byFolder = {};
      Object.values(cat.docs).forEach(d => { byFolder[d.folder] = (byFolder[d.folder] || 0) + 1; });
      $("#kb-counts").textContent = `${cat.counts.documents} documents in 6 folders, ${cat.counts.nij} NIJ-rated programmes and ` +
        `practices, ${cat.counts.yef || 0} YEF Toolkit strands, and ${cat.counts.cpted.toLocaleString("en-GB")} CPTED publications. Every item is referenced.`;
      $("#kb-folder-list").innerHTML = Object.entries(cat.folders).map(([f, label]) =>
        `<li><strong>${f}</strong>: ${label} (${byFolder[f] || 0})</li>`).join("") +
        `<li><strong>NIJ CrimeSolutions</strong>: programmes and practices rated by the US National Institute of Justice (${cat.counts.nij})</li>` +
        `<li><strong>YEF Toolkit</strong>: Youth Endowment Fund ratings of approaches to preventing children's involvement in violence (${cat.counts.yef || 0})</li>` +
        `<li><strong>CPTED</strong>: Crime Prevention Through Environmental Design research, 1975 to 2026 (${cat.counts.cpted})</li>`;
    } catch (e) { /* the page still works without the counts */ }
  }
  async function run() {
    const out = $("#report");
    out.hidden = false;
    out.innerHTML = `<p class="loading">ODIN is reading the map…</p>`;
    out.scrollIntoView({ behavior: "smooth", block: "start" });
    try {
      const sel = { crime: state.crime, from: state.from, to: state.to, force: state.force, la: state.la || null,
                    ward: state.ward || null };
      if (state.crime === "new-build") {
        const [data, kb] = await Promise.all([ODIN.compute({ ...sel, crime: "burglary" }), ODIN.loadNewBuildKB()]);
        ODIN.renderNewBuild(out, data, kb);
      } else {
        const data = await ODIN.compute(sel);
        const kb = await ODIN.loadKB(state.crime);
        ODIN.renderReport(out, data, kb);
      }
      document.querySelectorAll(".route li").forEach(li => li.classList.add("done"));
    } catch (e) {
      console.error(e);
      out.innerHTML = `<p class="note">Sorry, the report could not be built: ${e.message}</p>`;
    }
  }

  async function init() {
    [areas, nat, ctxN] = await Promise.all([ODIN.load("data/geo/areas.json"), ODIN.load("data/crime/national.json"),
      ODIN.load("data/context/national.json")]);
    allMonths = nat.months;
    buildTiles(); buildPeriod(); buildPlace(); initMap(); drawMap(); buildKB(); setRoute();
    $("#run").addEventListener("click", run);
  }
  init().catch(e => { console.error(e); $("#run-note").textContent = "ODIN could not load its data: " + e.message; });
})();
