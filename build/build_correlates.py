#!/usr/bin/env python3
"""Link ODIN's area indicators to research on crime correlates.

The Handbook of Crime Correlates (Ellis, Farrington & Hoskin, 2nd ed., 2019) summarises
thousands of studies in tables, one per correlate. ODIN does not reference or reproduce the
Handbook itself. For each area indicator it shows (unemployment, income deprivation, young
people, lone-parent households, ...) this script finds the matching ecological table, takes
the studies the table lists for Britain / the UK (and, where there are few, the total count),
and looks each one up in the Handbook's reference list, so the OSARA plan can cite the
original papers.

The one-line summaries in CORRELATES are ODIN's own wording of what the research shows.

  python3 build/build_correlates.py "<path to Handbook text>"   (pdftotext output)

Writes knowledge-base/Concepts and Models/crime_correlates.json
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ROOT, save_json  # noqa: E402

OUT = os.path.join(ROOT, "knowledge-base", "Concepts and Models", "crime_correlates.json")

# indicator -> (Handbook table numbers, ODIN summary, census/IoD fields it explains)
CORRELATES = {
    "unemployment": (["3.4.6", "3.4.4"],
                     "Areas with higher unemployment tend to have somewhat higher crime, most often property crime, "
                     "but area-level findings are mixed and many studies find no significant link. Unemployment of "
                     "individuals is more consistently linked with offending.",
                     ["ea_unemployed", "employment"]),
    "income": (["3.5.3", "3.5.4", "2.7.4"],
               "Low average income and high poverty in an area are among the most consistently reported correlates "
               "of higher crime, especially violence. Children growing up in poor or welfare-dependent families "
               "have higher offending rates.",
               ["income", "imd", "idaci"]),
    "disadvantage": (["3.5.12", "3.5.13"],
                     "Disadvantaged and socially disorganised neighbourhoods consistently record more crime and "
                     "disorder.",
                     ["imd", "hhdep_3plus"]),
    "education": (["3.5.1", "3.5.2", "2.6.2"],
                  "Areas with lower average educational attainment tend to have higher crime rates, and people with "
                  "fewer years of education offend more.",
                  ["qual_none", "education"]),
    "young_people": (["2.3.7", "2.3.1"],
                     "Offending peaks in the late teens and early twenties, so areas with a larger share of "
                     "adolescents and young adults usually record more crime.",
                     ["age_15_24"]),
    "density": (["3.8.3", "3.8.4", "3.8.5"],
                "Denser and more urban areas, and crowded households, are generally associated with higher crime, "
                "most clearly for property crime.",
                ["acc_flats", "density"]),
    "mobility": (["3.8.6"],
                 "High residential turnover is associated with more crime, consistent with social disorganisation "
                 "theory: fewer stable ties mean weaker informal social control.",
                 ["ten_private", "res_under5"]),
    "home_ownership": (["3.5.14"],
                       "Areas with more owner-occupied housing tend to have less crime.",
                       ["ten_owned", "ten_social"]),
    "welfare": (["3.5.15", "3.5.16"],
                "Higher rates of welfare receipt in an area are associated with higher crime rates.",
                ["income", "employment"]),
    "lone_parents": (["4.5.1", "4.1.5"],
                     "Young people from single-parent families have higher offending rates on average, and areas "
                     "with more divorce and lone-parent households tend to have more crime.",
                     ["hh_lone_parent"]),
    "diversity": (["2.4.13"],
                  "Some area studies, mostly North American, find more crime where ethnic diversity is greater; this "
                  "is usually explained by social disorganisation and deprivation rather than diversity itself.",
                  ["eth_white_british"]),
    "immigration": (["2.5.2"],
                    "Findings on the share of immigrants in an area are mixed; many studies find no link, or lower "
                    "crime.",
                    ["cob_uk"]),
    "health": (["7.5.1"],
               "Poorer physical and mental health is associated with higher offending.",
               ["health_bad", "dis_disabled", "health"]),
    "alcohol_outlets": (["5.2.3", "5.2.2"],
                        "More alcohol outlets per head, and higher alcohol consumption, are associated with more "
                        "violence and disorder.",
                        []),
    "time_of_day": (["3.10.1", "3.10.2", "3.10.3"],
                    "Crime follows strong time patterns by hour, day of week and season, which helps target "
                    "patrols and responses.",
                    []),
}
UK = re.compile(r"(?:Britain|England|Scotland|Wales|United Kingdom|Northern Ireland|UK)\s*:\s*")
REGION_END = re.compile(r"\b(?:EUROPE|NORTH AMERICA|SOUTH AMERICA|LATIN AMERICA|ASIA|AFRICA|OCEANIA|INTERNATIONAL|MIDDLE EAST)\b"
                        r"|\b[A-Z][a-z]+(?: [A-Z][a-z]+)?\s*:")
CITE = re.compile(r"((?:[A-Z]{1,3} )?[A-Z][A-Za-z'’\-]+(?: (?:&|and) (?:[A-Z]{1,3} )?[A-Z][A-Za-z'’\-]+| et al\.)?) "
                  r"(\d{4}[a-z]?)")


def clean(t):
    t = re.sub(r"[\x07\x08\xad]", "", t)
    t = re.sub(r"This book belongs to [^\n]*\n|Copyright Elsevier 2025\n", "", t)
    return t


def table_text(t, num):
    m = list(re.finditer(rf"\nTABLE {re.escape(num)} [^\n]*", t))
    if not m:
        return ""
    start = m[-1].start()
    nxt = re.search(r"\nTABLE \d+\.\d+(?:\.\d+)?[a-z]? ", t[start + 10:])
    return t[start:start + 10 + min(nxt.start() if nxt else 6000, 6000)]


def references(t):
    m = re.search(r"\nAaltonen, M\., ", t) or re.search(r"\nReferences\n", t)
    i = m.start() if m else 0
    refs = re.sub(r"\n(?=[a-z(])", " ", t[i:])
    entries = re.split(r"\n(?=[A-Z][A-Za-z'’\-]+, (?:[A-Z]\.|[A-Z][a-z]))", refs)
    out = {}
    for e in entries:
        e = re.sub(r"\s+", " ", e).strip()
        m = re.match(r"([A-Z][A-Za-z'’\-]+), .*?\((\d{4}[a-z]?)\)", e)
        if m:
            out.setdefault((m.group(1).lower(), m.group(2)), []).append(e)
    return out


def resolve(cite, refs):
    m = CITE.search(cite)
    if not m:
        return None
    names = re.sub(r"^[A-Z]{1,3} ", "", m.group(1))
    first = re.split(r" (?:&|and) | et al\.", names)[0].strip()
    year = m.group(2)
    cands = refs.get((first.lower(), year), [])
    if len(cands) > 1:
        second = re.search(r"(?:&|and) (?:[A-Z]{1,3} )?([A-Z][A-Za-z'’\-]+)", names)
        if second:
            cands = [c for c in cands if second.group(1) in c] or cands
    return cands[0] if cands else None


def main():
    t = clean(open(sys.argv[1], encoding="utf-8").read())
    refs = references(t)
    print(f"{sum(len(v) for v in refs.values()):,} references in the reference list")
    out = {}
    for key, (tables, summary, fields) in CORRELATES.items():
        studies, total = [], 0
        for num in tables:
            tt = table_text(t, num)
            flat = re.sub(r"\s+", " ", tt)
            total += len(CITE.findall(flat))
            for m in UK.finditer(flat):
                seg = flat[m.end():m.end() + 400]
                end = REGION_END.search(seg)
                seg = seg[:end.start()] if end else seg
                for c in seg.split(";"):
                    c = c.strip(" ,.*")
                    if not CITE.search(c):
                        continue
                    ref = resolve(c, refs)
                    cite = CITE.search(c).group(0)
                    if ref and all(s["reference"] != ref for s in studies):
                        studies.append({"cite": cite, "reference": ref, "table": num})
        other = []
        if len(studies) < 5:   # few UK studies: add others from the same tables
            for num in tables:
                flat = re.sub(r"\s+", " ", table_text(t, num))
                for m in CITE.finditer(flat):
                    ref = resolve(m.group(0), refs)
                    if ref and all(x["reference"] != ref for x in studies + other):
                        other.append({"cite": m.group(0), "reference": ref, "table": num})
                    if len(studies) + len(other) >= 8:
                        break
        out[key] = {"summary": summary, "fields": fields, "uk_studies": studies[:25], "other_studies": other,
                    "studies_in_tables": total}
        print(f"{key}: {len(studies)} UK studies resolved, about {total} studies in the tables")
    save_json({"note": "Studies are those listed for Britain/the UK in the Handbook of Crime Correlates (2nd ed.) "
                       "tables on each correlate, cited here directly. Summaries are ODIN's own wording.",
               "correlates": out}, OUT, pretty=True)


if __name__ == "__main__":
    main()
