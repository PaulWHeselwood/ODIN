#!/usr/bin/env python3
"""Build ODIN's area profiles: population, Census 2021 and the Indices of Deprivation 2025.

Every source is read for 2021 LSOAs and added up to wards, local authorities, police force
areas and England and Wales with build/lsoa_lookup.json, so all levels use the same areas
as the crime data.

  * Population: ONS mid-year estimates for LSOAs (Nomis NM_2014_1, latest year), used for
    crime rates per 1,000 residents.
  * Census 2021 (ONS, Nomis TS tables): age, household composition, household deprivation,
    economic activity (unemployment), qualifications, health, disability, ethnic group,
    country of birth, household language, tenure, accommodation type and car availability.
    Counts are added up, and the page shows each as a share.
  * English Indices of Deprivation 2025 (MHCLG, File 7): IMD, Income, Employment, Education,
    Health, Crime, Barriers and Living Environment domains, IDACI and IDAOPI. Area scores are
    population-weighted averages of LSOA scores (the method of the MHCLG local authority
    summaries), with the share of residents in LSOAs in England's most deprived 10% and 20%,
    and a rank among all English wards / local authorities / force areas.
    The IoD covers England only; Welsh areas show Census data, and WIMD is listed as a gap.

Writes docs/data/context/<force>.json (that force, its LAs and wards) and
docs/data/context/national.json (all forces, and England and Wales).
"""
import csv
import io
import os
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import CACHE, DATA, LOOKUP, get_cached, load_json, nomis_csv, save_json  # noqa: E402

IOD_URL = ("https://assets.publishing.service.gov.uk/media/691ded56d140bbbaa59a2a7d/"
           "File_7_IoD2025_All_Ranks_Scores_Deciles_Population_Denominators.csv")

# Census tables: Nomis id, category dimension, {indicator: [category codes to add up]}
CENSUS = [
    ("NM_2020_1", "c2021_age_19", "TS007A Age", {
        "age_total": [0], "age_0_14": [1, 2, 3], "age_15_24": [4, 5], "age_25_44": [6, 7, 8, 9],
        "age_45_64": [10, 11, 12, 13], "age_65_plus": [14, 15, 16, 17, 18]}),
    ("NM_2023_1", "c2021_hhcomp_15", "TS003 Household composition", {
        "hh_total": [0], "hh_one_person": [1001], "hh_lone_parent": [1005], "hh_lone_parent_dep": [10]}),
    ("NM_2031_1", "c2021_dep_6", "TS011 Households by deprivation dimensions", {
        "hhdep_total": [0], "hhdep_none": [1], "hhdep_1": [2], "hhdep_2": [3], "hhdep_3plus": [4, 5]}),
    ("NM_2083_1", "c2021_eastat_20", "TS066 Economic activity status", {
        "ea_total16": [0], "ea_active": [1001, 1006], "ea_unemployed": [7, 14], "ea_employed": [1002, 1007],
        "ea_retired": [15], "ea_student": [16, 1006], "ea_home": [17], "ea_sick": [18]}),
    ("NM_2084_1", "c2021_hiqual_8", "TS067 Highest level of qualification", {
        "qual_total": [0], "qual_none": [1], "qual_level4": [6]}),
    ("NM_2055_1", "c2021_health_6", "TS037 General health", {
        "health_total": [0], "health_bad": [4, 5]}),
    ("NM_2056_1", "c2021_disability_5", "TS038 Disability", {
        "dis_total": [0], "dis_disabled": [1001]}),
    ("NM_2041_1", "c2021_eth_20", "TS021 Ethnic group", {
        "eth_total": [0], "eth_white_british": [1], "eth_white_other": [2, 3, 4, 5], "eth_asian": [1001],
        "eth_black": [1002], "eth_mixed": [1003], "eth_other": [1005]}),
    ("NM_2019_1", "c2021_cob_8", "TS004 Country of birth", {
        "cob_total": [0], "cob_uk": [1]}),
    ("NM_2036_1", "c2021_resuk_6", "TS016 Length of residence", {
        "res_total": [0], "res_under5": [4, 5]}),
    ("NM_2044_1", "c2021_hhlang_5", "TS025 Household language", {
        "lang_total": [0], "lang_no_english": [4]}),
    ("NM_2072_1", "c2021_tenure_9", "TS054 Tenure", {
        "ten_total": [0], "ten_owned": [1001], "ten_social": [1003], "ten_private": [9997]}),
    ("NM_2062_1", "c2021_acctype_9", "TS044 Accommodation type", {
        "acc_total": [0], "acc_flats": [4, 5, 6, 7]}),
    ("NM_2063_1", "c2021_cars_5", "TS045 Car or van availability", {
        "car_total": [0], "car_none": [1]}),
]
IOD_SCORES = {   # File 7 column -> key
    "Index of Multiple Deprivation (IMD) Score": "imd",
    "Income Score (rate)": "income",
    "Employment Score (rate)": "employment",
    "Education, Skills and Training Score": "education",
    "Health Deprivation and Disability Score": "health",
    "Crime Score": "crime",
    "Barriers to Housing and Services Score": "barriers",
    "Living Environment Score": "living",
    "Income Deprivation Affecting Children Index (IDACI) Score (rate)": "idaci",
    "Income Deprivation Affecting Older People (IDAOPI) Score (rate)": "idaopi",
}
DECILE_COLS = {
    "imd": "Index of Multiple Deprivation (IMD) Decile (where 1 is most deprived 10% of LSOAs)",
    "idaci": "Income Deprivation Affecting Children Index (IDACI) Decile (where 1 is most deprived 10% of LSOAs)",
    "idaopi": "Income Deprivation Affecting Older People (IDAOPI) Decile (where 1 is most deprived 10% of LSOAs)",
}
# weights: IDACI uses children 0-15, IDAOPI people 60+, the rest total population
WEIGHT = {"idaci": "Dependent Children aged 0-15: mid 2022", "idaopi": "Older population aged 60 and over: mid 2022"}
TOTAL_POP = "Total population: mid 2022"


def census_lsoa():
    """LSOA -> {indicator: count}."""
    out = defaultdict(lambda: defaultdict(int))
    for ds, dim, label, ind in CENSUS:
        code_to = defaultdict(list)
        for k, codes in ind.items():
            for c in codes:
                code_to[str(c)].append(k)
        cats = ",".join(sorted(code_to, key=int))
        rows = nomis_csv(ds, geography="TYPE151", measures=20100, **{dim: cats},
                         select=f"geography_code,{dim},obs_value")
        col = dim.upper()
        for r in rows:
            for k in code_to[r[col]]:
                out[r["GEOGRAPHY_CODE"]][k] += int(float(r["OBS_VALUE"] or 0))
        print(f"  {label}: {len(rows):,} rows")
    return out


def population_lsoa():
    rows = nomis_csv("NM_2014_1", geography="TYPE151", date="latest", gender=0, c_age=200, measures=20100,
                     select="date_name,geography_code,obs_value")
    return {r["GEOGRAPHY_CODE"]: int(r["OBS_VALUE"]) for r in rows}, rows[0]["DATE_NAME"]


def iod_lsoa():
    raw = get_cached("iod2025_file7.csv", IOD_URL).decode("utf-8-sig")
    out = {}
    for r in csv.DictReader(io.StringIO(raw)):
        d = {"pop": float(r[TOTAL_POP]), "w_idaci": float(r[WEIGHT["idaci"]]),
             "w_idaopi": float(r[WEIGHT["idaopi"]])}
        for col, k in IOD_SCORES.items():
            d[k] = float(r[col])
        for k, col in DECILE_COLS.items():
            d[k + "_dec"] = int(r[col])
        out[r["LSOA code (2021)"]] = d
    return out


def summarise_iod(lsoas, iod):
    """Population-weighted scores and the share of people in the most deprived 10% / 20%."""
    hit = [iod[l] for l in lsoas if l in iod]
    if not hit:
        return None
    out = {"lsoas": len(hit)}
    for k in IOD_SCORES.values():
        wk = "w_" + k if k in WEIGHT else "pop"
        w = sum(h[wk] for h in hit)
        out[k] = round(sum(h[k] * h[wk] for h in hit) / w, 4) if w else None
    for k in DECILE_COLS:
        wk = "w_" + k if k in WEIGHT else "pop"
        w = sum(h[wk] for h in hit) or 1
        out[k + "_top10"] = round(100 * sum(h[wk] for h in hit if h[k + "_dec"] == 1) / w, 1)
        out[k + "_top20"] = round(100 * sum(h[wk] for h in hit if h[k + "_dec"] <= 2) / w, 1)
        out[k + "_deciles"] = [sum(1 for h in hit if h[k + "_dec"] == d) for d in range(1, 11)]
    return out


def add_ranks(profiles, key="imd"):
    """Rank areas in England on each IoD score (1 = most deprived)."""
    have = [(c, p) for c, p in profiles.items() if p.get("iod")]
    for k in list(IOD_SCORES.values()):
        order = sorted(have, key=lambda cp: -(cp[1]["iod"][k] or 0))
        for i, (c, p) in enumerate(order, 1):
            p["iod"].setdefault("rank", {})[k] = i
    return len(have)


def main():
    lk = load_json(LOOKUP)["lsoa"]
    areas = load_json(os.path.join(DATA, "geo", "areas.json"))
    print("Population (Nomis NM_2014_1)...")
    pop, pop_year = population_lsoa()
    print(f"  mid-{pop_year}: {sum(pop.values()):,} people in {len(pop):,} LSOAs")
    print("Census 2021 (Nomis)...")
    cen = census_lsoa()
    print("Indices of Deprivation 2025...")
    iod = iod_lsoa()
    print(f"  {len(iod):,} English LSOAs")

    members = {"ward": defaultdict(list), "la": defaultdict(list), "force": defaultdict(list), "ew": {"ew": []}}
    for l, (w, la, f) in lk.items():
        members["ward"][w].append(l)
        members["la"][la].append(l)
        members["force"][f].append(l)
        members["ew"]["ew"].append(l)

    def profile(lsoas):
        c = defaultdict(int)
        for l in lsoas:
            for k, v in cen.get(l, {}).items():
                c[k] += v
        return {"pop": sum(pop.get(l, 0) for l in lsoas), "lsoas": len(lsoas), "census": dict(c),
                "iod": summarise_iod(lsoas, iod)}

    prof = {lvl: {code: profile(ls) for code, ls in m.items()} for lvl, m in members.items()}
    counts = {lvl: add_ranks(prof[lvl]) for lvl in ("ward", "la", "force")}
    sources = {
        "population": f"ONS mid-{pop_year} population estimates for LSOAs (Nomis NM_2014_1)",
        "census": "ONS Census 2021 topic summaries via Nomis: " + "; ".join(c[2] for c in CENSUS),
        "iod": "MHCLG English Indices of Deprivation 2025, File 7 (LSOA 2021). Area scores are "
               "population-weighted averages (IDACI weighted by children 0-15, IDAOPI by people 60+). "
               "England only.",
        "rank_counts": counts,
        "licence": "Open Government Licence v3.0",
    }
    for f, fo in areas["forces"].items():
        las = fo["las"]
        wards = [w for la in las for w in areas["las"][la]["wards"]]
        save_json({"force": f, "pop_year": pop_year, "sources": sources,
                   "force_profile": prof["force"].get(f),
                   "las": {la: prof["la"][la] for la in las if la in prof["la"]},
                   "wards": {w: prof["ward"][w] for w in wards if w in prof["ward"]}},
                  os.path.join(DATA, "context", f"{f}.json"))
    save_json({"pop_year": pop_year, "sources": sources, "ew": prof["ew"]["ew"],
               "forces": prof["force"]}, os.path.join(DATA, "context", "national.json"))
    print(f"Wrote context for {len(areas['forces'])} forces; ranked {counts}")


if __name__ == "__main__":
    os.makedirs(CACHE, exist_ok=True)
    main()
