"""Offline verification. These tests need only the standard library."""
import csv
import json
from collections import Counter
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
sys.path.insert(0, str(ROOT))
from explorer import page
from inventory import scan
from stage import hook, PITCH
from probe.reader import HEADER, EVENT, SIZE, read


def rows(filename):
    with (ROOT / "docs" / filename).open(encoding="utf-8") as stream:
        return list(csv.DictReader(stream))


class Catalog(unittest.TestCase):
    def test_sites(self):
        sites = rows("reads.csv")
        self.assertEqual(len({(s["file"],s["line"],s["column"]) for s in sites}), 216)
        self.assertEqual(Counter(s["kind"] for s in sites), {"direct":180, "TrackerAdr":36})
        fields = rows("fields.csv")
        self.assertEqual(len(set(f["key"] for f in fields)),168)
        active = [f for f in fields if f["status"] == "read"]
        keys = {k for s in sites for k in s["fields"].split(" or ")}
        self.assertEqual(keys, {f["key"] for f in active})
        self.assertTrue(all(f["definition"] and f["symbol"] and f["width"] for f in active))
        self.assertTrue(all(s["method"] and s["source"] for s in sites))
        self.assertEqual(Counter(f["module"] for f in active),
                         {"game.rel":102, "main.dol":41, "Gecko scratch":4})

    def test_cpu_reads(self):
        fields = {f["key"]: f for f in rows("fields.csv")}
        sites = rows("reads.csv")
        for key, address, member, width, operand in (
            ("aTeamIsCPU", "0x80892ACA", "teamIsCPU", "U8", "aTeamIsCPU + team"),
            ("aCPULevel", "0x808929A0", "AIDifficulty0Special3Weak", "U32",
             "aCPULevel + (is_away ? 0 : 4)"),
        ):
            row = fields[key]
            self.assertEqual((row["declared"], row["member"]), (address, "g_GameLogic." + member + "[0]"))
            self.assertEqual(row["methods"], "initPlayerInfo")
            self.assertEqual([(r["width"], r["operand_or_label"]) for r in sites if r["fields"] == key],
                             [(width, operand)])
        self.assertEqual(len({r["method"] for r in sites}), 21)
        for link in [r["source"] for r in sites] + [row["rio"] for row in fields.values()]:
            self.assertIn("/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/", link)

    def test_explorer(self):
        html = page()
        self.assertEqual(html, (ROOT/"docs/index.html").read_text())
        self.assertEqual(html.count("<details "),168)
        self.assertEqual(html.count('data-code="yes"'),5)
        self.assertIn("0/12 matched",html)
        self.assertNotIn("script src=", html)

    def test_hooks(self):
        fields = rows("fields.csv")
        self.assertEqual(Counter(r["producer"] for r in fields if r["gecko"]),
                         {"Store Random Batting Ints":3,"Clear Hit Result":1,"Manual Fielder Select":1})
        with self.assertRaises(ValueError):
            hook("    pitcher->pitchesThrown++;\n"*2, PITCH)

    def test_scan_rejects_unmapped_read(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp) / "MSB_StatTracker"
            base.with_suffix(".h").write_text("// HostRead_U32(guard, ignored)")
            base.with_suffix(".cpp").write_text("HostRead_U32(guard, unknown);")
            with self.assertRaisesRegex(ValueError,"unmapped"):
                scan(Path(tmp))

    def test_receipt(self):
        data = json.loads((ROOT/"results/probe.json").read_text())
        self.assertEqual(data["matched_state_comparisons"],16)
        self.assertEqual(len(data["rejected"]),7)
        self.assertEqual([e["kind"] for e in data["events"]],[1,2,2,3,4])
        self.assertEqual([e["kind"] for e in data["after_reload"]],[1,2,2,5])
        cmp = data["rio_subset"]
        self.assertEqual(cmp["contact"],[0x5678,0x123,71])
        self.assertEqual(len(cmp["positions"]),24)
        self.assertEqual(len(cmp["slot_0_and_2_totals"]),8)
        for r in cmp["slot_0_and_2_totals"]:
            self.assertEqual(r["native"],r["paired"])
            self.assertEqual(r["rio_position"],[2,1] if r["mapping"]=="identity" else [1,2])
            self.assertEqual(r["synthetic_out_at_pitcher"],[1,0] if r["mapping"]=="identity" else [0,1])


def fixture(last=2, generation=1, change=None):
    data = bytearray(SIZE)
    HEADER.pack_into(data,0,0x4D534F42,1,SIZE,generation,last,1,last-1,0)
    for seq in range(max(1,last-7),last+1):
        row = [seq,generation,1 if seq==1 else 2,seq-1,0,0,7,seq-1,0,0,0,0,0]
        row += [slot << 16 | slot for slot in range(9)]
        if seq == last and change:
            row[change[0]] = change[1]
        EVENT.pack_into(data,HEADER.size + ((seq-1)%8)*EVENT.size,*row)
    return data


class Reader(unittest.TestCase):
    def test_ring(self):
        events, cursor = read(fixture(6))
        self.assertEqual(len(events),6)
        more, cursor = read(fixture(14),cursor)
        self.assertEqual([r["sequence"] for r in more],list(range(7,15)))
        self.assertEqual(read(fixture(14),cursor)[0],[])
        self.assertEqual(read(fixture(1,2),cursor)[1],(2,1))

    def test_invalid_records(self):
        for change in [(0,0),(1,5),(2,8),(3,0),(4,3),(5,2),(6,9),(10,1),(13,0x10000),(14,0x10000)]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                read(fixture(change=change))

    def test_missed_window_and_epoch(self):
        for args in [(fixture(9),None),(fixture(2),(1,3)),(fixture(2),(2,1)),(fixture(2,4),(2,2))]:
            with self.assertRaises(ValueError):
                read(*args)


if __name__ == "__main__":
    unittest.main()
