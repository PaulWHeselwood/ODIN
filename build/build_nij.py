#!/usr/bin/env python3
"""Build the NIJ CrimeSolutions folder of ODIN's Knowledge Base.

CrimeSolutions (US National Institute of Justice, https://crimesolutions.ojp.gov) rates
programs and practices as Effective, Promising, Ineffective or Negative Effects using
evaluation research. This script downloads both rated lists (the site's CSV exports), then
each profile page, and writes:

  knowledge-base/NIJ CrimeSolutions/programs/<slug>.md    one file per program profile
  knowledge-base/NIJ CrimeSolutions/practices/<slug>.md   one file per practice profile
  knowledge-base/NIJ CrimeSolutions/index.json            the catalogue: title, type, URL,
                                                          ratings by outcome, topics, summary,
                                                          studies reviewed

Each file keeps the profile's summary, description, outcomes, ratings and the studies it
reviewed, with the source URL. CrimeSolutions content is a US Government work.

  python3 build/build_nij.py [--workers 4]
"""
import argparse
import csv
import html
import io
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ROOT, get, save_json  # noqa: E402

BASE = "https://crimesolutions.ojp.gov"
OUT = os.path.join(ROOT, "knowledge-base", "NIJ CrimeSolutions")
KINDS = {"program": ("programs", "/rated-programs", "/ratedprograms/"),
         "practice": ("practices", "/rated-practices", "/ratedpractices/")}


def slugify(title):
    t = re.sub(r"^(Program|Practice) Profile:\s*", "", title)
    t = t.lower().replace("&", "and")
    t = re.sub(r"[^a-z0-9]+", "-", t).strip("-")
    return t


def text_of(fragment):
    fragment = re.sub(r"<(script|style)[\s\S]*?</\1>", "", fragment)
    fragment = re.sub(r"<br\s*/?>|</p>|</li>|</h\d>|</tr>|</div>", "\n", fragment)
    fragment = re.sub(r"<li[^>]*>", "\n- ", fragment)
    s = html.unescape(re.sub(r"<[^>]+>", " ", fragment))
    s = re.sub(r"[ \t\xa0]+", " ", s)
    s = re.sub(r" *\n *", "\n", s)
    return re.sub(r"\n{3,}", "\n\n", s).strip()


SECTIONS = ["Program Summary", "Practice Summary", "Program Description", "Practice Description",
            "Evaluation Outcomes", "Meta-Analysis Outcomes", "Evaluation Methodology",
            "Meta-Analysis Methodology", "Cost", "Implementation Information", "Other Information",
            "Evidence-Base (Studies Reviewed)", "Evidence-Base (Meta-Analyses Reviewed)",
            "Additional References", "Related Practices", "Related Programs", "Contact Information"]


def clean(s):
    return re.sub(r"\s*\|\s*", " | ", re.sub(r"\s+", " ", s)).strip(" |")


def parse_profile(page):
    title = re.search(r"<title>(.*?)</title>", page, re.S)
    if not title or not re.match(r"\s*(Program|Practice) Profile", html.unescape(title.group(1))):
        raise ValueError("not a profile page")
    ratings, first = [], None
    for img, label in re.findall(r'<div class="rating-cell">\s*<img[^>]*alt="([^"]+)"[^>]*>\s*<p>(.*?)</p>', page, re.S):
        r, o = clean(html.unescape(img)), clean(text_of(label))
        if o and o != r:
            ratings.append({"rating": r, "outcome": o})
        elif first is None:
            first = r
    overall = re.search(r"Evidence Rating:</strong>(.*?)</p>", page, re.S)
    posted = re.search(r"This profile was posted on ([A-Za-z]+ \d+, \d{4})", page)
    m = re.search(r"<main[\s\S]*?</main>", page)
    body = text_of(m.group(0) if m else page)
    body = body.replace("Notice\nThis page is no longer being updated. It may contain outdated information "
                        "and links may no longer function as originally intended.", "").strip()
    # split into named sections
    pat = "|".join(re.escape(s) for s in SECTIONS)
    parts = re.split(rf"\n({pat})\n", "\n" + body + "\n")
    sections = {}
    for name, txt in zip(parts[1::2], parts[2::2]):
        sections[name] = (sections.get(name, "") + "\n" + txt).strip()
    studies = []
    for key in ("Evidence-Base (Studies Reviewed)", "Evidence-Base (Meta-Analyses Reviewed)"):
        for line in sections.get(key, "").split("\n"):
            line = line.strip(" -")
            if len(line) > 40 and re.search(r"\(?\b(19|20)\d{2}\b", line):
                studies.append(line)
    return {"ratings": ratings, "overall": clean(text_of(overall.group(1))) if overall else first, "posted": posted.group(1) if posted else None, "sections": sections,
            "studies": studies}


def listing_urls(kind):
    _, path, prefix = KINDS[kind]
    page = get(BASE + path, timeout=120).decode("utf-8")
    links = {}
    for href, title in re.findall(rf'href="({re.escape(prefix)}[^"]+)"[^>]*>(.*?)</a>', page, re.S):
        links[slugify(text_of(title))] = BASE + href
        links[href.rsplit("/", 1)[-1]] = BASE + href
    return links


def fetch(item):
    try:
        page = get(item["url"], timeout=90).decode("utf-8")
        prof = parse_profile(page)
    except Exception as e:      # some old profiles have moved; keep the catalogue entry
        return item, None, str(e)
    time.sleep(0.2)
    return item, prof, None


def to_markdown(it, prof):
    kind = it["type"].title()
    src = f"{kind} Profile" if prof else f"{kind} list (profile page no longer available)"
    lines = [f"# {it['title']}", "", f"**Source:** NIJ CrimeSolutions {src}, <{it['url']}>  ",
             f"**Evidence rating:** {it['rating'] or 'see outcomes'}  "]
    if prof and prof.get("posted"):
        lines.append(f"**Profile posted:** {prof['posted']}  ")
    if it["topics"]:
        lines.append(f"**Topics:** {', '.join(it['topics'])}  ")
    lines.append("")
    if prof and prof["ratings"]:
        lines += ["## Ratings by outcome", ""] + [f"- **{r['rating']}**: {r['outcome']}" for r in prof["ratings"]] + [""]
    if it["summary"]:
        lines += ["## Summary", "", it["summary"], ""]
    if prof:
        for name, txt in prof["sections"].items():
            if name in ("Program Summary", "Practice Summary") and it["summary"]:
                continue
            if name in ("Contact Information",):
                continue
            lines += [f"## {name}", "", txt, ""]
    lines += ["---", "Content from CrimeSolutions (National Institute of Justice, Office of Justice Programs, "
              "US Department of Justice), a US Government work, collected for ODIN's Knowledge Base."]
    return "\n".join(lines)


# Profiles that evaluate a US law, statute, ordinance or sentencing rule rather than a
# practical approach. They don't transfer to UK users, so ODIN leaves them out.
US_LEGISLATION = re.compile(
    r"Proposition 47|Ignition Interlock Laws|Blood Alcohol Concentration \(BAC\) Limits|Sex-Offender Registry|"
    r"Community Notification Act|Earned Early Release|Discretionary Parole|Drug Offender Sentencing Alternative|"
    r"Senate Bill|Juvenile Transfer to Adult Court|Juvenile Curfew Laws|Doors and Windows Ordinance", re.I)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--workers", type=int, default=4)
    a = p.parse_args()
    items, excluded = [], []
    for kind, (folder, _, prefix) in KINDS.items():
        raw = get(f"{BASE}/topics/{folder}/content?all=", timeout=180).decode("utf-8-sig")
        links = listing_urls(kind)
        for r in csv.DictReader(io.StringIO(raw)):
            title = re.sub(r"^(Program|Practice) Profile:\s*", "", r["Title"]).strip()
            if US_LEGISLATION.search(title):
                excluded.append(title)
                continue
            slug = slugify(title)
            rating = clean(r.get("Evidence Rating") or "")
            items.append({"type": kind, "title": title, "slug": slug,
                          "url": links.get(slug, f"{BASE}{prefix}{slug}"),
                          "rating": rating or None,
                          "topics": [t.strip() for t in (r.get("Topics") or "").split(",") if t.strip()],
                          "summary": (r.get("Summary") or "").strip(),
                          "rct": (r.get("RCT") or "").strip()})
        print(f"{kind}s: {sum(1 for i in items if i['type'] == kind)} in the CSV, {len(links) // 2} linked on the list page")
    failed = []
    with ThreadPoolExecutor(a.workers) as ex:
        for n, (it, prof, err) in enumerate(ex.map(fetch, items), 1):
            folder = KINDS[it["type"]][0]
            if err:
                failed.append((it["url"], err))
                it["url"] = BASE + KINDS[it["type"]][1]
                it["note"] = "Profile page no longer available; summary from the CrimeSolutions CSV export."
            if prof:
                it["ratings"] = prof["ratings"]
                it["studies"] = prof["studies"]
                it["posted"] = prof["posted"]
                if prof["overall"]:
                    it["rating"] = prof["overall"]
                elif not it["rating"] and prof["ratings"]:
                    it["rating"] = "; ".join(sorted({r["rating"] for r in prof["ratings"]}))
            path = os.path.join(OUT, folder, it["slug"] + ".md")
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", encoding="utf-8") as f:
                f.write(to_markdown(it, prof))
            it["file"] = f"{folder}/{it['slug']}.md"
            sys.stderr.write(f"\r{n}/{len(items)}".ljust(20))
    sys.stderr.write("\n")
    save_json({"source": "NIJ CrimeSolutions rated programs and practices, " + BASE,
               "retrieved": time.strftime("%Y-%m-%d"),
               "excluded_us_legislation": sorted(excluded), "items": items}, os.path.join(OUT, "index.json"), pretty=True)
    print(f"{len(items)} profiles written, {len(failed)} pages could not be fetched")
    for u, e in failed[:20]:
        print("  ", u, e)


if __name__ == "__main__":
    main()
