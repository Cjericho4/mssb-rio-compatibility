"""Check two offline captures of the same controller movie. Print counts only."""
import argparse
import json
from itertools import zip_longest
from pathlib import Path


def read_capture(folder):
    files = [p for p in (folder / "profile/StatFiles/MarioSuperstarBaseball").glob("*.json")
             if not p.name.startswith("decoded.")]
    if len(files) != 1:
        raise ValueError("expected one raw report per run")
    report = json.loads(files[0].read_bytes())
    if int(report["Netplay"]) or int(report["TagSetID"]) != -1 or int(report["Quitter Team"]) != 255:
        raise ValueError("expected a completed offline practice game")
    game_id = report.pop("GameID")
    for key in ("Date - Start", "Date - End"):
        report.pop(key)
    pitches = [str(e["Event Num"]) for e in report["Events"] if "Pitch" in e]
    expected = {number + phase for number in pitches for phase in ("a", "b")}
    if not pitches or len(expected) != 2 * len(pitches) or len(report["Character Game Stats"]) != 18:
        raise ValueError("missing pitches, repeated event number or incomplete roster")
    hud = []
    for path in sorted((folder / "snaps").iterdir(), key=lambda p: int(p.name)):
        data = json.loads(path.read_bytes())
        if str(data.pop("GameID")) != str(game_id):
            raise ValueError("HUD from another game")
        hud.append(data)
    phases = [str(h["Event Num"]) for h in hud]
    if not expected.issubset(phases) or len(phases) != len(set(phases)):
        raise ValueError("missing or repeated HUD phase")
    return report, hud


def changes(path, end):
    previous = 0
    with path.open() as stream:
        for line in stream:
            frame, words = json.loads(line)
            if frame > end:
                break
            if frame <= previous:
                raise ValueError("out-of-order sample")
            previous = frame
            yield frame, words
    if previous != end:
        raise ValueError("trace missing the game end sample")


def compare(first, second):
    if first.resolve() == second.resolve():
        raise ValueError("select two different captures")
    for name in ("offline.dtm", "profile/GameSettings/GYQE01.ini", "profile/MemoryWatcher/Locations.txt"):
        if (first / name).read_bytes() != (second / name).read_bytes():
            raise ValueError(f"input differs in {name}")
    report, hud = read_capture(first)
    other, other_hud = read_capture(second)
    if report != other:
        raise ValueError("different report fields: " + ", ".join(
            k for k in sorted(report.keys() | other.keys())
            if k not in report or k not in other or report[k] != other[k]))
    for i, (a, b) in enumerate(zip_longest(hud, other_hud)):
        if a != b:
            raise ValueError(f"different HUD at update {i + 1}")
    summary = json.loads((first / "review.json").read_bytes())
    if summary != json.loads((second / "review.json").read_bytes()):
        raise ValueError("different observer results")
    end = summary["end_sample"]
    streams = [changes(folder / "samples", end) for folder in (first, second)]
    count = 0
    for count, (a, b) in enumerate(zip_longest(*streams), 1):
        if a != b:
            raise ValueError(f"different memory changes at record {count}")
    return {"score_away_home": [report["Away Score"], report["Home Score"]],
            "events": len(report["Events"]), "pitches": sum("Pitch" in e for e in report["Events"]),
            "contacts": sum("Contact" in e.get("Pitch", {}) for e in report["Events"]),
            "stat_rows": len(report["Character Game Stats"]), "hud_updates": len(hud),
            "last_sample": end, "matching_change_records": count}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("first", type=Path)
    parser.add_argument("second", type=Path)
    args = parser.parse_args()
    print(json.dumps(compare(args.first, args.second), indent=2))
