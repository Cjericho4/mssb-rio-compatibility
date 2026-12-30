"""Offline checks for the Mac sample adapter and shareable measurements."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import sys
import unittest
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from mac_probe import Game, decode, locations, record, replay


class Watcher(unittest.TestCase):
    def test_frame_decoding(self):
        self.assertEqual(decode(b"\0"), {})
        self.assertEqual(decode(b"808929C8\n2\n808929cc\n10,000\n\0"),
                         {0x808929C8: 2, 0x808929CC: 65536})
        with self.assertRaises(ValueError):
            decode(b"808929cc\n")

    def test_big_endian_word(self):
        game = Game.__new__(Game)
        game.words = {0x808929C8:0x11223344}
        self.assertEqual(game.get(0x808929C8,4),0x11223344)
        self.assertEqual(game.get(0x808929CA,2),0x3344)
        self.assertEqual(game.get(0x808929CB),0x44)
        self.assertTrue(all(x % 4 == 0 for x in locations()))

    def test_local_capture(self):
        class Receiver:
            def __init__(self):
                self.end = None
                self.frames = []
                self.words = dict.fromkeys(locations())
            def update(self, frame, delta):
                self.frames.append((frame,delta))
                self.end = True
                self.frame = frame
        with TemporaryDirectory() as tmp:
            folder = Path(tmp) / "match"
            receiver = Receiver()
            sock = MagicMock()
            sock.recv.side_effect = [b"\0", b"808929c8\n2\n\0", TimeoutError()]
            with patch("mac_probe.socket.socket") as factory:
                factory.return_value.__enter__.return_value = sock
                record(folder,receiver,5)
            with self.assertRaises(FileExistsError):
                record(folder,receiver,5)
            repeated = Receiver()
            replay(folder,repeated)
            self.assertEqual(receiver.frames, [(2,{0x808929C8:2})])
            self.assertEqual(receiver.frames, repeated.frames)
            with (folder/"samples").open("a") as out:
                out.write("[1, {}]\n")
            with self.assertRaises(ValueError):
                replay(folder,Receiver())

    def test_measurements(self):
        games = json.loads((ROOT/"results/mac.json").read_text())
        self.assertEqual(set(games), {"standard","reordered","defensive_change"})
        for label,g in games.items():
            with self.subTest(case=label):
                n = g["pitch_matches"]
                self.assertEqual(g["pitch_records"],[n,n])
                self.assertEqual(g["initial_score"],[0,0])
                self.assertEqual(g["final_score"],g["report_score"])
                self.assertEqual(g["pitch_total_matches"],18)
                self.assertEqual(g["roster_matches"],18)
                self.assertEqual(g["hud_pitch_snapshots"],2*n)
                self.assertEqual(g["hud_missing_phases"],0)
                self.assertEqual(g["hud_actor_mismatches"],0)
                self.assertEqual(g["contacts"],[g["gecko_matches"]]*2)
                self.assertEqual(len(g["dk"]),5)
                self.assertEqual(sum(x["pitches"] for x in g["dk"]),n)
                if label == "reordered":
                    self.assertEqual(g["tracker_231_map_matches"],0)
                    self.assertEqual(g["tracker_231_different_slots"],[0,2])
                    self.assertEqual(sum(g["hud_position_mismatches"].values()),n*4)
                else:
                    self.assertEqual(g["tracker_231_map_matches"],n)
                    self.assertEqual(g["hud_position_mismatches"],{})


class BackendComparison(unittest.TestCase):
    def test_replay_equivalence(self):
        from compare_games import compare
        with TemporaryDirectory() as root:
            a, b = Path(root)/"a", Path(root)/"b"
            for folder in (a, b):
                for name in ("offline.dtm", "profile/GameSettings/GYQE01.ini",
                             "profile/MemoryWatcher/Locations.txt"):
                    path = folder / name
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(b"test")
                stats = folder/"profile/StatFiles/MarioSuperstarBaseball"
                stats.mkdir(parents=True)
                report = {"GameID":folder.name, "Date - Start":folder.name, "Date - End":folder.name,
                          "Netplay":0, "TagSetID":-1, "Quitter Team":255, "Away Score":1,
                          "Home Score":3, "Character Game Stats":dict.fromkeys(range(18), {}),
                          "Events":[{"Event Num":0, "Pitch":{"Contact":{}}}]}
                (stats/"raw.json").write_text(json.dumps(report))
                (folder/"snaps").mkdir()
                for i, phase in enumerate(("0a","0b")):
                    (folder/"snaps"/str(i)).write_text(json.dumps(
                        {"GameID":folder.name, "Event Num":phase}))
                (folder/"review.json").write_text('{"end_sample": 3}')
                (folder/"samples").write_text('[1, {"x": 2}]\n[3, {"x": 5}]\n')
            self.assertEqual(compare(a,b)["matching_change_records"],2)
            (b/"samples").write_text('[1, {"x": 3}]\n[3, {"x": 5}]\n')
            with self.assertRaisesRegex(ValueError, "record 1"):
                compare(a,b)
            (b/"snaps/1").write_text('{"GameID":"b","Event Num":"0b","Outs":1}')
            with self.assertRaisesRegex(ValueError, "HUD at update 2"):
                compare(a,b)
            report["Character Game Stats"][0] = {"hits": 1}
            (stats/"raw.json").write_text(json.dumps(report))
            with self.assertRaisesRegex(ValueError, "Character Game Stats"):
                compare(a,b)
            (b/"offline.dtm").write_bytes(b"other")
            with self.assertRaisesRegex(ValueError, "input differs"):
                compare(a,b)
