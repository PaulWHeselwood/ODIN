# ODIN – Open Data Intelligent Network

ODIN is an evidence-based policing tool. It turns open crime, census and deprivation data and a curated Knowledge Base into a populated **OSARA Problem Management Plan (v5)** that downloads as a Word document.

**Live site:** https://paulwheselwood.github.io/ODIN/

## What it does

1. **Crime.** Choose one of the 14 police.uk categories, including anti-social behaviour.
2. **Time.** Choose the last 3, 6 or 12 months, or a custom range within the last 24 months.
3. **Place.** Choose a Police Force Area, then a Local Authority, then a Ward. You can pick from the lists or by clicking the choropleth map. A report can run at any of the three levels:
   - Force: compared with England and Wales.
   - Local authority or ward: compared with its force.
4. **Knowledge.** Reports draw only on ODIN's Knowledge Base. Everything is cited and runs in the browser with no API keys.
5. **OSARA plan.** The plan has these parts:
   - Scanning baseline, with rates, trend, seasonality and ward concentration.
   - Census 2021 area profile.
   - IMD, IDACI and IDAOPI 2025.
   - The research on area correlates.
   - Problem analysis triangle evidence.
   - Hypotheses, partners and a SMART objective.
   - 4P responses with legislation, CPTED, NIJ-rated programmes and assessment measures.
   - A numbered reference list.

   **Export to Word** fills the official OSARA Plan v5 template (`docs/assets/osara-plan-v5.docx`).

### New Build Research Report

The **New Build Research** tile sits below the crime types. It produces a separate report for planning and designing a new development, outside the OSARA plan. For the chosen force area, local authority or ward, the report covers:

- who lives there: Census 2021 and IMD/IDACI/IDAOPI against the comparator
- the rate of every crime and ASB category against the comparator
- design considerations. Each one is triggered by a crime type or population characteristic that stands out, and is backed by passages from the Secured by Design and other design guides and by CPTED research.
- the eight CPTED principles with their evidence
- a search across all 1,544 CPTED publications and the design-guide passages, where users can add items to the report

The report exports to its own Word document.

The Knowledge Base browser is at `kb.html`.

## Data sources

| Data | Source | Notes |
|---|---|---|
| Street-level crime and ASB | [data.police.uk](https://data.police.uk/data/archive/) bulk archive | 24 months. Placed by 2021 LSOA. British Transport Police excluded. Greater Manchester Police has published no data since 2019. |
| Boundaries and lookups | [ONS Open Geography Portal](https://geoportal.statistics.gov.uk/) | LSOA 2021 → Ward (May 2026, best fit) → LAD → Police Force Area |
| Population | Nomis, ONS mid-2025 LSOA estimates | Used for rates per 1,000 |
| Census 2021 | Nomis TS tables (age, households, economic activity, qualifications, health, ethnicity, country of birth, tenure, accommodation, cars) | Aggregated from LSOA |
| Deprivation | English Indices of Deprivation 2025 (MHCLG), File 7 | Population-weighted scores and ranks for wards, LAs and forces. **England only:** Welsh areas show no IMD. |
| Youth violence prevention evidence | [Youth Endowment Fund Toolkit](https://youthendowmentfund.org.uk/toolkit/) | 44 strands with impact, evidence quality and cost in `knowledge-base/YEF Toolkit`. Ratings and links only; the content is © YEF. |
| Rated programmes and practices | [NIJ CrimeSolutions](https://crimesolutions.ojp.gov/) | 815 profiles of approaches and interventions in `knowledge-base/NIJ CrimeSolutions`. The 13 that evaluate a US law, statute or sentencing rule are left out because they don't apply in the UK. |
| CPTED literature | Web of Science, Scopus and the 1975–2010 CPTED bibliography, enriched with [OpenAlex](https://openalex.org/) | 1,544 publications in `knowledge-base/CPTED` |
| Crime correlates | UK studies listed in Ellis, Farrington & Hoskin, *Handbook of Crime Correlates* (2nd ed.) | Only the original studies are cited. Summaries are ODIN's own wording. |

Contains public sector information licensed under the Open Government Licence v3.0. Contains OS data © Crown copyright and database right. Map tiles © OpenStreetMap contributors.

## Knowledge Base

The Knowledge Base has eight folders:

- College of Policing - NPCC Guidance
- Concepts and Models
- ASU POP Problem Specific Guides
- Legislation
- Police CPI Guides
- What works papers
- CPTED
- NIJ CrimeSolutions

The source PDFs are **not published in this repository** because many are under copyright. The site only uses derived indexes in `docs/kb/`, which hold titles, references, links and short cited passages with page numbers. To rebuild the indexes, point `KB_ROOT` at a local copy of the folders.

## Repository layout

```
docs/                 GitHub Pages site (static; no build step needed to serve)
  index.html, kb.html, style.css, js/   app, report builder, Word export
  data/geo|crime|context/               prepared data per force
  kb/                                   Knowledge Base indexes per crime type
  vendor/                               Leaflet 1.9.4, JSZip 3.10.1
build/                Python scripts that prepare docs/data and docs/kb
knowledge-base/       Built folders: NIJ CrimeSolutions, CPTED catalogue, crime correlates
```

## Rebuilding the data

Use Python 3.11+. `pdftotext` (poppler) is needed for the Knowledge Base.

```bash
python3 build/build_geography.py                  # ONS boundaries and lookups
curl -L -o archive.zip https://data.police.uk/data/archive/latest.zip
python3 build/build_crime.py archive.zip          # crime counts (24 months)
python3 build/build_context.py                    # population, Census 2021, IoD 2025
python3 build/build_nij.py                        # NIJ CrimeSolutions folder
python3 build/build_yef.py                        # YEF Toolkit folder
CPTED_SOURCES=/path/to/CPTED python3 build/build_cpted.py
python3 build/build_correlates.py /path/to/handbook.txt
KB_ROOT=/path/to/knowledge-base python3 build/build_kb.py
KB_ROOT=/path/to/knowledge-base python3 build/build_newbuild.py   # New Build Research indexes
```

Downloads are cached in `.cache/`, which is not committed. Serve locally with `cd docs && python3 -m http.server`.

## Report references and the private report log

Every OSARA plan gets a reference such as `OSARA-20261219-1342-K7QM`, and every New Build report one such as
`NBR-20261219-1342-3HXA`. The reference appears on screen, in the Word export and in the file name.
If `logUrl` is set in `docs/js/config.js`, each report also adds one row (reference, date, report type, crime, area,
force, period; nothing about the user) to a private Google Sheet. Setup: `tools/report-log/README.md`.

`evaluate.html` lets users record, against that reference, what they did and how well it worked (EMMIE, Magenta Book,
Green Book value for money with Home Office unit costs of crime) and how useful ODIN was. Evaluations go to an
Evaluations tab in the same private Sheet.

## Monthly updates

A GitHub Action (`.github/workflows/monthly-update.yml`) runs `build/monthly_update.py` on the 25th of each month. You can also start it from the repository's **Actions** tab with **Run workflow**. Each run does the following:

- **police.uk:** rebuilds the crime data when a newer month has been published.
- **ONS:** rebuilds the area profiles when a newer mid-year population estimate is available. Census 2021 and IoD 2025 are fixed releases.
- **NIJ CrimeSolutions and the YEF Toolkit:** re-reads both and records new, removed and re-rated items.
- **CPTED:** adds new publications from OpenAlex.
- **College of Policing:** lists new publications from OpenAlex. The College website blocks automated checks, so the summary links to the Crime Reduction Toolkit for a manual look.
- **Indexes:** refreshes the site's Knowledge Base indexes, then commits the changes. The summary is saved in `updates/` and opened as a GitHub issue.

New guidance PDFs are not downloaded automatically. Add them to the Knowledge Base folders, then rebuild with `build_kb.py` and `build_newbuild.py`.

## Known limitations

- There is no deprivation data for Wales. The Welsh Index of Multiple Deprivation is a different index and is not yet linked.
- Greater Manchester Police publishes no street-level data, so GMP areas show no crime figures.
- police.uk locations are anonymised to snap points. Ward totals use best-fit LSOAs, so small wards may differ from force figures. Only 5 of the City of London's 25 wards have a best-fit LSOA.
- Fifteen NIJ profiles were withdrawn from CrimeSolutions. They link to the listing page.
- Knowledge Base passages are matched automatically. Always read the source before acting on it.
