"""Shared helpers for the ODIN data builders (standard library only)."""
import csv
import io
import json
import os
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, "docs")
DATA = os.path.join(DOCS, "data")
CACHE = os.path.join(ROOT, ".cache")
LOOKUP = os.path.join(ROOT, "build", "lsoa_lookup.json")

ARCGIS = "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services"
NOMIS = "https://www.nomisweb.co.uk/api/v01/dataset"
POLICE_API = "https://data.police.uk/api"

# ONS police force area name -> data.police.uk force id
PFA_TO_FORCE = {
    "Avon and Somerset": "avon-and-somerset", "Bedfordshire": "bedfordshire", "Cambridgeshire": "cambridgeshire",
    "Cheshire": "cheshire", "London, City of": "city-of-london", "Cleveland": "cleveland", "Cumbria": "cumbria",
    "Derbyshire": "derbyshire", "Devon & Cornwall": "devon-and-cornwall", "Dorset": "dorset", "Durham": "durham",
    "Dyfed-Powys": "dyfed-powys", "Essex": "essex", "Gloucestershire": "gloucestershire",
    "Greater Manchester": "greater-manchester", "Gwent": "gwent", "Hampshire": "hampshire",
    "Hertfordshire": "hertfordshire", "Humberside": "humberside", "Kent": "kent", "Lancashire": "lancashire",
    "Leicestershire": "leicestershire", "Lincolnshire": "lincolnshire", "Merseyside": "merseyside",
    "Metropolitan Police": "metropolitan", "Norfolk": "norfolk", "North Wales": "north-wales",
    "North Yorkshire": "north-yorkshire", "Northamptonshire": "northamptonshire", "Northumbria": "northumbria",
    "Nottinghamshire": "nottinghamshire", "South Wales": "south-wales", "South Yorkshire": "south-yorkshire",
    "Staffordshire": "staffordshire", "Suffolk": "suffolk", "Surrey": "surrey", "Sussex": "sussex",
    "Thames Valley": "thames-valley", "Warwickshire": "warwickshire", "West Mercia": "west-mercia",
    "West Midlands": "west-midlands", "West Yorkshire": "west-yorkshire", "Wiltshire": "wiltshire",
}

# The 14 Home Office / police.uk street-level categories (police.uk id -> display name)
CRIME_TYPES = {
    "anti-social-behaviour": "Anti-social behaviour",
    "bicycle-theft": "Bicycle theft",
    "burglary": "Burglary",
    "criminal-damage-arson": "Criminal damage and arson",
    "drugs": "Drugs",
    "other-theft": "Other theft",
    "possession-of-weapons": "Possession of weapons",
    "public-order": "Public order",
    "robbery": "Robbery",
    "shoplifting": "Shoplifting",
    "theft-from-the-person": "Theft from the person",
    "vehicle-crime": "Vehicle crime",
    "violent-crime": "Violence and sexual offences",
    "other-crime": "Other crime",
}


def get(url, params=None, tries=5, timeout=180):
    if params:
        url += "?" + urllib.parse.urlencode(params)
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "odin-builder/1.0"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(3 * (i + 1))


def get_cached(name, url, params=None):
    """Download once into .cache/ (handy while developing; the cache is git-ignored)."""
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        data = get(url, params)
        with open(path, "wb") as f:
            f.write(data)
    with open(path, "rb") as f:
        return f.read()


def arcgis(layer, **params):
    q = {"where": "1=1", "outFields": "*", "f": "json", "resultRecordCount": 2000}
    q.update(params)
    d = json.loads(get(f"{ARCGIS}/{urllib.parse.quote(layer)}/FeatureServer/0/query", q))
    if "error" in d:
        raise RuntimeError(f"{layer}: {d['error']}")
    return d["features"]


def arcgis_all(layer, order="ObjectId", page=1000, **params):
    """Every row of a layer (the server pages its results)."""
    out = []
    while True:
        feats = arcgis(layer, resultOffset=len(out), resultRecordCount=page, orderByFields=order, **params)
        out += feats
        if len(feats) < page:
            return out


def nomis_csv(dataset, **params):
    """All rows of a Nomis query, paged 25,000 rows at a time."""
    rows, off = [], 0
    while True:
        raw = get(f"{NOMIS}/{dataset}.data.csv", dict(params, recordoffset=off, recordlimit=25000)).decode("utf-8-sig")
        page = list(csv.DictReader(io.StringIO(raw)))
        rows += page
        if len(page) < 25000:
            return rows
        off += 25000


def save_json(obj, path, pretty=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        if pretty:
            json.dump(obj, f, ensure_ascii=False, indent=1)
        else:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    return path


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)
