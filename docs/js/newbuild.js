/* ODIN New Build Research Report: area profile, crime context and CPTED research for a new development.
   It sits outside the OSARA plan and has its own Word export. */
"use strict";
(function () {
  const ODIN = window.ODIN;
  const F = ODIN.fmt, P = ODIN.pct;
  const R = () => ODIN.R;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  ODIN.NEW_BUILD = ["new-build", "New Build Research", "🏗️"];

  ODIN.loadNewBuildKB = async function () {
    const [cat, nb, cp, cor] = await Promise.all([ODIN.load("kb/catalogue.json"), ODIN.load("kb/new-build.json"),
      ODIN.load("kb/cpted-all.json"), ODIN.load("kb/correlates.json")]);
    const byId = {};
    cp.records.forEach(r => { byId[r.id] = r; });
    return { cat, nb, cp, cpById: byId, cor };
  };

  /* Design considerations: each is triggered by the area's crime or its population, and points to CPTED
     principles and design-guide topics. The wording is ODIN's own summary of the guides. */
  const CRIME_RULES = {
    "burglary": { title: "Burglary", principles: ["Target hardening", "Access control", "Territoriality / defensible space"],
      topics: ["Doors, windows and locks", "Boundaries and gardens"],
      text: "Specify doors and windows tested to Approved Document Q and Secured by Design standards, secure the rear and sides of homes, avoid rear access footpaths, and consider Secured by Design accreditation for the development." },
    "vehicle-crime": { title: "Vehicle crime", principles: ["Natural surveillance", "Access control"], topics: ["Parking"],
      text: "Prefer in-curtilage parking or on-street bays overlooked from active rooms. Avoid remote rear parking courts, and light and overlook any shared parking." },
    "bicycle-theft": { title: "Bicycle theft", principles: ["Target hardening", "Natural surveillance"], topics: ["Cycle and bin storage"],
      text: "Provide secure, overlooked cycle storage with tested stands or stores, inside the building line where possible." },
    "anti-social-behaviour": { title: "Anti-social behaviour", principles: ["Maintenance and image", "Activity support", "Natural surveillance"],
      topics: ["Public open space and play"],
      text: "Avoid left-over, unsupervised spaces. Overlook play areas and open space, use robust materials, and agree a long-term management and maintenance plan before occupation." },
    "criminal-damage-arson": { title: "Criminal damage and arson", principles: ["Maintenance and image", "Target hardening"],
      topics: ["Public open space and play", "Cycle and bin storage"],
      text: "Use robust, easily cleaned materials, secure bin stores away from buildings, and plan for quick repair and graffiti removal." },
    "robbery": { title: "Robbery", principles: ["Natural surveillance", "Access control"], topics: ["Lighting", "Layout and permeability"],
      text: "Keep footpaths direct, wide, well lit and overlooked. Avoid hiding places, recessed doorways and isolated alleyways, and limit excessive permeability." },
    "violent-crime": { title: "Violence and sexual offences", principles: ["Natural surveillance", "Activity support"], topics: ["Lighting", "Layout and permeability"],
      text: "Design routes and public spaces that feel safe for women and girls: good lighting, clear sightlines, active frontages and no entrapment spots." },
    "theft-from-the-person": { title: "Theft from the person", principles: ["Natural surveillance", "Activity support"], topics: ["Layout and permeability"],
      text: "Avoid pinch points and crowded, poorly overlooked routes around transport stops and local centres." },
    "drugs": { title: "Drugs", principles: ["Access control", "Territoriality / defensible space"], topics: ["Communal entrances and flats"],
      text: "Control access to communal buildings to prevent drug dealing and cuckooing, and avoid secluded spaces that can be used for dealing." },
    "public-order": { title: "Public order", principles: ["Activity support", "Natural surveillance"], topics: ["Non-residential and mixed use"],
      text: "Think about how late-night and commercial uses sit next to homes, and design public spaces that can be managed and overlooked." },
    "shoplifting": { title: "Shoplifting", principles: ["Natural surveillance", "Target hardening"], topics: ["Non-residential and mixed use"],
      text: "Where the scheme includes retail units, follow the Commercial Design Guide on layout, sightlines and secure servicing." },
    "other-theft": { title: "Other theft", principles: ["Target hardening", "Access control"], topics: ["Boundaries and gardens", "Cycle and bin storage"],
      text: "Secure outbuildings, sheds and stores, and plan site security during construction, when plant and materials are at risk." },
  };
  const PROFILE_RULES = [
    { label: "Flats and maisonettes", principles: ["Access control", "Territoriality / defensible space"], topics: ["Communal entrances and flats"],
      text: "The area has more flats than its comparator. Control access to communal entrances (audio-visual entry, no trades buttons), secure the mail delivery, and in larger blocks limit access to each floor." },
    { label: "Private rented households", principles: ["Territoriality / defensible space", "Second-generation CPTED"], topics: ["Communal entrances and flats", "Boundaries and gardens"],
      text: "More private renting usually means more people moving in and out, which weakens informal guardianship. Make private space clearly defined and secure, and plan management for HMOs and shared housing." },
    { label: "Full-time students (16+)", principles: ["Target hardening", "Access control"], topics: ["Cycle and bin storage", "Communal entrances and flats"],
      text: "Students own portable, high-value items and bicycles. Purpose-built student housing and HMOs need good door security, access control and secure cycle storage." },
    { label: "Households with no car or van", principles: ["Natural surveillance"], topics: ["Layout and permeability", "Lighting", "Cycle and bin storage"],
      text: "More journeys are made on foot and by bike, so prioritise overlooked, well-lit walking and cycling routes and secure cycle storage." },
    { label: "Aged 65 and over", principles: ["Target hardening", "Natural surveillance"], topics: ["Doors, windows and locks"],
      text: "Older residents benefit from good door security (viewers and door limiters), well-lit entrances and, for specialist housing, the Secured by Design guidance on supported schemes." },
    { label: "Aged 0 to 14", principles: ["Natural surveillance", "Activity support"], topics: ["Public open space and play"],
      text: "Families with children need play space close to homes and overlooked from them." },
    { label: "Aged 15 to 24", principles: ["Activity support", "Maintenance and image"], topics: ["Public open space and play"],
      text: "Plan for teenagers and young adults: youth facilities where they are supervised but don't cause nuisance to neighbours." },
    { label: "Households deprived in 3 or 4 dimensions", principles: ["Maintenance and image", "Second-generation CPTED"], topics: ["Public open space and play"],
      text: "Deprivation is higher than in the comparator. Plan for long-term maintenance and community stewardship from the start, as neglect quickly signals that nobody is in control." },
  ];

  /* ---------------- building the report ---------------- */
  ODIN.buildNewBuild = function (d, kb) {
    const refs = [], refIdx = {};
    const cite = (key, ref) => { if (!(key in refIdx)) { refIdx[key] = refs.length + 1; refs.push(ref); } return refIdx[key]; };
    const citeDoc = id => { const doc = kb.cat.docs[id]; return doc ? cite("doc:" + id, { text: doc.reference, link: doc.link, folder: doc.folder }) : null; };
    const citeCp = r => cite("cp:" + r.id, { text: r.ref, link: r.l, folder: "CPTED" });
    const per = d.per, pFrom = ODIN.monthLabel(d.months[per.idx[0]]), pTo = ODIN.monthLabel(d.months[per.idx[per.idx.length - 1]]);
    const placeFull = d.level === "ward" ? `${d.name} ward (${d.laName}, ${d.forceName})` : d.level === "la" ? `${d.name} (${d.forceName})` : d.name;
    const popRef = cite("pop", { text: `Office for National Statistics. Lower layer Super Output Area population estimates, mid-${d.popYear}, via Nomis. Open Government Licence v3.0.`, link: "https://www.nomisweb.co.uk/datasets/pestsyoala" });
    const censusRef = cite("census", { text: "Office for National Statistics (2023). Census 2021 topic summaries, LSOA level, via Nomis. Open Government Licence v3.0.", link: "https://www.nomisweb.co.uk/sources/census_2021" });
    const iodRef = d.prof && d.prof.iod ? cite("iod", { text: "Ministry of Housing, Communities and Local Government (2025). English Indices of Deprivation 2025, File 7. Open Government Licence v3.0.", link: "https://www.gov.uk/government/statistics/english-indices-of-deprivation-2025" }) : null;
    const policeRef = d.noData ? null : cite("police", { text: `data.police.uk (${new Date().getFullYear()}). Street-level crime and anti-social behaviour data, ${pFrom} to ${pTo}. Open Government Licence v3.0.`, link: "https://data.police.uk/data/" });

    const rep = { title: `New Build Research Report: ${placeFull}`, place: placeFull, period: `${pFrom} to ${pTo}`, cmpName: d.cmpName,
                  date: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }), refs, cite, citeCp, citeDoc };

    /* area profile and deprivation */
    const rows = R().profileRows(d);
    rep.profileTable = { head: ["Area characteristic (Census 2021)", d.name, d.cmpName, ""],
      rows: rows.filter(r => r.a != null).map(r => [r.label, P(r.a), P(r.c), r.flag ? (r.flag === "higher" ? "Higher" : "Lower") : ""]) };
    Object.assign(rep, R().iodBlock(d, iodRef));
    rep.refsUsed = { popRef, censusRef, iodRef, policeRef };

    /* crime and ASB context: every category, rate per 1,000 against the comparator */
    rep.crime = [];
    if (!d.noData) {
      rep.crime = d.mix.map(m => {
        const ar = d.pop ? m.area / d.pop * 1000 : null, cr = d.cmpPop ? m.cmp / d.cmpPop * 1000 : null;
        const ratio = ar != null && cr ? ar / cr : null;
        const flag = ratio != null && m.area >= 10 ? (ratio >= 1.2 ? "Higher" : ratio <= 0.8 ? "Lower" : "") : "";
        return { cat: m.cat, name: ODIN.crimeName(m.cat), count: m.area, rate: ar, cmpRate: cr, ratio, flag };
      });
      const all = d.mix.reduce((s, m) => s + m.area, 0), allC = d.mix.reduce((s, m) => s + m.cmp, 0);
      rep.allRate = d.pop ? all / d.pop * 1000 : null;
      rep.allCmpRate = d.cmpPop ? allC / d.cmpPop * 1000 : null;
      rep.allCount = all;
    }

    /* design considerations */
    const usedP = new Set(), usedR = new Set();
    const passagesFor = (topics, principles, n) => {
      const out = [];
      const pools = topics.map(t => (kb.nb.topics[t] || {}).passages || []).concat(principles.map(p => (kb.nb.principles[p] || {}).passages || []));
      // guides written for new homes and places first, then the rest (schools, hospitals, commercial)
      const flat = pools.flat();
      const nonRes = topics.includes("Non-residential and mixed use");
      for (const p of nonRes ? flat : flat.filter(x => x.core).concat(flat.filter(x => !x.core))) {
        if (out.length >= n) return out;
        const k = p.doc + ":" + p.page;
        if (usedP.has(k)) continue;
        usedP.add(k); out.push({ text: p.text, page: p.page, doc: p.doc, ref: citeDoc(p.doc) });
      }
      return out;
    };
    const researchFor = (principles, crime, n) => {
      const pi = principles.map(p => kb.cp.principles.indexOf(p));
      return kb.cp.records.filter(r => r.ab && !usedR.has(r.id) && r.p.some(x => pi.includes(x)) && (!crime || r.c.includes(crime)))
        .sort((a, b) => (b.c.includes(crime) - a.c.includes(crime)) || b.n - a.n).slice(0, n)
        .map(r => { usedR.add(r.id); return { ...r, ref: citeCp(r) }; });
    };
    const cons = [];
    // the five crime types furthest above the comparator, then up to four population characteristics
    rep.crime.filter(c => c.flag === "Higher" && CRIME_RULES[c.cat]).sort((a, b) => b.ratio - a.ratio).slice(0, 5).forEach(c => {
      const rule = CRIME_RULES[c.cat];
      cons.push({ title: `${rule.title} is ${F((c.ratio - 1) * 100, 0)}% higher than in ${d.cmpName}`, why: `${F(c.rate, 2)} per 1,000 residents against ${F(c.cmpRate, 2)}, ${rep.period}. [${policeRef}]`,
        text: rule.text, principles: rule.principles, guides: passagesFor(rule.topics, rule.principles, 2), research: researchFor(rule.principles, c.cat, 2) });
    });
    let nProfile = 0;
    for (const rule of PROFILE_RULES) {
      const row = rows.find(r => r.label === rule.label);
      if (!row || row.flag !== "higher" || nProfile >= 4) continue;
      nProfile++;
      cons.push({ title: `${rule.label}: ${P(row.a)} against ${P(row.c)} in ${d.cmpName}`, why: `Census 2021. [${censusRef}]`, text: rule.text,
        principles: rule.principles, guides: passagesFor(rule.topics, rule.principles, 2), research: researchFor(rule.principles, null, 1) });
    }
    if (rep.iod && rep.ciod && rep.iod.imd > rep.ciod.imd * 1.15 && !cons.some(c => /deprived/.test(c.title)) && nProfile < 4) {
      const rule = PROFILE_RULES.find(r => /deprived/.test(r.label));
      cons.push({ title: `Deprivation: IMD score ${F(rep.iod.imd, 1)} against ${F(rep.ciod.imd, 1)} in ${d.cmpName}`, why: `English Indices of Deprivation 2025. [${iodRef}]`,
        text: rule.text, principles: rule.principles, guides: passagesFor(rule.topics, rule.principles, 2), research: researchFor(rule.principles, null, 1) });
    }
    if (!cons.length) cons.push({ title: `No crime type or population characteristic stands out from ${d.cmpName}`, why: "",
      text: "Apply the standard Secured by Design Residential Guide and Approved Document Q measures, and check street-level crime around the site itself, which can differ from the area as a whole.",
      principles: ["Target hardening", "Natural surveillance"], guides: passagesFor(["Doors, windows and locks"], [], 2), research: [] });
    rep.considerations = cons;

    /* the CPTED principles, with guide passages and research */
    rep.principles = Object.entries(kb.nb.principles).map(([name, v]) => ({
      name, about: v.about, count: v.count,
      guides: v.passages.filter(p => !usedP.has(p.doc + ":" + p.page)).sort((a, b) => b.core - a.core).slice(0, 2).map(p => ({ ...p, ref: citeDoc(p.doc) })),
      research: v.cpted.map(id => kb.cpById[id]).filter(Boolean).slice(0, 3).map(r => ({ ...r, ref: citeCp(r) })),
    }));
    rep.scholar = ODIN.scholar("new-build", d);
    rep.guides = kb.nb.guides.map(id => ({ id, title: (kb.cat.docs[id] || {}).title, ref: citeDoc(id) })).filter(g => g.title);
    return rep;
  };

  /* ---------------- search ---------------- */
  function searchAll(kb, q, opts) {
    const terms = q.toLowerCase().split(/\s+/).filter(t => t.length > 2);
    const pi = opts.principle ? kb.cp.principles.indexOf(opts.principle) : -1;
    const out = [];
    const score = (title, body) => {
      if (!terms.length) return 1;
      let s = 0;
      const tl = (title || "").toLowerCase(), bl = (body || "").toLowerCase();
      for (const t of terms) { const inT = tl.includes(t), inB = bl.includes(t); if (!inT && !inB) return 0; s += (inT ? 3 : 0) + (inB ? 1 : 0); }
      return s;
    };
    if (opts.source !== "guides") {
      for (const r of kb.cp.records) {
        if (pi >= 0 && !r.p.includes(pi)) continue;
        if (opts.crime && !r.c.includes(opts.crime)) continue;
        if (opts.oa && !r.oa) continue;
        const s = score(r.t, `${r.ab || ""} ${r.kw || ""} ${r.j || ""}`);
        if (s) out.push({ kind: "cpted", key: "cp:" + r.id, s: s + (r.ab ? 1 : 0) + Math.min(2, r.n / 100), r });
      }
    }
    if (opts.source !== "cpted" && !opts.oa && !opts.crime) {
      const seen = new Set();
      const pools = opts.principle ? [kb.nb.principles[opts.principle]] : Object.values(kb.nb.principles).concat(Object.values(kb.nb.topics));
      for (const pool of pools) for (const p of (pool || {}).passages || []) {
        const k = p.doc + ":" + p.page;
        if (seen.has(k)) continue;
        seen.add(k);
        const doc = kb.cat.docs[p.doc];
        const s = score(doc ? doc.title : "", p.text);
        if (s) out.push({ kind: "guide", key: "gp:" + k, s: s + 1, p, doc });
      }
    }
    return out.sort((a, b) => b.s - a.s).slice(0, 30);
  }

  /* ---------------- rendering ---------------- */
  ODIN.renderNewBuild = function (out, d, kb) {
    const rep = ODIN.buildNewBuild(d, kb);
    rep.ref = ODIN.makeRef("NBR");
    ODIN.logReport(rep.ref, "New Build", d);
    const picked = new Map();     // research the user adds from the search
    ODIN.lastNewBuild = { rep, picked };
    const { sup, supText, table, decileBar } = R();
    const r = rep.refsUsed;
    const guideLi = g => `<li><div class="q">“${esc(g.text)}”</div><div class="src">${esc((kb.cat.docs[g.doc] || {}).title)}, p. ${g.page} ${sup(g.ref)}</div></li>`;
    const resLi = x => `<li><div class="q">${esc(x.t || "")}${x.y ? ` (${x.y})` : ""}${x.ab ? `<br><small>${esc(x.ab)}</small>` : ""}</div><div class="src">${esc(x.j || "")} ${sup(x.ref)}${x.oa ? ` · <a href="${esc(x.oa)}" target="_blank" rel="noopener">open access</a>` : ""}</div></li>`;
    const crimeTable = rep.crime.length ? `<table class="data"><thead><tr><th>Crime type</th><th>Records</th><th>${esc(d.name)} per 1,000</th><th>${esc(d.cmpName)} per 1,000</th><th></th></tr></thead><tbody>` +
      rep.crime.map(c => `<tr class="${c.flag === "Higher" ? "hl" : ""}"><td>${esc(c.name)}</td><td>${F(c.count)}</td><td>${F(c.rate, 2)}</td><td>${F(c.cmpRate, 2)}</td><td>${c.flag ? `<span class="flag ${c.flag === "Lower" ? "low" : ""}">${c.flag}</span>` : ""}</td></tr>`).join("") + `</tbody></table>`
      : `<p class="note">${esc(d.noData || "No crime data for this area.")} The report uses the population and deprivation data only.</p>`;
    const tiles = [
      [F(d.pop), `residents, mid-${d.popYear}`],
      rep.allRate != null ? [F(rep.allRate, 1), `crimes and ASB per 1,000, ${rep.period} (${d.cmpName}: ${F(rep.allCmpRate, 1)})`] : null,
      rep.iod ? [F(rep.iod.imd, 1), `IMD score (${d.cmpName}: ${rep.ciod ? F(rep.ciod.imd, 1) : "–"})`] : null,
      [rep.considerations.length, "design considerations for this area"],
    ].filter(Boolean);
    const CRIMEOPTS = ODIN.CRIMES.map(([id, name]) => `<option value="${id}">${esc(name)}</option>`).join("");
    out.innerHTML = `
      <div class="report-head">
        <div><p class="eyebrow">New Build Research Report</p><h2>${esc(rep.place)}</h2>
          <p class="ref-no">Reference <strong>${esc(rep.ref)}</strong></p>
          <p class="sub">${esc({ force: "Force area", la: "Local authority", ward: "Ward" }[d.level])} compared with ${esc(d.cmpName)} · crime data ${esc(rep.period)} · built ${esc(rep.date)}</p></div>
        <div class="report-actions"><button class="primary" id="export-nb">Export to Word</button>
          <button class="secondary" onclick="window.print()">Print</button></div>
      </div>
      <p class="note">This report supports planning and design for a new development. It is separate from the OSARA plan. It describes who lives in the area, the crime around it and what Crime Prevention Through Environmental Design (CPTED) research and guidance recommend. Check crime on the streets around the site itself and talk to your force's Designing Out Crime Officer before relying on it.</p>
      <div class="stats">${tiles.map(t => `<div class="stat"><div class="v">${esc(t[0])}</div><div class="l">${esc(t[1])}</div></div>`).join("")}</div>

      <h3>1. Who lives here</h3>
      <p>Population ${F(d.pop)} (mid-${esc(d.popYear)} estimate) ${sup(r.popRef)}. Census 2021 characteristics compared with ${esc(d.cmpName)}; rows marked <span class="flag">Higher</span> or <span class="flag low">Lower</span> differ by 20% or more. ${sup(r.censusRef)}</p>
      ${table(rep.profileTable)}
      <h4>Deprivation</h4>
      ${rep.iodText.map(p => `<p>${supText(p)}</p>`).join("")}
      ${rep.iod ? decileBar(rep.iod.imd_deciles) + table(rep.iodTable) : ""}

      <h3>2. Crime and anti-social behaviour around the area</h3>
      ${rep.crime.length ? `<p>All police.uk categories, ${esc(rep.period)}, per 1,000 residents ${sup(r.policeRef)}. Rows marked <span class="flag">Higher</span> are at least 20% above ${esc(d.cmpName)} (with 10 or more records).</p>` : ""}
      ${crimeTable}

      <h3>3. Design considerations for this area</h3>
      <p class="guide">What the crime and population picture means for the design of a new development, with the guidance and research behind each point.</p>
      ${rep.considerations.map(c => `<div class="box nb-con"><strong>${esc(c.title)}</strong>${c.why ? `<div class="src">${supText(c.why)}</div>` : ""}
        <p>${esc(c.text)}</p><p class="hint">CPTED principles: ${c.principles.map(esc).join(", ")}</p>
        ${c.guides.length ? `<p><em>From the design guides</em></p><ul class="evidence">${c.guides.map(guideLi).join("")}</ul>` : ""}
        ${c.research.length ? `<p><em>Research</em></p><ul class="evidence">${c.research.map(resLi).join("")}</ul>` : ""}</div>`).join("")}

      <h3>4. CPTED principles and the evidence</h3>
      <div class="p4">${rep.principles.map(p => `<div class="box"><strong>${esc(p.name)}</strong><p>${esc(p.about)}</p>
        <p class="hint">${F(p.count)} publications in ODIN's CPTED catalogue.</p>
        ${p.guides.length ? `<ul class="evidence">${p.guides.map(guideLi).join("")}</ul>` : ""}
        <ul class="evidence">${p.research.map(resLi).join("")}</ul></div>`).join("")}</div>

      <h3>5. Explore the research</h3>
      <p class="guide">Search ${F(kb.cp.records.length)} CPTED publications and the design guides. Add anything useful to this report: it goes into section 6, the references and the Word export.</p>
      <form id="nb-search" class="nb-search" role="search">
        <input id="nb-q" type="search" placeholder="e.g. lighting, cul-de-sac, student housing, alley gating" aria-label="Search terms">
        <select id="nb-p" aria-label="CPTED principle"><option value="">Any principle</option>${kb.cp.principles.map(p => `<option>${esc(p)}</option>`).join("")}</select>
        <select id="nb-c" aria-label="Crime type"><option value="">Any crime type</option>${CRIMEOPTS}</select>
        <select id="nb-s" aria-label="Source"><option value="">Research and guides</option><option value="cpted">Research only</option><option value="guides">Design guides only</option></select>
        <label><input id="nb-oa" type="checkbox"> Open access only</label>
        <button class="secondary" type="submit">Search</button>
      </form>
      <div id="nb-results" aria-live="polite"></div>
      <h3>6. Research you added</h3>
      <div id="nb-picked"><p class="hint">Nothing added yet. Use the search above.</p></div>

      ${ODIN.scholarHTML(rep.scholar, esc)}

      <h3>Design guides in the Knowledge Base</h3>
      <ul>${rep.guides.map(g => `<li>${esc(g.title)} ${sup(g.ref)}</li>`).join("")}</ul>

      <h3 id="refs">References</h3>
      <ol class="refs" id="nb-refs"></ol>`;

    const refsEl = out.querySelector("#nb-refs");
    const allRefs = () => rep.refs.concat([...picked.values()].map(x => x.refItem));
    const drawRefs = () => {
      refsEl.innerHTML = allRefs().map((x, i) => `<li id="ref-${i + 1}">${esc(x.text)}${x.link ? ` <a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.link.length > 70 ? x.link.slice(0, 70) + "…" : x.link)}</a>` : ""}${x.folder ? ` <em>(ODIN Knowledge Base: ${esc(x.folder)})</em>` : ""}</li>`).join("");
    };
    const drawPicked = () => {
      const box = out.querySelector("#nb-picked");
      if (!picked.size) { box.innerHTML = `<p class="hint">Nothing added yet. Use the search above.</p>`; return; }
      let n = rep.refs.length;
      box.innerHTML = `<ul class="evidence">${[...picked.values()].map(x => { n++; return `<li><div class="q">${esc(x.label)}${x.detail ? `<br><small>${esc(x.detail)}</small>` : ""}</div><div class="src">${esc(x.src)} ${sup(n)} <button class="linkish" data-remove="${esc(x.key)}">Remove</button></div></li>`; }).join("")}</ul>`;
      box.querySelectorAll("[data-remove]").forEach(b => b.addEventListener("click", () => { picked.delete(b.dataset.remove); drawPicked(); drawRefs(); refreshButtons(); }));
    };
    let lastResults = [];
    const refreshButtons = () => out.querySelectorAll("[data-add]").forEach(b => {
      const on = picked.has(b.dataset.add);
      b.textContent = on ? "Added ✓" : "Add to report"; b.setAttribute("aria-pressed", String(on));
    });
    const drawResults = res => {
      lastResults = res;
      const box = out.querySelector("#nb-results");
      if (!res.length) { box.innerHTML = `<p class="hint">No matches. Try fewer or broader words.</p>`; return; }
      box.innerHTML = `<p class="hint">${res.length === 30 ? "Top 30 matches" : `${res.length} matches`}.</p><ul class="evidence">` + res.map(x => x.kind === "cpted"
        ? `<li><div class="q"><strong>${esc(x.r.t)}</strong>${x.r.y ? ` (${x.r.y})` : ""}${x.r.ab ? `<br><small>${esc(x.r.ab)}</small>` : ""}</div><div class="src">CPTED research · ${esc(x.r.j || "")}${x.r.p.length ? " · " + x.r.p.map(i => esc(kb.cp.principles[i])).join(", ") : ""}${x.r.l ? ` · <a href="${esc(x.r.l)}" target="_blank" rel="noopener">source</a>` : ""} <button class="linkish" data-add="${esc(x.key)}">Add to report</button></div></li>`
        : `<li><div class="q">“${esc(x.p.text)}”</div><div class="src">Design guide · ${esc(x.doc ? x.doc.title : "")}, p. ${x.p.page} <button class="linkish" data-add="${esc(x.key)}">Add to report</button></div></li>`).join("") + "</ul>";
      box.querySelectorAll("[data-add]").forEach(b => b.addEventListener("click", () => {
        const key = b.dataset.add;
        if (picked.has(key)) picked.delete(key);
        else {
          const x = lastResults.find(y => y.key === key);
          if (!x) return;
          if (x.kind === "cpted") picked.set(key, { key, label: `${x.r.t}${x.r.y ? ` (${x.r.y})` : ""}`, detail: x.r.ab, src: "CPTED research", refItem: { text: x.r.ref, link: x.r.l, folder: "CPTED" } });
          else { const doc = x.doc || {}; picked.set(key, { key, label: `“${x.p.text}”`, detail: "", src: `${doc.title}, p. ${x.p.page}`, refItem: { text: `${doc.reference || doc.title}, p. ${x.p.page}.`, link: doc.link, folder: doc.folder } }); }
        }
        drawPicked(); drawRefs(); refreshButtons();
      }));
      refreshButtons();
    };
    out.querySelector("#nb-search").addEventListener("submit", e => {
      e.preventDefault();
      drawResults(searchAll(kb, out.querySelector("#nb-q").value, { principle: out.querySelector("#nb-p").value,
        crime: out.querySelector("#nb-c").value, oa: out.querySelector("#nb-oa").checked, source: out.querySelector("#nb-s").value }));
    });
    drawRefs();
    R().tooltips(out);
    ODIN.wireCopy(out);
    out.querySelector("#export-nb").addEventListener("click", async ev => {
      const btn = ev.currentTarget;
      btn.disabled = true; btn.textContent = "Building the Word document…";
      try { await exportNewBuildDocx(rep, d, kb, [...picked.values()]); btn.textContent = "Export to Word"; }
      catch (e) { console.error(e); btn.textContent = "Word export failed: " + e.message; }
      btn.disabled = false;
    });
  };

  /* ---------------- Word export (a new document, built in the browser) ---------------- */
  const X = s => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const run = (t, o = {}) => `<w:r><w:rPr>${o.b ? "<w:b/>" : ""}${o.i ? "<w:i/>" : ""}${o.color ? `<w:color w:val="${o.color}"/>` : ""}${o.sz ? `<w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>` : ""}</w:rPr><w:t xml:space="preserve">${X(t)}</w:t></w:r>`;
  // **bold** inside text becomes a bold run
  const runs = (t, o = {}) => String(t).split(/\*\*/).map((part, i) => part ? run(part, { ...o, b: o.b || i % 2 === 1 }) : "").join("");
  const para = (t, o = {}) => `<w:p><w:pPr>${o.style ? `<w:pStyle w:val="${o.style}"/>` : ""}${o.bullet ? `<w:ind w:left="360" w:hanging="240"/>` : ""}<w:spacing w:after="${o.after ?? 100}"/></w:pPr>${o.bullet ? run("• ", o) : ""}${runs(t, o)}</w:p>`;
  const tableX = (head, rows, widths) => {
    const total = 9600, ws = widths || head.map(() => Math.floor(total / head.length));
    const cell = (t, w, h) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${h ? `<w:shd w:val="clear" w:color="auto" w:fill="EFE4CC"/>` : ""}</w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr>${run(t, { b: h, sz: 18 })}</w:p></w:tc>`;
    const b = ["top", "left", "bottom", "right", "insideH", "insideV"].map(k => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="BFB08F"/>`).join("");
    return `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:tblBorders>${b}</w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
      `<w:tblGrid>${ws.map(w => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>` +
      `<w:tr><w:trPr><w:tblHeader/></w:trPr>${head.map((h, i) => cell(h, ws[i], true)).join("")}</w:tr>` +
      rows.map(r => `<w:tr>${r.map((v, i) => cell(v, ws[i], false)).join("")}</w:tr>`).join("") + `</w:tbl>` + para("", { after: 120 });
  };
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="120"/></w:pPr><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:color w:val="2A2118"/><w:sz w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="300" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:b/><w:color w:val="8C2F1B"/><w:sz w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="2F5D73"/><w:sz w:val="24"/></w:rPr></w:style>
</w:styles>`;

  async function exportNewBuildDocx(rep, d, kb, picked) {
    const body = [];
    const h1 = t => body.push(para(t, { style: "Heading1" })), h2 = t => body.push(para(t, { style: "Heading2" }));
    const p = (t, o) => body.push(para(t, o)), li = (t, o = {}) => body.push(para(t, { bullet: true, ...o }));
    const cite = n => n ? ` [${n}]` : "";
    body.push(para("NEW BUILD RESEARCH REPORT", { b: true, color: "8C2F1B", sz: 18 }));
    body.push(para(rep.place, { style: "Title" }));
    p(`${{ force: "Force area", la: "Local authority", ward: "Ward" }[d.level]} compared with ${d.cmpName}. Crime data ${rep.period}. Built by ODIN on ${rep.date}.`, { i: true });
    p(`ODIN report reference: ${rep.ref}`, { b: true });
    p("This report supports planning and design for a new development and is separate from the OSARA plan. It describes who lives in the area, the crime around it and what Crime Prevention Through Environmental Design (CPTED) research and guidance recommend. Check crime on the streets around the site itself and talk to your force's Designing Out Crime Officer before relying on it. Numbers in square brackets refer to the references at the end.", { sz: 18 });

    h1("1. Who lives here");
    p(`Population ${F(d.pop)} (mid-${d.popYear} estimate)${cite(rep.refsUsed.popRef)}. Census 2021 characteristics compared with ${d.cmpName}${cite(rep.refsUsed.censusRef)}. "Higher" and "Lower" mark differences of 20% or more.`);
    body.push(tableX(rep.profileTable.head.map((h, i) => i === 3 ? "Difference" : h), rep.profileTable.rows, [4200, 1800, 1800, 1800]));
    h2("Deprivation");
    rep.iodText.forEach(t => p(t));
    if (rep.iodTable) body.push(tableX(rep.iodTable.head, rep.iodTable.rows, [3600, 1700, 1700, 2600]));

    h1("2. Crime and anti-social behaviour around the area");
    if (rep.crime.length) {
      p(`All police.uk categories, ${rep.period}, per 1,000 residents${cite(rep.refsUsed.policeRef)}. "Higher" marks rates at least 20% above ${d.cmpName} (with 10 or more records).`);
      body.push(tableX(["Crime type", "Records", `${d.name} per 1,000`, `${d.cmpName} per 1,000`, "Difference"],
        rep.crime.map(c => [c.name, F(c.count), F(c.rate, 2), F(c.cmpRate, 2), c.flag]), [3000, 1300, 1900, 1900, 1500]));
    } else p(`${d.noData || "No crime data for this area."} The report uses the population and deprivation data only.`);

    h1("3. Design considerations for this area");
    rep.considerations.forEach(c => {
      h2(c.title);
      if (c.why) p(c.why, { i: true, sz: 18 });
      p(c.text);
      p(`CPTED principles: ${c.principles.join(", ")}`, { sz: 18, color: "5D5040" });
      c.guides.forEach(g => li(`“${g.text}” (${(kb.cat.docs[g.doc] || {}).title}, p. ${g.page})${cite(g.ref)}`, { i: true, sz: 18 }));
      c.research.forEach(x => li(`**${x.t}** (${x.y || "n.d."}). ${x.ab || ""}${cite(x.ref)}`, { sz: 18 }));
    });

    h1("4. CPTED principles and the evidence");
    rep.principles.forEach(pr => {
      h2(pr.name);
      p(pr.about);
      pr.guides.forEach(g => li(`“${g.text}” (${(kb.cat.docs[g.doc] || {}).title}, p. ${g.page})${cite(g.ref)}`, { i: true, sz: 18 }));
      pr.research.forEach(x => li(`**${x.t}** (${x.y || "n.d."}). ${x.ab || ""}${cite(x.ref)}`, { sz: 18 }));
    });

    let n = rep.refs.length;
    if (picked.length) {
      h1("5. Further research added by the user");
      picked.forEach(x => { n++; li(`${x.label}${x.detail ? ". " + x.detail : ""} (${x.src}) [${n}]`, { sz: 18 }); });
    }
    h1("Find more research (Google Scholar)");
    p("Paste this Boolean search into Google Scholar (https://scholar.google.com). Results are not checked by ODIN: read the source and judge the evidence before you use it.", { i: true, sz: 18 });
    p(rep.scholar.wider, { sz: 18 });
    h1("Design guides in the Knowledge Base");
    rep.guides.forEach(g => li(`${g.title}${cite(g.ref)}`, { sz: 18 }));
    h1("References");
    rep.refs.concat(picked.map(x => x.refItem)).forEach((x, i) =>
      p(`[${i + 1}] ${x.text}${x.link ? " " + x.link : ""}${x.folder ? ` (ODIN Knowledge Base: ${x.folder})` : ""}`, { sz: 16, after: 60 }));

    const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    const zip = new JSZip();
    zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`);
    zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
    zip.file("word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
    zip.file("word/styles.xml", STYLES);
    zip.file("word/document.xml", doc);
    const blob = await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `New Build Research Report - ${d.name} - ${rep.ref}.docx`.replace(/[\\/:*?"<>|]/g, "-");
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
})();
