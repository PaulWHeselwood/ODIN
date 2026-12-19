"""Build the Knowledge Base indexes for ODIN's New Build Research Report.

Outputs
  docs/kb/new-build.json   design-guide passages (with page numbers) grouped by CPTED principle and by
                           design topic, from the Secured by Design and other design guides in the
                           Knowledge Base, plus the CPTED research that best supports each principle
  docs/kb/cpted-all.json   every CPTED publication in compact form, for the in-browser search

Needs docs/kb/catalogue.json (from build_kb.py), knowledge-base/CPTED/catalogue.json (from
build_cpted.py) and the Knowledge Base PDFs under KB_ROOT (text is cached by build_kb.py).

  KB_ROOT=/path/to/knowledge-base python3 build/build_newbuild.py
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DOCS, ROOT, load_json, save_json  # noqa: E402
from build_kb import FOLDERS, KB_ROOT, doc_id, excerpt, paragraphs, pdf_text  # noqa: E402
from build_cpted import PRINCIPLES  # noqa: E402

OUT = os.path.join(DOCS, "kb")

# design guides in the Knowledge Base, matched on catalogue title
GUIDES = re.compile(r"Residential Guide|Commercial Design Guide|Approved Document Q|Self Build|Specialist and Supported Housing|"
                    r"Safer Places Wales|New Schools|Hospitals 20|Youth-?Shelters|Review and Current Status of Crime Prevention "
                    r"through Environmental Design|Hedges|Protect UK Physical security|Npsa Operational|"
                    r"SECURED BY DESIGN SECURITY ADVICE GUIDE|Little Yellow Book", re.I)

ABOUT = {
    "Natural surveillance": "Arrange buildings, windows, lighting and landscaping so that streets, paths, parking and "
                            "public spaces are overlooked by residents and passers-by.",
    "Access control": "Use the layout, boundaries, gates and entrances to limit who can reach private and semi-private "
                      "space, and avoid routes that give offenders easy access and escape.",
    "Territoriality / defensible space": "Make clear what is public, semi-private and private, so residents feel "
                                         "ownership and strangers stand out.",
    "Maintenance and image": "Design for low maintenance and plan for management, so the area looks cared for and "
                             "signs of disorder are dealt with quickly.",
    "Activity support": "Place uses and facilities so that public spaces have legitimate activity and are well used.",
    "Target hardening": "Use tested doors, windows, locks and other physical security to the standards in Approved "
                        "Document Q and Secured by Design.",
    "Second-generation CPTED": "Build social cohesion, community culture and connections alongside the physical design.",
    "Third-generation / sustainability": "Link crime prevention with sustainable, green and smart design.",
}

TOPICS = {
    "Layout and permeability": r"permeab|through route|cul-de-sac|footpath|road layout|layout|connectivity|movement",
    "Parking": r"\bparking\b|car park|garage|in-curtilage|parking court",
    "Lighting": r"lighting|lit\b|luminaire|street light",
    "Boundaries and gardens": r"boundar|fenc|rear garden|gates?\b|wall\b|hedge",
    "Doors, windows and locks": r"\bdoors?\b|windows?\b|\block|PAS 24|glazing|letter ?(plate|box)",
    "Communal entrances and flats": r"communal|apartment|flats?\b|access control|entry system|mail ?box|post delivery|lobby",
    "Cycle and bin storage": r"cycle stor|bicycle stor|bin stor|refuse stor|bin store|cycle parking|bike stor|cycle shelter",
    "Public open space and play": r"open space|play area|play space|playground|park\b|landscap|youth shelter|planting",
    "Non-residential and mixed use": r"commercial|retail|mixed use|school|hospital|premises|business",
}
# guides written for new homes and places come first
CORE = re.compile(r"Residential Guide|Approved Document Q|Self Build|Safer Places Wales|Specialist and Supported Housing|"
                  r"SECURED BY DESIGN SECURITY ADVICE|Review and Current Status", re.I)
GUIDANCE = re.compile(r"\b(should|must|recommend|ensure|avoid|consider|design|provide)\b", re.I)


def write_cpted_all():
    cpted = load_json(os.path.join(ROOT, "knowledge-base", "CPTED", "catalogue.json"))["records"]
    names = list(PRINCIPLES)
    compact = []
    for r in cpted:
        ab = r.get("abstract") or ""
        compact.append({"id": r["id"], "t": r.get("title"), "y": r.get("year"), "j": r.get("journal"),
                        "ref": r.get("citation"), "l": r.get("link"), "oa": r.get("oa_url") if r.get("is_oa") else None,
                        "ab": excerpt(ab, 420) if ab else None, "kw": "; ".join((r.get("keywords") or [])[:8]),
                        "p": [names.index(p) for p in r.get("principles", [])], "c": r.get("crime_types", []),
                        "n": r.get("cited_by") or 0})
    save_json({"principles": names, "records": compact}, os.path.join(OUT, "cpted-all.json"))
    print(f"cpted-all.json: {len(compact)} publications")


def main():
    if "--cpted-only" in sys.argv:   # monthly update: no PDFs needed
        write_cpted_all()
        return
    cat = load_json(os.path.join(OUT, "catalogue.json"))["docs"]
    guides = {i: d for i, d in cat.items() if GUIDES.search(d["title"])}
    print(f"{len(guides)} design guides:", "; ".join(sorted(d["title"] for d in guides.values())))
    # find the source files again (catalogue ids are hashes of folder/file)
    files = {}
    for folder in FOLDERS:
        path = os.path.join(KB_ROOT, folder)
        if os.path.isdir(path):
            for name in os.listdir(path):
                if name.lower().endswith(".pdf") and doc_id(folder, name) in guides:
                    files[doc_id(folder, name)] = (folder, name)
    prx = {k: re.compile(v, re.I) for k, v in PRINCIPLES.items()}
    trx = {k: re.compile(v, re.I) for k, v in TOPICS.items()}
    by_p = {k: [] for k in PRINCIPLES}
    by_t = {k: [] for k in TOPICS}
    for did, (folder, name) in files.items():
        for pno, t in paragraphs(pdf_text(folder, name)):
            g = len(GUIDANCE.findall(t))
            if not g:
                continue
            g += 4 if CORE.search(guides[did]["title"]) else 0
            for k, rx in prx.items():
                h = len(rx.findall(t))
                if h:
                    by_p[k].append((h * 2 + g, did, pno, t))
            for k, rx in trx.items():
                h = len(rx.findall(t))
                if h >= 2:
                    by_t[k].append((h * 2 + g, did, pno, t))

    def pick(rows, n):
        # best passages, at most two per guide, so several guides are represented
        rows.sort(key=lambda r: -r[0])
        out, per_doc, seen = [], {}, set()
        for s, did, pno, t in rows:
            if (did, pno) in seen or per_doc.get(did, 0) >= 2:
                continue
            seen.add((did, pno))
            per_doc[did] = per_doc.get(did, 0) + 1
            out.append({"doc": did, "page": pno, "text": excerpt(t), "score": s,
                        "core": bool(CORE.search(guides[did]["title"]))})
            if len(out) >= n:
                break
        return out

    cpted = load_json(os.path.join(ROOT, "knowledge-base", "CPTED", "catalogue.json"))["records"]
    principles = {}
    for k in PRINCIPLES:
        recs = sorted((r for r in cpted if k in r.get("principles", [])),
                      key=lambda r: (-(1 if r.get("abstract") else 0), -(r.get("cited_by") or 0)))
        principles[k] = {"about": ABOUT[k], "passages": pick(by_p[k], 8), "cpted": [r["id"] for r in recs[:6]],
                         "count": sum(1 for r in cpted if k in r.get("principles", []))}
    topics = {k: {"passages": pick(v, 10)} for k, v in by_t.items()}
    save_json({"guides": sorted(guides, key=lambda i: guides[i]["title"]), "principles": principles, "topics": topics},
              os.path.join(OUT, "new-build.json"))

    write_cpted_all()
    for k, v in principles.items():
        print(f"{k}: {len(v['passages'])} guide passages, {v['count']} publications")
    for k, v in topics.items():
        print(f"{k}: {len(v['passages'])} guide passages")


if __name__ == "__main__":
    main()
