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


  let lastRec = null;
  function validate() {
    const fd = new FormData(form), missing = [];
    refIn.value = refIn.value.trim().toUpperCase();
    if (!REF_RX.test(refIn.value)) missing.push("a valid report reference");
    if (!fd.get("description").trim()) missing.push("what you did");
    if (!fd.get("start") || !fd.get("end")) missing.push("start and end months");
    $$(".opts[data-required]").forEach(b => { if (!fd.get(b.dataset.name)) missing.push(b.previousElementSibling.textContent.replace(/\(.*\)/, "").trim().toLowerCase()); });
    return missing;
  }
  function collect() {
    const fd = new FormData(form);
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
    return rec2;
  }

  // send
  form.addEventListener("submit", async ev => {
    ev.preventDefault();
    const err = $("#err"); err.hidden = true;
    refIn.value = refIn.value.trim().toUpperCase();
    const missing = validate();
    if (missing.length) { err.textContent = "Please add: " + missing.join("; ") + "."; err.hidden = false; err.scrollIntoView({ block: "center" }); return; }
    const url = ODIN.CONFIG && ODIN.CONFIG.logUrl;
    const rec2 = collect();
    lastRec = rec2;
    const btn = $("#send"); btn.disabled = true; btn.textContent = "Sending…";
    // the EMMIE report downloads first, whatever happens to the send
    let wordOk = true;
    try { await exportWord(rec2); } catch (e) { console.error(e); wordOk = false; }
    let sent = false, why = "";
    if (!url) why = "the ODIN administrator hasn't connected the private log yet";
    else {
      try { await fetch(url, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(rec2) }); sent = true; }
      catch (e) { why = e.message || "no connection"; }
    }
    $("#thanks-ref").textContent = rec2.ref;
    $("#thanks-sent").textContent = sent ? "has been sent to the ODIN administrator" : `could not be sent (${why})`;
    $("#thanks-word").textContent = wordOk ? "Your EMMIE evaluation report has downloaded as a Word document." : "The Word report didn't download.";
    $("#thanks").style.display = "block";
    $("#thanks").scrollIntoView({ behavior: "smooth" });
    if (sent) btn.hidden = true;
    else { btn.disabled = false; btn.textContent = "Try sending again"; }
  });

  async function wordClick(ev) {
    const err = $("#err"); err.hidden = true;
    const missing = validate();
    if (missing.length) { err.textContent = "Please add: " + missing.join("; ") + "."; err.hidden = false; err.scrollIntoView({ block: "center" }); return; }
    const btn = ev.currentTarget, label = btn.textContent;
    btn.disabled = true; btn.textContent = "Building the Word report…";
    try { await exportWord(collect()); btn.textContent = label; }
    catch (e) { console.error(e); btn.textContent = "Word export failed: " + e.message; }
    btn.disabled = false;
  }
  $$(".word-btn").forEach(b => b.addEventListener("click", wordClick));

  /* ---------- Word report: the evaluation for the user's own records ---------- */
  async function exportWord(r) {
    const { para, tableX } = ODIN.docxLite;
    const body = [], h1 = t => body.push(para(t, { style: "Heading1" })), p = (t, o) => body.push(para(t, o));
    const li = (t, o = {}) => body.push(para(t, { bullet: true, ...o }));
    const kv = rows => {
      const rs = rows.filter(x => x[1] !== "" && x[1] != null);
      if (rs.length) body.push(tableX(["Item", "Answer"], rs.map(x => [x[0], String(x[1])]), [3400, 6200]));
    };
    const list = v => v ? v.split("; ").forEach(x => li(x)) : p("Not recorded.", { i: true, color: "5D5040" });
    const text = v => p(v || "Not recorded.", v ? {} : { i: true, color: "5D5040" });
    const mon = m => m ? ODIN.monthLabel(m) : "";
    const money = v => v === "" || v == null ? "" : "£" + F(v);
    const pct = v => `${v > 0 ? "+" : ""}${F(v)}%`;
    const bcr = r.benefitPerPound !== "" && r.benefitPerPound != null ? "£" + F(r.benefitPerPound, 2) : "";
    const areaOnly = (r.place || "").replace(/ \(.*$/, "");
    const when = new Date(r.submitted).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

    p("INTERVENTION EVALUATION REPORT", { b: true, color: "8C2F1B", sz: 18 });
    p(r.crime ? `${r.crime}${r.place ? ": " + r.place : ""}` : (r.place || "Intervention evaluation"), { style: "Title" });
    p(`ODIN report reference: ${r.ref}`, { b: true });
    p(`Evaluation completed ${when}${r.role ? ` (${r.role})` : ""}. The intervention ran from ${mon(r.start)} to ${mon(r.end)}.`, { i: true });
    p("This evaluation follows the College of Policing EMMIE framework (Effect, Mechanism, Moderators, Implementation, Economic cost), the HM Treasury Magenta Book and, for value for money, the Green Book. Use it for the Assessment section of your OSARA plan.", { sz: 18 });

    h1("Summary");
    kv([["Result", r.effect], ["Strength of evidence", r.smsLevel ? `Maryland Scientific Methods Scale ${r.smsLevel} (${r.method.toLowerCase()})` : ""],
        ["Delivered as planned", r.delivered], ["Total cost", money(r.totalCost)], ["Benefit for every £1 spent", bcr],
        ["Recommended to others", r.recommend]]);

    h1("1. What was done");
    kv([["Type of response", r.responses], ["Started", mon(r.start)], ["Ended", mon(r.end)], ["Partners", r.partners]]);
    text(r.description);

    h1("2. Effect: did it work?");
    p(`**Overall result:** ${r.effect || "not recorded"}.`);
    p(`**How it was measured:** ${r.method || "not recorded"}${r.smsLevel ? ` (Maryland Scientific Methods Scale ${r.smsLevel})` : ""}.`);
    if (r.checkMonths !== "") {
      p("**ODIN's police.uk check** (recorded crime for the whole area)");
      body.push(tableX(["Area", `${r.checkMonths} months before`, `${r.checkMonths} months after`, "Change"], [
        [areaOnly, F(r.checkBefore), F(r.checkAfter), pct(r.checkAreaChange)],
        [`${r.checkComparison} (comparison)`, "", "", pct(r.checkComparisonChange)]], [3600, 2000, 2000, 2000]));
    }
    if (r.ownBefore !== "" && r.ownAfter !== "") {
      const b = Number(r.ownBefore), a = Number(r.ownAfter);
      p(`**Own figures:** ${F(b)} before and ${F(a)} after${b > 0 ? ` (${pct((a - b) / b * 100)})` : ""}.`);
    }
    p("**Other results**"); list(r.otherResults);

    h1("3. Mechanism: why did it work, or not?");
    list(r.mechanisms);
    if (r.mechanismText) text(r.mechanismText);

    h1("4. Moderators: where and for whom?");
    text(r.moderators);

    h1("5. Implementation: how did delivery go?");
    p(`**Delivered as planned:** ${r.delivered || "not recorded"}.`);
    p("**What helped**"); list(r.helped);
    p("**What got in the way**"); list(r.hindered);

    h1("6. Economic cost: was it value for money?");
    kv([["Money spent", money(r.costCash)], ["Staff hours", r.staffHours ? F(r.staffHours) : ""], ["£ per staff hour", money(r.hourRate)],
        ["Total cost", money(r.totalCost)],
        ["Crimes avoided (estimate)", r.crimesAvoided === "" ? "" : r.crimesAvoided > 0 ? F(r.crimesAvoided) : `None (${F(-r.crimesAvoided)} more than expected)`],
        ["Home Office cost per crime (2015/16 prices)", money(r.unitCost)], ["Estimated benefit to society", money(r.benefit)],
        ["Benefit for every £1 spent", bcr]]);
    p("A rough Green Book style estimate: it counts only recorded crime of this type, at Home Office 2015/16 prices, and leaves out wider benefits such as less fear of crime.", { i: true, sz: 18 });

    h1("7. Lessons for others");
    p(`**Would recommend this approach:** ${r.recommend || "not recorded"}.`);
    text(r.lesson);

    h1("8. Usefulness of the ODIN report");
    kv([["Rating", r.odinRating ? `${r.odinRating} out of 5` : ""], ["Time saved", r.timeSaved], ["Parts that helped", r.odinParts]]);
    if (r.odinComments) text(r.odinComments);

    h1("References");
    ["Johnson, S.D., Tilley, N. and Bowers, K.J. (2015). Introducing EMMIE: an evidence rating scale to encourage mixed-method crime prevention synthesis reviews. Journal of Experimental Criminology, 11(3), 459-473. Used in the College of Policing Crime Reduction Toolkit.",
     "HM Treasury (2020). Magenta Book: central government guidance on evaluation. https://www.gov.uk/government/publications/the-magenta-book",
     "HM Treasury (2022). The Green Book: appraisal and evaluation in central government. https://www.gov.uk/government/publications/the-green-book-appraisal-and-evaluation-in-central-government",
     "Sherman, L.W., Gottfredson, D., MacKenzie, D., Eck, J., Reuter, P. and Bushway, S. (1998). Preventing crime: what works, what doesn't, what's promising. National Institute of Justice (Maryland Scientific Methods Scale).",
     "Heeks, M., Reed, S., Tafsiri, M. and Prince, S. (2018). The economic and social costs of crime, second edition. Home Office Research Report 99. https://www.gov.uk/government/publications/the-economic-and-social-costs-of-crime",
     "data.police.uk. Street-level crime and anti-social behaviour data. Open Government Licence v3.0. https://data.police.uk/data/"]
      .forEach((t, i) => p(`[${i + 1}] ${t}`, { sz: 16, after: 60 }));
    await ODIN.docxLite.save(body, `ODIN Evaluation - ${r.crime || r.reportType} - ${areaOnly} - ${r.ref}.docx`);
  }

  onRef();
  vfm();
})();
