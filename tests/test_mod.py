"""Synthetic ABI checks with no disc, emulator, game source or private data."""

import importlib.util
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import game_rel as rel
import mod
import mod_replay
from mac_probe import REGIONS

FIXTURE = ROOT / "tests/mod_fixture"
ADDRESSES = {**REGIONS, "pauseControl": rel.BSS + 0x34C90}
SYMBOLS = {name: ("bss", ADDRESSES[name] - rel.BSS, 4) for name in mod.IMPORTS}
SYMBOLS["inMemRoster"] = mod.ROSTER
DEPS = all(importlib.util.find_spec(name) for name in ("unicorn", "elftools", "ziglang"))


class Packaging(unittest.TestCase):
    def test_guard_and_reserved_word(self):
        for n in (4, 8):
            feature = mod.Feature(bytes.fromhex("4e800020"), n, {"mssb_pitch": 0}, ())
            code = bytes.fromhex(mod.gecko(feature))
            self.assertEqual(
                struct.unpack_from(">7I", code),
                (0x200030C8, rel.MOD, 0x2063EFC0, 3, 0x206B9C08, 0x4E800020, 0xC26B9C08),
            )
            self.assertEqual(struct.unpack_from(">I", code, 28)[0], (len(code) - 40) // 8)
            self.assertEqual(code[32:36], feature.code)
            self.assertGreaterEqual(len(code[36:-8]), n + 4)
            self.assertEqual(code[-12:], bytes.fromhex("00000000 e0000000 80008000"))

    def test_shared_state_requires_rel(self):
        feature = mod.Feature(bytes(48), 8, {"mssb_pitch": 0, "mssb_contact": 24}, ())
        self.assertEqual(feature.targets(), ["rel"])
        with self.assertRaisesRegex(ValueError, "share state"):
            mod.gecko(feature)

    def test_inspect_and_abort_before_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src = root / "simple feature.c"
            src.write_text("sample")
            iso = root / "source.iso"
            out = root / "new build"
            feature = mod.Feature(bytes(32), 4, {"mssb_pitch": 0}, ())
            with (
                patch.object(mod, "verify"),
                patch.object(rel, "symbols", return_value={}),
                patch.object(mod, "compile_feature", return_value=feature),
                patch.object(rel, "transform_image") as transform,
            ):
                report = mod.build(src, root, "inspect", None, None)
                self.assertEqual(report["targets"], ["gecko", "rel"])
                iso.write_bytes(b"GYQE01\0\1")
                with self.assertRaisesRegex(ValueError, "revision 0"):
                    mod.build(src, root, "gecko", iso, out)
                transform.assert_not_called()
                iso.write_bytes(b"GYQE01\0\0")
                transform.side_effect = ValueError("compression mismatch")
                with self.assertRaisesRegex(ValueError, "compression mismatch"):
                    mod.build(src, root, "gecko", iso, out)
                self.assertFalse(out.exists())
                out.mkdir()
                with self.assertRaisesRegex(ValueError, "new output"):
                    mod.build(src, root, "gecko", iso, out)
                self.assertEqual(iso.read_bytes(), b"GYQE01\0\0")

    def test_replay_rejects_wrong_slot_and_missing_contact(self):
        report = {"Events": [{"Half Inning": 0, "Pitcher Roster Loc": 2}]}
        data = {"contacts": [[1, 101, 102, 103]]}
        with self.assertRaisesRegex(ValueError, "bat contact"):
            mod_replay.check_events("contact", [], report, data)
        with self.assertRaisesRegex(ValueError, "attribution"):
            mod_replay.check_events("attribution", [[1, 0, 1, 0] + [0] * 18], report, data)
        with self.assertRaisesRegex(ValueError, "lost a pitch"):
            mod_replay.check_events("pitches", [[2] + [0] * 35], report, data)

    def test_defense_requires_exactly_one_committed_snapshot(self):
        roster = [[i % 9, 2, int(i % 9 == 0)] for i in range(18)]

        def frame(swapped):
            return {
                key: {"Fielding Position": swapped.get(i, i % 9)}
                for i, key in enumerate(mod_replay.study.ROWS)
            }

        opening = frame({})
        after = frame({9: 2, 11: 0})
        frames = [opening] * 5 + [after]
        expected = [
            int.from_bytes(bytes([char, slot, after[k]["Fielding Position"], captain]), "big")
            for k, (slot, char, captain) in zip(mod_replay.study.ROWS, roster, strict=True)
        ]

        def observe(rows):
            return mod_replay.check_rosters("defense", rows, {}, {"players": roster}, frames)

        self.assertEqual(observe([expected])["moved_home_slots"], [0, 2])
        for rows in ([], [expected, expected], [list(reversed(expected))]):
            with self.assertRaises(ValueError):
                observe(rows)

    def test_invalid_layout(self):
        with self.assertRaisesRegex(ValueError, "addressing range"):
            mod.entry_stub(0, 24, 32776)
        with self.assertRaisesRegex(ValueError, "callback offset"):
            mod.entry_stub(0, 23, 64)
        with self.assertRaisesRegex(ValueError, "wrong game.rel"):
            rel.reserve_module(bytes(128))


@unittest.skipUnless(DEPS, "install requirements.txt for the compiled PowerPC checks")
class Compiled(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if sys.platform == "darwin":
            size = subprocess.check_output(["/usr/sbin/sysctl", "-n", "hw.cachelinesize"], text=True)
            if int(size) <= 0:
                raise RuntimeError("Unknown cache line size")
        with tempfile.TemporaryDirectory() as tmp:
            cls.features = {
                src.stem: mod.compile_feature(src, FIXTURE, Path(tmp), SYMBOLS)
                for src in (mod.SDK / "examples").glob("*.c")
            }

    def start(self, name, target, delta=0):
        from unicorn import (
            UC_ARCH_PPC,
            UC_HOOK_MEM_WRITE,
            UC_MODE_BIG_ENDIAN,
            UC_MODE_PPC32,
            Uc,
        )
        from unicorn.ppc_const import UC_PPC_REG_1, UC_PPC_REG_MSR

        self.feature = f = self.features[name]
        self.base = 0x817F0000 if target == "gecko" else 0x807D0000 + delta
        self.state = self.base + len(f.code)
        self.delta = delta
        code = f.relocate(rel.BSS + delta) + bytes(f.state_bytes)
        if target == "gecko":
            payload = bytes.fromhex(mod.gecko(f))[32:-8]
            self.assertEqual(payload[: len(code)], code)
            code = payload
        self.cpu = u = Uc(UC_ARCH_PPC, UC_MODE_BIG_ENDIAN | UC_MODE_PPC32)
        u.mem_map(0x80000000, 0x10000)
        u.mem_map(0x80350000, 0x10000)
        u.mem_map(self.base, 0x10000)
        u.mem_map(0x80880000, 0x20000)
        u.mem_write(self.base, code)
        u.reg_write(UC_PPC_REG_MSR, 0x2000)
        u.reg_write(UC_PPC_REG_1, 0x80008000)
        self.writes = []
        u.hook_add(
            UC_HOOK_MEM_WRITE, lambda cpu, mode, addr, size, value, ctx: self.writes.append((addr, size))
        )

    def invoke(self, event):
        from unicorn.ppc_const import (
            UC_PPC_REG_1,
            UC_PPC_REG_2,
            UC_PPC_REG_13,
            UC_PPC_REG_31,
            UC_PPC_REG_LR,
            UC_PPC_REG_PC,
        )

        preserved = {r: 0x321000 + r for r in [UC_PPC_REG_2, *range(UC_PPC_REG_13, UC_PPC_REG_31 + 1)]}
        for r, value in preserved.items():
            self.cpu.reg_write(r, value)
        stop = 0x80000200
        self.cpu.reg_write(UC_PPC_REG_LR, stop)
        self.writes.clear()
        self.cpu.emu_start(self.base + self.feature.entries[event], stop, count=8000)
        self.assertEqual(self.cpu.reg_read(UC_PPC_REG_PC), stop)
        self.assertEqual(self.cpu.reg_read(UC_PPC_REG_LR), stop)
        self.assertEqual(self.cpu.reg_read(UC_PPC_REG_1), 0x80008000)
        self.assertEqual({r: self.cpu.reg_read(r) for r in preserved}, preserved)
        # The PowerPC ABI reserves the linkage word at incoming SP + 4 for LR.
        if (0x80008004, 4) in self.writes:
            self.assertIn(event, ("mssb_lineup", "mssb_defense"))
            self.assertEqual(self.cpu.mem_read(0x80008004, 4), struct.pack(">I", stop))
            self.writes.remove((0x80008004, 4))
        stack = [(a, n) for a, n in self.writes if a < 0x80008000]
        if event in ("mssb_lineup", "mssb_defense"):
            self.assertTrue(all(0x80007E00 <= a and a + n <= 0x80008000 for a, n in stack))
        else:
            self.assertIn(stack, ([], [(0x80007FF0, 4), (0x80007FFC, 4)]))
        self.writes = [(a, n) for a, n in self.writes if (a, n) not in stack]
        for addr, size in self.writes:
            self.assertTrue(
                self.state <= addr and addr + size <= self.state + self.feature.state_bytes, hex(addr)
            )
        n = self.feature.state_bytes
        return list(struct.unpack(f">{n // 4}I", self.cpu.mem_read(self.state, n)))

    def put(self, name, offset, fmt, *values):
        self.cpu.mem_write(ADDRESSES[name] + self.delta + offset, struct.pack(">" + fmt, *values))

    def pitch(self, side, slot, replay):
        self.put("g_GameLogic", 16, "I", side)
        for s in (0, 1):
            self.put("g_GameLogic", 60 + 80 * s, "I", slot if side == s else 0xFFFFFFFF)
        self.put("g_Stats", 54, "B", replay)
        return self.invoke("mssb_pitch")

    def contact(self, valid, replay):
        self.put("g_Stats", 54, "B", replay)
        self.put("g_Batter", 145, "B", valid)
        self.put("g_Ball", 0x1B4C, "II", 0xAAFF8001, 0xABCDE002)
        self.put("g_Ball", 0x1B64, "H", 0xFFFF)
        return self.invoke("mssb_contact")

    def roster(self, team_zero_home=0):
        self.put("g_GameLogic", 0, "I", team_zero_home)
        self.put("g_GameLogic", 0x129, "BBB", 1, 0, 1)
        self.put("pauseControl", 0x1D1, "BB", 3, 3)
        self.put("pauseControl", 0x260, "B", 1)
        for side in range(2):
            team = side ^ team_zero_home
            self.put("g_GameLogic", 0xF4 + 4 * team, "I", side)
            self.put("g_GameLogic", 60 + 80 * side, "I", 0)
            for slot in range(9):
                char = 2 if slot < 3 else 10 * side + slot
                self.cpu.mem_write(
                    mod.ROSTER[1] + 160 * (9 * team + slot) + 0x24, struct.pack(">H", char)
                )
                self.put("g_GameLogic", 68 + 80 * side + 8 * slot, "II", slot, slot)

    def test_lineup_both_team_orders(self):
        for name, event in (("lineup", "mssb_lineup"), ("defense", "mssb_defense")):
            for target, delta in (("rel", 0x2000), ("gecko", 0)):
                for home in (0, 1):
                    self.start(name, target, delta)
                    self.roster(home)
                    expected = [
                        int.from_bytes(bytes((2 if i < 3 else 10 * s + i, i, i, int(i == s))), "big")
                        for s in range(2)
                        for i in range(9)
                    ]
                    self.assertEqual(self.invoke(event), expected)
                    for obj, offset, fmt, value in [
                        ("g_Stats", 54, "B", 1),
                        ("g_GameLogic", 0, "I", 2),
                        ("g_GameLogic", 0x129, "B", 0),
                        ("g_GameLogic", 0x11E, "B", 11),
                        ("g_GameLogic", 0x14F, "B", 1),
                        ("g_GameLogic", 0x127, "B", 1),
                        ("g_GameLogic", 0x121, "B", 1),
                        ("g_GameLogic", 68, "I", 10),
                        ("g_GameLogic", 68, "I", 1),
                        ("g_GameLogic", 60, "I", 4),
                        ("g_GameLogic", 76 + 4, "I", 2),
                        ("g_GameLogic", 0xF4, "I", 9),
                        ("g_GameLogic", 68 + 80 + 8 * 8 + 4, "I", 9),
                    ] + (
                        []
                        if name == "lineup"
                        else [
                            ("pauseControl", 0x1D1, "B", 2),
                            ("pauseControl", 0x1D2, "B", 2),
                            ("pauseControl", 0x260, "B", 0),
                            ("g_GameLogic", 0x12B, "B", 0),
                        ]
                    ):
                        address = ADDRESSES[obj] + delta + offset
                        old = bytes(self.cpu.mem_read(address, struct.calcsize(fmt)))
                        self.put(obj, offset, fmt, value)
                        self.assertEqual(self.invoke(event), expected)
                        self.assertEqual(self.writes, [], (obj, offset))
                        self.cpu.mem_write(address, old)

    def test_no_baseline_or_invalid_player(self):
        self.start("players", "rel")
        self.roster()
        self.assertEqual(self.invoke("mssb_defense")[:2], [0, 1])
        self.assertEqual(self.invoke("mssb_lineup")[:2], [0, 1])
        self.start("players", "rel")
        self.roster()
        self.cpu.mem_write(mod.ROSTER[1] + 0x24, struct.pack(">H", 54))
        self.assertEqual(self.invoke("mssb_lineup"), [0] * 42)
        self.assertEqual(self.writes, [])

    def test_off_mound_exchange_and_captain_conflict(self):
        self.start("players", "rel")
        self.roster()
        self.invoke("mssb_lineup")
        self.put("g_GameLogic", 80, "I", 2)
        self.put("g_GameLogic", 88, "I", 1)
        self.assertEqual(self.invoke("mssb_defense")[20:24], [18, 0, 6, 2])
        self.put("g_GameLogic", 0xF4, "I", 1)
        self.assertEqual(self.invoke("mssb_lineup")[:2], [2, 1])

    def test_players_commit_once_and_reject_drift(self):
        self.start("players", "rel", 0x2000)
        self.roster(1)
        initial = self.invoke("mssb_lineup")
        self.assertEqual(initial[0:2] + initial[20:24], [1, 0, 18, 0, 0, 0])
        self.assertEqual(self.invoke("mssb_lineup"), initial)
        self.assertEqual(self.writes, [])
        self.put("g_GameLogic", 68, "IIII", 1, 1, 0, 0)
        moved = self.invoke("mssb_lineup")
        self.assertEqual(moved[0:4], [2, 0, 0x02010001, 0x02000100])
        self.assertEqual(moved[20:24], [18, 3, 0, 0])
        self.put("g_GameLogic", 60 + 80, "I", 2)
        self.put("g_GameLogic", 72 + 80, "I", 2)
        self.put("g_GameLogic", 88 + 80, "I", 0)
        self.put("pauseControl", 0x1D2, "B", 2)
        self.assertEqual(self.invoke("mssb_defense"), moved)
        self.put("pauseControl", 0x1D2, "B", 3)
        swap = self.invoke("mssb_defense")
        self.assertEqual(swap[20:24], [18, 3, (1 << 9) | (1 << 11), 2])
        self.assertEqual(self.invoke("mssb_defense"), swap)
        self.assertEqual(self.invoke("mssb_lineup"), swap)
        self.assertEqual(self.writes, [])
        self.put("g_GameLogic", 16, "I", 1)
        self.assertEqual(self.invoke("mssb_pitch")[35], 1)
        self.put("g_GameLogic", 68, "IIII", 0, 0, 1, 1)
        self.cpu.mem_write(mod.ROSTER[1] + 160 * 8 + 0x24, struct.pack(">H", 4))
        held = self.invoke("mssb_lineup")
        self.assertEqual(held[:2], [3, 1])
        self.assertEqual(held[2:24], swap[2:24])
        self.assertEqual(self.invoke("mssb_pitch"), held)
        self.assertEqual(self.invoke("mssb_lineup"), held)

    def test_pitch_matrix(self):
        for target, delta in [("gecko", 0), ("rel", 0), ("rel", 0x2000)]:
            self.start("pitches", target, delta)
            expected = [0] * 36
            for side in (0, 1, 2, 0xFFFFFFFF):
                for slot in (*range(10), 0xFFFFFFFF):
                    for replay in (0, 1):
                        actual = self.pitch(side, slot, replay)
                        if side < 2 and slot < 9:
                            idx = replay * 18 + side * 9 + slot
                            expected[idx] += 1
                            self.assertEqual(self.writes, [(self.state + 4 * idx, 4)])
                        else:
                            self.assertEqual(self.writes, [])
                        self.assertEqual(actual, expected)

    def test_contact_words_and_filter(self):
        for target, delta in [("gecko", 0), ("rel", 0), ("rel", 0x2000)]:
            self.start("contact", target, delta)
            for hit, replay in [(0, 0), (1, 1), (0, 1)]:
                self.assertEqual(self.contact(hit, replay), [0, 0, 0])
                self.assertEqual(self.writes, [])
            self.assertEqual(self.contact(1, 0), [0x8001, 0xE002, 0xFFFF])

    def test_shared_state(self):
        self.start("attribution", "rel")
        self.assertEqual(self.contact(1, 0), [0] * 22)
        self.pitch(1, 0, 0)
        self.contact(1, 0)
        self.contact(1, 0)
        self.pitch(0, 0, 1)
        self.pitch(1, 2, 0)
        self.contact(1, 1)
        result = self.contact(1, 0)
        self.assertEqual(result, [2, 2, 1, 2] + [0] * 9 + [1, 0, 1] + [0] * 6)

    def test_unsupported_source(self):
        with tempfile.TemporaryDirectory() as folder:
            src = Path(folder) / "bad.c"
            example = (mod.SDK / "examples/pitches.c").read_text()
            for extra, reason in [
                ("unsigned extra;", "persistent data"),
                ("int other = 2;", "Static data"),
                (
                    "extern void missing(void); void unsupported(void) { missing(); }",
                    "unsupported reference",
                ),
            ]:
                src.write_text(example + "\n" + extra + "\n")
                with self.assertRaisesRegex(ValueError, reason):
                    mod.compile_feature(src, FIXTURE, Path(folder), SYMBOLS)
