#!/usr/bin/env python3
"""Build the CPTED folder of ODIN's Knowledge Base from the bibliographies in it.

Inputs (the CPTED folder of the Knowledge Base; set CPTED_SOURCES to its path):
  CPTED_bibliography_weblinks 4.xlsx       the 1975-2010 bibliography (Michael, Saville & Warren
                                           2012), one row per publication with its citation
  Scopus - 2011 to 2026 CPTED.csv          Scopus export, 2011-2026
  Web of Science - 2011 to 2026 CPTED.xlsx Web of Science export (with abstracts), 2011-2026

Every record is matched in OpenAlex (open scholarly index, CC0) by DOI, or by title and year
when it has no DOI, to add the abstract, open-access full-text links, concepts and citations.
Records are de-duplicated (DOI, then normalised title), tagged with the CPTED principles and
crime types they discuss, and written to:

  knowledge-base/CPTED/catalogue.json   one entry per publication, with its full reference
  knowledge-base/CPTED/CPTED catalogue.md   a readable, referenced list by principle

  python3 build/build_cpted.py [--no-openalex]
"""
import argparse
import csv
import json
import os
import re
import sys
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ROOT, get, save_json  # noqa: E402

KB = os.path.join(ROOT, "knowledge-base", "CPTED")
SRC = os.environ.get("CPTED_SOURCES", "/mnt/project-files/CPTED")
OPENALEX = "https://api.openalex.org/works"

PRINCIPLES = {
    "Natural surveillance": r"surveillan|lighting|visib|sightline|street light|cctv|eyes on the street|lighting",
    "Access control": r"access control|gat(ed|ing)|alley|permeab|cul-de-sac|road closure|street closure|barrier",
    "Territoriality / defensible space": r"territorial|defensible space|ownership|boundar",
    "Maintenance and image": r"maintenance|broken windows|incivilit|disorder|graffiti|vandal|image",
    "Activity support": r"activity support|land use|mixed use|place-?making|public space|park",
    "Target hardening": r"target harden|lock|door|window|secured by design|security standard|alarm",
    "Second-generation CPTED": r"second generation|2nd generation|social cohesion|connectivity|community culture|threshold capacity",
    "Third-generation / sustainability": r"third generation|sustainab|green|smart cit",
}
CRIMES = {
    "burglary": r"burglar|break-?in|housebreak",
    "robbery": r"robber|mugging",
    "vehicle-crime": r"vehicle|car park|parking|auto theft|car crime",
    "violent-crime": r"violen|assault|homicide|sexual|rape|harass|women'?s safety",
    "anti-social-behaviour": r"anti-?social|incivilit|disorder|nuisance|loiter",
    "criminal-damage-arson": r"vandal|graffiti|criminal damage|arson",
    "drugs": r"drug|narcotic",
    "shoplifting": r"shoplift|retail|store",
    "bicycle-theft": r"bicycle|bike",
    "theft-from-the-person": r"pickpocket|theft from the person|bag snatch",
    "other-theft": r"theft|larceny",
    "public-order": r"public order|fear of crime|nighttime economy|night-time economy|bars?\b|pubs?\b",
    "possession-of-weapons": r"weapon|knife|gun\b|firearm",
}


def norm_title(t):
    return re.sub(r"[^a-z0-9]+", " ", (t or "").lower()).strip()


def read_bibliography():
    import openpyxl
    out = []
    wb = openpyxl.load_workbook(os.path.join(SRC, "CPTED_bibliography_weblinks 4.xlsx"), read_only=True)
    rows = list(wb["CPTED bibliography links"].iter_rows(values_only=True))
    head = [str(h) for h in rows[0]]
    for r in rows[1:]:
        d = dict(zip(head, r))
        if not d.get("Extracted title"):
            continue
        cit = str(d.get("Original citation") or "")
        doi = re.search(r"10\.\d{4,9}/[^\s,;]+", cit)
        out.append({"title": str(d["Extracted title"]).strip(), "authors": str(d.get("Authors / organisation") or ""),
                    "year": int(d["Year"]) if str(d.get("Year") or "").isdigit() else None,
                    "citation": cit, "doi": doi.group(0).rstrip(".") if doi else None,
                    "url": d.get("URL already in citation") if d.get("URL already in citation") not in (None, "None") else None,
                    "source": "CPTED bibliography 1975-2010 (Michael, Saville & Warren 2012)"})
    return out


def read_scopus():
    out = []
    with open(os.path.join(SRC, "Scopus - 2011 to 2026 CPTED.csv"), encoding="utf-8-sig") as f:
        for d in csv.DictReader(f):
            pages = "-".join(x for x in (d["Page start"], d["Page end"]) if x)
            cit = f"{d['Authors']} ({d['Year']}). {d['Title']}. {d['Source title']}"
            cit += f", {d['Volume']}" if d["Volume"] else ""
            cit += f"({d['Issue']})" if d["Issue"] else ""
            cit += f", {pages}" if pages else ""
            cit += "." + (f" https://doi.org/{d['DOI']}" if d["DOI"] else "")
            out.append({"title": d["Title"], "authors": d["Authors"], "year": int(d["Year"]) if d["Year"].isdigit() else None,
                        "journal": d["Source title"], "doi": d["DOI"] or None, "citation": cit,
                        "cited_by": int(d["Cited by"] or 0), "open_access": d["Open Access"] or None,
                        "type": d["Document Type"], "source": "Scopus export 2011-2026"})
    return out


def read_wos():
    import openpyxl
    out = []
    wb = openpyxl.load_workbook(os.path.join(SRC, "Web of Science - 2011 to 2026 CPTED.xlsx"), read_only=True)
    rows = list(wb.worksheets[0].iter_rows(values_only=True))
    head = [str(h) for h in rows[0]]
    for r in rows[1:]:
        d = {k: ("" if v is None else str(v)) for k, v in zip(head, r)}
        if not d.get("Article Title"):
            continue
        yr = d.get("Publication Year", "")
        cit = f"{d['Authors']} ({yr}). {d['Article Title']}. {d.get('Source Title', '').title()}"
        for k, fmt in (("Volume", ", {}"), ("Issue", "({})")):
            if d.get(k):
                cit += fmt.format(d[k])
        if d.get("Start Page"):
            cit += f", {d['Start Page']}" + (f"-{d['End Page']}" if d.get("End Page") else "")
        cit += "." + (f" https://doi.org/{d['DOI']}" if d.get("DOI") else "")
        out.append({"title": d["Article Title"], "authors": d["Authors"], "year": int(yr) if yr.isdigit() else None,
                    "journal": d.get("Source Title", "").title(), "doi": d.get("DOI") or None, "citation": cit,
                    "abstract": d.get("Abstract") or None,
                    "keywords": [k.strip() for k in (d.get("Author Keywords") or "").split(";") if k.strip()],
                    "cited_by": int(d.get("Times Cited, All Databases") or 0) if (d.get("Times Cited, All Databases") or "").isdigit() else None,
                    "type": d.get("Document Type"), "source": "Web of Science export 2011-2026"})
    return out


def merge(records):
    by_key, out = {}, []
    for r in records:
        keys = [("doi", r["doi"].lower())] if r.get("doi") else []
        keys.append(("t", norm_title(r["title"])))
        hit = next((by_key[k] for k in keys if k in by_key), None)
        if hit is None:
            r["sources"] = [r.pop("source")]
            out.append(r)
            hit = r
        else:
            src = r.pop("source")
            if src not in hit["sources"]:
                hit["sources"].append(src)
            for k, v in r.items():
                if v and not hit.get(k):
                    hit[k] = v
        for k in keys:
            by_key[k] = hit
    return out


def abstract_from_index(inv):
    if not inv:
        return None
    pos = {}
    for w, idx in inv.items():
        for i in idx:
            pos[i] = w
    return " ".join(pos[i] for i in sorted(pos))


def openalex(rec):
    sel = "id,doi,title,publication_year,abstract_inverted_index,open_access,best_oa_location,primary_location,cited_by_count,concepts,authorships"
    try:
        if rec.get("doi"):
            url = f"{OPENALEX}/doi:{urllib.parse.quote(rec['doi'])}"
            w = json.loads(get(url, {"select": sel}, tries=2, timeout=60))
        else:
            q = {"search": rec["title"][:200], "per-page": 3, "select": sel}
            if rec.get("year"):
                q["filter"] = f"publication_year:{rec['year'] - 1}-{rec['year'] + 1}"
            res = json.loads(get(OPENALEX, q, tries=2, timeout=60)).get("results", [])
            want = norm_title(rec["title"])
            w = next((x for x in res if norm_title(x.get("title"))[:60] == want[:60]), None)
        time.sleep(0.12)
    except Exception:
        return rec
    if not w:
        return rec
    rec["openalex"] = w["id"]
    if w.get("doi") and not rec.get("doi"):
        rec["doi"] = w["doi"].replace("https://doi.org/", "")
    rec["abstract"] = rec.get("abstract") or abstract_from_index(w.get("abstract_inverted_index"))
    oa = w.get("open_access") or {}
    best = w.get("best_oa_location") or {}
    rec["is_oa"] = bool(oa.get("is_oa"))
    rec["oa_url"] = best.get("pdf_url") or best.get("landing_page_url") or oa.get("oa_url")
    loc = (w.get("primary_location") or {}).get("source") or {}
    rec["journal"] = rec.get("journal") or loc.get("display_name")
    rec["cited_by"] = max(rec.get("cited_by") or 0, w.get("cited_by_count") or 0)
    rec["concepts"] = [c["display_name"] for c in (w.get("concepts") or [])[:6]]
    return rec


def tag(rec):
    text = " ".join(filter(None, [rec.get("title"), rec.get("abstract"), " ".join(rec.get("keywords") or [])])).lower()
    rec["principles"] = [p for p, rx in PRINCIPLES.items() if re.search(rx, text)]
    rec["crime_types"] = [c for c, rx in CRIMES.items() if re.search(rx, text)]
    rec["link"] = (f"https://doi.org/{rec['doi']}" if rec.get("doi") else None) or rec.get("oa_url") or rec.get("url")
    return rec


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--no-openalex", action="store_true")
    a = p.parse_args()
    raw = read_wos() + read_scopus() + read_bibliography()   # WoS first: it has abstracts
    recs = merge(raw)
    print(f"{len(raw)} records -> {len(recs)} publications after de-duplication")
    if not a.no_openalex:
        with ThreadPoolExecutor(4) as ex:
            recs = list(ex.map(openalex, recs))
        print(f"  OpenAlex matched {sum(1 for r in recs if r.get('openalex'))}, "
              f"{sum(1 for r in recs if r.get('abstract'))} with abstracts, "
              f"{sum(1 for r in recs if r.get('is_oa'))} open access")
    recs = [tag(r) for r in recs]
    recs.sort(key=lambda r: (-(r.get("year") or 0), r["title"]))
    for i, r in enumerate(recs, 1):
        r["id"] = f"CPTED-{i:04d}"
    save_json({"title": "ODIN CPTED catalogue",
               "sources": ["Michael, S. E., Saville, G. & Warren, J. W. (2012). A CPTED bibliography: Publications "
                           "related to urban space, planning, architecture, and crime prevention through environmental "
                           "design, 1975-2010. Utah State University. https://digitalcommons.usu.edu/laep_facpub/65",
                           "Scopus search export, CPTED, 2011-2026", "Web of Science search export, CPTED, 2011-2026",
                           "OpenAlex (CC0) for abstracts and open-access links, https://openalex.org"],
               "built": time.strftime("%Y-%m-%d"), "count": len(recs), "records": recs},
              os.path.join(KB, "catalogue.json"), pretty=True)
    lines = ["# CPTED catalogue", "",
             f"{len(recs)} publications on Crime Prevention Through Environmental Design, 1975 to 2026, "
             "built from the 1975-2010 CPTED bibliography (Michael, Saville & Warren 2012) and Scopus and "
             "Web of Science searches for 2011-2026. Abstracts and open-access links are from OpenAlex.", ""]
    for pr in list(PRINCIPLES) + ["Other / general"]:
        sel = [r for r in recs if (pr in r["principles"]) or (pr == "Other / general" and not r["principles"])]
        lines += [f"## {pr} ({len(sel)})", ""]
        for r in sel:
            oa = " (open access)" if r.get("is_oa") else ""
            lines.append(f"- **{r['id']}** {r['citation'] or r['title']}" + (f" <{r['link']}>" if r.get("link") and r["link"] not in (r["citation"] or "") else "") + oa)
        lines.append("")
    with open(os.path.join(KB, "CPTED catalogue.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    print(f"Wrote {len(recs)} records; principles: " +
          ", ".join(f"{p} {sum(1 for r in recs if p in r['principles'])}" for p in PRINCIPLES))


if __name__ == "__main__":
    main()
