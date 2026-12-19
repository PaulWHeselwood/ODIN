# ODIN report log (private Google Sheet)

Every OSARA plan and New Build Research Report gets a unique reference, for example
`OSARA-20261219-1342-K7QM` or `NBR-20261219-1342-3HXA` (date and time it was built, plus four random characters).
The reference shows under the report title, in the Word export (Title of Project and above the references)
and in the file name.

When `logUrl` is set in `docs/js/config.js`, the site also sends one row per report to a Google Sheet that only
you can open. The row says **what** the report covered, never **who** made it:

| Reference | Created (UTC) | Report type | Crime type | Level | Area | Area code | Local authority | Force | Data from | Data to | Months |

## Set up (about 5 minutes, once)

1. Create a new Google Sheet in your Google Drive, for example "ODIN report log". Keep it private.
2. In the Sheet choose **Extensions → Apps Script**. Delete the sample code and paste in everything from `Code.gs`. Save.
3. Optional check: pick `testLog` in the function list and press **Run**. Google asks you to authorise the script
   (it only needs access to this Sheet). A "Reports" tab appears with one TEST row, which you can delete.
4. Choose **Deploy → New deployment → Select type: Web app**.
   - Description: ODIN report log
   - Execute as: **Me**
   - Who has access: **Anyone** (this lets the public site add rows; it does not let anyone read the Sheet)
   Press **Deploy** and copy the **Web app URL** (it ends in `/exec`).
5. Put that URL into `docs/js/config.js` as `logUrl: "https://script.google.com/macros/s/…/exec"`, commit and push
   (or send it to Claude to do). Reports built from then on appear in the Sheet within a few seconds.

## Good to know

- The Sheet's contents are never published. The script only appends rows and returns "ok".
- The web app URL is visible in the site's source, so someone could in theory post fake rows. The script only
  accepts rows with a valid ODIN reference and blocks spreadsheet formulas. If junk ever appears, create a new
  deployment, update `logUrl` and delete the old deployment.
- If you edit `Code.gs` later, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.
- To switch logging off, set `logUrl: ""`.

## Evaluations (evaluate.html)

When an intervention ends, users open `evaluate.html` (linked from every OSARA report and its Word export, with the reference
filled in) and answer a short form built on EMMIE, the Magenta Book and the Green Book. If the report was built on the
same device, ODIN compares recorded crime before and after against the force (or England and Wales) trend and estimates
value for money using Home Office unit costs of crime (Heeks et al., 2018, 2015/16 prices).

Each evaluation adds one row to an **Evaluations** tab in the same private Sheet, with a column saying whether the
reference is in the Reports log. Nothing is published.

**After updating `Code.gs`:** paste the new version into the Apps Script editor, save, then choose
**Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. The web app URL stays the same.
