/* ODIN Word export: fills the OSARA Plan v5 template (assets/osara-plan-v5.docx) in the browser. */
"use strict";
(function () {
  const ODIN = window.ODIN;
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const F = ODIN.fmt, P = ODIN.pct;

  function norm(s) { return s.replace(/\s+/g, " ").trim().toLowerCase(); }
  function paraText(p) { return Array.from(p.getElementsByTagNameNS(W, "t")).map(t => t.textContent).join(""); }

  ODIN.exportDocx = async function (plan, d) {
    const buf = await fetch("assets/osara-plan-v5.docx").then(r => { if (!r.ok) throw new Error("template not found"); return r.arrayBuffer(); });
    const zip = await JSZip.loadAsync(buf);
    const xml = await zip.file("word/document.xml").async("string");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const body = doc.getElementsByTagNameNS(W, "body")[0];
    const paras = () => Array.from(body.getElementsByTagNameNS(W, "p"));

    const el = (name, attrs = {}, kids = []) => {
      const e = doc.createElementNS(W, "w:" + name);
      for (const [k, v] of Object.entries(attrs)) e.setAttributeNS(W, "w:" + k, v);
      kids.forEach(k => k && e.appendChild(k));
      return e;
    };
    const rPr = (o = {}) => el("rPr", {}, [
      el("rFonts", { ascii: "Arial", hAnsi: "Arial", cs: "Arial" }),
      o.b ? el("b") : null, o.i ? el("i") : null, o.color ? el("color", { val: o.color }) : null,
      el("sz", { val: String(o.sz || 20) }), el("szCs", { val: String(o.sz || 20) }),
    ]);
    const run = (text, o = {}) => {
      const t = el("t"); t.setAttribute("xml:space", "preserve"); t.textContent = String(text).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
      return el("r", {}, [rPr(o), t]);
    };
    // a paragraph from text with **bold** segments
    const para = (text, o = {}) => {
      const kids = [el("pPr", {}, [o.bullet ? el("ind", { left: "284", hanging: "284" }) : null, el("spacing", { after: "80" }), rPr(o)])];
      const parts = String(text).split(/\*\*/);
      if (o.bullet) kids.push(run("• ", o));
      parts.forEach((s, i) => { if (s) kids.push(run(s, { ...o, b: o.b || i % 2 === 1 })); });
      return el("p", {}, kids);
    };
    const tableEl = (head, rows, widths) => {
      const total = 9000;
      const ws = widths || head.map((_, i) => i === 0 ? Math.round(total * 0.46) : Math.round(total * 0.54 / (head.length - 1)));
      const border = el("tblBorders", {}, ["top", "left", "bottom", "right", "insideH", "insideV"].map(s => el(s, { val: "single", sz: "4", space: "0", color: "BFB39A" })));
      const cell = (txt, w, hdr) => el("tc", {}, [el("tcPr", {}, [el("tcW", { w: String(w), type: "dxa" }), hdr ? el("shd", { val: "clear", color: "auto", fill: "EFE4CC" }) : null]),
        el("p", {}, [el("pPr", {}, [el("spacing", { after: "0" })]), run(String(txt), { sz: 18, b: hdr })])]);
      return el("tbl", {}, [el("tblPr", {}, [el("tblW", { w: String(total), type: "dxa" }), border]),
        el("tblGrid", {}, ws.map(w => el("gridCol", { w: String(w) }))),
        el("tr", {}, head.map((h, i) => cell(h, ws[i], true))),
        ...rows.map(r => el("tr", {}, r.map((v, i) => cell(v, ws[i], false))))]);
    };
    function find(start, from = 0) {
      const want = norm(start);
      const ps = paras();
      for (let i = from; i < ps.length; i++) if (norm(paraText(ps[i])).startsWith(want)) return ps[i];
      return null;
    }
    function insertAfter(anchor, nodes) {
      let ref = anchor;
      for (const n of nodes) { ref.parentNode.insertBefore(n, ref.nextSibling); ref = n; }
      // a table cell must end with a paragraph
      if (ref.localName === "tbl") ref.parentNode.insertBefore(para(""), ref.nextSibling);
    }
    const put = (start, nodes) => { const a = find(start); if (a) insertAfter(a, nodes); return !!a; };
    // answer goes in the empty cell to the right of the prompt cell, when the row has one
    const putCell = (start, nodes) => {
      const a = find(start);
      if (!a) return false;
      let tc = a.parentNode;
      while (tc && tc.localName !== "tc") tc = tc.parentNode;
      let next = tc && tc.nextSibling;
      while (next && next.localName !== "tc") next = next.nextSibling;
      if (!next || norm(paraText(next))) { insertAfter(a, nodes); return true; }
      const ps = Array.from(next.childNodes).filter(n => n.localName === "p");
      ps.forEach(p => next.removeChild(p));
      nodes.forEach(n => next.appendChild(n));
      if (!nodes.length || nodes[nodes.length - 1].localName !== "p") next.appendChild(para(""));
      return true;
    };
    const blue = { color: "1F4E79" };
    const lines = (arr, o = {}) => arr.map(t => para(t, { ...blue, ...o }));
    const quote = x => para(`“${x.text}” ${x.ref ? `[${x.ref}]` : ""}${x.page ? ` p. ${x.page}` : ""}`, { ...blue, i: true, bullet: true });

    // header fields: value goes in the cell to the right of the label
    function fillField(label, value) {
      const p = find(label);
      if (!p) return;
      let tc = p.parentNode; while (tc && tc.localName !== "tc") tc = tc.parentNode;
      const next = tc && tc.nextSibling && tc.nextSibling.localName === "tc" ? tc.nextSibling : null;
      const target = next ? next.getElementsByTagNameNS(W, "p")[0] : p;
      target.appendChild(run((next ? "" : " ") + value, { sz: 22, ...blue }));
    }
    fillField("Date Plan Started:", plan.date);
    fillField("Title of Project:", `${plan.title} (${plan.period}). ODIN reference ${plan.ref}`);

    // Scanning
    const sc = plan.scanning;
    const scanNodes = [para(`ODIN baseline: ${plan.cname}, ${plan.place}, ${plan.period}`, { ...blue, b: true }), ...lines(sc.intro),
      tableEl(["Measure", d.name, d.cmpName], [
        ["Records in the period", F(d.a.count), F(d.c.count)],
        ["Per 1,000 residents", F(d.a.rate, 2), F(d.c.rate, 2)],
        d.per.n !== 12 && ["Per 1,000 residents, annual", F(d.a.rateAnnual, 1), F(d.c.rateAnnual, 1)],
        [`Previous ${d.per.n} months`, d.a.prev != null ? F(d.a.prev) : "–", d.c.prev != null ? F(d.c.prev) : "–"],
        d.per.n !== 12 && ["Same months a year earlier", d.a.yearAgo != null ? F(d.a.yearAgo) : "–", d.c.yearAgo != null ? F(d.c.yearAgo) : "–"],
        ["Share of all crime and ASB", P(d.a.share), P(d.c.share)],
      ].filter(Boolean)),
      para("Monthly records", { ...blue, b: true }),
      tableEl(["Month", d.name, `${d.cmpName} per 1,000`], d.per.idx.map(i => [ODIN.monthLabel(d.months[i]), F(d.trend.area[i]),
        d.trend.cmpRate ? F(d.trend.cmpRate[i], 2) : "–"]))];
    const rank = (d.level === "force" ? d.subs : d.wardRows.filter(r => d.level === "ward" || d.areaWards.includes(r.code)))
      .filter(r => r.rate != null).sort((x, y) => y.rate - x.rate).slice(0, 10);
    if (rank.length) scanNodes.push(para(d.level === "force" ? "Local authorities by rate" : "Wards by rate (top 10)", { ...blue, b: true }),
      tableEl(["Area", "Records", "Per 1,000"], rank.map(r => [r.name, F(r.count), F(r.rate, 2)])));
    put("Introduce why you are completing this plan", scanNodes);
    put("Police Systems", lines(sc.police));
    put("Partner Systems", lines(sc.partner));
    put("Community Data", lines(sc.community));
    put("Previous Problem Solving Plans", [para("From ODIN's Knowledge Base:", { ...blue, b: true }),
      ...sc.tried.map(t => para(`${t.text} [${t.ref}]`, { ...blue, bullet: true }))]);

    // Analysis: area profile goes after the Analysis instruction
    const prof = [para("ODIN area profile", { ...blue, b: true }),
      para(`Population ${F(d.pop)} (mid-${d.popYear}). Census 2021 compared with ${d.cmpName} [${plan.refsUsed.censusRef}].`, blue),
      tableEl(plan.profileTable.head, plan.profileTable.rows), ...lines(plan.iodText)];
    if (plan.iodTable) prof.push(tableEl(plan.iodTable.head, plan.iodTable.rows));
    if (plan.corr.length) prof.push(para("What research says about these characteristics", { ...blue, b: true }),
      ...plan.corr.map(x => para(`${x.text} ${x.refs.map(n => `[${n}]`).join("")}`, { ...blue, bullet: true })));
    put("Analysis: Based on your scanning", prof);
    putCell("Detail WHY the offender", plan.tri.offender.map(quote));
    putCell("Who will influence / be responsible for the Offender", [para(plan.roles.handler, blue)]);
    putCell("Who is your Handler accountable to", [para(plan.roles.superHandler, blue)]);
    putCell("Detail WHY the problem is happening in this place", plan.tri.place.map(quote));
    putCell("Who is responsible for the Location", [para(plan.roles.manager, blue)]);
    putCell("Who is the Manager accountable to", [para(plan.roles.superManager, blue)]);
    putCell("Detail why they are being targeted", plan.tri.victim.map(quote));
    putCell("Who can support / be responsible for the target/victim", [para(plan.roles.guardian, blue)]);
    putCell("Who is the Guardian accountable to", [para(plan.roles.superGuardian, blue)]);

    // hypotheses: paragraphs "1.", "2.", "3." after HYPOTHESIS
    const hyp = find("HYPOTHESIS");
    if (hyp) {
      const ps = paras();
      let i = ps.indexOf(hyp);
      plan.hyp.forEach((h, k) => {
        while (i < ps.length && norm(paraText(ps[i])) !== `${k + 1}.`) i++;
        if (i < ps.length) ps[i].appendChild(run(" " + h, { sz: 20, ...blue }));
      });
    }
    put("List out your partners here", lines(plan.partners.map(p => p), { bullet: true }));
    const sm = plan.smart;
    put("Specific (what do we want", [para(sm.specific, blue)]);
    put("Measurable (how will we know", [para(sm.measurable, blue)]);
    put("Achievable (is it achievable", [para(sm.achievable, blue)]);
    put("Realistic (can it be done", [para(sm.realistic, blue)]);
    put("Timely (when do you hope", [para(sm.timely, blue)]);

    // Response
    put("Detail here how you plan to Pursue", [...plan.resp.pursue.map(quote),
      ...(plan.law.length ? [para("Legislation and powers", { ...blue, b: true }),
        ...plan.law.map(l => para(`**${l.act}, s.${l.section} ${l.heading}.** ${l.text} [${l.ref}]`, { ...blue, bullet: true }))] : [])]);
    put("Detail here how you plan to Protect", plan.resp.protect.map(quote));
    put("Detail here how you plan to Prevent", [...plan.resp.prevent.map(quote),
      para("Crime Prevention Through Environmental Design (CPTED)", { ...blue, b: true }),
      ...plan.cpted.map(x => para(`${x.reference} [${x.ref}]`, { ...blue, bullet: true }))]);
    put("Detail here how you plan to Prepare", plan.resp.prepare.map(quote));
    put("What else can you do", [para("Programmes and practices rated by NIJ CrimeSolutions", { ...blue, b: true }),
      ...plan.good.map(n => para(`**${n.title}** (${n.rating}). ${n.summary} [${n.ref}]`, { ...blue, bullet: true })),
      ...(plan.avoid.length ? [para("Rated as not working, or harmful", { ...blue, b: true }),
        ...plan.avoid.map(n => para(`**${n.title}** (${n.rating}). [${n.ref}]`, { ...blue, bullet: true }))] : []),
      ...(plan.yef.length ? [para("What works for children and young people: YEF Toolkit (UK)", { ...blue, b: true }),
        ...plan.yef.map(y => para(`**${y.title}** (impact ${y.impact}; evidence ${y.evidence}; cost ${y.cost}). ${y.summary} [${y.ref}]`, { ...blue, bullet: true }))] : []),
      ...(plan.yefAvoid.length ? [para("Rated as harmful by YEF", { ...blue, b: true }),
        ...plan.yefAvoid.map(y => para(`**${y.title}**. ${y.summary} [${y.ref}]`, { ...blue, bullet: true }))] : [])]);
    put("Assessment: Are you meeting your objective", [para("ODIN suggested measures", { ...blue, b: true }), ...lines(plan.assess, { bullet: true })]);

    // references at the end of the document (before the final section properties)
    const sect = Array.from(body.childNodes).filter(n => n.localName === "sectPr").pop();
    const sch = plan.scholar;
    const refsNodes = [para(""), para("Find more research (Google Scholar)", { b: true, sz: 24 }),
      para("Paste this Boolean search into Google Scholar (https://scholar.google.com). Results are not checked by ODIN: read the source and judge the evidence before you use it.", { i: true, sz: 18 }),
      para(sch.wider, { sz: 18 }),
      para(""), para("References (ODIN)", { b: true, sz: 24 }),
      para(`ODIN report reference ${plan.ref}, built ${plan.date}. When the intervention ends, record what you did and how well it worked at ${ODIN.evaluateUrl(plan.ref)}`, { sz: 18, i: true }),
      para(`Generated by ODIN (Open Data Intelligent Network) on ${plan.date}. Area data are open data; Knowledge Base items are cited by number in the plan.`, { i: true, sz: 18 }),
      ...plan.refs.map((x, i) => para(`[${i + 1}] ${x.text}${x.link ? " " + x.link : ""}${x.folder ? ` (ODIN Knowledge Base: ${x.folder})` : ""}`, { sz: 18 }))];
    refsNodes.forEach(n => body.insertBefore(n, sect || null));

    zip.file("word/document.xml", new XMLSerializer().serializeToString(doc));
    const blob = await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    const name = `OSARA Plan - ${plan.cname} - ${d.name} - ${plan.period} - ${plan.ref}.docx`.replace(/[\\/:*?"<>|]/g, "-");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return blob;
  };
})();
