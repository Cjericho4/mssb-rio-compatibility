"""Offline checks for the link, in-game evidence and failure modes."""
from pathlib import Path
import sys
import json
import struct
import unittest
import tempfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tools"))
from game_rel import PAIR, MOD, BSS, TRACE_BYTES, LINEUP_BYTES, encode, imports, write_relocation
from in_game import InGame, watched
from probe.reader import SIZE
from watch_game import Capture
from mac_probe import record


class Linker(unittest.TestCase):
    def test_relative_branches(self):
        word = bytearray.fromhex("48000001")
        write_relocation(word,0,10,0x100,0x110)
        self.assertEqual(word.hex(),"4bfffff1")
        write_relocation(word,0,10,0x200,0x110)
        self.assertEqual(word.hex(),"480000f1")
        for bad in (1,2,0x2000000,-0x2000004):
            with self.assertRaises(ValueError):
                write_relocation(word,0,10,bad,0)

    def test_adjusted_upper(self):
        for addr, high in ((0x80347fff,0x8034),(0x80348000,0x8035),(0x8035ffff,0x8036)):
            word = bytearray(4)
            write_relocation(word,0,6,addr,0)
            write_relocation(word,2,4,addr,0)
            self.assertEqual(struct.unpack(">HH",word),(high,addr&65535))

    def test_long_relocation_gap(self):
        records = [(1,0x23004,10,7,0x10),(7,2,6,6,0x9000),(7,10,4,6,0x9000)]
        data = bytearray(0x58)
        PAIR.pack_into(data,0x28,0x50,8)
        PAIR.pack_into(data,0x50,3,0x58)
        data += encode(records)
        self.assertEqual(list(imports(data)),[(3,*x) for x in records])


class InGameEvidence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((ROOT/"results/in-game.json").read_text())
        cls.layout = cls.data["layout"]

    def test_game_link(self):
        meta = self.layout
        self.assertEqual((meta["module"],meta["bss"]),(MOD,BSS))
        self.assertEqual(meta["trace_bytes"],SIZE)
        self.assertEqual(TRACE_BYTES,SIZE)
        self.assertEqual(meta["lineup_bytes"],LINEUP_BYTES)
        self.assertEqual(meta["rel_bytes"],0x2220f8)
        self.assertLessEqual(meta["packed_bytes"],meta["capacity"])
        self.assertLessEqual(meta["code"]+meta["code_bytes"],meta["trace"])
        self.assertLess(meta["trace"]+SIZE+LINEUP_BYTES,MOD+meta["rel_bytes"])
        self.assertEqual(len(meta["return_sites"]),5)
        self.assertEqual(meta["return_sites"]["calculateIfHitBall"],0x80651e6c)
        self.assertNotIn(0x80651e68,meta["return_sites"].values())

    def test_require_real_game_records(self):
        subject = InGame(self.layout)
        subject.update(10,{0x80892ab4:0x00010000})
        self.assertIsNone(subject.start)
        with self.assertRaisesRegex(ValueError,"schema"):
            subject.update(15,{self.layout["trace"]:0x4d534f42})
        with self.assertRaisesRegex(ValueError,"incomplete"):
            subject.report({},[])

    def test_capture_stops_only_after_report(self):
        with tempfile.TemporaryDirectory() as d:
            stock = Capture(Path(d),self.layout,False)
            self.assertEqual(set(stock.words),set(watched(self.layout,False)))
            self.assertEqual(len(watched(self.layout,True))-len(stock.words),(SIZE+LINEUP_BYTES)//4)
            stock.update(40,{})
            self.assertFalse(stock.end)
            stock.path.mkdir(parents=True)
            (stock.path/"decoded.test.json").write_text("{}")
            stock.update(80,{})
            self.assertTrue(stock.end)

    def test_listener_registers_module_words(self):
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root)/"capture"
            observed = Capture(folder,self.layout,True)
            with patch("mac_probe.socket.socket"):
                record(folder,observed,0)
            words = (folder/"profile/MemoryWatcher/Locations.txt").read_text().splitlines()
            self.assertEqual([int(a,16) for a in words], watched(self.layout,True))
            self.assertIn(f'{self.layout["trace"]+SIZE:08x}',words)

    def test_paired_games(self):
        for case,g in self.data["games"].items():
            with self.subTest(case=case):
                self.assertEqual(g["stock_report_differences"],[])
                self.assertTrue(g["stock_hud_equal"])
                self.assertEqual(g["stock_event_count"],g["report_events"])
                n = g["pitch_matches"]
                self.assertEqual(g["pitch_records"],[n,n])
                self.assertEqual(g["hud_pitch_snapshots"],2*n)
                self.assertEqual(g["hud_missing_phases"],0)
                self.assertEqual(g["hud_actor_mismatches"],0)
                self.assertEqual(g["captain_hud_matches"],g["hud_updates"])
                self.assertEqual(g["initial_score"],[0,0])
                self.assertEqual(g["report_score"],g["final_score"])
                self.assertEqual(g["pitching_rows_from_ring"],18)
                self.assertEqual(g["roster_matches"],18)
                self.assertEqual(g["pitch_total_matches"],18)
                self.assertEqual(g["observer_captains"],{"Away":0,"Home":4 if case=="mixed" else 0})
                for side,captain in g["observer_captains"].items():
                    self.assertEqual(g["captains"][side],[captain])
                    self.assertEqual(g["rosters"][side][captain],0 if captain==4 else 2)
                self.assertEqual(len(g["dk"]),5)
                self.assertEqual(sum(d["pitches"] for d in g["dk"]),n)
                self.assertEqual(len(g["pitch_log"]),n)
                self.assertEqual(n+len(g["nonpitch_events"]),g["report_events"])
                contacts = g["contact_triplet_matches"]
                self.assertGreater(contacts,0)
                self.assertEqual(g["gecko_matches"],contacts)
                self.assertEqual(g["contacts"],[contacts,contacts])
                self.assertEqual(g["contact_word_matches"],[contacts]*3)
                self.assertEqual([row[0] for row in g["contact_triplets"]],
                                 [p[0] for p in g["pitch_log"] if p[-1]])
                self.assertEqual(g["record_count"],n+contacts+2)
                self.assertEqual(g["row_orders"]["Home"],g["row_orders"]["Away"])
                if case == "reordered":
                    self.assertEqual(g["row_orders"]["Away"],[[2,1,0,3,4,5,6,7,8]])
                    self.assertEqual(g["hud_correct_position_maps"],0)
                    self.assertEqual(sum(g["hud_position_mismatches"].values()),4*n)
                    self.assertEqual(set(g["hud_position_mismatches"]),
                                     {"Away 0","Away 2","Home 0","Home 2"})
                else:
                    self.assertEqual(g["row_orders"]["Away"],[list(range(9))])
                    self.assertEqual(g["hud_correct_position_maps"],2*n)
                    self.assertEqual(g["hud_position_mismatches"],{})
