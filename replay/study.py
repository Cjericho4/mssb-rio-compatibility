"""Repeat the Rio 2.3.2 stock game from series B using a disposable user directory."""
import argparse
import hashlib
import json
from pathlib import Path
import platform
import re
import struct
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
INPUTS = HERE.parent / "results" / "rio-2.3.2-inputs.json"
CONFIG = """[General]
ShowLag = False
ISOPaths = 0
[Analytics]
Enabled = False
PermissionAsked = True
[Interface]
ConfirmStop = False
UsePanicHandlers = False
OnScreenDisplayMessages = False
[Core]
EnableCheats = True
CPUThread = False
GFXBackend = Null
EmulationSpeed = 5.0
SIDevice0 = 6
SIDevice1 = 0
SIDevice2 = 0
SIDevice3 = 0
[DSP]
Backend = No Audio Output
Volume = 0
"""
QUICK_HASH = "3e248c2c69ecc1e26f8b0f781b479d088e2a9ede7e0ab2394e4d27df2a9bba27"


MOVIE_HASH = "ec7f66b04d0a1bd05592038d007ee655c8e4f0f58bee0ae1489f2896feed0357"
ROWS = [f"{side} Roster {i}" for side in ("Away", "Home") for i in range(9)]
EVENT_FIELDS = ["Event Num", "Inning", "Half Inning", "Away Score", "Home Score",
                "Pitcher Roster Loc", "Batter Roster Loc"]
BASELINE = HERE / "baseline.json"


class Incomplete(ValueError):
    pass


def movie():
    size = 150000
    header = bytearray(256)
    struct.pack_into("<4s6sBBBQQQ", header, 0, b"DTM\x1a", b"GYQE01", 0, 1, 0, size, size, 0)
    struct.pack_into("<Q", header, 125, 1735657200)
    struct.pack_into("<Q", header, 237, 10000000000000)

    def state(buttons, x=128, y=128):
        return struct.pack("<H6B", 0x4000 | buttons, 0, 0, x, y, 128, 128)

    data = bytearray((state(2) * 3 + state(0) * 9) * (size // 12))
    for start, length, buttons, x, y in json.loads(INPUTS.read_bytes()):
        if not (0 <= start < start + length <= size):
            raise Incomplete("Controller override outside movie")
        data[start*8:(start+length)*8] = state(buttons, x, y) * length
    return bytes(header + data)


def prepare(folder):
    profile = folder / "profile"
    (profile / "Config").mkdir(parents=True)
    (profile / "GameSettings").mkdir()
    (profile / "Config/Dolphin.ini").write_bytes(CONFIG.encode())
    setup = (HERE / "quick-match.txt").read_text(encoding="ascii")
    if hashlib.sha256(setup.encode()).hexdigest() != QUICK_HASH:
        raise Incomplete("Quick Match settings changed. Use a fresh copy.")
    settings = "[Gecko]\n$Private swap\n" + setup + "\n[Gecko_Enabled]\n$Private swap\n"
    (profile / "GameSettings/GYQE01.ini").write_bytes(settings.encode())
    (folder / "offline.dtm").write_bytes(movie())


def try_json(path):
    try:
        return json.loads(path.read_bytes())
    except (FileNotFoundError, PermissionError, UnicodeDecodeError, json.JSONDecodeError):
        return None


def capture(folder, proc):
    profile = folder / "profile"
    hud = profile / "HudFiles/hud.json"
    stats = profile / "StatFiles/MarioSuperstarBaseball"
    start = time.monotonic()
    updates = []
    stamp = None
    while time.monotonic() - start < 480:
        try:
            st = hud.stat()
            current = st.st_mtime_ns, st.st_size
        except (FileNotFoundError, PermissionError):
            current = None
        if current and current != stamp:
            value = try_json(hud)
            if isinstance(value, dict) and "Event Num" in value:
                stamp = current
                if not updates or value != updates[-1]:
                    updates.append(value)
        if stats.exists():
            raw = [f for f in stats.glob("*.json") if not f.name.startswith("decoded.")]
            decoded = list(stats.glob("decoded.*.json"))
            if len(raw) > 1 or len(decoded) > 1:
                raise Incomplete("More than one game in the isolated profile")
            if raw and decoded:
                final = try_json(raw[0])
                if isinstance(final, dict) and try_json(decoded[0]) is not None:
                    return final, updates
        if proc.poll() is not None:
            raise Incomplete("Rio exited before the final report")
        if not updates and time.monotonic() - start > 100:
            raise Incomplete("No live updates. Check Rio version, disc and menu timing.")
        time.sleep(0.002)
    raise Incomplete("Timed out before the final report")


def play(exe, disc, folder):
    with disc.open("rb") as stream:
        if stream.read(6) != b"GYQE01":
            raise Incomplete("Expected a US GYQE01 ISO")
    if not exe.is_file():
        raise Incomplete("Expected the Rio executable file")
    prepare(folder)
    args = [str(exe), "-u", str(folder / "profile"), "-b", "-v", "Null",
            "-m", str(folder / "offline.dtm"), "-e", str(disc)]
    with subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT) as proc:
        try:
            return capture(folder, proc)
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()


def digest(value):
    data = json.dumps(value, ensure_ascii=True, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(data.encode()).hexdigest()


def contact_word(value):
    if isinstance(value, str) and re.fullmatch(r"0|[1-9][0-9]{0,4}|[1-9][0-9]?,[0-9]{3}", value):
        value = int(value.replace(",", ""))
    if type(value) is not int or not 0 <= value <= 65535:
        raise Incomplete("Expected a 16-bit contact value with optional thousands grouping")
    return value


def canonical_event(event):
    if "Pitch" not in event:
        raise Incomplete(f"Unexpected non-pitch event at index {event['Event Num']}")
    pitch = event["Pitch"]
    contact = pitch.get("Contact")
    if contact is None:
        return event
    words = {key: contact_word(contact[key]) for key in ("Horiz Angle", "RNG1", "RNG2", "RNG3")}
    return {**event, "Pitch": {**pitch, "Contact": {**contact, **words}}}


def project(report, hud):
    if report["Version"] != "2.3.2":
        raise Incomplete("Use official Project Rio 2.3.2")
    if (report["Netplay"], report["TagSetID"], report["Loaded from HUD"], report["Quitter Team"]) != (0, -1, 0, 255):
        raise Incomplete("Expected a completed offline game with no resume")
    events = report["Events"]
    roster = report["Character Game Stats"]
    if set(roster) != set(ROWS) or not events or not report["GameID"]:
        raise Incomplete("Missing game, roster or events")
    if any(e["Event Num"] != i for i, e in enumerate(events)):
        raise Incomplete("Missing or out-of-order events")
    for i, update in enumerate(hud):
        if update["GameID"] != report["GameID"] or update["Version"] != report["Version"]:
            raise Incomplete("Live updates and final report belong to different games")
        if update["Event Num"] != str(i // 2) + "ab"[i % 2]:
            raise Incomplete(f"Missing, repeated or out-of-order update at pitch {i // 2 + 1}")
    if len(hud) != 2 * len(events):
        raise Incomplete(f"Captured {len(hud)} of {2 * len(events)} expected updates")
    events = [canonical_event(event) for event in events]
    contacts = []
    for i, event in enumerate(events):
        contact = event["Pitch"].get("Contact")
        if contact is not None:
            contacts.append([i + 1, contact["RNG1"], contact["RNG2"], contact["RNG3"]])
    for entry in (roster, *hud):
        if any(entry[k]["RosterID"] != i % 9 for i, k in enumerate(ROWS)):
            raise Incomplete("Invalid roster slot")
    return {
        "setup": [report[key] for key in ("StadiumID", "Innings Selected", "Innings Played",
                                          "Away CPU Level", "Home CPU Level")],
        "score": [report["Away Score"], report["Home Score"]],
        "players": [[roster[k][field] for field in ("RosterID", "CharID", "Captain")] for k in ROWS],
        "pitches": [roster[k]["Defensive Stats"]["Pitches Thrown"] for k in ROWS],
        "contacts": contacts,
        "events": [digest(event) for event in events],
        "updates": [digest([*[update[key] for key in EVENT_FIELDS],
                            [[update[k][f] for f in ("CharID", "RosterID", "Fielding Position")] for k in ROWS]])
                    for update in hud],
        "swap": [[u["Pitcher Roster Loc"], u["Home Roster 0"]["Fielding Position"],
                  u["Home Roster 2"]["Fielding Position"]] for u in hud[3:6]],
        "statistics": [digest(roster[k]) for k in ROWS],
    }


def differences(measured, baseline):
    changes = []
    for field, expected in baseline.items():
        actual = measured[field]
        if actual == expected:
            continue
        label = field
        if field in ("events", "updates", "contacts", "statistics", "pitches", "players"):
            n = next((i for i, (a, b) in enumerate(zip(actual, expected)) if a != b),
                     min(len(actual), len(expected)))
            if field == "updates":
                label += f" at pitch {n // 2 + 1} ({'end' if n % 2 else 'start'})"
            elif field in ("statistics", "players", "pitches"):
                label += " at " + ROWS[n]
            else:
                label += f" at #{n + 1}"
        changes.append(label)
    return changes


def check_inputs():
    if hashlib.sha256(movie()).hexdigest() != MOVIE_HASH:
        raise Incomplete("Unexpected controller movie. Check the input file.")
    with tempfile.TemporaryDirectory() as folder:
        prepare(Path(folder))
    ref = json.loads(BASELINE.read_bytes())
    if digest(ref) != "408eaeb265af8bc71c2328bc576a2744fa28547fbf0f7fad8990655388c08401":
        raise Incomplete("Invalid reference data")
    return ref


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--self-test", action="store_true", help="Check the files without starting Rio")
    ap.add_argument("--rio", type=Path, help="Path to the official Rio executable")
    ap.add_argument("--disc", type=Path, help="Path to your local GYQE01 ISO")
    ap.add_argument("--output", type=Path, help="New JSON file for the anonymous comparison")
    args = ap.parse_args()
    if args.self_test:
        check_inputs()
        print("Files verified. No game ran.")
        return 0
    if not (args.rio and args.disc and args.output):
        ap.error("Provide --rio, --disc and --output, or use --self-test")
    if args.output.exists() or not args.output.parent.is_dir():
        ap.error("Choose a new output file in an existing folder")
    mac = platform.system() == "Darwin"
    result = {"system": "macOS" if mac else platform.system(),
              "release": platform.mac_ver()[0] if mac else platform.release(), "cpu": platform.machine(),
              "python": platform.python_version(), "study": "series-b-stock-2", "status": "INCOMPLETE"}
    try:
        baseline = check_inputs()
        with tempfile.TemporaryDirectory(prefix="Rio study ") as tmp:
            print("Replaying the offline swap. This can take several minutes.", flush=True)
            report, hud = play(args.rio.resolve(), args.disc.resolve(), Path(tmp))
            data = project(report, hud)
        changes = differences(data, baseline)
        result.update(status="DIFFERENT" if changes else "MATCH", differences=changes,
                      version="2.3.2", event_count=len(data["events"]), update_count=len(hud),
                      contact_count=len(data["contacts"]), roster_count=len(data["players"]))
    except Incomplete as exc:
        result["reason"] = str(exc)
    except (KeyError, IndexError, TypeError, ValueError, OSError, struct.error):
        result["reason"] = "Check the kit, paths, disk access and raw Rio file format."
    with args.output.open("x", encoding="utf-8") as out:
        json.dump(result, out, indent=2)
        out.write("\n")
    print(json.dumps(result, indent=2))
    return {"MATCH": 0, "DIFFERENT": 1, "INCOMPLETE": 2}[result["status"]]


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, TypeError, KeyError, struct.error):
        sys.exit("Cannot verify the kit or save the result. Check input files and output permissions.")
