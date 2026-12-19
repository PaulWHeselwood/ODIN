#!/usr/bin/env python3
"""Build ODIN's crime counts from a data.police.uk bulk archive.

  curl -L -o archive.zip https://data.police.uk/data/archive/latest.zip
  python3 build/build_crime.py archive.zip [--months 24]

Reads the "*-street.csv" files for the last N months (default 24: the longest report period
is 12 months, and the year before it is kept for the change figures). Each crime and ASB
incident is placed by its 2021 LSOA (build/lsoa_lookup.json from build_geography.py) in a
ward, local authority and police force area. Location is used rather than the recording
force so that wards, local authorities and forces always add up. British Transport Police
records are left out (they follow the rail network, not resident areas). Greater Manchester
Police does not publish to police.uk, so its area has no data.

Writes:
  docs/data/crime/<force>.json   counts by ward, month and crime type for that force area
  docs/data/crime/national.json  counts by force, month and crime type, with coverage notes
"""
import argparse
import csv
import io
import os
import re
import sys
import zipfile
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import CRIME_TYPES, DATA, LOOKUP, load_json, save_json  # noqa: E402

NAME_RE = re.compile(r"(\d{4}-\d{2})/\d{4}-\d{2}-(.+)-street\.csv$")
BY_NAME = {v.lower(): k for k, v in CRIME_TYPES.items()}
SKIP_FORCES = {"btp"}


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("archive")
    p.add_argument("--months", type=int, default=24)
    a = p.parse_args()
    lk = load_json(LOOKUP)["lsoa"]
    areas = load_json(os.path.join(DATA, "geo", "areas.json"))

    counts = defaultdict(int)          # (ward, month, cat) -> n
    unplaced = defaultdict(int)        # (recording force, reason) -> n
    reporters = defaultdict(set)       # month -> forces that published
    with zipfile.ZipFile(a.archive) as z:
        files = sorted(n for n in z.namelist() if NAME_RE.search(n))
        months = sorted({NAME_RE.search(n).group(1) for n in files})[-a.months:]
        files = [n for n in files if NAME_RE.search(n).group(1) in months]
        sys.stderr.write(f"{len(files)} street files, {months[0]}..{months[-1]}\n")
        for i, name in enumerate(files, 1):
            month, slug = NAME_RE.search(name).groups()
            if slug in SKIP_FORCES:
                continue
            reporters[month].add(slug)
            with z.open(name) as raw:
                for row in csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8-sig", newline="")):
                    cat = BY_NAME.get((row.get("Crime type") or "").strip().lower())
                    if cat is None:
                        unplaced[(slug, "unknown type")] += 1
                        continue
                    hit = lk.get((row.get("LSOA code") or "").strip())
                    if hit is None:
                        unplaced[(slug, "no location")] += 1
                        continue
                    counts[(hit[0], (row.get("Month") or month).strip(), cat)] += 1
            sys.stderr.write(f"\r{i}/{len(files)} {name}".ljust(80))
    sys.stderr.write("\n")

    cats = list(CRIME_TYPES)
    mi = {m: i for i, m in enumerate(months)}
    ci = {c: i for i, c in enumerate(cats)}
    ward_force = {w: areas["las"][v["la"]]["force"] for w, v in areas["wards"].items()}
    per_force = defaultdict(dict)
    force_tot = defaultdict(lambda: [[0] * len(cats) for _ in months])
    for (w, m, c), n in counts.items():
        if m not in mi:
            continue
        f = ward_force[w]
        grid = per_force[f].setdefault(w, [[0] * len(cats) for _ in months])
        grid[mi[m]][ci[c]] += n
        force_tot[f][mi[m]][ci[c]] += n
    # forces that published each month (a force area with no publisher that month is a gap)
    published = {m: sorted(reporters[m]) for m in months}
    src = ("data.police.uk bulk archive " + months[-1] + " (street-level crime and ASB, Open Government "
           "Licence v3.0), placed by 2021 LSOA in May 2026 wards (ONS best fit).")
    for f, wards in per_force.items():
        save_json({"force": f, "months": months, "cats": cats, "source": src,
                   "wards": dict(sorted(wards.items()))}, os.path.join(DATA, "crime", f"{f}.json"))
    save_json({"months": months, "cats": cats, "cat_names": CRIME_TYPES, "source": src,
               "published": published,
               "unplaced": {f"{k[0]}|{k[1]}": v for k, v in sorted(unplaced.items())},
               "forces": dict(sorted(force_tot.items()))}, os.path.join(DATA, "crime", "national.json"))
    total = sum(counts.values())
    print(f"{len(per_force)} force areas, {sum(len(v) for v in per_force.values()):,} wards with records, "
          f"{total:,} records placed, {sum(unplaced.values()):,} not placed")


if __name__ == "__main__":
    main()
