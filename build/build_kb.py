#!/usr/bin/env python3
"""Index ODIN's Knowledge Base for the website.

Reads the Knowledge Base folders (PDFs), the NIJ CrimeSolutions and CPTED folders built by
build_nij.py and build_cpted.py, and the crime-correlates links from build_correlates.py, and
writes a referenced index the OSARA report draws on:

  docs/kb/catalogue.json     every source: id, folder, full reference, link, year, crime types
  docs/kb/<crime type>.json  for each of the 14 police.uk categories: the most relevant
                             sources, short referenced passages (with page numbers) tagged by
                             OSARA stage, problem-analysis-triangle side and 4P strand,
                             the legislation that applies, NIJ-rated programmes and practices,
                             and CPTED research
  docs/kb/correlates.json    research linking area characteristics to crime

ODIN does not republish the PDFs. Each passage is a short excerpt with its reference and page.

  KB_ROOT=/path/to/Knowledge\\ Base python3 build/build_kb.py [--no-openalex]
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.parse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import CACHE, CRIME_TYPES, DOCS, ROOT, get, load_json, save_json  # noqa: E402

KB_ROOT = os.environ.get("KB_ROOT", "/mnt/project-files")
TEXT = os.path.join(CACHE, "kbtext")
OUT = os.path.join(DOCS, "kb")
REPO_KB = os.path.join(ROOT, "knowledge-base")

FOLDERS = {
    "College of Policing - NPCC Guidance": ("guidance", "College of Policing and NPCC guidance"),
    "Concepts and Models": ("theory", "Concepts and models of evidence-based policing"),
    "ASU POP Problem Specific Guides": ("problem-guide", "ASU Center for Problem-Oriented Policing guides"),
    "Legislation": ("legislation", "UK legislation"),
    "Police CPI Guides": ("prevention-guide", "Police Crime Prevention Initiatives and Secured by Design guides"),
    "What works papers": ("evidence", "What works research (College of Policing, YEF, Campbell and others)"),
}
SKIP = re.compile(r"Handbook of Crime Correlates|CPTEDbiblio|downloaded_document", re.I)
FOLDER_LINKS = {
    "problem-guide": "https://popcenter.asu.edu/pop-guides",
    "prevention-guide": "https://www.securedbydesign.com/guidance",
    "guidance": "https://www.college.police.uk/app",
    "evidence": "https://www.college.police.uk/research/crime-reduction-toolkit",
}

# crime type -> regex used on titles and text
CRIME_RX = {
    "anti-social-behaviour": r"anti-?social|nuisance|disorder(ly)?\b|loud|cruising|\braves?\b|panhandl|begging|inebriat|"
                             r"homeless|street drinking|underage drinking|youth shelter|street racing|party riots|"
                             r"prostitution|day labo",
    "bicycle-theft": r"bicycle|bike|cycle theft|pedal cycle",
    "burglary": r"burglar|break-?ins?\b|housebreak|dwelling|home security|garden office|\bsheds?\b|\bgarages?\b|"
                r"\bsafes?\b|alarms?\b|doors? and windows",
    "criminal-damage-arson": r"vandal|graffiti|criminal damage|arson|abandoned (building|lot)|\bdamage",
    "drugs": r"\bdrugs?\b|narcotic|meth\b|methamphetamine|cannabis|cocaine|heroin|prescription fraud|"
             r"psychoactive|county lines|drug dealing|open-air",
    "other-theft": r"\btheft\b|metal theft|stolen goods|drive-?offs?|fuel theft|oil theft|tool theft|"
                   r"farm|plant machinery|construction site|solar farm|heat pump|cooking oil|tractor|marine",
    "possession-of-weapons": r"weapon|knife|knives|\bguns?\b|firearm|shooting|bladed",
    "public-order": r"public order|spectator|\briot|licensed premises|\bbars?\b|\bpubs?\b|night-?time economy|"
                    r"socialising|football|harassment, alarm or distress|hate crime",
    "robbery": r"robber|mugging|carjack|home invasion|street robbery|\batms?\b",
    "shoplifting": r"shoplift|retail|\bstores?\b|convenience store",
    "theft-from-the-person": r"pickpocket|theft from the person|bag snatch|cafe.?bar theft|tourists|"
                             r"theft from person|snatch",
    "vehicle-crime": r"vehicle|\bcars?\b|parking|car park|motorcycle|scooter|\bvans?\b|lorr(y|ies)|trailer|"
                     r"caravan|motorhome|catalytic|keyless|quad bike|test drive|horsebox|auto theft",
    "violent-crime": r"violen|assault|\brape|sexual|domestic abuse|domestic violence|stalking|homicide|"
                     r"murder|intimate partner|\bdating\b|bullying|child abuse|elder(ly)? abuse|trafficked|"
                     r"exploitation|wounding|grievous|knife crime|gun violence|witness intimidation",
    "other-crime": r"fraud|identity theft|scam|romance|cheque|check and card|child pornography|"
                   r"indecent images|animal cruelty|false alarm|misuse.*911|bomb threat|computer misuse|"
                   r"cyber|forgery|bribery|perjury",
}
CRIME_RX = {k: re.compile(v, re.I) for k, v in CRIME_RX.items()}
# sources that mention a crime type a lot but are about something else
EXCLUDE = {
    "burglary": r"false.*alarm",
    "vehicle-crime": r"drunk|drink|impaired|speeding|aggressive driving|traffic|pedestrian|street racing|cruising|"
                     r"loud car|red light|sobriety|ignition interlock|alcohol",
    "drugs": r"impaired driving|drunk driving",
    "other-crime": r"false.*alarm(?!s? *$)",
}
EXCLUDE = {k: re.compile(v, re.I) for k, v in EXCLUDE.items()}
TOC = re.compile(r"\.{5,}|(\. ){4,}|\bcontents\b", re.I)
# series boilerplate and web-page navigation that make poor summaries
BOILER = re.compile(r"About the (Problem[- ]Specific |Problem[- ]Oriented )?Guides? Series|laws, customs and police practices|"
                    r"police everywhere experience common problems|COPS Office and the authors|\bLogin\b|cookies|"
                    r"Member Companies|All rights reserved|ISBN|Crown copyright|This publication is licensed", re.I)
# reference-list / bibliography text that slips through paragraph filters
REFLIST = re.compile(r"\{published|unpublished data\}|\bet al\.?,? \(?(19|20)\d\d\)?[.;].{0,80}\bet al\.?,? \(?(19|20)\d\d|"
                     r"(\b[A-Z][a-z]+ (19|20)\d\d\b.{0,60}){4}")
GENERAL_RX = re.compile(r"problem[- ]oriented|problem[- ]solving|\bSARA\b|OSARA|hot ?spot|situational crime prevention|"
                        r"routine activit|evidence[- ]based|crime prevention|national decision model|"
                        r"\bCPTED\b|environmental design|repeat victim|focused deterrence|displacement", re.I)

ROLE_RX = {
    "response": re.compile(r"\b(respon(se|ses|ding)|interventions?|strateg(y|ies)|tactics?|programmes?|programs?|"
                           r"recommend|should be|can be used|consider(ed)?|approach(es)?|measures?|"
                           r"reduce|prevent(ion|ing)?|deter)", re.I),
    "evidence": re.compile(r"(statistically significant|significant(ly)? (reduc|decreas|increas)|effect size|"
                           r"odds ratio|meta-analy|systematic review|randomi[sz]ed|quasi-experiment|"
                           r"\d+(\.\d+)? ?(%|per ?cent)|was effective|were effective|no effect|reduction in)", re.I),
    "analysis": re.compile(r"(offenders?\b|victims?\b|risk factors?|causes?\b|motivat|opportunit|targets?\b|"
                           r"vulnerab|repeat|hot ?spots?|patterns?|peak|time of day|location)", re.I),
}
TRI_RX = {
    "offender": re.compile(r"\boffenders?\b|perpetrator|suspects?\b|young people|youths?\b|gangs?\b|motivat", re.I),
    "place": re.compile(r"\bplaces?\b|locations?\b|premises|design|lighting|environment|street|parking|"
                        r"property|site|layout|surveillance|cctv|guardian", re.I),
    "victim": re.compile(r"\bvictims?\b|\btargets?\b|vulnerab|repeat victim|safeguard|residents?\b|"
                         r"householders?|staff\b|customers?", re.I),
}
P4_RX = {
    "pursue": re.compile(r"arrest|enforce|prosecut|patrol|stop and search|warrants?\b|investigat|crackdown|"
                         r"focused deterrence|injunction|criminal behaviour order|dispersal|closure order|"
                         r"sanction|offender management|disrupt", re.I),
    "protect": re.compile(r"victims?\b|safeguard|target harden|vulnerab|protect|locks?\b|alarms?\b|"
                          r"property marking|security|refuge|support services", re.I),
    "prevent": re.compile(r"design|\bcpted\b|lighting|environment|diversion|mentor|education|youth work|"
                          r"treatment|situational|prevent|early intervention|alley gat|maintenance", re.I),
    "prepare": re.compile(r"communit(y|ies)|engag|publicity|campaign|awareness|neighbourhood watch|"
                          r"partnership|communicat|residents|consultation|briefing", re.I),
}
JUNK = re.compile(r"^(references|bibliography|endnotes|notes|appendix|about the author|index)\b", re.I)

# Legislation by crime type: (Act file name, [sections]); only Acts present in the folder are used
LEGISLATION = {   # crime type -> [(Act, section, heading)]
    "anti-social-behaviour": [
        ("Anti-social Behaviour Crime and Polciing Act 2014", "1", "Power to grant injunctions"),
        ("Anti-social Behaviour Crime and Polciing Act 2014", "35", "Directions excluding a person from an area"),
        ("Anti-social Behaviour Crime and Polciing Act 2014", "43", "Power to issue notices"),
        ("Anti-social Behaviour Crime and Polciing Act 2014", "59", "Power to make public spaces protection orders"),
        ("Anti-social Behaviour Crime and Polciing Act 2014", "76", "Power to issue closure notices"),
        ("Anti-social Behaviour Crime and Polciing Act 2014", "104", "Review of response to complaints"),
        ("Police Reform Act 2002", "50", "Power to require name and address of person acting in an anti-social manner"),
        ("Police Reform Act 2002", "59", "Vehicles used in manner causing alarm, distress or annoyance"),
        ("Crime and Disorder Act 1998", "17", "Duty to consider crime and disorder implications")],
    "bicycle-theft": [("Theft Act 1968", "1", "Basic definition of theft"),
                      ("Theft Act 1968", "12", "Taking motor vehicle or other conveyance without authority"),
                      ("Theft Act 1968", "22", "Handling stolen goods")],
    "burglary": [("Theft Act 1968", "9", "Burglary"), ("Theft Act 1968", "10", "Aggravated burglary"),
                 ("Theft Act 1968", "25", "Going equipped for stealing, etc"),
                 ("Crime and Disorder Act 1998", "17", "Duty to consider crime and disorder implications")],
    "criminal-damage-arson": [("Criminal Damage Act 1971", "1", "Destroying or damaging property"),
                              ("Criminal Damage Act 1971", "2", "Threats to destroy or damage property"),
                              ("Criminal Damage Act 1971", "3", "Possessing anything with intent to destroy or damage property"),
                              ("Anti-social Behaviour Act 2003", "54", "Sale of aerosol paint to children")],
    "drugs": [("Misuse of Drugs Act 1971", "4", "Restriction of production and supply of controlled drugs"),
              ("Misuse of Drugs Act 1971", "5", "Restriction of possession of controlled drugs"),
              ("Misuse of Drugs Act 1971", "8", "Occupiers etc. of premises to be punishable for permitting certain activities to take place there"),
              ("Misuse of Drugs Act 1971", "23", "Powers to search and obtain evidence"),
              ("Psychoactive Substances Act 2016", "5", "Supplying, or offering to supply, a psychoactive substance"),
              ("Anti-social Behaviour Crime and Polciing Act 2014", "76", "Power to issue closure notices")],
    "other-crime": [("Fraud Act 2006", "1", "Fraud"), ("Fraud Act 2006", "2", "Fraud by false representation"),
                    ("Fraud Act 2006", "6", "Possession etc. of articles for use in frauds"),
                    ("Computer Misuse Act 1990", "1", "Unauthorised access to computer material"),
                    ("Malicious Communications Act 1988", "1", "Offence of sending letters etc. with intent to cause distress or anxiety"),
                    ("Communications Act 2003", "127", "Improper use of public electronic communications network")],
    "other-theft": [("Theft Act 1968", "1", "Basic definition of theft"), ("Theft Act 1968", "22", "Handling stolen goods"),
                    ("Theft Act 1968", "25", "Going equipped for stealing, etc"),
                    ("Theft Act 1978", "3", "Making off without payment")],
    "possession-of-weapons": [("Prevention of Crime Act 1953", "1", "Prohibition of the carrying of offensive weapons without lawful authority or reasonable excuse"),
                              ("Criminal Justice Act 1988", "139", "Offence of having article with blade or point in public place"),
                              ("Criminal Justice Act 1988", "139A", "Offence of having article with blade or point (or offensive weapon) on school premises"),
                              ("Knives Act 1997", "1", "Unlawful marketing of knives"),
                              ("Firearms Act 1968", "19", "Carrying firearm in a public place"),
                              ("Criminal Justice and Public Order Act 1994", "60", "Powers to stop and search in anticipation of, or after, violence")],
    "public-order": [("Public Order Act 1986", "4", "Fear or provocation of violence"),
                     ("Public Order Act 1986", "4A", "Intentional harassment, alarm or distress"),
                     ("Public Order Act 1986", "5", "Harassment, alarm or distress"),
                     ("Public Order Act 1986", "3", "Affray"),
                     ("Licensing Act 2003", "141", "Sale of alcohol to a person who is drunk")],
    "robbery": [("Theft Act 1968", "8", "Robbery"),
                ("Crime and Disorder Act 1998", "17", "Duty to consider crime and disorder implications")],
    "shoplifting": [("Theft Act 1968", "1", "Basic definition of theft"),
                    ("Anti-social Behaviour Crime and Polciing Act 2014", "176", "Low-value shoplifting")],
    "theft-from-the-person": [("Theft Act 1968", "1", "Basic definition of theft"), ("Theft Act 1968", "8", "Robbery")],
    "vehicle-crime": [("Theft Act 1968", "12", "Taking motor vehicle or other conveyance without authority"),
                      ("Theft Act 1968", "12A", "Aggravated vehicle-taking"),
                      ("Criminal Attempts Act 1981", "9", "Interference with vehicles"),
                      ("Police Reform Act 2002", "59", "Vehicles used in manner causing alarm, distress or annoyance")],
    "violent-crime": [("Offences Against the Person Act 1861", "18", "Shooting or attempting to shoot, or wounding with intent to do grievous bodily harm"),
                      ("Offences Against the Person Act 1861", "20", "Inflicting bodily injury, with or without weapon"),
                      ("Offences Against the Person Act 1861", "47", "Assault occasioning bodily harm"),
                      ("Criminal Justice Act 1988", "39", "Common assault and battery to be summary offences"),
                      ("Protection from Harassment Act 1997", "2A", "Offence of stalking"),
                      ("Protection from Harassment Act 1997", "4", "Putting people in fear of violence"),
                      ("Serious Crime Act 2015", "76", "Controlling or coercive behaviour in an intimate or family relationship"),
                      ("Domestic Abuse Act 2021", "1", "Definition of \u201cdomestic abuse\u201d"),
                      ("Sexual Offences Act 2003", "1", "Rape")],
}
RATING_ORDER = ["Effective", "Promising", "Inconclusive", "No Effects", "Ineffective", "Negative Effects"]


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def doc_id(folder, name):
    return hashlib.sha1(f"{folder}/{name}".encode()).hexdigest()[:10]


def pdf_text(folder, name):
    out = os.path.join(TEXT, folder, os.path.splitext(name)[0] + ".txt")
    if not os.path.exists(out):
        os.makedirs(os.path.dirname(out), exist_ok=True)
        subprocess.run(["pdftotext", "-enc", "UTF-8", os.path.join(KB_ROOT, folder, name), out],
                       capture_output=True, timeout=300)
    try:
        with open(out, encoding="utf-8", errors="replace") as f:
            return f.read()
    except FileNotFoundError:
        return ""


def pdf_info(path):
    try:
        r = subprocess.run(["pdfinfo", path], capture_output=True, text=True, timeout=60)
    except Exception:
        return {}
    return dict((k.strip(), v.strip()) for k, v in (ln.split(":", 1) for ln in r.stdout.splitlines() if ":" in ln))


def nice_title(name):
    t = os.path.splitext(name)[0]
    t = re.sub(r"\.pdf$", "", t, flags=re.I)
    t = re.sub(r"[_+]+", " ", t)
    t = re.sub(r"-(?=[a-z])", " ", t)
    t = re.sub(r"\s*\(\d\)$", "", t)
    t = re.sub(r"\s+", " ", t).strip()
    t = re.sub(r"^(SBD|sbd|PCPI|Secured by Design)\s*[-_]*\s*", "", t)
    t = re.sub(r"\b(A4|4pp|hr|LR|web|v2|update \d+|\d{5}|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* ?\d{2,4}|"
               r"march \d{4}|july \d{4}|nov \d{2})\b", "", t, flags=re.I)
    t = re.sub(r"\s+", " ", t).strip(" -_")
    if t.isupper() or t.islower():
        small = {"and", "of", "the", "for", "a", "an", "in", "on", "to", "or", "at", "by"}
        t = " ".join(w.lower() if i and w.lower() in small else w.capitalize() for i, w in enumerate(t.split()))
    return t[:1].upper() + t[1:]


def paragraphs(text):
    """(page, paragraph) for the body text, skipping reference lists."""
    pages = text.split("\f")
    out = []
    stop_after = int(len(pages) * 0.6)
    for pno, page in enumerate(pages, 1):
        lines = [ln.strip() for ln in page.split("\n")]
        buf = []
        for ln in lines + [""]:
            if ln:
                buf.append(ln)
                continue
            if buf:
                para = " ".join(buf)
                para = re.sub(r"(\w)- (\w)", r"\1\2", para)
                para = re.sub(r"\s+", " ", para).strip()
                buf = []
                if pno > stop_after and JUNK.match(para):
                    return out
                out.append([pno, para])
    # merge short paragraphs on the same page
    merged = []
    for pno, para in out:
        if merged and merged[-1][0] == pno and len(merged[-1][1]) < 350:
            merged[-1][1] += " " + para
        else:
            merged.append([pno, para])
    good = []
    for pno, para in merged:
        letters = sum(c.isalpha() for c in para)
        if len(para) < 160 or letters < 0.6 * len(para):
            continue
        if para.count(".") < 1 or ". . ." in para or "...." in para or "{published" in para or "data only}" in para:
            continue
        if len(re.findall(r"\b(19|20)\d\d[a-z]?\b", para)) > 4 and len(re.findall(r"\bet al\b|[A-Z][a-z]+, [A-Z]\.", para)) > 2:
            continue   # reference list
        if not re.match(r"[A-Z“\"‘'•(]", para):
            continue   # continuation of a paragraph from the previous page
        good.append((pno, para[:1400]))
    return good


def excerpt(text, limit=520):
    text = re.sub(r"\s?[\x00-\x08\x0b\x0c\x0e-\x1f]\s?", "", text)
    if len(text) <= limit:
        return text
    cut = text[:limit]
    end = max(cut.rfind(". "), cut.rfind("; "))
    return (cut[:end + 1] if end > 200 else cut.rstrip() + "…")


# ---------------------------------------------------------------- OpenAlex lookups
OA_CACHE_FILE = os.path.join(CACHE, "openalex_kb.json")
OA_CACHE = json.load(open(OA_CACHE_FILE)) if os.path.exists(OA_CACHE_FILE) else {}


def openalex_lookup(title, doi=None):
    key = f"{doi}|{title}"
    if key not in OA_CACHE:
        OA_CACHE[key] = _openalex_lookup(title, doi)
    return OA_CACHE[key]


def _openalex_lookup(title, doi=None):
    sel = "id,doi,title,publication_year,authorships,primary_location,type"
    try:
        if doi:
            w = json.loads(get(f"https://api.openalex.org/works/doi:{urllib.parse.quote(doi)}", {"select": sel},
                               tries=2, timeout=60))
        else:
            res = json.loads(get("https://api.openalex.org/works", {"search": title[:200], "per-page": 5,
                                                                    "select": sel}, tries=2, timeout=60))["results"]
            want = set(re.findall(r"[a-z]{3,}", title.lower()))
            best, score = None, 0
            for x in res:
                have = set(re.findall(r"[a-z]{3,}", (x.get("title") or "").lower()))
                j = len(want & have) / max(1, len(want | have))
                if j > score:
                    best, score = x, j
            w = best if score >= 0.6 else None
        time.sleep(0.1)
    except Exception:
        return None
    if not w:
        return None
    auth = [a["author"]["display_name"] for a in (w.get("authorships") or []) if a.get("author")]
    src = ((w.get("primary_location") or {}).get("source") or {}).get("display_name")
    return {"title": w.get("title"), "year": w.get("publication_year"), "authors": auth,
            "venue": src, "doi": (w.get("doi") or "").replace("https://doi.org/", "") or None,
            "openalex": w.get("id")}


def fmt_authors(auth):
    def short(n):
        parts = n.split()
        return f"{parts[-1]}, {' '.join(p[0] + '.' for p in parts[:-1])}" if len(parts) > 1 else n
    if not auth:
        return ""
    if len(auth) == 1:
        return short(auth[0])
    if len(auth) <= 3:
        return ", ".join(short(a) for a in auth[:-1]) + " & " + short(auth[-1])
    return short(auth[0]) + " et al."


# ---------------------------------------------------------------- legislation
def find_section(text, heading):
    """Text of the section with this heading in a legislation.gov.uk PDF."""
    lines = text.split("\n")
    want = re.sub(r"[^a-z0-9]+", " ", heading.lower()).strip()
    for i, ln in enumerate(lines):
        norm = re.sub(r"\[?F\d+ ?|\]", "", ln)
        norm = re.sub(r"\s+(E\+W(\+S)?(\+N\.I\.)?|N\.I\.|S|U\.K\.|E)\s*$", "", norm)
        norm = re.sub(r"[^a-z0-9]+", " ", norm.lower()).strip()
        two = re.sub(r"\s+(E\+W(\+S)?(\+N\.I\.)?|N\.I\.|S|U\.K\.)\s*$", "", ln + " " + (lines[i + 1] if i + 1 < len(lines) else ""))
        two = re.sub(r"[^a-z0-9]+", " ", re.sub(r"\[?F\d+ ?|\]", "", two).lower()).strip()
        if not norm or not (norm == want or (len(norm) > 20 and want.startswith(norm) and two.startswith(want))):
            continue
        body = []
        for ln2 in lines[i + 1 + (1 if two.startswith(want) and norm != want else 0):i + 120]:
            s2 = ln2.strip()
            if re.match(r"^(Textual Amendments|Modifications etc\.|Commencement Information|Extent Information|"
                        r"Annotations:|PART \d|CHAPTER \d)", s2):
                break
            if body and re.match(r"^\d+[A-Z]{0,2}$", s2) and len(" ".join(body)) > 200:
                break
            body.append(s2)
        txt = " ".join(body)
        txt = re.sub(r"Changes to legislation:.*?View outstanding changes", " ", txt)
        txt = re.sub(r"\b[FCIEMX]\d+\b", "", txt)
        txt = re.sub(r"\s+", " ", txt).strip()
        txt = re.sub(r"^[\d\s\[\]]*(?=\(|[A-Z])", "", txt)
        if len(txt) > 60 and "....." not in txt[:80] and not txt.startswith(("Textual", "Commencement")):
            return txt
    return None


def act_sections(text):
    """section number -> (heading, text) from a legislation.gov.uk PDF."""
    secs = {}
    pat = re.compile(r"\n(\d+[A-Z]{0,2})\n+([A-Z][^\n]{2,160}?\.)\n", re.M)
    ms = list(pat.finditer(text))
    for i, m in enumerate(ms):
        body = text[m.end(): ms[i + 1].start() if i + 1 < len(ms) else m.end() + 4000]
        body = re.sub(r"\n(Textual Amendments|Modifications etc\.|Commencement Information|Extent Information)\n[\s\S]*", "", body)
        body = re.sub(r"\b[FCIEMX]\d+\b", "", body)
        body = re.sub(r"Changes to legislation:[\s\S]*?View outstanding changes", "", body)
        body = re.sub(r"\s+", " ", body).strip()
        if m.group(1) not in secs and len(body) > 40:
            secs[m.group(1)] = (m.group(2).rstrip("."), body)
    return secs


# ---------------------------------------------------------------- main
# ---------------------------------------------------------------- external folders (no PDFs needed)
# YEF strands about places and youth diversion also apply to anti-social behaviour and neighbourhood crime
YEF_PLACE = {"hot-spots-policing", "problem-oriented-policing", "cctv", "street-lighting", "focused-deterrence"}
YEF_YOUTH = {"youth-clubs", "detached-youth-work", "sports-programmes", "after-school-programmes", "summer-schools",
             "mentoring-2", "restorative-justice-2", "formal-pre-court-diversion", "informal-pre-court-diversion",
             "arts-programmes", "interventions-to-prevent-school-exclusion"}
YEF_IMPACT = ["HIGH", "MODERATE", "LOW", "NO EFFECT", "Insufficient", "HARMFUL"]


def load_external():
    nij = load_json(os.path.join(REPO_KB, "NIJ CrimeSolutions", "index.json"))["items"]
    for it in nij:
        text = " ".join([it["title"], " ".join(it["topics"]), it["summary"]])
        it["crime_types"] = [c for c, rx in CRIME_RX.items() if rx.search(text)]
    path = os.path.join(REPO_KB, "YEF Toolkit", "index.json")
    yef = load_json(path)["items"] if os.path.exists(path) else []
    for it in yef:
        text = " ".join([it["title"], it["summary"], " ".join(it.get("sectors") or [])])
        ct = {"violent-crime", "possession-of-weapons", "robbery"} | {c for c, rx in CRIME_RX.items() if rx.search(text)}
        if it["slug"] in YEF_PLACE:
            ct |= {"anti-social-behaviour", "criminal-damage-arson", "drugs", "burglary", "public-order"}
        if it["slug"] in YEF_YOUTH:
            ct |= {"anti-social-behaviour", "criminal-damage-arson"}
        it["crime_types"] = sorted(ct)
    cpted = load_json(os.path.join(REPO_KB, "CPTED", "catalogue.json"))["records"]
    return nij, yef, cpted


def external_lists(crime, nij, yef, cpted):
    n_items = sorted((it for it in nij if crime in it["crime_types"]),
                     key=lambda it: next((i for i, r in enumerate(RATING_ORDER) if r.lower() in (it["rating"] or "").lower()), 9))
    nij_out = [{k: it.get(k) for k in ("type", "title", "url", "rating", "summary", "topics", "ratings")}
               for it in n_items[:60]]
    rank = lambda it: (next((i for i, r in enumerate(YEF_IMPACT) if r.lower() in (it.get("impact") or "").lower()), 9),
                       -int((re.match(r"\d", it.get("evidence") or "0") or ["0"])[0]))
    yef_out = [{k: it.get(k) for k in ("title", "url", "summary", "impact", "impact_note", "evidence", "evidence_note",
                                       "cost", "sectors")} for it in sorted((it for it in yef if crime in it["crime_types"]), key=rank)]
    cp = sorted((r for r in cpted if crime in r.get("crime_types", [])),
                key=lambda r: (not r.get("abstract"), -(r.get("cited_by") or 0)))
    cp_out = [{"id": r["id"], "reference": r.get("citation") or r["title"], "link": r.get("link"), "year": r.get("year"),
               "principles": r.get("principles"), "is_oa": r.get("is_oa"), "oa_url": r.get("oa_url"),
               "abstract": excerpt(r["abstract"], 420) if r.get("abstract") else None} for r in cp[:30]]
    return nij_out, yef_out, cp_out


def write_cpted_top(cpted):
    # CPTED general (principles) for every report
    top = sorted(cpted, key=lambda r: -(r.get("cited_by") or 0))
    save_json({"count": len(cpted), "principles": Counter(p for r in cpted for p in r.get("principles", [])),
               "top": [{"id": r["id"], "reference": r.get("citation") or r["title"], "link": r.get("link"),
                        "year": r.get("year"), "principles": r.get("principles"), "is_oa": r.get("is_oa"),
                        "oa_url": r.get("oa_url"), "abstract": excerpt(r["abstract"], 420) if r.get("abstract") else None}
                       for r in top[:40]]}, os.path.join(OUT, "cpted.json"))


def write_all_lists(nij, yef):
    """Every NIJ profile and YEF strand, for the Knowledge Base browser (kb.html)."""
    save_json({"items": [{k: it.get(k) for k in ("type", "title", "url", "rating", "summary", "crime_types")} for it in nij]},
              os.path.join(OUT, "nij-all.json"))
    save_json({"items": [{k: it.get(k) for k in ("title", "url", "summary", "impact", "evidence", "cost", "crime_types")}
                         for it in yef]}, os.path.join(OUT, "yef-all.json"))


def refresh_external():
    """Update the NIJ, YEF and CPTED parts of docs/kb without the PDFs (used by the monthly update)."""
    nij, yef, cpted = load_external()
    for crime in CRIME_TYPES:
        path = os.path.join(OUT, f"{crime}.json")
        d = load_json(path)
        d["nij"], d["yef"], d["cpted"] = external_lists(crime, nij, yef, cpted)
        save_json(d, path)
    cat_path = os.path.join(OUT, "catalogue.json")
    cat = load_json(cat_path)
    cat["counts"].update({"nij": len(nij), "yef": len(yef), "cpted": len(cpted)})
    cat["external_updated"] = time.strftime("%Y-%m-%d")
    save_json(cat, cat_path)
    write_cpted_top(cpted)
    write_all_lists(nij, yef)
    print(f"external folders refreshed: {len(nij)} NIJ, {len(yef)} YEF, {len(cpted)} CPTED")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--no-openalex", action="store_true")
    p.add_argument("--external-only", action="store_true",
                   help="only refresh the NIJ, YEF and CPTED lists in docs/kb (no PDFs needed)")
    a = p.parse_args()
    if a.external_only:
        refresh_external()
        return

    docs, paras, seen = {}, {}, set()
    for folder, (kind, label) in FOLDERS.items():
        path = os.path.join(KB_ROOT, folder)
        if not os.path.isdir(path):
            print(f"missing folder: {folder}")
            continue
        for name in sorted(os.listdir(path)):
            if not name.lower().endswith(".pdf") or SKIP.search(name):
                continue
            text = pdf_text(folder, name)
            sig = hashlib.sha1(text[:20000].encode("utf-8", "replace")).hexdigest()
            if sig in seen:
                print(f"  duplicate skipped: {folder}/{name}")
                continue
            seen.add(sig)
            if len(text) < 500:
                print(f"  no text: {folder}/{name}")
                continue
            info = pdf_info(os.path.join(path, name))
            did = doc_id(folder, name)
            title = nice_title(name) if kind != "legislation" else (
                os.path.splitext(name)[0].replace("Polciing", "Policing").replace("Corportae", "Corporate").replace("+", " "))
            meta_title = info.get("Title", "")
            if (kind in ("evidence", "problem-guide", "theory", "guidance") and 15 < len(meta_title) < 200
                    and not re.search(r"microsoft|\.docx?|\.pdf|untitled|^[\w-]+$", meta_title, re.I)):
                title = meta_title
            if len(title) < 12 or re.match(r"^(CD\d+|PIIS|\d{5,}|10\.\d|Emerald|FSR|F[öo]rord)", title):
                first = next((ln.strip() for ln in text[:4000].split("\n") if 20 <= len(ln.strip()) <= 160
                              and sum(ch.isalpha() for ch in ln) > 15 and not re.search(r"https?:|doi|©|journal|vol\.|issn", ln, re.I)), None)
                if first:
                    title = first
            doi = re.search(r"\b(10\.\d{4,9}/[^\s\"<>]+[^\s\"<>.,;)])", text[:6000])
            year = re.search(r"\b(19[6-9]\d|20[0-2]\d)\b", info.get("CreationDate", ""))
            pars = paragraphs(text)
            docs[did] = {"id": did, "folder": folder, "kind": kind, "file": name, "title": title,
                         "pages": text.count("\f") or None, "doi": doi.group(1) if doi else None,
                         "year": int(year.group(1)) if year else None,
                         "author": info.get("Author") if info.get("Author") and len(info.get("Author")) < 80 else None}
            paras[did] = pars
    print(f"{len(docs)} documents, {sum(len(v) for v in paras.values()):,} passages")

    # references: OpenAlex for research, fixed forms for legislation and guides
    def enrich(d):
        if d["kind"] in ("evidence", "theory", "problem-guide") and not a.no_openalex:
            m = openalex_lookup(d["title"], d.get("doi"))
            if m:
                d["oa"] = m
        return d
    with ThreadPoolExecutor(4) as ex:
        list(ex.map(enrich, docs.values()))
    save_json(OA_CACHE, OA_CACHE_FILE)
    for d in docs.values():
        m = d.pop("oa", None)
        if d["kind"] == "legislation":
            act = d["title"]
            yr = re.search(r"(1[89]\d\d|20\d\d)", act)
            d["year"] = int(yr.group(1)) if yr else None
            base = re.sub(r"\s*\d{4}$", "", act)
            if act.startswith("PACE") or "pace-code" in d["file"].lower():
                d["link"] = "https://www.gov.uk/guidance/police-and-criminal-evidence-act-1984-pace-codes-of-practice"
                d["reference"] = f"Home Office. {act.replace('+', ' ')}. Police and Criminal Evidence Act 1984 Codes of Practice."
            else:
                d["link"] = "https://www.legislation.gov.uk/all?" + urllib.parse.urlencode({"title": base, "year": d["year"] or ""})
                d["reference"] = f"{act}. legislation.gov.uk (Open Government Licence v3.0)."
        elif m:
            d.update({k: m[k] for k in ("year", "doi") if m.get(k)})
            d["title"] = m["title"] or d["title"]
            d["authors"] = m["authors"][:12]
            ref = f"{fmt_authors(m['authors'])} ({m['year']}). {d['title']}."
            if m.get("venue"):
                ref += f" {m['venue']}."
            if m.get("doi"):
                ref += f" https://doi.org/{m['doi']}"
            d["reference"] = ref.strip()
        else:
            who = {"problem-guide": "Center for Problem-Oriented Policing, Arizona State University",
                   "prevention-guide": "Secured by Design / Police Crime Prevention Initiatives",
                   "guidance": "College of Policing / National Police Chiefs' Council"}.get(d["kind"], d.get("author") or "")
            if d["kind"] == "prevention-guide" and re.search(r"Protect UK|npsa", d["file"], re.I):
                who = "National Protective Security Authority / ProtectUK"
            if d["kind"] == "prevention-guide" and re.search(r"Approved Document Q|Building Regulation", d["file"], re.I):
                who = "Ministry of Housing, Communities and Local Government"
            if d["kind"] == "prevention-guide" and "TVP" in d["file"]:
                who = "Thames Valley Police"
            if d["kind"] == "guidance" and "NPCC" in d["file"]:
                who = "National Police Chiefs' Council"
            elif d["kind"] == "guidance":
                who = "College of Policing"
            yr = f" ({d['year']})" if d.get("year") else ""
            d["reference"] = f"{who}{yr}. {d['title']}." + (f" https://doi.org/{d['doi']}" if d.get("doi") else "")
        if not d.get("link"):
            d["link"] = f"https://doi.org/{d['doi']}" if d.get("doi") else FOLDER_LINKS.get(d["kind"])
        d["summary"] = excerpt(next((t for _, t in paras[d["id"]] if not TOC.search(t) and not BOILER.search(t) and re.search(
            r"\b(abstract|summary|this (guide|report|review|paper|leaflet|document))\b", t, re.I)),
            next((t for _, t in paras[d["id"]] if not TOC.search(t) and not BOILER.search(t)), "")), 420)

    # crime relevance per document
    for d in docs.values():
        title = d["title"] + " " + d["file"]
        body = " ".join(t for _, t in paras[d["id"]])
        n = max(1, len(body) / 10000)
        scores = {}
        for c, rx in CRIME_RX.items():
            if c in EXCLUDE and EXCLUDE[c].search(title):
                continue
            hits = len(rx.findall(body))
            if not rx.search(title) and (hits < 8 or hits / n < 4):
                continue
            s = 10 * min(3, len(rx.findall(title))) + min(15, hits / n)
            if s >= 3:
                scores[c] = round(s, 1)
        d["crime_scores"] = scores
        d["crime_types"] = [c for c, s in sorted(scores.items(), key=lambda kv: -kv[1]) if s >= 6][:4]
        d["general"] = bool(GENERAL_RX.search(title)) or len(GENERAL_RX.findall(body)) / n > 4

    nij, yef, cpted = load_external()
    correlates = load_json(os.path.join(REPO_KB, "Concepts and Models", "crime_correlates.json"))

    os.makedirs(OUT, exist_ok=True)
    catalogue = {d["id"]: {k: d.get(k) for k in ("folder", "kind", "title", "reference", "link", "year", "pages",
                                                 "crime_types", "summary", "general")} for d in docs.values()}
    save_json({"built": time.strftime("%Y-%m-%d"), "folders": {f: v[1] for f, v in FOLDERS.items()},
               "counts": {"documents": len(docs), "nij": len(nij), "yef": len(yef), "cpted": len(cpted)},
               "docs": catalogue}, os.path.join(OUT, "catalogue.json"))
    save_json(correlates, os.path.join(OUT, "correlates.json"))

    # legislation sections
    acts = {os.path.splitext(d["file"])[0]: d for d in docs.values() if d["kind"] == "legislation"}
    act_cache = {}

    for crime in CRIME_TYPES:
        rx = CRIME_RX[crime]
        ranked = sorted((d for d in docs.values() if d["kind"] != "legislation" and
                         (crime in d["crime_scores"] or d["general"])),
                        key=lambda d: -(d["crime_scores"].get(crime, 0) + (2 if d["general"] else 0)))
        rel_docs = [d for d in ranked if d["crime_scores"].get(crime, 0) >= 6][:60]
        gen_docs = [d for d in ranked if d["general"] and d not in rel_docs][:25]
        passages = []
        for d in rel_docs + gen_docs:
            specific = d in rel_docs
            cand = []
            for pno, t in paras[d["id"]]:
                hits = len(rx.findall(t))
                if hits == 0 or REFLIST.search(t):
                    continue
                roles = [r for r, rr in ROLE_RX.items() if rr.search(t)]
                if not roles:
                    continue
                s = hits * 2 + len(roles) + (2 if "evidence" in roles else 0) + (1 if "response" in roles else 0)
                cand.append((s, pno, t, roles))
            cand.sort(key=lambda x: -x[0])
            for s, pno, t, roles in cand[:6 if specific else 2]:
                passages.append({"doc": d["id"], "page": pno, "text": excerpt(t), "score": s,
                                 "roles": roles,
                                 "triangle": [k for k, r in TRI_RX.items() if r.search(t)],
                                 "p4": [k for k, r in P4_RX.items() if r.search(t)]})
        passages.sort(key=lambda x: -x["score"])
        passages = passages[:260]

        law = []
        for act, sec, head in LEGISLATION.get(crime, []):
            d = acts.get(act)
            if not d:
                continue
            if act not in act_cache:
                act_cache[act] = pdf_text(d["folder"], d["file"])
            body = find_section(act_cache[act], head)
            if body:
                law.append({"doc": d["id"], "act": act.replace("Polciing", "Policing"), "section": sec,
                            "heading": head, "text": excerpt(body, 700)})
            else:
                print(f"  section not found: {act} s.{sec} {head}")

        nij_out, yef_out, cp_out = external_lists(crime, nij, yef, cpted)
        save_json({"crime": crime, "name": CRIME_TYPES[crime], "docs": [d["id"] for d in rel_docs],
                   "general_docs": [d["id"] for d in gen_docs], "passages": passages, "legislation": law,
                   "nij": nij_out, "yef": yef_out, "cpted": cp_out}, os.path.join(OUT, f"{crime}.json"))
        print(f"{crime}: {len(rel_docs)} sources, {len(passages)} passages, {len(law)} law sections, "
              f"{len(nij_out)} NIJ, {len(yef_out)} YEF, {len(cp_out)} CPTED")
    write_cpted_top(cpted)
    write_all_lists(nij, yef)


if __name__ == "__main__":
    main()
