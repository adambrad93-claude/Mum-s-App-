#!/usr/bin/env python3
"""Build public/data/foods.json from the CoFID spreadsheet and our everyday-foods list.

Uses only the Python standard library (an .xlsx file is a zip of XML files).

    python3 scripts/build_foods.py

Output shape (kept compact so it loads quickly on a phone):

    {
      "v": "CoFID 2021",
      "e": [[name, calories_per_100g, protein_per_100g, cofid_code, [aliases], [[portion_label, grams], ...]], ...],
      "c": [[cofid_code, cofid_name, calories_per_100g, protein_per_100g], ...]
    }

"e" holds everyday foods with plain-English names and household portions.
"c" holds every CoFID food with a calorie value.
"""
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
XLSX = ROOT / "data-src" / "cofid-2021.xlsx"
EVERYDAY = ROOT / "data-src" / "everyday-foods.json"
OUT = ROOT / "public" / "data" / "foods.json"

SHEET_NAME = "1.3 Proximates"
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
REL_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


class BuildError(Exception):
    pass


def _col_index(ref):
    """'C12' -> 2 (zero-based column index)."""
    letters = re.match(r"[A-Z]+", ref).group(0)
    n = 0
    for ch in letters:
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def read_sheet(xlsx_path, sheet_name):
    """Return the rows of one worksheet as lists of strings (or None for empty cells)."""
    with zipfile.ZipFile(xlsx_path) as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root.findall("m:si", NS):
                shared.append("".join(t.text or "" for t in si.iter("{%s}t" % NS["m"])))

        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rid = None
        for s in wb.find("m:sheets", NS):
            if s.get("name").strip() == sheet_name:
                rid = s.get(REL_NS)
        if rid is None:
            raise BuildError(f"Sheet {sheet_name!r} not found in {xlsx_path}")

        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        target = None
        for r in rels:
            if r.get("Id") == rid:
                target = r.get("Target")
        target = target.lstrip("/")
        if not target.startswith("xl/"):
            target = "xl/" + target

        sheet = ET.fromstring(z.read(target))
        rows = []
        for row in sheet.iter("{%s}row" % NS["m"]):
            values = {}
            for c in row.findall("m:c", NS):
                t = c.get("t")
                if t == "inlineStr":
                    val = "".join(x.text or "" for x in c.iter("{%s}t" % NS["m"]))
                else:
                    v = c.find("m:v", NS)
                    val = v.text if v is not None else None
                    if t == "s" and val is not None:
                        val = shared[int(val)]
                values[_col_index(c.get("r"))] = val
            width = max(values) + 1 if values else 0
            rows.append([values.get(i) for i in range(width)])
        return rows


def parse_number(raw):
    """CoFID values: numbers as text, 'Tr' = trace (0), 'N' = not known, blank = not known."""
    if raw is None:
        return None
    s = str(raw).strip()
    if s == "":
        return None
    if s.lower() in ("tr", "trace"):
        return 0.0
    if s.upper() == "N":
        return None
    s = s.strip("()")  # some values are bracketed estimates
    try:
        return float(s)
    except ValueError:
        return None


def find_columns(header):
    def find(pred, label):
        for i, h in enumerate(header):
            if h and pred(h.strip().lower()):
                return i
        raise BuildError(f"Column {label!r} not found in header")

    return {
        "code": find(lambda h: h == "food code", "Food Code"),
        "name": find(lambda h: h == "food name", "Food Name"),
        "kcal": find(lambda h: h.startswith("energy (kcal)"), "Energy (kcal)"),
        "prot": find(lambda h: h.startswith("protein"), "Protein (g)"),
    }


def extract_cofid(rows):
    """Turn sheet rows into {code: (name, kcal, protein)}."""
    header_i = next(i for i, r in enumerate(rows) if r and r[0] and r[0].strip().lower() == "food code")
    cols = find_columns(rows[header_i])
    foods = {}
    for r in rows[header_i + 1:]:
        def cell(k):
            i = cols[k]
            return r[i] if i < len(r) else None

        code, name = cell("code"), cell("name")
        if not code or not name:
            continue
        kcal = parse_number(cell("kcal"))
        if kcal is None:
            continue
        prot = parse_number(cell("prot")) or 0.0
        foods[code.strip()] = (" ".join(name.split()), round(kcal), round(prot, 1))
    return foods


def build(cofid, everyday):
    e = []
    names = set()
    for item in everyday:
        code = item["cofid"]
        if code not in cofid:
            raise BuildError(f"Everyday food {item['name']!r} uses unknown CoFID code {code!r}")
        if item["name"].lower() in names:
            raise BuildError(f"Duplicate everyday food name {item['name']!r}")
        names.add(item["name"].lower())
        portions = item.get("portions") or []
        if not portions:
            raise BuildError(f"Everyday food {item['name']!r} has no portions")
        for label, grams in portions:
            if not (isinstance(grams, (int, float)) and 0 < grams <= 2000):
                raise BuildError(f"Bad portion {label!r} for {item['name']!r}")
        _, kcal, prot = cofid[code]
        if "kcal" in item:  # allow an explicit override for composite items
            kcal = item["kcal"]
        if "protein" in item:
            prot = item["protein"]
        e.append([item["name"], kcal, prot, code, item.get("aliases", []), portions])
    c = [[code, n, k, p] for code, (n, k, p) in sorted(cofid.items(), key=lambda kv: kv[1][0].lower())]
    return {"v": "CoFID 2021", "e": e, "c": c}


def main():
    cofid = extract_cofid(read_sheet(XLSX, SHEET_NAME))
    everyday = json.loads(EVERYDAY.read_text(encoding="utf-8"))
    data = build(cofid, everyday)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {OUT.relative_to(ROOT)}: {len(data['e'])} everyday foods, {len(data['c'])} CoFID foods, "
          f"{OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    try:
        main()
    except BuildError as err:
        print(f"ERROR: {err}", file=sys.stderr)
        sys.exit(1)
