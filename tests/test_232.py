"""Regression checks for the sanitized measurements, independent of game files."""
import json
from pathlib import Path
import unittest

RESULTS = Path(__file__).resolve().parents[1] / "results"
RUNS = json.loads((RESULTS / "rio-2.3.2.json").read_text())


class SwapAndContact(unittest.TestCase):
    def test_complete_games(self):
        self.assertEqual(len(RUNS), 9)
        for name, run in RUNS.items():
            with self.subTest(run=name):
                self.assertEqual(run["version"], "2.3.2")
                self.assertEqual(run["score"], [2, 0])
                self.assertEqual((run["pitches"], run["updates"], run["contact_count"]), (57, 114, 12))
                self.assertEqual(run["sample_count_with_hook_checked"], 24192)
                if "correct_maps" in run:
                    self.assertEqual(run["home_dk_pitches"], [2, 25])
                    self.assertEqual(run["pitch_totals_verified"], 18)
                    self.assertEqual(run["native_slots_verified"], 18)

    def test_pause_swap(self):
        control, fixed = RUNS["official observer"], RUNS["fielding fix"]
        self.assertEqual((control["correct_maps"], fixed["correct_maps"]), (113, 114))
        self.assertEqual(control["batters"], fixed["batters"])
        for run, middle in [(control, (0, 3)), (fixed, (3, 0))]:
            window = [(e["Event Num"], e["Pitcher Roster Loc"], e["slot0"], e["slot2"])
                      for e in run["fielding"][3:6]]
            self.assertEqual(window, [("1b", 0, 0, 3), ("2a", 2, *middle), ("2b", 2, 3, 0)])

    def test_contact_sources(self):
        for name, instruction, zero, matches in [
            ("official observer", False, False, 12),
            ("negative control", True, True, 0),
            ("scratch writer", True, False, 12),
            ("fielding fix", False, False, 12),
            ("direct reader", True, True, 12),
        ]:
            with self.subTest(run=name):
                run = RUNS[name]
                self.assertEqual(run["original_instruction"], instruction)
                self.assertEqual(run["scratch_always_zero"], zero)
                self.assertEqual(run["observer_contacts_matched"], matches)
                self.assertEqual(run["first_contact"], [13988, 11929, 132] if matches else [0, 0, 0])
        control, direct = RUNS["fielding fix"], RUNS["direct reader"]
        self.assertEqual(direct["correct_maps"], 114)
        self.assertEqual({key for key in control.keys() | direct.keys() if control.get(key) != direct.get(key)},
                         {"original_instruction", "scratch_always_zero"})

    def test_controlled_reorder(self):
        for name, maps, batters in [("reordered official", 1, [0, 9, 12, 1]),
                                    ("reordered corrected", 114, [9, 0, 1, 12])]:
            run = RUNS[name]
            self.assertEqual(run["slot_order"], [2, 1, 0, 3, 4, 5, 6, 7, 8])
            self.assertEqual(run["correct_maps"], maps)
            self.assertEqual(run["observer_contacts_matched"], 12)
            self.assertFalse(run["original_instruction"])
            counts = [run["batters"][f"{side} Roster {slot}"][0].get("P", 0)
                      for side in ["Away", "Home"] for slot in (0, 2)]
            self.assertEqual(counts, batters)
