"""Tests for scripts/build_foods.py (the CoFID conversion). Run: python3 -m unittest discover -s tests"""
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_foods as bf  # noqa: E402


def col(i):
    s = ""
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s


def make_xlsx(path, sheet_name, rows):
    """Write a minimal .xlsx with one worksheet, using inline strings."""
    def cell(ref, v):
        if v is None:
            return ""
        if isinstance(v, (int, float)):
            return f'<c r="{ref}"><v>{v}</v></c>'
        v = str(v).replace("&", "&amp;").replace("<", "&lt;")
        return f'<c r="{ref}" t="inlineStr"><is><t>{v}</t></is></c>'

    xml_rows = "".join(
        f'<row r="{r + 1}">' + "".join(cell(f"{col(c)}{r + 1}", v) for c, v in enumerate(row)) + "</row>"
        for r, row in enumerate(rows)
    )
    ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    rel_ns = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("xl/workbook.xml",
                   f'<workbook {ns} {rel_ns}><sheets>'
                   f'<sheet name="Notes" sheetId="1" r:id="rId1"/>'
                   f'<sheet name="{sheet_name}" sheetId="2" r:id="rId2"/></sheets></workbook>')
        z.writestr("xl/_rels/workbook.xml.rels",
                   '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>'
                   '<Relationship Id="rId2" Type="worksheet" Target="worksheets/sheet2.xml"/></Relationships>')
        z.writestr("xl/worksheets/sheet1.xml", f'<worksheet {ns}><sheetData/></worksheet>')
        z.writestr("xl/worksheets/sheet2.xml", f'<worksheet {ns}><sheetData>{xml_rows}</sheetData></worksheet>')


HEADER = ["Food Code", "Food Name", "Description", "Group", "Previous", "Main data references", "Footnote",
          "Water (g)", "Total nitrogen (g)", "Protein (g)", "Fat (g)", "Carbohydrate (g)", "Energy (kcal) (kcal)", "Energy (kJ) (kJ)"]
ROWS = [
    HEADER,
    [None] * 7 + ["WATER", "TOTNIT", "PROT", "FAT", "CHO", "KCALS", "KJ"],
    [None] * 7 + ["Water", "Total nitrogen", "Protein", "Fat", "Carbohydrate", "kcal", "kJ"],
    ["11-1001", "Bread, white, toasted", "", "AB", None, "", None, "27.3", "1.70", "9.7", "1.6", "57.2", "267", "1131"],
    ["17-169", "Tea, infusion, average, with semi-skimmed milk", "", "PA", None, "", None, "98", "Tr", "0.5", "0.2", "0.7", "7", "29"],
    ["17-063", "Sugar, white", "", "SC", None, "", None, "Tr", "0", "Tr", "0", "105.3", "394", "1680"],
    ["13-999", "Mystery veg", "", "DG", None, "", None, "90", "N", "N", "N", "N", "N", "N"],
    ["13-998", "Blank energy", "", "DG", None, "", None, "90", "", "1", "", "", None, None],
    ["14-001", "Spaced   out    name", "", "FA", None, "", None, "80", "", "(1.25)", "", "", 50, 210],
]


class TestConversion(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.xlsx = Path(self.tmp.name) / "cofid.xlsx"
        make_xlsx(self.xlsx, "1.3 Proximates", ROWS)

    def tearDown(self):
        self.tmp.cleanup()

    def test_reads_the_right_sheet_and_columns(self):
        foods = bf.extract_cofid(bf.read_sheet(self.xlsx, "1.3 Proximates"))
        self.assertEqual(foods["11-1001"], ("Bread, white, toasted", 267, 9.7))

    def test_trace_counts_as_zero(self):
        foods = bf.extract_cofid(bf.read_sheet(self.xlsx, "1.3 Proximates"))
        self.assertEqual(foods["17-063"], ("Sugar, white", 394, 0.0))

    def test_unknown_or_blank_calories_are_dropped(self):
        foods = bf.extract_cofid(bf.read_sheet(self.xlsx, "1.3 Proximates"))
        self.assertNotIn("13-999", foods)
        self.assertNotIn("13-998", foods)

    def test_numbers_bracketed_estimates_and_spaces(self):
        foods = bf.extract_cofid(bf.read_sheet(self.xlsx, "1.3 Proximates"))
        self.assertEqual(foods["14-001"], ("Spaced out name", 50, 1.2))

    def test_missing_sheet_is_an_error(self):
        with self.assertRaises(bf.BuildError):
            bf.read_sheet(self.xlsx, "No such sheet")

    def test_parse_number(self):
        self.assertEqual(bf.parse_number("12.5"), 12.5)
        self.assertEqual(bf.parse_number("Tr"), 0.0)
        self.assertIsNone(bf.parse_number("N"))
        self.assertIsNone(bf.parse_number(""))
        self.assertIsNone(bf.parse_number(None))
        self.assertEqual(bf.parse_number("(3)"), 3.0)

    def test_build_merges_everyday_foods(self):
        cofid = bf.extract_cofid(bf.read_sheet(self.xlsx, "1.3 Proximates"))
        everyday = [{"name": "Tea with semi-skimmed milk", "cofid": "17-169", "aliases": ["cuppa"], "portions": [["1 mug", 260]]}]
        out = bf.build(cofid, everyday)
        self.assertEqual(out["e"], [["Tea with semi-skimmed milk", 7, 0.5, "17-169", ["cuppa"], [["1 mug", 260]]]])
        self.assertEqual(len(out["c"]), 4)
        self.assertEqual(out["c"][0][1], "Bread, white, toasted")  # sorted by name
        json.dumps(out)  # must be JSON-serialisable

    def test_build_rejects_unknown_code(self):
        cofid = bf.extract_cofid(bf.read_sheet(self.xlsx, "1.3 Proximates"))
        with self.assertRaises(bf.BuildError):
            bf.build(cofid, [{"name": "Typo", "cofid": "99-999", "portions": [["1", 10]]}])

    def test_build_rejects_bad_portions_and_duplicates(self):
        cofid = bf.extract_cofid(bf.read_sheet(self.xlsx, "1.3 Proximates"))
        with self.assertRaises(bf.BuildError):
            bf.build(cofid, [{"name": "No portions", "cofid": "17-169", "portions": []}])
        with self.assertRaises(bf.BuildError):
            bf.build(cofid, [{"name": "Huge", "cofid": "17-169", "portions": [["1 bath", 90000]]}])
        dup = {"name": "Tea", "cofid": "17-169", "portions": [["1 mug", 260]]}
        with self.assertRaises(bf.BuildError):
            bf.build(cofid, [dup, dict(dup)])


class TestRealData(unittest.TestCase):
    """Checks on the real, committed CoFID file and generated foods.json."""

    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((ROOT / "public" / "data" / "foods.json").read_text(encoding="utf-8"))

    def test_foods_json_is_up_to_date(self):
        cofid = bf.extract_cofid(bf.read_sheet(bf.XLSX, bf.SHEET_NAME))
        everyday = json.loads(bf.EVERYDAY.read_text(encoding="utf-8"))
        self.assertEqual(bf.build(cofid, everyday), self.data,
                         "public/data/foods.json is out of date: run python3 scripts/build_foods.py")

    def test_spot_check_values_against_cofid(self):
        c = {row[0]: row for row in self.data["c"]}
        self.assertEqual(c["11-1001"][1:], ["Bread, white, toasted", 267, 9.7])
        self.assertEqual(c["12-313"][1:], ["Milk, semi-skimmed, pasteurised, average", 46, 3.5])
        self.assertEqual(c["17-169"][2], 7)

    def test_everyday_foods_are_sensible(self):
        self.assertGreaterEqual(len(self.data["e"]), 300)
        for name, kcal, prot, code, aliases, portions in self.data["e"]:
            self.assertTrue(0 <= kcal <= 900, name)
            self.assertTrue(0 <= prot <= 100, name)
            self.assertTrue(portions, name)
            self.assertNotIn("kcal", " ".join([name] + [p[0] for p in portions]).lower(), name)


if __name__ == "__main__":
    unittest.main()
