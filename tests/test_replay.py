"""Test the portable runner with synthetic data only. No emulator or game required."""
import contextlib
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "replay"))
import study


def sample():
    report = {"Version": "2.3.2", "GameID": "private-id", "Away Player": "private-name",
              "Netplay": 0, "Loaded from HUD": 0, "TagSetID": -1, "Quitter Team": 255,
              "StadiumID": 0, "Innings Selected": 3, "Innings Played": 3,
              "Away CPU Level": 3, "Home CPU Level": None, "Away Score": 2, "Home Score": 0}
    report["Character Game Stats"] = {
        key: {"CharID": 2, "RosterID": i % 9, "Captain": int(i % 9 == 0),
              "Defensive Stats": {"Pitches Thrown": 1}} for i, key in enumerate(study.ROWS)}
    report["Events"] = [{"Event Num": i, "Pitch": {}} for i in range(57)]
    report["Events"][1]["Pitch"]["Contact"] = {"Horiz Angle": "1,024", "RNG1": "13,988", "RNG2": 11929, "RNG3": "132"}
    hud = []
    for n in range(114):
        entry = dict.fromkeys(study.EVENT_FIELDS, 0)
        entry.update({"Event Num": str(n // 2) + "ab"[n % 2], "GameID": report["GameID"],
                      "Version": "2.3.2", "Pitcher Roster Loc": 0 if n < 4 else 2})
        for i, key in enumerate(study.ROWS):
            entry[key] = {"Fielding Position": i % 9, "CharID": 2, "RosterID": i % 9}
        hud.append(entry)
    return report, hud


class Replay(unittest.TestCase):
    def test_reference(self):
        ref = study.check_inputs()
        public = json.loads((ROOT / "results/rio-2.3.2.json").read_bytes())["official stock"]
        self.assertEqual(ref["score"], public["score"])
        self.assertEqual(ref["contacts"][0][1:], public["first_contact"])
        self.assertEqual(ref["pitches"], [30] + [0]*8 + [2, 0, 25] + [0]*6)
        self.assertEqual(ref["swap"], [[e["Pitcher Roster Loc"], e["slot0"], e["slot2"]]
                                        for e in public["fielding"][3:6]])
        for name, key in [("events", "pitches"), ("updates", "updates"), ("contacts", "contact_count")]:
            self.assertEqual(len(ref[name]), public[key])

    def test_movie_and_fresh_profile(self):
        with tempfile.TemporaryDirectory(prefix="Río offline ") as tmp:
            root = Path(tmp)
            study.prepare(root)
            self.assertEqual((root / "offline.dtm").stat().st_size, 256 + 150000 * 8)
            self.assertTrue((root / "profile/GameSettings/GYQE01.ini").is_file())
            with self.assertRaises(FileExistsError):
                study.prepare(root)

    def test_input_integrity(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "other.json"
            path.write_text("[]")
            with patch.object(study, "INPUTS", path), self.assertRaises(study.Incomplete):
                study.check_inputs()
            with patch.object(study, "BASELINE", path), self.assertRaises(study.Incomplete):
                study.check_inputs()

    def test_identity_and_coverage(self):
        for failure in ("missing", "duplicate", "reordered", "foreign", "roster", "slot", "version",
                        "resume", "netplay", "quit"):
            report, hud = sample()
            if failure == "missing":
                hud.pop()
            elif failure == "duplicate":
                hud[1] = hud[0]
            elif failure == "reordered":
                hud[1], hud[2] = hud[2], hud[1]
            elif failure == "foreign":
                hud[-1]["GameID"] = "other"
            elif failure == "roster":
                report["Character Game Stats"].pop("Away Roster 2")
            elif failure == "slot":
                hud[5]["Home Roster 2"]["RosterID"] = 0
            elif failure == "version":
                report["Version"] = "2.3.1"
            elif failure == "resume":
                report["Loaded from HUD"] = 1
            elif failure == "netplay":
                report["Netplay"] = 1
            else:
                report["Quitter Team"] = 0
            with self.subTest(failure=failure), self.assertRaises(study.Incomplete):
                study.project(report, hud)

    def test_contact_grouping(self):
        raw, hud = sample()
        contact = raw["Events"][1]["Pitch"]["Contact"]
        expected = study.project(raw, hud)
        self.assertEqual(contact["RNG1"], "13,988")
        for field in contact:
            with self.subTest(field=field):
                original = contact[field]
                value = int(str(original).replace(",", ""))
                for equivalent in (str(value), f"{value:,}", value):
                    contact[field] = equivalent
                    self.assertEqual(study.project(raw, hud), expected)
                contact[field] = str(value + 1)
                self.assertNotEqual(study.project(raw, hud)["events"], expected["events"])
                contact[field] = original
        contact["other"] = "1,024"
        first = study.project(raw, hud)
        contact["other"] = "1024"
        self.assertNotEqual(study.project(raw, hud)["events"], first["events"])

    def test_contact_word_limits(self):
        self.assertEqual(study.contact_word("65,535"), 65535)
        self.assertEqual(study.contact_word("0"), 0)
        for invalid in (True, None, -1, 65536, 1.0, "65,536", "1,2,3", "1,23", "0,123",
                        "1.234", "1 234", "1234,", "123,456", "12x", " 5", "01", ""):
            with self.subTest(value=invalid), self.assertRaises(study.Incomplete):
                study.contact_word(invalid)

    def test_detects_changes(self):
        raw, hud = sample()
        expected = study.project(raw, hud)
        self.assertEqual(expected["contacts"], [[2, 13988, 11929, 132]])
        self.assertEqual(study.differences(study.project(raw, hud), expected), [])
        raw["Events"][1]["Pitch"]["Contact"]["RNG2"] += 1
        hud[4]["Home Roster 2"]["Fielding Position"] = 3
        raw["Character Game Stats"]["Home Roster 2"]["Defensive Stats"]["Pitches Thrown"] += 1
        diff = study.differences(study.project(raw, hud), expected)
        self.assertEqual(set(diff), {"contacts at #1", "events at #2", "updates at pitch 3 (start)",
                                     "swap", "pitches at Home Roster 2", "statistics at Home Roster 2"})

    def test_summary_does_not_export_raw_data(self):
        raw, hud = sample()
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "result.json"
            args = ["study.py", "--rio", "dummy", "--disc", "test.iso", "--output", str(out)]
            with patch.object(sys, "argv", args), patch.object(study, "play", return_value=(raw, hud)), \
                    contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(study.main(), 1)
            data = json.loads(out.read_bytes())
            self.assertEqual(data["status"], "DIFFERENT")
            self.assertNotIn("private", str(data))
            self.assertNotIn(tmp, str(data))
            self.assertNotIn("13988", str(data))
            self.assertNotIn("Home Player", str(data))


if __name__ == "__main__":
    unittest.main()
