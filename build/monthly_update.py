#!/usr/bin/env python3
"""ODIN's monthly update: refresh the open data and look for new research.

Run once a month by .github/workflows/monthly-update.yml (or by hand). Each step is independent:
a failure is reported and the next step still runs.

  1. police.uk crime data: rebuild when a newer month has been published (downloads the bulk archive)
  2. ONS population: rebuild the area profiles when Nomis has a newer mid-year estimate
  3. NIJ CrimeSolutions: re-read every rated program and practice; report new, removed and re-rated profiles
  4. YEF Toolkit: re-read every strand; report new strands and changed ratings
  5. CPTED: add publications that OpenAlex has indexed since the last check
  6. College of Policing: list new College of Policing publications indexed by OpenAlex (its website blocks
     automated checks, so the What Works Crime Reduction Toolkit itself is flagged for a manual look)
  7. refresh the NIJ, YEF and CPTED parts of the site's Knowledge Base indexes (no PDFs needed)

It writes the summary to updates/<yyyy-mm-dd>.md and docs/data/updates.json. Guidance documents
(PDFs) still have to be added to the Knowledge Base folders by hand; the summary lists candidates.

  python3 build/monthly_update.py [--skip-crime] [--skip-context] [--archive path/to/archive.zip]
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
import traceback
import urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import CACHE, DATA, ROOT, get, load_json, nomis_csv, save_json  # noqa: E402
from build_cpted import OPENALEX, abstract_from_index, norm_title, tag  # noqa: E402

PY = sys.executable
BUILD = os.path.join(ROOT, "build")
KB = os.path.join(ROOT, "knowledge-base")
STATE = os.path.join(DATA, "updates.json")
COP_OPENALEX = "I2801292007"   # College of Policing in OpenAlex
COP_TOOLKIT = "https://www.college.police.uk/research/crime-reduction-toolkit"
DESIGN_RX = re.compile(r"cpted|environmental design|defensible space|designing out crime|secured by design|"
                       r"natural surveillance|situational crime prevention|built environment|urban design|street lighting|"
                       r"target hardening|crime prevention design")
CRIME_RX = re.compile(r"\bcrime|criminal|burglar|offend|disorder|vandal|fear of crime|victimi[sz]|robber|anti-?social")
OFF_TOPIC_RX = re.compile(r"cyber|software|internet of things|\biot\b|\bai\b|quantum|blockchain|wildfire|\bfire\b|network security")
CPTED_QUERY = ('"crime prevention through environmental design" OR CPTED OR "defensible space" OR '
               '"secured by design" OR "designing out crime"')


def run(*args):
    print("$", " ".join(args), flush=True)
    subprocess.run([PY, *args], check=True, cwd=ROOT)


def fmt_authors(auth):
    def short(n):
        parts = n.split()
        return f"{parts[-1]}, {' '.join(p[0] + '.' for p in parts[:-1])}" if len(parts) > 1 else n
    if not auth:
        return ""
    if len(auth) <= 3:
        return ", ".join(short(a) for a in auth)
    return short(auth[0]) + " et al."


def openalex_since(params, since, pages=5):
    sel = ("id,doi,title,publication_year,publication_date,abstract_inverted_index,open_access,best_oa_location,"
           "primary_location,cited_by_count,concepts,authorships,type")
    out = []
    for page in range(1, pages + 1):   # basic paging (cursor paging needs an API key)
        q = dict(params, **{"per-page": 100, "page": page, "select": sel})
        q["filter"] = ",".join(filter(None, [params.get("filter"), f"from_publication_date:{since}"]))
        d = json.loads(get(OPENALEX, q, tries=3, timeout=90))
        res = d.get("results", [])
        out += res
        if len(res) < 100:
            break
        time.sleep(0.2)
    return out


# ------------------------------------------------------------------ steps
def step_crime(rep, archive=None):
    nat = load_json(os.path.join(DATA, "crime", "national.json"))
    have = nat["months"][-1]
    dates = json.loads(get("https://data.police.uk/api/crimes-street-dates"))
    latest = max(d["date"] for d in dates)
    if latest <= have and not archive:
        rep.append(f"- **police.uk crime data:** up to date (latest month {have}).")
        return False
    if not archive:
        os.makedirs(CACHE, exist_ok=True)
        archive = os.path.join(CACHE, f"police-{latest}.zip")
        if not os.path.exists(archive):
            subprocess.run(["curl", "-sSL", "--retry", "3", "-o", archive,
                            f"https://data.police.uk/data/archive/{latest}.zip"], check=True)
    run(os.path.join(BUILD, "build_crime.py"), archive)
    rep.append(f"- **police.uk crime data:** updated from {have} to {latest} (24 months to {latest}).")
    return True


def step_context(rep):
    nat = load_json(os.path.join(DATA, "context", "national.json"))
    have = str(nat.get("pop_year"))
    rows = nomis_csv("NM_2014_1", geography="TYPE480", date="latest", gender=0, c_age=200, measures=20100,
                     select="date_name")
    latest = rows[0]["DATE_NAME"] if rows else have
    if str(latest) <= have:
        rep.append(f"- **ONS population:** up to date (mid-{have} estimates). Census 2021 and IoD 2025 are fixed releases.")
        return False
    run(os.path.join(BUILD, "build_context.py"))
    rep.append(f"- **ONS population:** updated from mid-{have} to mid-{latest} estimates.")
    return True


def diff_items(old, new, key, fields):
    o = {key(x): x for x in old}
    n = {key(x): x for x in new}
    added = [n[k] for k in n if k not in o]
    removed = [o[k] for k in o if k not in n]
    changed = [(o[k], n[k]) for k in n if k in o and any(o[k].get(f) != n[k].get(f) for f in fields)]
    return added, removed, changed


def step_nij(rep):
    path = os.path.join(KB, "NIJ CrimeSolutions", "index.json")
    old = load_json(path)["items"]
    run(os.path.join(BUILD, "build_nij.py"))
    new = load_json(path)["items"]
    added, removed, changed = diff_items(old, new, lambda x: x["type"] + ":" + x["title"], ["rating"])
    rep.append(f"- **NIJ CrimeSolutions:** {len(new)} profiles; {len(added)} new, {len(removed)} removed, "
               f"{len(changed)} re-rated.")
    rep += [f"  - New: [{x['title']}]({x['url']}) ({x['type']}, {x.get('rating') or 'see outcomes'})" for x in added[:40]]
    rep += [f"  - Re-rated: [{b['title']}]({b['url']}): {a.get('rating')} → {b.get('rating')}" for a, b in changed[:20]]
    rep += [f"  - No longer listed: {x['title']}" for x in removed[:20]]
    return bool(added or removed or changed)


def step_yef(rep):
    path = os.path.join(KB, "YEF Toolkit", "index.json")
    old = load_json(path)["items"] if os.path.exists(path) else []
    run(os.path.join(BUILD, "build_yef.py"))
    new = load_json(path)["items"]
    added, removed, changed = diff_items(old, new, lambda x: x["slug"], ["impact", "evidence", "cost", "modified"])
    rep.append(f"- **YEF Toolkit:** {len(new)} strands; {len(added)} new, {len(removed)} removed, {len(changed)} updated.")
    rep += [f"  - New: [{x['title']}]({x['url']}) (impact {x['impact']}, evidence {x['evidence']})" for x in added]
    rep += [f"  - Updated: [{b['title']}]({b['url']})" + (f": impact {a['impact']} → {b['impact']}" if a["impact"] != b["impact"] else "")
            + (f", evidence {a['evidence']} → {b['evidence']}" if a["evidence"] != b["evidence"] else "") for a, b in changed]
    rep += [f"  - No longer listed: {x['title']}" for x in removed]
    return bool(added or removed or changed)


def step_cpted(rep, since):
    path = os.path.join(KB, "CPTED", "catalogue.json")
    cat = load_json(path)
    recs = cat["records"]
    dois = {(r.get("doi") or "").lower() for r in recs if r.get("doi")}
    titles = {norm_title(r["title"])[:80] for r in recs}
    n = max(int(r["id"].split("-")[1]) for r in recs)
    new = []
    for w in openalex_since({"search": CPTED_QUERY}, since):
        doi = (w.get("doi") or "").replace("https://doi.org/", "").lower()
        t = w.get("title") or ""
        if not t or (doi and doi in dois) or norm_title(t)[:80] in titles:
            continue
        if w.get("type") not in ("article", "review", "book-chapter", "book", "report", "dissertation", "preprint"):
            continue
        auth = [a["author"]["display_name"] for a in w.get("authorships") or [] if a.get("author")]
        oa, best = w.get("open_access") or {}, w.get("best_oa_location") or {}
        src = ((w.get("primary_location") or {}).get("source") or {}).get("display_name")
        n += 1
        r = {"title": t, "authors": "; ".join(auth[:8]), "year": w.get("publication_year"), "journal": src,
             "doi": doi or None, "abstract": abstract_from_index(w.get("abstract_inverted_index")), "keywords": [],
             "cited_by": w.get("cited_by_count") or 0, "type": w.get("type"),
             "sources": [f"OpenAlex monthly update {time.strftime('%Y-%m')}"], "openalex": w["id"],
             "is_oa": bool(oa.get("is_oa")), "oa_url": best.get("pdf_url") or best.get("landing_page_url") or oa.get("oa_url"),
             "concepts": [c["display_name"] for c in (w.get("concepts") or [])[:6]], "id": f"CPTED-{n:04d}"}
        r["citation"] = (f"{fmt_authors(auth)} ({r['year']}). {t}." + (f" {src}." if src else "") +
                         (f" https://doi.org/{doi}" if doi else ""))
        tag(r)
        # keep it only if it is really about crime and the design of places
        txt = (t + " " + (r["abstract"] or "")).lower()
        if not (DESIGN_RX.search(txt) and CRIME_RX.search(txt)) or OFF_TOPIC_RX.search(t.lower()):
            n -= 1
            continue
        dois.add(doi)
        titles.add(norm_title(t)[:80])
        new.append(r)
    if new:
        recs += new
        cat["count"] = len(recs)
        cat["built"] = time.strftime("%Y-%m-%d")
        if not any("OpenAlex monthly" in s for s in cat["sources"]):
            cat["sources"].append("OpenAlex monthly updates (CC0), https://openalex.org")
        save_json(cat, path, pretty=True)
    rep.append(f"- **CPTED:** {len(new)} new publications added (catalogue now {len(recs):,}).")
    rep += [f"  - [{r['title']}]({'https://doi.org/' + r['doi'] if r.get('doi') else r['openalex']}) ({r['year']})" for r in new[:30]]
    return bool(new)


def step_cop(rep, since):
    works = openalex_since({"filter": f"authorships.institutions.id:{COP_OPENALEX}"}, since, pages=1)
    rep.append(f"- **College of Policing:** {len(works)} new College of Policing publications indexed by OpenAlex. "
               f"Its website blocks automated checks, so please look at the [Crime Reduction Toolkit]({COP_TOOLKIT}) "
               "and the What Works pages for new reviews and guidance.")
    rep += [f"  - [{w['title']}]({w.get('doi') or w['id']}) ({w.get('publication_year')})" for w in works[:20]]
    return False


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--skip-crime", action="store_true")
    p.add_argument("--skip-context", action="store_true")
    p.add_argument("--archive", help="use this police.uk archive instead of downloading one")
    a = p.parse_args()
    state = load_json(STATE) if os.path.exists(STATE) else {}
    since = state.get("last_run") or time.strftime("%Y-%m-%d", time.gmtime(time.time() - 31 * 86400))
    today = time.strftime("%Y-%m-%d")
    rep, failed, changed = [], [], False
    steps = [("police.uk crime data", lambda: step_crime(rep, a.archive), a.skip_crime),
             ("ONS population", lambda: step_context(rep), a.skip_context),
             ("NIJ CrimeSolutions", lambda: step_nij(rep), False),
             ("YEF Toolkit", lambda: step_yef(rep), False),
             ("CPTED", lambda: step_cpted(rep, since), False),
             ("College of Policing", lambda: step_cop(rep, since), False)]
    for name, fn, skip in steps:
        if skip:
            rep.append(f"- **{name}:** skipped.")
            continue
        try:
            changed |= bool(fn())
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            failed.append(name)
            rep.append(f"- **{name}:** check failed ({type(e).__name__}: {e}). It will be tried again next month.")
    try:
        run(os.path.join(BUILD, "build_kb.py"), "--external-only")
        run(os.path.join(BUILD, "build_newbuild.py"), "--cpted-only")
    except Exception as e:  # noqa: BLE001
        failed.append("Knowledge Base indexes")
        rep.append(f"- **Knowledge Base indexes:** refresh failed ({e}).")
    body = "\n".join([f"# ODIN monthly update, {today}", "", f"Checked for changes since {since}.", ""] + rep + [
        "", "New guidance documents (PDFs) are not added automatically: download any you want in the Knowledge Base "
        "into its folder, then rebuild with `build_kb.py` and `build_newbuild.py`."])
    os.makedirs(os.path.join(ROOT, "updates"), exist_ok=True)
    with open(os.path.join(ROOT, "updates", f"{today}.md"), "w", encoding="utf-8") as f:
        f.write(body + "\n")
    state.update({"last_run": today, "failed": failed, "changed": changed,
                  "crime_latest": load_json(os.path.join(DATA, "crime", "national.json"))["months"][-1]})
    save_json(state, STATE, pretty=True)
    print(body)
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write(f"summary_file=updates/{today}.md\n")


if __name__ == "__main__":
    main()
