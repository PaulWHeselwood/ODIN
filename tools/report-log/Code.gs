/**
 * ODIN report log: Google Apps Script web app.
 * Each time someone builds a report, the ODIN site posts one row here. The Sheet stays private:
 * this script only accepts new rows and never returns the Sheet's contents.
 * Setup: see README.md in this folder.
 */
const SHEET_NAME = "Reports";
const COLUMNS = ["Reference", "Created (UTC)", "Report type", "Crime type", "Level", "Area", "Area code",
                 "Local authority", "Force", "Data from", "Data to", "Months"];

function doPost(e) {
  try {
    const r = JSON.parse(e.postData.contents);
    if (!/^(OSARA|NBR)-\d{8}-\d{4}-[A-Z0-9]{4}$/.test(String(r.ref))) return out_("ignored");
    const clip = v => String(v == null ? "" : v).slice(0, 200).replace(/^[=+\-@]/, "'$&");  // no formulas
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const sh = sheet_();
      sh.appendRow([r.ref, r.created, r.type, r.crime, r.level, r.area, r.areaCode, r.localAuthority, r.force,
                    r.from, r.to, r.months].map(clip));
    } finally { lock.releaseLock(); }
    return out_("ok");
  } catch (err) {
    return out_("error");
  }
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
