#!/usr/bin/env python3
"""Build the YEF Toolkit folder of ODIN's Knowledge Base.

The Youth Endowment Fund Toolkit (https://youthendowmentfund.org.uk/toolkit/) summarises the
evidence on approaches to preventing children and young people's involvement in violence. Each
strand is rated for impact on violence, quality of evidence (out of 5) and cost.

The script reads the Toolkit's strand list and each strand page, and writes:

  knowledge-base/YEF Toolkit/<slug>.md     one file per strand: ratings, short description, links
  knowledge-base/YEF Toolkit/index.json    the catalogue

YEF content is copyright the Youth Endowment Fund. ODIN keeps only the ratings, the strand's
one-line description and links to the full strand and its technical report.

  python3 build/build_yef.py
"""
import html
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ROOT, get, save_json  # noqa: E402

BASE = "https://youthendowmentfund.org.uk/toolkit/"
OUT = os.path.join(ROOT, "knowledge-base", "YEF Toolkit")


def text(s):
    s = re.sub(r"<[^>]+>", " ", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def strand_urls():
    page = get(BASE).decode("utf-8", "replace")
    urls = sorted(set(re.findall(r'href="(https://youthendowmentfund\.org\.uk/toolkit/[a-z0-9-]+/)"', page)))
    return [u for u in urls if not u.endswith("/feed/")]


def section(page, cls):
    i = page.find(f"approach-single__meta__section--{cls}")
    return page[i:i + 3000] if i >= 0 else ""


def stat(page, title):
    m = re.search(r'approach__meta__stat__title">\s*' + re.escape(title) + r'\s*</h3>\s*<ul[^>]*>(.*?)</ul>', page, re.S)
    return [text(x) for x in re.findall(r"<li[^>]*>(.*?)</li>", m.group(1), re.S)] if m else []


def parse(url):
    page = get(url).decode("utf-8", "replace")
    title = text(re.search(r"<h1[^>]*>(.*?)</h1>", page, re.S).group(1)) if re.search(r"<h1", page) else ""
    desc = re.search(r'<meta name="description" content="([^"]*)"', page)
    cost, evid, imp = section(page, "cost"), section(page, "quality_of_evidence"), section(page, "reduction_in_offending")
    lab = lambda seg: (re.search(r'role="img" aria-label="([^"]*)"', seg) or [None, None])[1]
    tip = lambda seg: text(html.unescape((re.search(r'js-tippy[^>]*title="([^"]*)"', seg) or [None, ""])[1]))
    modified = re.search(r'article:modified_time" content="([^"]+)"', page)
    downloads = sorted(set(re.findall(r'href="(https://youthendowmentfund\.org\.uk/wp-content/uploads/[^"]+\.pdf)"', page)))
    downloads = [u for u in downloads if not re.search(r"Application|Guidance\d|_AC_", u)]
    return {
        "title": title, "url": url, "slug": url.rstrip("/").rsplit("/", 1)[-1],
        "summary": html.unescape(desc.group(1)) if desc else "",
        "impact": lab(imp), "impact_note": tip(imp),
        "evidence": lab(evid), "evidence_note": tip(evid),
        "cost": lab(cost),
        "prevention_type": stat(page, "Prevention Type"), "setting": stat(page, "Setting"), "sectors": stat(page, "Sectors"),
        "modified": modified.group(1)[:10] if modified else None,
        "downloads": downloads[:6],
    }


def to_markdown(it):
    lines = [f"# {it['title']}", "", f"**Source:** Youth Endowment Fund Toolkit, <{it['url']}>  ",
             f"**Impact on violence:** {it['impact'] or 'not rated'}" + (f" ({it['impact_note']})" if it["impact_note"] else "") + "  ",
             f"**Evidence quality:** {it['evidence'] or 'not rated'}" + (f" ({it['evidence_note']})" if it["evidence_note"] else "") + "  ",
             f"**Cost:** {it['cost'] or 'not given'}  "]
    for k, lab in (("prevention_type", "Prevention type"), ("setting", "Setting"), ("sectors", "Sectors")):
        if it[k]:
            lines.append(f"**{lab}:** {', '.join(it[k])}  ")
    if it["modified"]:
        lines.append(f"**Strand last updated:** {it['modified']}  ")
    lines += ["", it["summary"], ""]
    if it["downloads"]:
        lines += ["## Downloads", ""] + [f"- <{u}>" for u in it["downloads"]] + [""]
    lines += ["---", "Ratings and description from the Youth Endowment Fund Toolkit (© Youth Endowment Fund). "
              "Read the full strand on the YEF website."]
    return "\n".join(lines)


def main():
    items = []
    urls = strand_urls()
    for n, u in enumerate(urls, 1):
        try:
            it = parse(u)
        except Exception as e:  # noqa: BLE001
            print(f"  could not read {u}: {e}")
            continue
        if not it["title"]:
            continue
        items.append(it)
        os.makedirs(OUT, exist_ok=True)
        with open(os.path.join(OUT, it["slug"] + ".md"), "w", encoding="utf-8") as f:
            f.write(to_markdown(it))
        sys.stderr.write(f"\r{n}/{len(urls)}".ljust(12))
        time.sleep(0.3)
    sys.stderr.write("\n")
    items.sort(key=lambda x: x["title"].lower())
    save_json({"source": "Youth Endowment Fund Toolkit, " + BASE, "retrieved": time.strftime("%Y-%m-%d"), "items": items},
              os.path.join(OUT, "index.json"), pretty=True)
    print(f"{len(items)} YEF Toolkit strands written")


if __name__ == "__main__":
    main()
