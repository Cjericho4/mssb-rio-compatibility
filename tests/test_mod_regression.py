"""Deliberately misattribute moved DKs in compiled Gecko and REL lineup features."""

import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import test_mod as fixture
from test_mod import mod, mod_replay, rel
from check_lineup_game import swapped_rows

EVENT = "mssb_lineup"
TEXT_AT = 0x100
FEATURE_AT = 0x200
POSITIONS = ((0, 5, 4, 2, 7, 6, 8, 3, 1), (0, 5, 3, 4, 8, 2, 6, 1, 7))


def fixture_rel(feature):
    stock = bytearray(0x4000)
    struct.pack_into(">III", stock, 0, 3, 0, 0)
    struct.pack_into(">II", stock, 12, 9, 0x4C)
    struct.pack_into(">I", stock, 0x20, 3)
    rel.PAIR.pack_into(stock, 0x4C + 8, TEXT_AT | 1, 4)
    rel.PAIR.pack_into(stock, 0x4C + 8 * 6, 0, 0x80000)
    stock[TEXT_AT:TEXT_AT + 4] = bytes.fromhex("4e800020")
    rel.PAIR.pack_into(stock, 0x28, FEATURE_AT, 16)
    for i, module in enumerate((3, 0)):
        at = FEATURE_AT + 16 + i * 8
        rel.PAIR.pack_into(stock, FEATURE_AT + i * 8, module, at)
        rel.REC.pack_into(stock, at, 0, 203, 0, 0)
    stock = bytes(stock)

    def reserve_synthetic(data):
        if data is not stock:
            raise ValueError("Expected this test's synthetic REL")
        return bytearray(data[:FEATURE_AT] + bytes(len(data) - FEATURE_AT)), FEATURE_AT, {3: [], 0: []}, 0

    with patch.object(rel, "reserve_module", side_effect=reserve_synthetic):
        return mod.attach_feature(stock, feature, {EVENT: 0})[0]


def control():
    players = [
        (slot, 2 if slot < 3 else 10 * side + slot, int(slot == side))
        for side in range(2)
        for slot in range(9)
    ]
    opening = {key: {"Fielding Position": POSITIONS[i // 9][i % 9]}
               for i, key in enumerate(mod_replay.study.ROWS)}
    moved = {**opening, "Home Roster 0": {"Fielding Position": POSITIONS[1][2]},
             "Home Roster 2": {"Fielding Position": 0}}
    return {"players": players}, [opening] * 5 + [moved]


@unittest.skipUnless(fixture.DEPS, "the compiled regression needs the pinned requirements.txt tools")
class DeliberateLineupRegression(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory(prefix="mssb-lineup-regression-") as scratch:
            cls.features = {
                name: mod.compile_feature(src, fixture.FIXTURE, Path(scratch), fixture.SYMBOLS)
                for name, src in {
                    "good": mod.SDK / "examples/lineup.c",
                    "broken": fixture.FIXTURE / "lineup.c",
                }.items()
            }
        cls.modules = {name: fixture_rel(feature) for name, feature in cls.features.items()}

    def test_generated_targets_contain_different_code_for_the_fault(self):
        good, broken = (self.features[name] for name in ("good", "broken"))
        self.assertEqual(good.entries, broken.entries)
        self.assertEqual(good.state_bytes, broken.state_bytes)
        self.assertNotEqual(mod.gecko(good), mod.gecko(broken))
        self.assertNotEqual(self.modules["good"], self.modules["broken"])
        for name, module in self.modules.items():
            self.assertIn((3, 1, 0, 10, 7, 0), list(rel.imports(module)), name)

    def play(self, name, target, delta, team_zero_home):
        cpu = fixture.Compiled()
        cpu.features = self.features
        cpu.start(name, target, delta)
        if target == "rel":
            module = self.modules[name]
            base = rel.MOD + delta
            linked = rel.linked(module, base, rel.BSS + delta)
            page = base & ~0xFFF
            size = (base - page + len(linked) + 0xFFF) & ~0xFFF
            cpu.cpu.mem_map(page, size)
            cpu.cpu.mem_write(base, bytes(linked))
            cpu.base = base + TEXT_AT
            cpu.state = base + rel.sections(module)[8][0]

        cpu.roster(team_zero_home)
        for side, positions in enumerate(POSITIONS):
            for slot, position in enumerate(positions):
                cpu.put("g_GameLogic", 68 + 80 * side + 8 * slot + 4, "I", position)
        opening = cpu.invoke(EVENT)
        cpu.put("g_GameLogic", 60 + 80, "I", 2)
        cpu.put("g_GameLogic", 68 + 80 + 4, "I", POSITIONS[1][2])
        cpu.put("g_GameLogic", 68 + 80 + 8 * 2 + 4, "I", 0)
        moved = cpu.invoke(EVENT)
        self.assertEqual(cpu.invoke(EVENT), moved)
        return [opening, moved]

    def check_target(self, target, delta=0):
        if sys.platform == "darwin":
            cache = subprocess.run(
                ["/usr/sbin/sysctl", "-n", "hw.cachelinesize"], capture_output=True, text=True
            )
            if cache.returncode or not cache.stdout.strip().isdigit() or int(cache.stdout) <= 0:
                self.skipTest("PowerPC execution requires permission to read the Mac CPU cache line size")
        data, frames = control()
        for team_zero_home in (0, 1):
            with self.subTest(target=target, delta=delta, team_zero_home=team_zero_home):
                good = self.play("good", target, delta, team_zero_home)
                broken = self.play("broken", target, delta, team_zero_home)
                self.assertEqual(good[0], broken[0])
                self.assertEqual(
                    mod_replay.check_rosters("lineup", good, {}, data, frames),
                    {"moved_home_slots": [0, 2], "snapshots": 2},
                )
                self.assertEqual(
                    [i for i, rows in enumerate(zip(good[1], broken[1])) if rows[0] != rows[1]], [9, 11]
                )
                with self.assertRaisesRegex(mod_replay.SnapshotMismatch, "wrong lineup state at update 1") as error:
                    mod_replay.check_rosters("lineup", broken, {}, data, frames)
                self.assertEqual(swapped_rows(error.exception), {"update": 1, "wrong_home_slots": [0, 2]})

    def test_gecko_payload_accepts_good_lineup_and_rejects_position_key(self):
        self.check_target("gecko")

    def test_rel_hook_accepts_good_lineup_and_rejects_position_key(self):
        for delta in (0, 0x2000):
            self.check_target("rel", delta)


class RejectionScope(unittest.TestCase):
    def test_unrelated_failures_do_not_count_as_detection(self):
        original = list(range(18))
        wrong = original.copy()
        wrong[9], wrong[11] = wrong[11], wrong[9]
        for update, rows in [(0, wrong), (1, wrong[:-1]), (1, original), (1, wrong[:4] + [50] + wrong[5:])]:
            with self.subTest(update=update, rows=rows), self.assertRaises(ValueError):
                swapped_rows(mod_replay.SnapshotMismatch("lineup", update, rows, original))


if __name__ == "__main__":
    unittest.main()
