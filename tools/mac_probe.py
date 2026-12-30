"""Compare isolated PowerPC observer records to local CPU practice reports."""
from pathlib import Path
from collections import Counter
import json
import struct
import argparse
import socket
import time

# Only the measured US game layout. Each source range maps to an isolated test object.
REGIONS = {
    "g_GameLogic": 0x8089298C, "g_Stats": 0x8088A7E4, "g_Scores": 0x808928A0,
    "g_Batter": 0x80890910, "g_Pitcher": 0x808909C0, "g_Ball": 0x80890B38,
    "PitcherStats_P1_P2": 0x803535C8, "inMemRoster": 0x80353BE0,
}
POSITIONS = 0x808929C8
PITCHES = 0x803535D6
CHARS = 0x80353C05
TEAMS = ("Away", "Home")


def locations():
    values = [0x800E877C, 0x80892AB3, 0x80892AB5, 0x80892AAA, 0x8088A81A,
              0x8088A81B, 0x808909A1, 0x808928A3, 0x8089294D, 0x808928A4,
              0x808928CA, 0x80890971, 0x80890AD9, 0x80890ADB, 0x802EC010,
              0x802EC012, 0x802EC014, 0x80892684, 0x80892688, 0x8089269C]
    values += list(range(0x8089298C, 0x808929A0, 4))
    values += list(range(POSITIONS, POSITIONS + 160, 4))
    values += [PITCHES + i * 30 for i in range(18)] + [CHARS + i * 160 for i in range(18)]
    return sorted({a & ~3 for a in values})


def decode(payload):
    lines = payload.rstrip(b"\0").replace(b",", b"").splitlines()
    if len(lines) % 2:
        raise ValueError("incomplete MemoryWatcher message")
    return {int(a, 16): int(v, 16) for a, v in zip(lines[::2], lines[1::2])}


class Game:
    def __init__(self, build):
        from ppc_test import Module, BASE
        self.module = Module(build / "observed", BASE + 0x100000)
        self.words = dict.fromkeys(locations(), 0)
        self.cursor = None
        self.last_counts = [0] * 18
        self.contact = False
        self.pitches = []
        self.hits = []
        self.hit_pitches = []
        self.start = self.end = None
        self.frame = 0
        self.maps = []
        self.mapping = {}
        for name, base in REGIONS.items():
            target, size = self.module.symbols[name]
            for a in self.words:
                if base <= a <= base + size - 4:
                    self.mapping[a] = target + a - base

    def get(self, address, width=1):
        return (self.words[address & ~3] >> (8 * (4 - address % 4 - width))) & ((1 << (width*8)) - 1)

    def emit(self, name, expected):
        from probe.reader import read
        for a, destination in self.mapping.items():
            self.module.uc.mem_write(destination, struct.pack(">I", self.words[a]))
        self.module.call(name)
        events, self.cursor = read(self.module.snapshot(), self.cursor)
        if len(events) != 1 or events[0]["kind"] != expected:
            raise ValueError(f"unexpected {name} event at sample {self.frame}")
        return events[0]

    def update(self, frame, delta):
        if self.end:
            return
        self.frame = frame
        for a, word in delta.items():
            if a in self.words:
                self.words[a] = word
        read = self.get
        if read(0x800E877C, 2) != 5 or read(0x80892AB5) != 1 or read(0x8088A81A):
            return
        if self.start is None:
            self.start = self.emit("obsBegin", 1)
            self.first_inning = read(0x808928A3)
            self.home = read(0x8089298C, 4)
            self.roster = [read(CHARS + 160 * (9 * (side ^ self.home) + i))
                           for side in range(2) for i in range(9)]
        counts = [read(PITCHES + 30*i, 2) for i in range(18)]
        if counts != self.last_counts:
            event = self.emit("obsPitch", 2)
            idx = (event["side"] ^ self.home)*9 + event["pitcher"]
            expected = self.last_counts.copy()
            expected[idx] += 1
            if (expected != counts or counts[idx] != event["count"] or
                    read(0x80890AD9) != event["pitcher"] or
                    read(0x80890ADB) != self.roster[event["side"]*9+event["pitcher"]]):
                raise ValueError(f"inconsistent pitcher sample {frame}")
            self.last_counts = counts
            event.update(frame=frame, inning=read(0x808928A3), half=read(0x8089294D))
            self.pitches.append(event)
            self.maps.append([event["side"]] + [read(POSITIONS + i*4, 4) for i in range(40)])
        contact = read(0x808909A1) == 1
        if contact and not self.contact:
            event = self.emit("obsContact", 3)
            self.hit_pitches.append(event["pitch"])
            self.hits.append(([event[k] for k in ("rng1","rng2","frames")],
                              [read(0x802EC010 + i*2, 2) for i in range(3)]))
        self.contact = contact
        if read(0x80892AB3) == 1:
            self.end = self.emit("obsExit", 4)

    def report(self, raw, hud_files):
        if not self.start or not self.end or not self.pitches:
            raise ValueError("incomplete game trace")
        if int(raw["Netplay"]) or int(raw["TagSetID"]) != -1 or int(raw["Quitter Team"]) != 255:
            raise ValueError("expected completed offline practice")
        events = [e for e in raw["Events"] if "Pitch" in e]
        contacts = [e["Pitch"]["Contact"] for e in events if "Contact" in e["Pitch"]]
        saved = [[int(str(x[k]).replace(",", "")) for k in ("RNG1", "RNG2", "RNG3")] for x in contacts]
        rows = [raw["Character Game Stats"][f"{team} Roster {i}"] for team in TEAMS for i in range(9)]
        pitches = [(p["inning"],p["half"],p["pitcher"],p["batter"],p["away"],p["home"]) for p in self.pitches]
        report = [(e["Inning"],e["Half Inning"],e["Pitcher Roster Loc"],e["Batter Roster Loc"],
                   e["Away Score"],e["Home Score"]) for e in events]
        expected = [self.last_counts[(s ^ self.home)*9 + i] for s in range(2) for i in range(9)]
        actual = [r["Defensive Stats"]["Pitches Thrown"] for r in rows]
        hud_errors = Counter()
        if len(pitches) != len(report):
            raise ValueError("different pitch totals")
        if self.hit_pitches != [i for i,e in enumerate(events,1) if "Contact" in e["Pitch"]]:
            raise ValueError("contact event alignment failed")
        by_event = {str(e["Event Num"]):i for i,e in enumerate(events)}
        if len(by_event) != len(events):
            raise ValueError("repeated event number")
        seen = set()
        hud_actor_errors = 0
        scans = 0
        correct_maps = 0
        for path in hud_files:
            h = json.loads(path.read_bytes())
            if str(h["GameID"]) != str(raw["GameID"]):
                raise ValueError("unrelated HUD")
            number = str(h["Event Num"])
            if not number or number[-1] not in ("a","b"):
                raise ValueError("unexpected HUD phase")
            match = by_event.get(number[:-1])
            if match is None:
                continue
            if number in seen:
                raise ValueError("duplicate pitch snapshot")
            seen.add(number)
            p = self.pitches[match]
            team = TEAMS[p["side"]]
            if h["Pitcher Roster Loc"] != p["pitcher"] or h["Batter Roster Loc"] != p["batter"]:
                hud_actor_errors += 1
            correct = True
            for slot,pos in p["positions"].items():
                row = h[f"{team} Roster {slot}"]
                if int(row["RosterID"]) != slot or int(row["CharID"]) != self.roster[p["side"]*9+slot]:
                    raise ValueError("HUD actor mismatch")
                if int(row["Fielding Position"]) != pos:
                    correct = False
                    hud_errors[team+" "+str(slot)] += 1
            correct_maps += int(correct)
            scans += 1
        return {
            "version": raw["Version"], "first_inning": self.first_inning,
            "innings_selected": raw["Innings Selected"],
            "initial_score": [self.start["away"], self.start["home"]],
            "final_score": [self.end["away"], self.end["home"]],
            "report_score": [raw["Away Score"],raw["Home Score"]],
            "pitch_records": [len(pitches),len(report)],
            "pitch_matches": sum(a == b for a,b in zip(pitches,report)),
            "roster_matches": sum(int(r["RosterID"]) == i%9 and int(r["CharID"]) == self.roster[i] for i,r in enumerate(rows)),
            "pitch_total_matches": sum(a == b for a,b in zip(expected,actual)),
            "dk": [{"side":TEAMS[i//9],"slot":i%9,"pitches":expected[i],
                    "batting_pitches":sum(e["half"] == i//9 and e["batter"] == i%9 for e in self.pitches)}
                   for i,typ in enumerate(self.roster) if typ == 2],
            "contacts": [len(self.hits),len(saved)],
            "contact_word_matches": [sum(src[k] == val[k] for (src,_),val in zip(self.hits,saved)) for k in range(3)],
            "gecko_matches": sum(g == val for (_,g),val in zip(self.hits,saved)),
            "hud_correct_position_maps": correct_maps, "hud_pitch_snapshots": scans, "hud_position_mismatches": dict(hud_errors),
            "hud_missing_phases": 2*len(events)-scans, "hud_actor_mismatches": hud_actor_errors,
            "last_inning": int(events[-1]["Inning"]), "end_sample":self.frame,
            "batters_by_position": {f"{TEAMS[i//9]} Roster {i%9}": r["Defensive Stats"]["Batters Per Position"]
                                   for i,r in enumerate(rows) if self.roster[i]==2},
        }


def record(folder, game, timeout):
    folder.mkdir(mode=0o700)
    profile = folder / "profile"
    watcher = profile / "MemoryWatcher"
    watcher.mkdir(parents=True)
    snapshots = folder / "snaps"
    snapshots.mkdir()
    hud = profile / "HudFiles/hud.json"
    path = watcher / "MemoryWatcher"
    (watcher / "Locations.txt").write_text("".join(f"{address:08x}\n" for address in sorted(game.words)))
    stamp = None
    deadline = time.monotonic() + timeout
    with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as sock, (folder/"samples").open("x") as trace:
        sock.bind(str(path))
        sock.settimeout(1)
        print(f"Listening for offline practice in {profile}", flush=True)
        frame = 0
        while time.monotonic() < deadline:
            try:
                payload = sock.recv(65536)
            except socket.timeout:
                if game.end:
                    break
                continue
            frame += 1
            delta = decode(payload)
            if delta:
                if not delta.keys() <= game.words.keys():
                    raise ValueError("unknown watched address")
                trace.write(json.dumps([frame, delta])+"\n")
                game.update(frame, delta)
            if frame % 3 == 0 and hud.is_file():
                try:
                    latest = hud.stat().st_mtime_ns
                    if latest != stamp:
                        data = hud.read_bytes()
                        json.loads(data)
                        (snapshots/str(frame)).write_bytes(data)
                        stamp = latest
                except (FileNotFoundError, json.JSONDecodeError):
                    continue
            if game.end and frame > game.frame + 300:
                break


def replay(folder, game):
    previous = 0
    with (folder/"samples").open() as trace:
        for line in trace:
            frame, words = json.loads(line)
            if frame <= previous:
                raise ValueError("out-of-order samples")
            game.update(frame, {int(k):v for k,v in words.items()})
            previous = frame


def compare_maps(game, rio, gecko):
    from rio_compare import field_maps
    maps = field_maps(rio, gecko, game.maps)
    differences = []
    for event, observed in zip(game.pitches, maps, strict=True):
        differences.append([i for i,pos in enumerate(observed) if pos != event["positions"][i]])
    return {"tracker_231_map_matches": differences.count([]),
            "tracker_231_different_slots": sorted({i for diff in differences for i in diff})}


def summarize(folder, game, rio, gecko):
    files = [p for p in (folder/"profile/StatFiles/MarioSuperstarBaseball").glob("*.json")
             if not p.name.startswith("decoded.")]
    if len(files) != 1:
        raise ValueError("expected exactly one raw report")
    raw = json.loads(files[0].read_bytes())
    results = game.report(raw, (folder/"snaps").glob("*"))
    results.update(compare_maps(game, rio, gecko))
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["record", "replay"])
    for arg in ("folder","build","rio","gecko"):
        parser.add_argument(arg, type=Path)
    parser.add_argument("--timeout", type=int, default=1200)
    args = parser.parse_args()
    match = Game(args.build)
    if args.action == "record":
        record(args.folder, match, args.timeout)
    else:
        replay(args.folder, match)
    print(json.dumps(summarize(args.folder, match, args.rio, args.gecko),indent=2))
