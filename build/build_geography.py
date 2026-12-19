#!/usr/bin/env python3
"""Build ODIN's geography: Police Force Area > Local Authority > Ward, with map boundaries.

Everything in ODIN is built up from 2021 LSOAs (small areas of about 1,500 people). Each
police.uk crime carries its LSOA, and the Census, population and Indices of Deprivation are all
published for LSOAs, so one lookup puts every figure in the same wards, local authorities
and force areas:

  LSOA21 -> Ward (May 2026, ONS best fit) -> Local Authority District (May 2026)
         -> Police Force Area (ONS LAD26_CSP26_PFA26 lookup)

Writes:
  build/lsoa_lookup.json          LSOA -> [ward, LA, force], read by the other builders
  docs/data/geo/areas.json        names and the force > LA > ward hierarchy
  docs/data/geo/forces.geojson    force area boundaries (generalised) for the national map
  docs/data/geo/<force>.geojson   that force's LA and ward boundaries (generalised)

Sources (ONS Open Geography Portal, Open Government Licence):
  LSOA21_WD26_LAD26_EW_LU, LAD26_CSP26_PFA26_EW_LU, WD_MAY_2026_UK_BGC,
  Local_Authority_Districts_May_2026_Boundaries_UK_BGC, Police_Force_Areas_Dec_2024_EW_BGC
"""
import os
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DATA, LOOKUP, PFA_TO_FORCE, arcgis, arcgis_all, save_json  # noqa: E402

LSOA_LAYER = "LSOA21_WD26_LAD26_EW_LU"
PFA_LOOKUP = "LAD26_CSP26_PFA26_EW_LU"
WARD_BOUNDS = "WD_MAY_2026_UK_BGC"
LAD_BOUNDS = "Local_Authority_Districts_May_2026_Boundaries_UK_BGC"
PFA_BOUNDS = "Police_Force_Areas_Dec_2024_EW_BGC"
OFFSET = {"ward": 0.0004, "lad": 0.0008, "pfa": 0.002}   # simplification, degrees (~40/80/200 m)


def to_geojson(rings, ndp=5):
    """Esri rings -> GeoJSON MultiPolygon (outer rings are clockwise, holes anticlockwise)."""
    polys = []
    for ring in rings:
        pts = [[round(x, ndp), round(y, ndp)] for x, y in ring]
        area = sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1]))
        if area < 0 or not polys:      # clockwise in Esri = outer ring
            polys.append([pts])
        else:
            polys[-1].append(pts)
    return {"type": "MultiPolygon", "coordinates": polys}


def bounds(layer, code, offset, where="1=1"):
    feats = arcgis_all(layer, order="FID", where=where, outSR=4326, returnGeometry="true",
                       maxAllowableOffset=offset, geometryPrecision=5, outFields=code, page=200)
    return {f["attributes"][code]: f["geometry"]["rings"] for f in feats if f.get("geometry")}


def main():
    # LA -> force
    lad_force, lad_name = {}, {}
    for f in arcgis(PFA_LOOKUP, returnGeometry="false"):
        a = f["attributes"]
        lad_force[a["LAD26CD"]] = PFA_TO_FORCE[a["PFA26NM"]]
        lad_name[a["LAD26CD"]] = a["LAD26NM"]
    # LSOA -> ward -> LA
    rows = arcgis_all(LSOA_LAYER, returnGeometry="false", outFields="LSOA21CD,WD26CD,WD26NM,LAD26CD,LAD26NM")
    lookup, ward_name, ward_lad, ward_lsoas = {}, {}, {}, defaultdict(int)
    for r in (x["attributes"] for x in rows):
        lad = r["LAD26CD"]
        force = lad_force[lad]
        lookup[r["LSOA21CD"]] = [r["WD26CD"], lad, force]
        ward_name[r["WD26CD"]] = r["WD26NM"]
        ward_lad[r["WD26CD"]] = lad
        ward_lsoas[r["WD26CD"]] += 1
    print(f"{len(lookup):,} LSOAs, {len(ward_name):,} wards, {len(lad_force)} local authorities")
    save_json({"source": f"ONS {LSOA_LAYER} (best fit) and {PFA_LOOKUP}", "fields": ["ward", "la", "force"],
               "lsoa": dict(sorted(lookup.items()))}, LOOKUP)

    force_names = {v: k for k, v in PFA_TO_FORCE.items()}
    nice = {"London, City of": "City of London", "Metropolitan Police": "Metropolitan Police Service"}
    forces = {}
    for lad, force in lad_force.items():
        fo = forces.setdefault(force, {"id": force, "name": nice.get(force_names[force], force_names[force]),
                                       "las": []})
        fo["las"].append(lad)
    las = {lad: {"name": lad_name[lad], "force": lad_force[lad], "wards": []} for lad in lad_force}
    for w, lad in ward_lad.items():
        las[lad]["wards"].append(w)
    for la in las.values():
        la["wards"].sort(key=lambda w: ward_name[w])
    for fo in forces.values():
        fo["las"].sort(key=lambda c: lad_name[c])
    areas = {
        "source": "ONS Open Geography Portal: wards and local authorities (May 2026), police force areas "
                  "(Dec 2024), LSOA 2021 best-fit lookup. Open Government Licence v3.0.",
        "forces": dict(sorted(forces.items(), key=lambda kv: kv[1]["name"])),
        "las": las,
        "wards": {w: {"name": ward_name[w], "la": ward_lad[w], "lsoas": ward_lsoas[w]} for w in sorted(ward_name)},
    }
    save_json(areas, os.path.join(DATA, "geo", "areas.json"))

    # Boundaries
    pfa = bounds(PFA_BOUNDS, "PFA24NM", OFFSET["pfa"])
    feats = [{"type": "Feature", "properties": {"id": PFA_TO_FORCE[n], "name": forces[PFA_TO_FORCE[n]]["name"]},
              "geometry": to_geojson(r)} for n, r in pfa.items() if n in PFA_TO_FORCE]
    save_json({"type": "FeatureCollection", "features": feats}, os.path.join(DATA, "geo", "forces.geojson"))
    print(f"forces.geojson: {len(feats)} force areas")

    for force, fo in forces.items():
        codes = fo["las"]
        inlist = ",".join(f"'{c}'" for c in codes)
        lad_b = bounds(LAD_BOUNDS, "LAD26CD", OFFSET["lad"], where=f"LAD26CD IN ({inlist})")
        ward_b = bounds(WARD_BOUNDS, "WD26CD", OFFSET["ward"], where=f"LAD26CD IN ({inlist})")
        feats = [{"type": "Feature", "properties": {"level": "la", "id": c, "name": lad_name[c]},
                  "geometry": to_geojson(lad_b[c])} for c in codes if c in lad_b]
        missing = [w for c in codes for w in las[c]["wards"] if w not in ward_b]
        feats += [{"type": "Feature", "properties": {"level": "ward", "id": w, "name": ward_name[w],
                                                     "la": ward_lad[w]},
                   "geometry": to_geojson(r)} for w, r in ward_b.items() if w in ward_name]
        path = save_json({"type": "FeatureCollection", "features": feats},
                         os.path.join(DATA, "geo", f"{force}.geojson"))
        print(f"{force}: {len(codes)} LAs, {len(ward_b)} wards, {os.path.getsize(path) // 1024} KB"
              + (f", {len(missing)} wards with no boundary" if missing else ""))


if __name__ == "__main__":
    main()
