/* ODIN evaluation form: what was done, did it work (EMMIE), value for money (Green Book) and how useful ODIN was.
   Answers go to the private Google Sheet named in ODIN.CONFIG.logUrl; nothing is published. */
(function () {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const form = $("#ev");
  const REF_RX = /^(OSARA|NBR)-\d{8}-\d{4}-[A-Z0-9]{4}$/;
  const F = (v, dp = 0) => v == null || isNaN(v) ? "–" : Number(v).toLocaleString("en-GB", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* Home Office unit costs of crime, 2015/16 prices (Heeks et al., 2018, Table 1). Where a police.uk category mixes
     offences, the lower cost is used so the estimate stays cautious. */
  const UNIT = {
    "burglary": [5930, "domestic burglary"],
    "robbery": [11320, "robbery"],
    "vehicle-crime": [870, "theft from vehicle (the lower of theft of and from a vehicle)"],
    "violent-crime": [5930, "violence without injury (the lower of violence with and without injury)"],
    "criminal-damage-arson": [1350, "criminal damage other than arson"],
    "theft-from-the-person": [1380, "theft from the person"],
    "shoplifting": [970, "commercial theft"],
  };
  const SMS = {
    "Views and feedback only, no figures": "Level 1 or below",
    "Before and after figures for the area only": "Level 2",
    "Before and after, compared with a similar area or the force trend": "Level 3",
    "Compared with several matched areas": "Level 4",
    "Randomised trial": "Level 5",
  };

  // tick-box and radio options from the pipe lists in the page
  $$(".opts").forEach((box, bi) => {
    const name = box.dataset.name, type = box.dataset.type;
    box.innerHTML = box.textContent.split("|").map(o => o.trim()).map((o, i) =>
      `<label><input type="${type}" name="${name}" value="${esc(o)}" id="o${bi}-${i}">${esc(o)}</label>`).join("");
  });

  let rec = null, months = null, check = null;

  // reference: from the link, or picked from reports made on this device
  const recent = ODIN.recentReports();
  const refIn = $("#ref");
  const param = new URLSearchParams(location.search).get("ref");
  if (param) refIn.value = param.toUpperCase();
  if (recent.length) {
    $("#recent").innerHTML = `<p class="hint">Reports you built on this device:</p>` + recent.slice(0, 8).map(r =>
      `<button type="button" class="linkish" data-ref="${esc(r.ref)}">${esc(r.ref)}: ${esc(r.sel.crime ? ODIN.crimeName(r.sel.crime) + ", " : "New Build, ")}${esc(r.place)}</button>`).join("");
    $$("#recent button").forEach(b => b.addEventListener("click", () => { refIn.value = b.dataset.ref; onRef(); }));
  }
  function onRef() {
    refIn.value = refIn.value.trim().toUpperCase();
    const v = refIn.value;
    rec = recent.find(r => r.ref === v) || null;
    $("#ref-info").innerHTML = !v ? "" : !REF_RX.test(v) ? "That doesn't look like an ODIN reference yet."
      : rec ? `<span class="found">✓ Found on this device:</span> ${esc(rec.sel.crime ? ODIN.crimeName(rec.sel.crime) : "New Build Research Report")}, ${esc(rec.place)}`
      : "Reference noted. This report wasn't built on this device, so please enter the before and after figures yourself.";
    runCheck();
  }
  refIn.addEventListener("change", onRef);
  refIn.addEventListener("input", () => { if (REF_RX.test(refIn.value.trim().toUpperCase())) onRef(); });
  ["#start", "#end"].forEach(s => $(s).addEventListener("change", runCheck));
  ["#beforeCount", "#afterCount", "#costCash", "#staffHours", "#hourRate"].forEach(s => $(s).addEventListener("input", vfm));

  const pct = (a, b) => b ? (a - b) / b * 100 : null;
  const sgn = v => v == null ? "–" : `${v > 0 ? "+" : ""}${F(v, 0)}%`;

  async function runCheck() {
    const box = $("#crimecheck");
    check = null;
    $("#manual").hidden = !!rec;
    if (!rec) { box.innerHTML = `<span class="hint">${refIn.value ? "ODIN can only check police.uk figures for reports built on this device. Enter your own figures below." : "Enter the report reference and dates above to compare recorded crime before and after."}</span>`; vfm(); return; }
    const start = $("#start").value, end = $("#end").value;
    if (!start || !end) { box.innerHTML = `<span class="hint">Add the start and end months above and ODIN will compare recorded crime before and after.</span>`; vfm(); return; }
    if (end < start) { box.innerHTML = `<span class="hint">The end month is before the start month.</span>`; return; }
    const prevSel = $("#check-crime");
    const crime = prevSel && prevSel.dataset.ref === rec.ref ? prevSel.value : (rec.sel.crime || "burglary");
    box.innerHTML = `<span class="hint">Checking police.uk data…</span>`;
    try {
      if (!months) months = (await ODIN.load("data/crime/national.json")).months;
      const d = await ODIN.compute({ ...rec.sel, crime, from: months[0], to: months[months.length - 1] });
      const last = months.length - 1;
      const before = months.filter(m => m < start).slice(-12), after = months.filter(m => m > end);
      const n = Math.min(before.length, after.length, 12);
      const crimeSel = `<label class="noprint">Crime type <select id="check-crime" data-ref="${esc(rec.ref)}">${ODIN.CRIMES.map(([id, nm]) => `<option value="${id}" ${id === crime ? "selected" : ""}>${esc(nm)}</option>`).join("")}</select></label>`;
      if (before.length < 3 && after.length >= 3) { box.innerHTML = `${crimeSel}<p class="hint">ODIN holds police.uk data from ${ODIN.monthLabel(months[0])} to ${ODIN.monthLabel(months[last])}, which doesn't cover enough months before your start date. Enter your own figures below.</p>`; $("#manual").hidden = false; wireSel(); vfm(); return; }
      if (n < 3) { box.innerHTML = `${crimeSel}<p class="hint">Too early for ODIN to check: police.uk data runs to ${ODIN.monthLabel(months[last])} and ODIN needs at least three months after the intervention ends. You can still send the evaluation now, or come back later with the same reference.</p>`; wireSel(); vfm(); return; }
      const bIdx = before.slice(-n).map(m => months.indexOf(m)), aIdx = after.slice(0, n).map(m => months.indexOf(m));
      const sum = (arr, idx) => idx.reduce((s, i) => s + (arr[i] || 0), 0);
      const aB = sum(d.trend.area, bIdx), aA = sum(d.trend.area, aIdx), cB = sum(d.trend.cmp, bIdx), cA = sum(d.trend.cmp, aIdx);
      const expected = cB ? aB * (cA / cB) : aB;
      const avoided = expected - aA;
      check = { crime, n, from: months[bIdx[0]], to: months[aIdx[aIdx.length - 1]], aB, aA, cB, cA, cmp: d.cmpName, area: d.name,
                areaChange: pct(aA, aB), cmpChange: pct(cA, cB), expected, avoided };
      box.innerHTML = `${crimeSel}
        <table><thead><tr><th></th><th>${n} months before</th><th>${n} months after</th><th>Change</th></tr></thead><tbody>
          <tr><td>${esc(d.name)}</td><td>${F(aB)}</td><td>${F(aA)}</td><td><strong>${sgn(check.areaChange)}</strong></td></tr>
          <tr><td>${esc(d.cmpName)} (comparison)</td><td>${F(cB)}</td><td>${F(cA)}</td><td>${sgn(check.cmpChange)}</td></tr></tbody></table>
        <p>If ${esc(d.name)} had followed the ${esc(d.cmpName)} trend it would have had about <strong>${F(expected)}</strong> records after the intervention, against
          <strong>${F(aA)}</strong> actually recorded: <strong>${avoided >= 0 ? `${F(avoided)} fewer` : `${F(-avoided)} more`}</strong> than expected.</p>
        <p class="hint">Recorded crime only, for the whole ${esc({ force: "force area", la: "local authority", ward: "ward" }[rec.level])}. If your intervention covered a smaller place, your own figures will be more accurate:
          use the boxes below to override. Comparing with a wider area's trend is roughly Maryland level 3.</p>`;
      $("#manual").hidden = false;
      $("#beforeCount").placeholder = F(aB); $("#afterCount").placeholder = F(aA);
      wireSel();
    } catch (e) { console.error(e); box.innerHTML = `<span class="hint">ODIN couldn't check the figures (${esc(e.message)}). Enter your own below.</span>`; $("#manual").hidden = false; }
    vfm();
  }
  function wireSel() { const s = $("#check-crime"); if (s) s.addEventListener("change", runCheck); }

  let money = {};
  function vfm() {
    const num = s => { const v = $(s).value; return v === "" ? null : Number(v); };
    const bc = num("#beforeCount"), ac = num("#afterCount");
    let avoided = null, basis = "";
    if (bc != null && ac != null) { avoided = bc - ac; basis = "your before and after figures (no comparison area)"; }
    else if (check) { avoided = check.avoided; basis = `ODIN's police.uk check against the ${check.cmp} trend`; }
    const crime = check ? check.crime : rec && rec.sel.crime;
    const unit = UNIT[crime];
    const cash = num("#costCash") || 0, hrs = num("#staffHours") || 0, rate = num("#hourRate") || 0;
    const cost = cash + hrs * rate;
    const benefit = unit && avoided != null ? Math.max(0, avoided) * unit[0] : null;
    const bcr = benefit != null && cost > 0 ? benefit / cost : null;
    money = { avoided, avoidedBasis: basis, unitCost: unit ? unit[0] : null, unitCostBasis: unit ? unit[1] : "", totalCost: cost || null, benefit, bcr };
    const lines = [];
    lines.push(`Total cost: <strong>£${F(cost)}</strong>${hrs && !rate ? " (add £ per staff hour to include staff time)" : ""}`);
    if (avoided != null) lines.push(avoided > 0 ? `Crimes avoided: <strong>${F(avoided)}</strong>, from ${esc(basis)}.`
      : `Crimes avoided: <strong>none</strong> (${F(-avoided)} more than expected, from ${esc(basis)}).`);
    if (avoided != null && !unit) lines.push(`ODIN has no Home Office unit cost for ${esc(ODIN.crimeName(crime || ""))}, so it can't put a value on the crimes avoided.`);
    if (benefit != null) lines.push(`Estimated benefit to society: <strong>£${F(benefit)}</strong> (${F(Math.max(0, avoided))} × £${F(unit[0])}, the Home Office cost of one ${esc(unit[1])} at 2015/16 prices).`);
    if (bcr != null) lines.push(`Benefit for every £1 spent: <strong>£${F(bcr, 2)}</strong> ${bcr >= 1 ? "(benefits exceed costs)" : "(costs exceed the estimated benefits)"}.`);
    $("#vfm").innerHTML = lines.map(l => `<div>${l}</div>`).join("") +
      `<p class="hint">A rough Green Book style estimate. It counts only recorded crime of this type, at Home Office 2015/16 prices, and leaves out wider benefits.</p>`;
  }

  // send
  form.addEventListener("submit", async ev => {
    ev.preventDefault();
    const err = $("#err"); err.hidden = true;
    refIn.value = refIn.value.trim().toUpperCase();
    const fd = new FormData(form);
    const missing = [];
    if (!REF_RX.test(refIn.value)) missing.push("a valid report reference");
    if (!fd.get("description").trim()) missing.push("what you did");
    if (!fd.get("start") || !fd.get("end")) missing.push("start and end months");
    $$(".opts[data-required]").forEach(b => { if (!fd.get(b.dataset.name)) missing.push(b.closest("fieldset").querySelector("legend").textContent.replace(/\s+/g, " ").trim().split(" ").slice(0, 3).join(" ").replace(/^\d+\.\s*/, "") + ": " + b.previousElementSibling.textContent.replace(/\(.*\)/, "").trim().toLowerCase()); });
    if (missing.length) { err.textContent = "Please add: " + missing.join("; ") + "."; err.hidden = false; err.scrollIntoView({ block: "center" }); return; }
    const url = ODIN.CONFIG && ODIN.CONFIG.logUrl;
    if (!url) { err.textContent = "Evaluations can't be sent yet: the ODIN administrator hasn't connected the private log."; err.hidden = false; return; }
    const one = k => (fd.get(k) || "").toString().trim();
    const all = k => fd.getAll(k).join("; ");
    const rnd = v => v == null ? "" : Math.round(v * 100) / 100;
    const rec2 = {
      kind: "evaluation", ref: refIn.value, submitted: new Date().toISOString(),
      reportType: refIn.value.startsWith("NBR") ? "New Build" : "OSARA",
      crime: check ? ODIN.crimeName(check.crime) : rec && rec.sel.crime ? ODIN.crimeName(rec.sel.crime) : "",
      place: rec ? rec.place : "",
      role: one("role"), responses: all("responses"), description: one("description"), start: one("start"), end: one("end"), partners: all("partners"),
      effect: one("effect"), method: one("method"), smsLevel: SMS[one("method")] || "", otherResults: all("otherResults"),
      checkMonths: check ? check.n : "", checkBefore: check ? check.aB : "", checkAfter: check ? check.aA : "",
      checkAreaChange: check ? rnd(check.areaChange) : "", checkComparison: check ? check.cmp : "", checkComparisonChange: check ? rnd(check.cmpChange) : "",
      ownBefore: one("beforeCount"), ownAfter: one("afterCount"),
      mechanisms: all("mechanisms"), mechanismText: one("mechanismText"), moderators: one("moderators"),
      delivered: one("delivered"), helped: all("helped"), hindered: all("hindered"),
      costCash: one("costCash"), staffHours: one("staffHours"), hourRate: one("hourRate"), totalCost: rnd(money.totalCost),
      crimesAvoided: rnd(money.avoided), unitCost: money.unitCost || "", benefit: rnd(money.benefit), benefitPerPound: rnd(money.bcr),
      recommend: one("recommend"), lesson: one("lesson"),
      odinRating: one("odinRating").replace(/\D.*$/, ""), odinParts: all("odinParts"), timeSaved: one("timeSaved"), odinComments: one("odinComments"),
    };
    const btn = $("#send"); btn.disabled = true; btn.textContent = "Sending…";
    try {
      await fetch(url, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(rec2) });
      btn.hidden = true;
      $("#thanks-ref").textContent = rec2.ref;
      $("#thanks").style.display = "block";
      $("#thanks").scrollIntoView({ behavior: "smooth" });
    } catch (e) {
      btn.disabled = false; btn.textContent = "Send evaluation";
      err.textContent = "Sorry, the evaluation couldn't be sent (" + e.message + "). Please check your connection and try again."; err.hidden = false;
    }
  });

  onRef();
  vfm();
})();
