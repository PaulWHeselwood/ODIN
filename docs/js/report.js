/* ODIN report: turns area figures and the Knowledge Base into an OSARA plan. */
"use strict";
(function () {
  const ODIN = window.ODIN;
  const F = ODIN.fmt, P = ODIN.pct;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  ODIN.loadKB = async function (crime) {
    const [cat, file, cor, cpted] = await Promise.all([ODIN.load("kb/catalogue.json"), ODIN.load(`kb/${crime}.json`),
      ODIN.load("kb/correlates.json"), ODIN.load("kb/cpted.json")]);
    return { cat, file, cor, cpted };
  };

  /* ---------------- indicators shown in the area profile ---------------- */
  const IND = [
    ["Aged 0 to 14", ["age_0_14"], "age_total"],
    ["Aged 15 to 24", ["age_15_24"], "age_total", "young_people", 1],
    ["Aged 65 and over", ["age_65_plus"], "age_total"],
    ["Unemployment rate (share of economically active 16+)", ["ea_unemployed"], "ea_active", "unemployment", 1],
    ["Long-term sick or disabled (16+)", ["ea_sick"], "ea_total16", "health", 1],
    ["Full-time students (16+)", ["ea_student"], "ea_total16"],
    ["No qualifications (16+)", ["qual_none"], "qual_total", "education", 1],
    ["Degree level or above (16+)", ["qual_level4"], "qual_total", "education", -1],
    ["Households deprived in 3 or 4 dimensions", ["hhdep_3plus"], "hhdep_total", "disadvantage", 1],
    ["Households not deprived in any dimension", ["hhdep_none"], "hhdep_total", "disadvantage", -1],
    ["Lone-parent households", ["hh_lone_parent"], "hh_total", "lone_parents", 1],
    ["One-person households", ["hh_one_person"], "hh_total"],
    ["Owner-occupied households", ["ten_owned"], "ten_total", "home_ownership", -1],
    ["Social rented households", ["ten_social"], "ten_total", "home_ownership", 1],
    ["Private rented households", ["ten_private"], "ten_total", "mobility", 1],
    ["Flats and maisonettes", ["acc_flats"], "acc_total", "density", 1],
    ["Households with no car or van", ["car_none"], "car_total"],
    ["Bad or very bad health", ["health_bad"], "health_total", "health", 1],
    ["Disabled under the Equality Act", ["dis_disabled"], "dis_total", "health", 1],
    ["Born outside the UK", ["cob_total", "-cob_uk"], "cob_total", "immigration", 1],
    ["Arrived in the UK in the last 5 years", ["res_under5"], "res_total", "mobility", 1],
    ["No adult with English (or Welsh) as main language", ["lang_no_english"], "lang_total"],
    ["White British", ["eth_white_british"], "eth_total"],
    ["Asian, Asian British or Asian Welsh", ["eth_asian"], "eth_total"],
    ["Black, Black British, Black Welsh, Caribbean or African", ["eth_black"], "eth_total"],
    ["Mixed or multiple ethnic groups", ["eth_mixed"], "eth_total"],
    ["Other White", ["eth_white_other"], "eth_total"],
    ["Other ethnic group", ["eth_other"], "eth_total"],
  ];
  function share(p, nums, den) {
    if (!p || !p.census || !p.census[den]) return null;
    const n = nums.reduce((s, k) => s + (k[0] === "-" ? -(p.census[k.slice(1)] || 0) : (p.census[k] || 0)), 0);
    return n / p.census[den] * 100;
  }
  function profileRows(d) {
    return IND.map(([label, nums, den, cor, dir]) => {
      const a = share(d.prof, nums, den), c = share(d.cmpProf, nums, den);
      let flag = null;
      if (a != null && c != null && c > 0) {
        const rel = (a - c) / c;
        if (Math.abs(rel) >= 0.2 && Math.abs(a - c) >= 1.5) flag = a > c ? "higher" : "lower";
      }
      const risk = flag && dir ? ((flag === "higher") === (dir > 0)) : false;
      return { label, a, c, flag, cor, risk };
    });
  }
  const IOD = [
    ["imd", "Index of Multiple Deprivation (IMD)", "score"],
    ["income", "Income deprivation", "rate"], ["employment", "Employment deprivation", "rate"],
    ["education", "Education, skills and training", "score"], ["health", "Health deprivation and disability", "score"],
    ["crime", "Crime", "score"], ["barriers", "Barriers to housing and services", "score"],
    ["living", "Living environment", "score"],
    ["idaci", "Income Deprivation Affecting Children Index (IDACI)", "rate"],
    ["idaopi", "Income Deprivation Affecting Older People Index (IDAOPI)", "rate"],
  ];

  /* ---------------- curated OSARA prompts by crime type ---------------- */
  const PARTNERS_BASE = ["Local authority community safety team (Community Safety Partnership)", "Neighbourhood policing team",
    "Elected members and parish/town councils", "Residents, businesses and community groups (including Neighbourhood Watch)"];
  const PARTNERS = {
    "anti-social-behaviour": ["Housing providers and social landlords", "Local authority ASB and environmental health teams",
      "Youth services and schools", "Licensing and trading standards", "Parks and open spaces managers"],
    "burglary": ["Housing providers and landlords", "Secured by Design / Designing Out Crime Officer", "Victim Support",
      "Local authority planning (new developments)", "Probation (prolific offenders, IOM)"],
    "robbery": ["Transport operators (British Transport Police, bus and rail)", "Schools and colleges", "Youth Offending Service",
      "Business improvement district and retailers", "Violence Reduction Unit"],
    "vehicle-crime": ["Car park operators (Park Mark)", "DVLA and vehicle manufacturers (security)", "Local authority parking services",
      "Motor dealers and garages", "Insurers"],
    "violent-crime": ["Violence Reduction Unit", "Hospital emergency departments (Cardiff Model data sharing)",
      "Domestic abuse services and MARAC", "Licensing authority and licensed premises", "Children's and adult social care",
      "Probation and Youth Offending Service", "Mental health services"],
    "drugs": ["Drug and alcohol treatment services (e.g. CGL)", "Housing providers (cuckooing)", "Children's social care (exploitation)",
      "Probation", "Public health"],
    "shoplifting": ["Retailers and Business Crime Reduction Partnership", "Business improvement district", "Drug treatment services",
      "Probation (prolific offenders)"],
    "criminal-damage-arson": ["Fire and rescue service", "Local authority street scene and graffiti removal", "Housing providers",
      "Schools and youth services"],
    "public-order": ["Licensing authority and licensed premises (Pubwatch)", "Night-time economy partners (street pastors, taxi marshals)",
      "Event organisers and sports clubs", "Hate crime reporting centres"],
    "possession-of-weapons": ["Violence Reduction Unit", "Schools and colleges", "Youth Offending Service", "Trading standards (knife sales)",
      "Hospital emergency departments"],
    "bicycle-theft": ["Universities and colleges", "Rail operators and cycle parking providers", "Local authority transport team",
      "Bike shops and registration schemes"],
    "theft-from-the-person": ["Transport operators", "Night-time economy partners", "Business improvement district", "Event organisers"],
    "other-theft": ["Businesses and site owners (construction, farms)", "Rural crime partnerships", "Scrap metal dealers (licensing)"],
    "other-crime": ["Action Fraud / National Fraud Intelligence Bureau", "Banks", "Adult social care (vulnerable victims)", "Trading standards"],
  };
  const TRIANGLE_ROLES = {
    handler: "Parents, carers, youth workers, probation or YOS officers, mentors, peers and partners who know the offender.",
    manager: "Owners and managers of the places involved: landlords and housing providers, shop and premises managers, " +
      "car park and transport operators, park and estate managers, licensees.",
    guardian: "Family, neighbours, colleagues, staff, security, Neighbourhood Watch, support workers and services.",
    superHandler: "Courts, probation, youth justice, schools and children's services.",
    superManager: "The local authority (licensing, planning, environmental health), regulators, insurers and company head offices.",
    superGuardian: "Social care, victim services, housing and health services, the local authority and the police.",
  };

  /* ---------------- helpers ---------------- */
  function chg(a, b) { return a != null && b ? (a - b) / b * 100 : null; }
  function chgText(v, what) {
    if (v == null) return "";
    if (Math.abs(v) < 2) return `about the same as ${what}`;
    return `${v > 0 ? "up" : "down"} ${F(Math.abs(v), 0)}% on ${what}`;
  }
  function cmpWord(a, c) {
    const v = chg(a, c);
    if (v == null) return "";
    if (Math.abs(v) < 5) return "close to";
    return `${F(Math.abs(v), 0)}% ${v > 0 ? "higher than" : "lower than"}`;
  }

  /* deprivation: table and text (England only) */
  function iodBlock(d, iodRef) {
    const iod = d.prof && d.prof.iod, ciod = d.cmpProf && d.cmpProf.iod;
    const nRank = { ward: "English wards", la: "English local authorities", force: "English police force areas" }[d.level];
    const rankN = d.ctxSources && d.ctxSources.rank_counts ? d.ctxSources.rank_counts[d.level] : null;
    let iodTable = null; const iodText = [];
    if (iod) {
      iodTable = {
        head: ["Indices of Deprivation 2025", d.name, d.cmpName, `Rank of ${F(rankN)} ${nRank} (1 = most deprived)`],
        rows: IOD.map(([k, label, kind]) => [label, kind === "rate" ? P(iod[k] * 100) : F(iod[k], 1),
          ciod ? (kind === "rate" ? P(ciod[k] * 100) : F(ciod[k], 1)) : "–", iod.rank ? F(iod.rank[k]) : "–"]),
        ref: iodRef,
      };
      const decile = Math.ceil((iod.rank.imd / rankN) * 10);
      iodText.push(`${d.name} has an average IMD score of ${F(iod.imd, 1)} (${d.cmpName}: ${ciod ? F(ciod.imd, 1) : "–"}), ranking ${F(iod.rank.imd)} of ${F(rankN)} ${nRank}, ` +
        `which places it in the ${decile === 1 ? "most deprived 10%" : decile === 10 ? "least deprived 10%" : `${["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th"][decile]} decile`} of ${nRank} (1st = most deprived). [${iodRef}]`);
      iodText.push(`${P(iod.imd_top10, 0)} of residents live in neighbourhoods (LSOAs) among the 10% most deprived in England, and ${P(iod.imd_top20, 0)} in the most deprived 20%` +
        (ciod ? ` (${d.cmpName}: ${P(ciod.imd_top10, 0)} and ${P(ciod.imd_top20, 0)}).` : "."));
      iodText.push(`Income deprivation affecting children (IDACI): ${P(iod.idaci * 100)} of children aged 0 to 15 live in income-deprived households` +
        (ciod ? ` (${d.cmpName}: ${P(ciod.idaci * 100)})` : "") + `, rank ${F(iod.rank.idaci)}. Income deprivation affecting older people (IDAOPI): ${P(iod.idaopi * 100)} of people aged 60 and over` +
        (ciod ? ` (${d.cmpName}: ${P(ciod.idaopi * 100)})` : "") + `, rank ${F(iod.rank.idaopi)}.`);
    } else {
      iodText.push("The English Indices of Deprivation cover England only. This area is in Wales; the Welsh Index of Multiple Deprivation (WIMD) is not yet in ODIN, so deprivation is described from the Census 2021 household deprivation measures above.");
    }

    return { iod, ciod, iodTable, iodText };
  }

  /* ---------------- building the plan ---------------- */
  ODIN.buildPlan = function (d, kb) {
    const refs = [], refIdx = {};
    const cite = (key, ref) => {
      if (!(key in refIdx)) { refIdx[key] = refs.length + 1; refs.push(ref); }
      return refIdx[key];
    };
    const citeDoc = id => {
      const doc = kb.cat.docs[id];
      return doc ? cite("doc:" + id, { text: doc.reference, link: doc.link, folder: doc.folder }) : null;
    };
    const crime = d.sel.crime, cname = ODIN.crimeName(crime), cl = cname.toLowerCase();
    const per = d.per, pFrom = ODIN.monthLabel(d.months[per.idx[0]]), pTo = ODIN.monthLabel(d.months[per.idx[per.idx.length - 1]]);
    const levelName = { force: "police force area", la: "local authority", ward: "ward" }[d.level];
    const placeFull = d.level === "ward" ? `${d.name} ward (${d.laName}, ${d.forceName})`
      : d.level === "la" ? `${d.name} (${d.forceName})` : d.name;
    const policeRef = cite("police", { text: `data.police.uk (${new Date().getFullYear()}). Street-level crime and anti-social behaviour data, ${pFrom} to ${pTo}. Open Government Licence v3.0.`, link: "https://data.police.uk/data/" });
    const censusRef = cite("census", { text: "Office for National Statistics (2023). Census 2021 topic summaries, LSOA level, via Nomis. Open Government Licence v3.0.", link: "https://www.nomisweb.co.uk/sources/census_2021" });
    const popRef = cite("pop", { text: `Office for National Statistics. Lower layer Super Output Area population estimates, mid-${d.popYear}, via Nomis. Open Government Licence v3.0.`, link: "https://www.nomisweb.co.uk/datasets/pestsyoala" });
    const isEngland = d.prof && d.prof.iod;
    const iodRef = isEngland ? cite("iod", { text: "Ministry of Housing, Communities and Local Government (2025). English Indices of Deprivation 2025, File 7. Open Government Licence v3.0.", link: "https://www.gov.uk/government/statistics/english-indices-of-deprivation-2025" }) : null;
    const geoRef = cite("geo", { text: "Office for National Statistics. LSOA (2021) to Ward to Local Authority District (May 2026) best-fit lookup; police force area lookup. Open Geography Portal.", link: "https://geoportal.statistics.gov.uk/" });

    const plan = { title: `${cname}: ${placeFull}`, period: `${pFrom} to ${pTo}`, level: d.level, cname, place: placeFull,
                   cmpName: d.cmpName, date: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) };

    /* ---- Scanning ---- */
    const a = d.a, c = d.c;
    const s = [];
    s.push(`This plan looks at ${cl} in ${placeFull} using ${per.n} months of police.uk data, ${pFrom} to ${pTo}. ` +
      `${a.count != null ? `${F(a.count)} ${cname.toLowerCase()} ${crime === "anti-social-behaviour" ? "incidents were" : /offences$/i.test(cname) ? "were" : "offences were"} recorded` : "No data was recorded"}` +
      (a.rate != null ? `, ${F(a.rate, 2)} per 1,000 residents${per.n !== 12 ? ` (${F(a.rateAnnual, 1)} a year)` : ""}, which is ${cmpWord(a.rate, c.rate)} ${d.cmpName} (${F(c.rate, 2)} per 1,000).` : ".") + ` [${policeRef}] [${popRef}]`);
    const trendBits = [chgText(chg(a.count, a.prev), `the previous ${per.n} months`), per.n !== 12 && chgText(chg(a.count, a.yearAgo), "the same months a year earlier")].filter(Boolean);
    if (trendBits.length) s.push(`Recorded ${cl} ${/offences$/i.test(cname) ? "are" : "is"} ${trendBits.join(", and ")}. Over the same comparison ${d.cmpName} is ` +
      [chgText(chg(c.count, c.prev), "the previous period"), per.n !== 12 && chgText(chg(c.count, c.yearAgo), "a year earlier")].filter(Boolean).join(" and ") + ".");
    if (a.share != null) s.push(`${cname} made up ${P(a.share)} of all crime and anti-social behaviour recorded in the area (${d.cmpName}: ${P(c.share)}).`);
    if (d.wardCount > 3 && d.topShare != null) s.push(`The ${d.topN} ward${d.topN > 1 ? "s" : ""} with the most ${cl} (the top 10% of ${d.wardCount}) ${d.topN > 1 ? "account" : "accounts"} for ${P(d.topShare, 0)} of it. [${geoRef}]`);
    const peakM = d.byCalMonth.map((v, i) => [v, i]).sort((x, y) => y[0] - x[0]).slice(0, 3)
      .map(([, i]) => new Date(Date.UTC(2000, i, 1)).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" }));
    s.push(`Over the last two years, the busiest calendar months were ${peakM.join(", ")}.`);
    s.push(`Baseline for assessment: ${F(a.count)} ${cl} records in ${per.n} months (${F(a.count / per.n, 1)} a month).`);
    if (d.gaps.length) s.push(`Data note: police.uk has no data from ${d.forceName} for ${d.gaps.map(ODIN.monthLabel).join(", ")}; figures for those months are incomplete.`);

    const police = [`police.uk (open data, already in this plan): ${F(a.count)} records ${pFrom} to ${pTo}. Add force systems: crime reports with victim and offender details, repeat locations and victims, intelligence, stop and search, calls for service and missing episodes.`];
    const partner = [`Ask: ${(PARTNERS[crime] || []).concat(PARTNERS_BASE).slice(0, 6).join("; ")}.`];
    const community = ["Community data: house-to-house enquiries, community meetings, surveys, councillor and MP correspondence, social media and complaints to partners."];

    // what has been tried before: specific sources from the Knowledge Base
    const tried = [];
    const docs = kb.file.docs.map(id => kb.cat.docs[id] ? { id, ...kb.cat.docs[id] } : null).filter(Boolean);
    const pick = (kinds, n) => docs.filter(x => kinds.includes(x.kind)).slice(0, n);
    for (const x of pick(["problem-guide"], 4).concat(pick(["evidence"], 4), pick(["prevention-guide"], 3), pick(["guidance", "theory"], 2))) {
      const n = citeDoc(x.id);
      tried.push({ text: `${x.title}${x.summary ? ": " + x.summary : ""}`, ref: n, folder: x.folder });
    }

    /* ---- Analysis: area profile ---- */
    const rows = profileRows(d);
    const flagged = rows.filter(r => r.risk);
    const profileTable = {
      head: ["Area characteristic (Census 2021)", d.name, d.cmpName, ""],
      rows: rows.filter(r => r.a != null).map(r => [r.label, P(r.a), P(r.c), r.flag ? (r.flag === "higher" ? "Higher" : "Lower") : ""]),
      ref: censusRef,
    };
    const { iod, ciod, iodTable, iodText } = iodBlock(d, iodRef);

    // research on correlates for characteristics that are notably higher (or protective factors lower)
    const corr = [];
    const seen = new Set();
    for (const r of flagged) {
      if (!r.cor || seen.has(r.cor)) continue;
      const k = kb.cor.correlates[r.cor];
      if (!k) continue;
      seen.add(r.cor);
      const studies = (k.uk_studies.length ? k.uk_studies : k.other_studies).slice(0, 3);
      const nums = studies.map(st => cite("hb:" + st.reference, { text: st.reference }));
      corr.push({ text: `${r.label}: ${P(r.a)} in ${d.name} against ${P(r.c)} in ${d.cmpName}. ${k.summary}`, refs: nums });
    }
    if (iod && ciod && iod.imd > ciod.imd * 1.15 && !seen.has("income")) {
      const k = kb.cor.correlates.income;
      const nums = (k.uk_studies.length ? k.uk_studies : k.other_studies).slice(0, 3).map(st => cite("hb:" + st.reference, { text: st.reference }));
      corr.push({ text: `Deprivation: the IMD score is ${F(iod.imd, 1)} against ${F(ciod.imd, 1)} in ${d.cmpName}. ${k.summary}`, refs: nums });
    }

    // problem analysis triangle from the Knowledge Base
    const passages = kb.file.passages;
    const used = new Set();
    function top(filter, n) {
      const out = [];
      for (const p of passages) {
        if (out.length >= n) break;
        const key = p.doc + ":" + p.page;
        if (used.has(key) || !filter(p)) continue;
        used.add(key);
        out.push({ text: p.text, ref: citeDoc(p.doc), page: p.page, doc: p.doc });
      }
      return out;
    }
    const tri = {
      offender: top(p => p.triangle.includes("offender") && p.roles.includes("analysis"), 3),
      place: top(p => p.triangle.includes("place") && p.roles.includes("analysis"), 3),
      victim: top(p => p.triangle.includes("victim") && p.roles.includes("analysis"), 3),
    };

    // hypotheses
    const hyp = [];
    if (d.wardCount > 3 && d.topShare >= 25) {
      const topW = d.wardRows.filter(r => d.areaWards.includes(r.code)).sort((x, y) => y.count - x.count).slice(0, Math.min(3, d.topN + 1)).map(r => r.name);
      hyp.push(`Place: ${cname} is concentrated in a few places (${topW.join(", ")}), which hold ${P(d.topShare, 0)} of it. Specific locations or facilities in these wards are likely to be generating or attracting offences; street-level mapping and site visits should test this.`);
    } else if (a.rate != null && c.rate && a.rate > c.rate * 1.1) {
      hyp.push(`Place: the rate is ${cmpWord(a.rate, c.rate)} ${d.cmpName}. Features of this area (land use, design, transport links or late-night venues) may create more opportunities for ${cl}; test this with street-level mapping and an environmental visual audit.`);
    } else {
      hyp.push(`Place: the overall rate is ${cmpWord(a.rate, c.rate)} ${d.cmpName}, so look for small hot spots (streets, premises, estates) and repeat locations inside the area rather than an area-wide cause.`);
    }
    const f1 = flagged.find(r => r.cor && kb.cor.correlates[r.cor]);
    if (f1) hyp.push(`People and context: ${f1.label.toLowerCase()} is notably ${f1.flag} than in ${d.cmpName} (${P(f1.a)} against ${P(f1.c)}). Research associates this with higher crime, so local offenders and victims may be drawn from groups affected by it; test with offender and victim profiles from force systems and partners.`);
    else if (iod && ciod && iod.imd > ciod.imd) hyp.push(`People and context: deprivation is higher than in ${d.cmpName} (IMD ${F(iod.imd, 1)} against ${F(ciod.imd, 1)}). Offending and victimisation may be linked to economic pressure and fewer protective services; test with offender and victim profiles.`);
    else hyp.push(`People and context: the area is not markedly more deprived than ${d.cmpName}, so the problem may be driven by a small number of prolific offenders or repeat victims; check force systems for repeat names and addresses.`);
    const ch = chg(a.count, a.yearAgo) ?? chg(a.count, a.prev);
    hyp.push(`Time: ${ch != null ? `recorded ${cl} is ${ch >= 0 ? "up" : "down"} ${F(Math.abs(ch), 0)}% on the comparison period, and ` : ""}it peaks in ${peakM.slice(0, 2).join(" and ")}. Seasonal or temporal factors (darker evenings, school holidays, events or the night-time economy) may drive the pattern; test with day-of-week and time-of-day analysis.`);

    /* ---- Objective ---- */
    const target = Math.round(a.count * 0.9);
    const smart = {
      specific: `Reduce ${cl} in ${placeFull} and the harm it causes.`,
      measurable: `From a baseline of ${F(a.count)} records in ${per.n} months (${F(a.count / per.n, 1)} a month) to ${F(target)} or fewer over the next ${per.n} months (10% reduction), using police.uk and force data, with partner and community feedback.`,
      achievable: `Delivered with ${(PARTNERS[crime] || PARTNERS_BASE).slice(0, 3).join(", ")} and the neighbourhood team.`,
      realistic: `A 10% reduction is in line with typical effects of problem-oriented policing reported in systematic reviews.`,
      timely: `Review monthly; first assessment after 1 month, full assessment after ${per.n} months.`,
    };
    const popRev = docs.find(x => /problem.oriented policing/i.test(x.title));
    if (popRev) smart.realistic += ` [${citeDoc(popRev.id)}]`;

    /* ---- Response (4P) ---- */
    const resp = {};
    for (const k of ["pursue", "protect", "prevent", "prepare"]) {
      resp[k] = top(p => p.p4.includes(k) && (p.roles.includes("response") || p.roles.includes("evidence")), 3);
    }
    const law = kb.file.legislation.map(l => ({ ...l, ref: citeDoc(l.doc) }));
    const nij = kb.file.nij;
    const good = nij.filter(n => /effective|promising/i.test(n.rating || "") && !/^ineffective/i.test(n.rating || "")).slice(0, 8)
      .map(n => ({ ...n, ref: cite("nij:" + n.url + n.title, { text: `National Institute of Justice. CrimeSolutions ${n.type} profile: ${n.title}. Rated: ${n.rating}.`, link: n.url }) }));
    const avoid = nij.filter(n => /ineffective|negative/i.test(n.rating || "")).slice(0, 4)
      .map(n => ({ ...n, ref: cite("nij:" + n.url + n.title, { text: `National Institute of Justice. CrimeSolutions ${n.type} profile: ${n.title}. Rated: ${n.rating}.`, link: n.url }) }));
    // YEF Toolkit (UK): strands with an impact rating first, harmful ones listed separately
    const yefRef = y => cite("yef:" + y.url, { text: `Youth Endowment Fund (${new Date().getFullYear()}). YEF Toolkit: ${y.title}. Impact: ${y.impact}; evidence quality: ${y.evidence}; cost: ${y.cost}.`, link: y.url });
    const yefAll = kb.file.yef || [];
    const yef = yefAll.filter(y => /HIGH|MODERATE/.test(y.impact || "")).slice(0, 6).map(y => ({ ...y, ref: yefRef(y) }));
    const yefAvoid = yefAll.filter(y => /HARMFUL/.test(y.impact || "")).map(y => ({ ...y, ref: yefRef(y) }));
    const cpted = (kb.file.cpted.length ? kb.file.cpted : kb.cpted.top).slice(0, 5)
      .map(r => ({ ...r, ref: cite("cpted:" + r.id, { text: r.reference, link: r.link }) }));

    /* ---- Assessment ---- */
    const others = d.wardRows.filter(r => !d.areaWards.includes(r.code)).sort((x, y) => y.count - x.count).slice(0, 5);
    const assess = [
      `Monthly: count ${cl} in ${d.name} on police.uk and force systems against the baseline of ${F(a.count / per.n, 1)} a month, and against ${d.cmpName} (${F(c.count / per.n, 0)} a month).`,
      `Check for displacement to nearby areas${others.length ? `, for example ${others.map(r => `${r.name} (${F(r.count)} in the baseline period)`).join(", ")}` : ""}, and for a diffusion of benefits.`,
      "Record what was done, when and by whom in the action table, so changes can be linked to actions.",
      "Ask residents, victims and partners whether things have improved (surveys, community meetings).",
    ];

    plan.scholar = ODIN.scholar(crime, d);
    Object.assign(plan, { refs, scanning: { intro: s, police, partner, community, tried }, profileTable, iodTable, iodText,
      corr, tri, hyp, partners: (PARTNERS[crime] || []).concat(PARTNERS_BASE), smart, resp, law, good, avoid, yef, yefAvoid, cpted,
      assess, roles: TRIANGLE_ROLES, refsUsed: { policeRef, censusRef, popRef, iodRef, geoRef } });
    return plan;
  };

  /* ---------------- charts (SVG) ---------------- */
  function lineChart(d) {
    const W = 860, H = 240, m = { l: 46, r: 16, t: 12, b: 34 };
    const aS = d.trend.areaRate || d.trend.area, cS = d.trend.cmpRate || d.trend.cmp;
    const n = aS.length, max = Math.max(...aS, ...cS) * 1.12 || 1;
    const x = i => m.l + i * (W - m.l - m.r) / (n - 1), y = v => H - m.b - v / max * (H - m.t - m.b);
    const path = s => s.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
    const ticks = [0, .25, .5, .75, 1].map(t => t * max);
    const sel = d.per.idx;
    let g = `<rect x="${x(sel[0]) - 4}" y="${m.t}" width="${x(sel[sel.length - 1]) - x(sel[0]) + 8}" height="${H - m.t - m.b}" fill="#f3e6cf"/>`;
    g += ticks.map(t => `<g class="grid"><line x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/></g><text x="${m.l - 6}" y="${y(t) + 4}" text-anchor="end">${F(t, t < 1 ? 2 : 1)}</text>`).join("");
    g += d.months.map((mo, i) => i % 3 === 0 ? `<text x="${x(i)}" y="${H - m.b + 16}" text-anchor="middle">${ODIN.monthLabel(mo)}</text>` : "").join("");
    g += `<path d="${path(cS)}" fill="none" stroke="var(--series-2)" stroke-width="2"/>`;
    g += `<path d="${path(aS)}" fill="none" stroke="var(--series-1)" stroke-width="2"/>`;
    g += aS.map((v, i) => `<rect class="hit" x="${x(i) - (W / n) / 2}" y="${m.t}" width="${W / n}" height="${H - m.t - m.b}" fill="transparent" data-tip="${esc(ODIN.monthLabel(d.months[i]))}: ${esc(d.name)} ${F(d.trend.area[i])} (${F(aS[i], 2)} per 1,000); ${esc(d.cmpName)} ${F(cS[i], 2)} per 1,000"/>`).join("");
    return `<div class="chart-legend"><span style="--c:var(--series-1)">${esc(d.name)}</span><span style="--c:var(--series-2)">${esc(d.cmpName)}</span><span style="--c:#f3e6cf">Report period</span></div>` +
      `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly ${esc(ODIN.crimeName(d.sel.crime))} per 1,000 residents">${g}</svg>`;
  }
  function barList(rows, valueKey, fmt, hlCodes) {
    const max = Math.max(...rows.map(r => r[valueKey] || 0)) || 1;
    const W = 860, rowH = 22, H = rows.length * rowH + 6, lab = 250;
    const g = rows.map((r, i) => {
      const w = (r[valueKey] || 0) / max * (W - lab - 90);
      const hl = hlCodes && hlCodes.includes(r.code);
      return `<text x="${lab - 8}" y="${i * rowH + 15}" text-anchor="end" style="${hl ? "font-weight:700;fill:var(--ink)" : ""}">${esc(r.name.length > 36 ? r.name.slice(0, 35) + "…" : r.name)}</text>` +
        `<rect x="${lab}" y="${i * rowH + 4}" width="${Math.max(2, w)}" height="${rowH - 8}" rx="3" fill="${hl ? "var(--accent)" : "var(--series-1)"}" data-tip="${esc(r.name)}: ${F(r.count)} records, ${F(r.rate, 2)} per 1,000"/>` +
        `<text x="${lab + Math.max(2, w) + 6}" y="${i * rowH + 15}">${fmt(r[valueKey])}</text>`;
    }).join("");
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Ranking">${g}</svg>`;
  }
  function decileBar(dec) {
    const W = 520, H = 120, m = 24, bw = (W - 2 * m) / 10, max = Math.max(...dec) || 1;
    const g = dec.map((v, i) => `<rect x="${m + i * bw + 2}" y="${H - 24 - v / max * (H - 40)}" width="${bw - 4}" height="${v / max * (H - 40)}" rx="3" fill="${i < 2 ? "var(--accent)" : "var(--series-1)"}" data-tip="Decile ${i + 1}: ${v} neighbourhoods"/>` +
      `<text x="${m + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle">${i + 1}</text><text x="${m + i * bw + bw / 2}" y="${H - 28 - v / max * (H - 40)}" text-anchor="middle">${v || ""}</text>`).join("");
    return `<svg class="chart" style="max-width:520px" viewBox="0 0 ${W} ${H}" role="img" aria-label="Neighbourhoods by national IMD decile">${g}</svg>` +
      `<p class="hint">Neighbourhoods (LSOAs) in each national IMD decile: 1 = most deprived 10% in England.</p>`;
  }

  /* ---------------- HTML rendering ---------------- */
  const sup = n => n ? `<sup class="ref"><a href="#ref-${n}">[${n}]</a></sup>` : "";
  const supText = t => esc(t).replace(/\[(\d+)\]/g, (_, n) => sup(Number(n)));
  const table = t => `<table class="data"><thead><tr>${t.head.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>` +
    t.rows.map(r => `<tr class="${r[3] === "Higher" ? "hl" : ""}">${r.map((v, i) => `<td>${i === 3 && v ? `<span class="flag ${v === "Lower" ? "low" : ""}">${esc(v)}</span>` : esc(v)}</td>`).join("")}</tr>`).join("") +
    `</tbody></table>`;
  const evid = (items, cls = "") => items.length ? `<ul class="evidence">${items.map(x => `<li class="${cls}"><div class="q">“${esc(x.text)}”</div><div class="src">${esc(shortRef(x))}${x.page ? `, p. ${x.page}` : ""} ${sup(x.ref)}</div></li>`).join("")}</ul>`
    : `<p class="hint">No matching passages in the Knowledge Base.</p>`;
  let CAT = null;
  const shortRef = x => { const doc = CAT && CAT.docs[x.doc]; return doc ? doc.title : ""; };

  ODIN.R = { esc, profileRows, iodBlock, IOD, table, sup, supText, decileBar, chg, cmpWord };
  const tooltips = out => {
    let tip = document.querySelector(".tooltip");
    if (!tip) { tip = document.createElement("div"); tip.className = "tooltip"; tip.hidden = true; document.body.appendChild(tip); }
    out.querySelectorAll("[data-tip]").forEach(el => {
      el.addEventListener("mousemove", e => { tip.hidden = false; tip.textContent = el.dataset.tip; tip.style.left = e.clientX + 12 + "px"; tip.style.top = e.clientY + 12 + "px"; });
      el.addEventListener("mouseleave", () => { tip.hidden = true; });
    });
  };
  ODIN.R.tooltips = tooltips;

  ODIN.renderReport = function (out, d, kb) {
    CAT = kb.cat;
    if (d.noData) { out.innerHTML = `<p class="note">${esc(d.noData)}</p>`; return; }
    const plan = ODIN.buildPlan(d, kb);
    plan.ref = ODIN.makeRef("OSARA");
    ODIN.lastPlan = plan;
    ODIN.logReport(plan.ref, "OSARA", d);
    const a = d.a, c = d.c;
    const tiles = [
      [F(a.count), `${plan.cname} records, ${plan.period}`],
      [F(a.rate, 2), `per 1,000 residents (${d.cmpName}: ${F(c.rate, 2)})`],
      [a.prev != null ? `${chg(a.count, a.prev) >= 0 ? "+" : ""}${F(chg(a.count, a.prev), 0)}%` : "–", `on the previous ${d.per.n} months`, chg(a.count, a.prev)],
      d.per.n !== 12 && [a.yearAgo != null ? `${chg(a.count, a.yearAgo) >= 0 ? "+" : ""}${F(chg(a.count, a.yearAgo), 0)}%` : "–", "on the same months a year earlier", chg(a.count, a.yearAgo)],
      [P(a.share), `of all crime and ASB (${d.cmpName}: ${P(c.share)})`],
    ].filter(Boolean);
    const rankRows = (d.level === "force" ? d.subs : d.wardRows.filter(r => d.level === "ward" || d.areaWards.includes(r.code)))
      .filter(r => r.rate != null).sort((x, y) => y.rate - x.rate);
    const rankLabel = d.level === "force" ? "Local authorities" : d.level === "la" ? `Wards in ${d.name}` : `Wards in ${d.laName}`;
    const iod = d.prof && d.prof.iod;
    const r = plan.refsUsed;
    out.innerHTML = `
      <div class="report-head">
        <div><p class="eyebrow">OSARA problem management plan</p><h2>${esc(plan.title)}</h2>
          <p class="ref-no">Reference <strong>${esc(plan.ref)}</strong> · <a href="${esc(ODIN.evaluateUrl(plan.ref))}" target="_blank" rel="noopener">Evaluate this intervention when it ends</a></p>
          <p class="sub">${esc(plan.period)} · ${esc({ force: "Force", la: "Local authority", ward: "Ward" }[d.level])} report compared with ${esc(d.cmpName)} · built ${esc(plan.date)}</p></div>
        <div class="report-actions"><button class="primary" id="export-word">Export to Word (OSARA Plan v5)</button>
          <button class="secondary" onclick="window.print()">Print</button></div>
      </div>
      <p class="note">ODIN fills the plan with open data and its Knowledge Base. Add police and partner information, test the hypotheses and agree actions with partners before you rely on it. Numbers in square brackets link to the references at the end.</p>

      <h3>Objective setting: Scanning</h3>
      <p class="guide">Identify and describe the problem using data from a specified period, and check what has been tried before.</p>
      <div class="stats">${tiles.map(t => `<div class="stat"><div class="v ${t[2] == null ? "" : t[2] > 2 ? "up" : t[2] < -2 ? "down" : "flat"}">${esc(t[0])}</div><div class="l">${esc(t[1])}</div></div>`).join("")}</div>
      ${plan.scanning.intro.map(p => `<p>${supText(p)}</p>`).join("")}
      <h4>Monthly ${esc(plan.cname.toLowerCase())} per 1,000 residents</h4>${lineChart(d)}
      <h4>${esc(rankLabel)}, ranked by ${esc(plan.cname.toLowerCase())} per 1,000 residents</h4>
      ${rankRows.length ? barList(rankRows.slice(0, 15), "rate", v => F(v, 2), d.sel.ward ? [d.sel.ward] : []) : "<p class='hint'>No sub-areas.</p>"}
      ${rankRows.length > 15 ? `<p class="hint">Showing the top 15 of ${rankRows.length}.</p>` : ""}
      <h4>Police, partner and community data to add</h4>
      <ul><li>${esc(plan.scanning.police[0])}</li><li>${esc(plan.scanning.partner[0])}</li><li>${esc(plan.scanning.community[0])}</li></ul>
      <h4>What has been tried before (ODIN Knowledge Base)</h4>
      <ul class="evidence">${plan.scanning.tried.map(t => `<li><div class="q">${esc(t.text)}</div><div class="src">${esc(t.folder)} ${sup(t.ref)}</div></li>`).join("")}</ul>

      <h3>Analysis</h3>
      <p class="guide">Why is this happening here? Consider the offender, the place and the victim or target.</p>
      <h4>Who lives here: area profile</h4>
      <p>Population ${F(d.pop)} (mid-${esc(d.popYear)} estimate) ${sup(r.popRef)}. Census 2021 characteristics compared with ${esc(d.cmpName)}; rows marked <span class="flag">Higher</span> or <span class="flag low">Lower</span> differ by 20% or more. ${sup(r.censusRef)}</p>
      ${table(plan.profileTable)}
      <h4>Deprivation</h4>
      ${plan.iodText.map(p => `<p>${supText(p)}</p>`).join("")}
      ${iod ? decileBar(iod.imd_deciles) + table(plan.iodTable) : ""}
      <h4>What research says about these characteristics</h4>
      ${plan.corr.length ? `<ul>${plan.corr.map(x => `<li>${esc(x.text)} ${x.refs.map(sup).join("")}</li>`).join("")}</ul>` : `<p class="hint">No characteristic stands out from ${esc(d.cmpName)} by 20% or more.</p>`}
      <h4>Problem analysis triangle</h4>
      <div class="tri">
        <div class="box"><strong>Offender</strong>${evid(plan.tri.offender)}<p><em>Handler:</em> ${esc(plan.roles.handler)}</p><p><em>Supercontroller:</em> ${esc(plan.roles.superHandler)}</p></div>
        <div class="box"><strong>Place</strong>${evid(plan.tri.place)}<p><em>Manager:</em> ${esc(plan.roles.manager)}</p><p><em>Supercontroller:</em> ${esc(plan.roles.superManager)}</p></div>
        <div class="box"><strong>Target / victim</strong>${evid(plan.tri.victim)}<p><em>Guardian:</em> ${esc(plan.roles.guardian)}</p><p><em>Supercontroller:</em> ${esc(plan.roles.superGuardian)}</p></div>
      </div>
      <h4>Hypotheses to test</h4>
      <ol>${plan.hyp.map(h => `<li>${esc(h)}</li>`).join("")}</ol>

      <h3>Partners</h3>
      <ul>${plan.partners.map(p => `<li>${esc(p)}</li>`).join("")}</ul>

      <h3>Objective (SMART)</h3>
      <table class="data"><tbody>${Object.entries(plan.smart).map(([k, v]) => `<tr><td><strong>${k[0].toUpperCase() + k.slice(1)}</strong></td><td style="text-align:left">${supText(v)}</td></tr>`).join("")}</tbody></table>

      <h3>Response (4P)</h3>
      <p class="guide">What will your and your partners' responses look like? Evidence from the Knowledge Base for each strand.</p>
      <div class="p4">
        <div class="box"><strong>Pursue</strong>${evid(plan.resp.pursue)}
          <p><strong>Legislation and powers</strong></p>${plan.law.length ? `<ul class="evidence">${plan.law.map(l => `<li class="law"><div class="q"><strong>${esc(l.act)}, s.${esc(l.section)} ${esc(l.heading)}.</strong> ${esc(l.text)}</div><div class="src">${sup(l.ref)}</div></li>`).join("")}</ul>` : "<p class='hint'>No legislation linked.</p>"}</div>
        <div class="box"><strong>Protect</strong>${evid(plan.resp.protect)}</div>
        <div class="box"><strong>Prevent</strong>${evid(plan.resp.prevent)}
          <p><strong>Crime Prevention Through Environmental Design</strong></p>
          <ul class="evidence">${plan.cpted.map(x => `<li><div class="q">${esc(x.reference)}${x.abstract ? `<br><small>${esc(x.abstract)}</small>` : ""}</div><div class="src">${(x.principles || []).join(", ")} ${sup(x.ref)}</div></li>`).join("")}</ul></div>
        <div class="box"><strong>Prepare</strong>${evid(plan.resp.prepare)}</div>
      </div>
      <h4>Rated programmes and practices (NIJ CrimeSolutions)</h4>
      ${plan.good.length ? `<ul class="evidence">${plan.good.map(n => `<li class="nij"><div class="q"><span class="rating ${esc((n.rating || "").split(/[ |]/)[0])}">${esc(n.rating)}</span> <strong>${esc(n.title)}</strong> (${esc(n.type)}). ${esc(n.summary)}</div><div class="src">${sup(n.ref)}</div></li>`).join("")}</ul>` : "<p class='hint'>No rated programmes linked to this crime type.</p>"}
      ${plan.avoid.length ? `<p><strong>Rated as not working, or harmful</strong></p><ul class="evidence">${plan.avoid.map(n => `<li><div class="q"><span class="rating ${esc((n.rating || "").replace(/ \|.*/, "").replace(/ /g, "-"))}">${esc(n.rating)}</span> <strong>${esc(n.title)}</strong>. ${esc(n.summary)}</div><div class="src">${sup(n.ref)}</div></li>`).join("")}</ul>` : ""}

      <h4>What works for children and young people (YEF Toolkit, UK)</h4>
      ${plan.yef.length ? `<ul class="evidence">${plan.yef.map(y => `<li class="nij"><div class="q"><span class="rating Effective">Impact: ${esc(y.impact)}</span> <strong>${esc(y.title)}</strong>. ${esc(y.summary)} <small>Evidence quality ${esc(y.evidence)}; cost ${esc(y.cost)}.</small></div><div class="src">${sup(y.ref)}</div></li>`).join("")}</ul>` : "<p class='hint'>No YEF Toolkit strands linked to this crime type.</p>"}
      ${plan.yefAvoid.length ? `<p><strong>Rated as harmful by YEF</strong></p><ul class="evidence">${plan.yefAvoid.map(y => `<li><div class="q"><span class="rating Negative">Impact: ${esc(y.impact)}</span> <strong>${esc(y.title)}</strong>. ${esc(y.summary)}</div><div class="src">${sup(y.ref)}</div></li>`).join("")}</ul>` : ""}

      <h3>Assessment</h3>
      <ul>${plan.assess.map(x => `<li>${esc(x)}</li>`).join("")}</ul>

      ${ODIN.scholarHTML(plan.scholar, esc)}

      <h3 id="refs">References</h3>
      <ol class="refs">${plan.refs.map((x, i) => `<li id="ref-${i + 1}">${esc(x.text)}${x.link ? ` <a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.link.length > 70 ? x.link.slice(0, 70) + "…" : x.link)}</a>` : ""}${x.folder ? ` <em>(ODIN Knowledge Base: ${esc(x.folder)})</em>` : ""}</li>`).join("")}</ol>`;
    tooltips(out);
    ODIN.wireCopy(out);
    out.querySelector("#export-word").addEventListener("click", async ev => {
      const btn = ev.currentTarget;
      btn.disabled = true; btn.textContent = "Building the Word document…";
      try {
        await ODIN.exportDocx(plan, d);
        btn.textContent = "Export to Word (OSARA Plan v5)";
      } catch (e) { console.error(e); btn.textContent = "Word export failed: " + e.message; }
      btn.disabled = false;
    });
  };
})();
