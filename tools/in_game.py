"""Compare a game-produced trace with its local Rio reports and a stock recording."""
import argparse
import configparser
import json
from pathlib import Path
import struct
import sys
from collections import Counter
from mac_probe import CHARS, PITCHES, TEAMS, Game, locations, replay
from compare_games import read_capture
from game_rel import check

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe.reader import read, SIZE


def watched(layout, observed):
    module = layout["module"]
    extra = {module, module+0x54, module+0x7c, module+0x84, module+0x8c, 0x80651e68}
    extra.update(layout["return_sites"].values())
    if observed:
        extra.update(range(layout["trace"],layout["trace"]+SIZE+layout["lineup_bytes"],4))
    return sorted(set(locations()) | extra)


class InGame(Game):
    """Read only the records written by game.rel. Do not emulate missing events."""

    def __init__(self, layout):
        self.layout = layout
        self.words = dict.fromkeys(watched(layout,True),0)
        self.cursor = None
        self.pitches, self.hits, self.hit_pitches, self.snapshots = [], [], [], []
        self.start = self.end = None
        self.frame = 0

    def update(self, frame, delta):
        if self.end:
            return
        self.words.update(delta)
        addr = self.layout["trace"]
        if self.words[addr] != 0x4D534F42:
            return
        if self.cursor and self.words[addr+16] == self.cursor[1] and self.words[addr+12] == self.cursor[0]:
            return
        data = b"".join(struct.pack(">I",self.words[a]) for a in range(addr,addr+SIZE,4))
        events, self.cursor = read(data,self.cursor)
        self.frame = frame
        base = self.layout["module"]
        check(self.words[base] == 3 and self.words[base+0x54] == 0x8063f095
              and self.words[base+0x7c] == self.layout["bss"] and self.words[base+0x84] == self.layout["code"]+1
              and self.words[base+0x8c] == addr, "unexpected module layout")
        for key, site in self.layout["return_sites"].items():
            check(self.words[site] == 0x48000000 | (self.layout["destinations"][key]-site), "missing tail call")
        for e in events:
            kind = e["kind"]
            if kind == 1:
                check(not self.start, "multiple matches")
                self.start = e
                self.first_inning = self.get(0x808928a3)
                self.home = self.get(0x8089298c,4)
                header = [self.words[addr+SIZE+i*4] for i in range(24)]
                check(header[:4] == [0x4d534c55,1,e["generation"],self.home], "wrong lineup header")
                self.captains = dict(zip(TEAMS,header[4:6]))
                self.roster = header[6:]
                check(self.roster == [self.get(CHARS+160*(9*(side ^ self.home)+i))
                                       for side in range(2) for i in range(9)], "native roster mismatch")
            elif kind == 2:
                check(e["pitch"] == len(self.pitches)+1, "bad pitch sequence")
                e.update(frame=frame,inning=self.get(0x808928a3),half=self.get(0x8089294d))
                self.pitches.append(e)
            elif kind == 3:
                check(e["pitch"] == len(self.pitches) and self.pitches and
                      all(e[k] == self.pitches[-1][k] for k in ("side","pitcher","batter","count")),
                      "contact actor mismatch")
                self.hits.append(([e[k] for k in ("rng1","rng2","frames")],
                                  [self.get(0x802ec010+2*i,2) for i in range(3)]))
                self.hit_pitches.append(e["pitch"])
            elif kind == 4:
                self.end = e
                self.last_counts = [self.get(PITCHES+30*i,2) for i in range(18)]
            else:
                raise ValueError("game exited without finish")
            self.snapshots.append((frame,kind,e["pitch"]))


def compare(stock, run, layout):
    def settings(directory):
        ini = configparser.ConfigParser(interpolation=None)
        ini.read(directory/"profile/Config/Dolphin.ini")
        return dict(ini["Core"])
    check(settings(stock) == settings(run), "different core settings")
    for name in ("offline.dtm","profile/GameSettings/GYQE01.ini"):
        check((stock/name).read_bytes() == (run/name).read_bytes(), "different setup: "+name)
    original, hud_before = read_capture(stock)
    report, hud_after = read_capture(run)
    base = layout["module"]
    values = {}
    with (stock/"samples").open() as stream:
        for line in stream:
            _, changes = json.loads(line)
            values.update({int(k):v for k,v in changes.items()})
            if values.get(0x80892ab4,0) & 0xff0000 == 0x10000 and values.get(base) == 3:
                break
        else:
            raise ValueError("stock game start not captured")
    check(values.get(base+0x7c) == layout["bss"] and
          all(values.get(pc) == 0x4e800020 for pc in layout["return_sites"].values()),
          "expected original module on stock run")
    game = InGame(layout)
    replay(run,game)
    files = (run/"profile/StatFiles/MarioSuperstarBaseball").glob("*.json")
    raw = json.loads(next(f for f in files if not f.name.startswith("decoded.")).read_bytes())
    summary = game.report(raw,(run/"snaps").glob("*"))
    check(game.first_inning == 1 and game.start["away"] == game.start["home"] == 0,
          "expected new practice game")
    check(game.cursor == (1,len(game.pitches)+len(game.hits)+2), "partial observer trace")
    summary["record_count"] = game.cursor[1]
    summary["hud_updates"] = len(hud_after)
    summary["report_events"] = len(raw["Events"])
    summary["nonpitch_events"] = [e["Event Num"] for e in raw["Events"] if "Pitch" not in e]
    summary["contact_triplets"] = [[n,*a] for n,(a,b) in zip(game.hit_pitches,game.hits,strict=True)]
    summary["contact_triplet_matches"] = sum(
        hit == [int(str(e["Pitch"]["Contact"][k]).replace(",", "")) for k in ("RNG1","RNG2","RNG3")]
        for (hit,_),e in zip(game.hits,(e for e in raw["Events"] if "Contact" in e.get("Pitch",{})),strict=True))
    summary["row_orders"] = {TEAMS[side]:sorted({tuple(e["positions"]) for e in game.pitches if e["side"] == side})
                             for side in range(2)}

    summary["begin_sample"] = game.snapshots[0][0]
    summary["stock_report_differences"] = sorted(k for k in original.keys() | report.keys()
                                                if k not in original or k not in report or original[k] != report[k])
    summary["stock_hud_equal"] = hud_before == hud_after
    summary["stock_event_count"] = len(original["Events"])
    rows = raw["Character Game Stats"]
    summary["rosters"] = {side:[rows[f"{side} Roster {i}"]["CharID"] for i in range(9)] for side in TEAMS}
    summary["captains"] = {side:[i for i in range(9) if rows[f"{side} Roster {i}"]["Captain"]] for side in TEAMS}
    summary["observer_captains"] = game.captains
    check(all(summary["captains"][side] == [game.captains[side]] for side in TEAMS),
          "captain differs from game")
    summary["captain_hud_matches"] = sum(
        all(summary["captains"][side] == [i for i in range(9) if h[f"{side} Roster {i}"]["Captain"]]
            for side in TEAMS) for h in hud_after)
    counts = Counter()
    log = []
    for event, pitch in zip((e for e in raw["Events"] if "Pitch" in e),game.pitches,strict=True):
        side, slot = pitch["side"],pitch["pitcher"]
        counts[side,slot] += 1
        check(counts[side,slot] == pitch["count"], "wrong count at pitch")
        check(side == 1-int(event["Half Inning"]), "wrong fielding side")
        log.append([pitch[k] for k in ("pitch","frame","inning","half","away","home","pitcher","batter","count")]
                   +[int(pitch["pitch"] in game.hit_pitches)])
    summary["pitching_rows_from_ring"] = sum(
        counts[side,i] == rows[f"{name} Roster {i}"]["Defensive Stats"]["Pitches Thrown"]
        for side,name in enumerate(TEAMS) for i in range(9))
    summary["pitch_columns"] = ["number","sample","inning","half","away","home","pitcher","batter","count","contact"]
    summary["pitch_log"] = log
    summary["pitching_totals"] = {side:[counts[i,slot] for slot in range(9)] for i,side in enumerate(TEAMS)}
    summary["position_rows"] = {k:r["Defensive Stats"]["Batters Per Position"] for k,r in rows.items()}
    summary["positions_by_side_slot"] = {TEAMS[side]:sorted({tuple(e["positions"][i] for i in range(9))
        for e in game.pitches if e["side"] == side}) for side in range(2)}
    return summary


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    for name in ("stock","observed","layout"):
        ap.add_argument(name,type=Path)
    args = ap.parse_args()
    print(json.dumps(compare(args.stock,args.observed,json.loads(args.layout.read_text())),indent=2))
