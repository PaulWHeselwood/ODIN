/**
 * ODIN report log: Google Apps Script web app.
 * Each time someone builds a report, the ODIN site posts one row here. The Sheet stays private:
 * this script only accepts new rows and never returns the Sheet's contents.
 * Setup: see README.md in this folder.
 */
const SHEET_NAME = "Reports";
const EVAL_SHEET = "Evaluations";
// [field sent by evaluate.html, column heading]
const EVAL_COLUMNS = [
  ["ref", "Reference"], ["submitted", "Submitted (UTC)"], ["reportType", "Report type"], ["crime", "Crime type"], ["place", "Area"],
  ["role", "Role"], ["responses", "Response type"], ["description", "What was done"], ["start", "Started"], ["end", "Ended"], ["partners", "Partners"],
  ["effect", "EMMIE Effect: result"], ["method", "How effect was measured"], ["smsLevel", "Maryland SMS"], ["otherResults", "Other results"],
  ["checkMonths", "ODIN check: months each side"], ["checkBefore", "ODIN check: before"], ["checkAfter", "ODIN check: after"],
  ["checkAreaChange", "ODIN check: area change %"], ["checkComparison", "ODIN check: comparison"], ["checkComparisonChange", "ODIN check: comparison change %"],
  ["ownBefore", "Own figures: before"], ["ownAfter", "Own figures: after"],
  ["mechanisms", "EMMIE Mechanism"], ["mechanismText", "Mechanism notes"], ["moderators", "EMMIE Moderators"],
  ["delivered", "EMMIE Implementation: delivered"], ["helped", "What helped"], ["hindered", "What got in the way"],
  ["costCash", "Cost £"], ["staffHours", "Staff hours"], ["hourRate", "£ per hour"], ["totalCost", "Total cost £"],
  ["crimesAvoided", "Crimes avoided"], ["unitCost", "HO unit cost £ (2015/16)"], ["benefit", "Estimated benefit £"], ["benefitPerPound", "Benefit per £1"],
  ["recommend", "Recommend?"], ["lesson", "Lesson for others"],
  ["odinRating", "ODIN usefulness (1-5)"], ["odinParts", "ODIN parts that helped"], ["timeSaved", "Time saved"], ["odinComments", "ODIN comments"],
  ["refKnown", "Reference in Reports log?"],
];
const COLUMNS = ["Reference", "Created (UTC)", "Report type", "Crime type", "Level", "Area", "Area code",
                 "Local authority", "Force", "Data from", "Data to", "Months"];

function doPost(e) {
  try {
    const r = JSON.parse(e.postData.contents);
    if (!/^(OSARA|NBR)-\d{8}-\d{4}-[A-Z0-9]{4}$/.test(String(r.ref))) return out_("ignored");
    const clip = (v, n) => {
      const t = String(v == null ? "" : v).slice(0, n || 200);
      return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : t.replace(/^[=+\-@]/, "'$&");   // numbers stay numbers; no formulas
    };
    if (r.kind === "evaluation") return logEvaluation_(r, clip);
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const sh = sheet_();
      sh.appendRow([r.ref, r.created, r.type, r.crime, r.level, r.area, r.areaCode, r.localAuthority, r.force,
                    r.from, r.to, r.months].map(v => clip(v)));
    } finally { lock.releaseLock(); }
    return out_("ok");
  } catch (err) {
    return out_("error");
  }
}

function logEvaluation_(r, clip) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const reports = sheet_().getRange("A:A").getValues().map(x => x[0]);
    r.refKnown = reports.indexOf(r.ref) >= 0 ? "Yes" : "No";
    const sh = namedSheet_(EVAL_SHEET, EVAL_COLUMNS.map(c => c[1]));
    sh.appendRow(EVAL_COLUMNS.map(c => clip(r[c[0]], 2000)));
  } finally { lock.releaseLock(); }
  return out_("ok");
}

function namedSheet_(name, headings) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(headings);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headings.length).setFontWeight("bold").setWrap(true);
  }
  return sh;
}

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(COLUMNS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, COLUMNS.length).setFontWeight("bold");
  }
  return sh;
}

function out_(msg) {
  return ContentService.createTextOutput(msg).setMimeType(ContentService.MimeType.TEXT);
}

/** Run once from the editor to check the Sheet is set up (adds a TEST row you can delete). */
function testLog() {
  doPost({ postData: { contents: JSON.stringify({ ref: "OSARA-20260101-0000-TEST", created: new Date().toISOString(),
    type: "OSARA", crime: "Burglary", level: "Local authority", area: "Test", areaCode: "E00000000",
    localAuthority: "Test", force: "Test", from: "2025-11", to: "2026-10", months: 12 }) } });
}
