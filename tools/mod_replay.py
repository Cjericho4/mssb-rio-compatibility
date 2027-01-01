"""Check one bundled example against the offline Mac replay. Run one target at a time."""

import argparse
import hashlib
import json
import socket
import struct
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from game_rel import MOD, check
from mac_probe import decode
from mod import ROOT, SDK

sys.path.insert(0, str(ROOT / "replay"))
import study

OFFLINE = '(version 1)(allow default)(deny network-outbound (remote ip "*:*"))(deny network-inbound (local ip "*:*"))'


def check_events(example, changes, final, data):
    pitches = [9 * (1 - e["Half Inning"]) + e["Pitcher Roster Loc"] for e in final["Events"]]
    contacts = data["contacts"]
    if example == "pitches":
        live, repeats = [], []
        prior = [0] * 36
        for row in changes:
            changed = [i for i in range(36) if row[i] != prior[i]]
            check(len(changed) == 1 and row[changed[0]] == prior[changed[0]] + 1, "lost a pitch update")
            index = changed[0]
            (live if index < 18 else repeats).append(index % 18)
            prior = row
        check(
            live == pitches and repeats == [0] and prior[:18] == data["pitches"],
            "pitch assignments differ",
        )
        return {"live": len(live), "replays": len(repeats), "totals": prior[:18]}
    if example == "contact":
        check(changes == [c[1:] for c in contacts], "bat contact sequence differs")
        return {"triples": len(changes)}
    check(example == "attribution", "unknown example")
    expected, counts = [], [0] * 18
    last = 0
    hits = {c[0] for c in contacts}
    for n, slot in enumerate(pitches, 1):
        expected.append([n, last, slot // 9, slot % 9, *counts])
        if n in hits:
            last = n
            counts[slot] += 1
            expected.append([n, last, slot // 9, slot % 9, *counts])
    check(changes == expected, "contact attribution sequence differs")
    return {"contacts_by_pitcher": counts, "changes": len(changes)}


class SnapshotMismatch(ValueError):
    def __init__(self, example, index, actual, expected):
        self.example, self.index = example, index
        self.actual, self.expected = actual, expected
        super().__init__(f"wrong {example} state at update {index}: {actual} vs {expected}")


def check_rosters(example, changes, final, data, updates):
    def pack(frame):
        return [
            int.from_bytes(bytes([char, slot, frame[key]["Fielding Position"], captain]), "big")
            for key, (slot, char, captain) in zip(study.ROWS, data["players"], strict=True)
        ]

    initial, swapped = pack(updates[0]), pack(updates[5])
    moved = [i for i, (a, b) in enumerate(zip(initial, swapped)) if a != b]
    check(moved == [9, 11], "the control does not exchange the expected two home players")
    report = {"moved_home_slots": [i - 9 for i in moved], "snapshots": len(changes)}
    if example in ("lineup", "defense"):
        expected = [initial, swapped] if example == "lineup" else [swapped]
    else:
        counts = [0] * 18

        def snapshot(after):
            return [
                1 + after,
                0,
                *(swapped if after else initial),
                18,
                0,
                sum(1 << i for i in moved) if after else 0,
                2 if after else 0,
                *counts,
            ]

        expected = [snapshot(False)]
        for index, e in enumerate(final["Events"]):
            if index == 2:
                expected.append(snapshot(True))
            slot = 9 * (1 - e["Half Inning"]) + e["Pitcher Roster Loc"]
            counts[slot] += 1
            expected.append(snapshot(index >= 2))
        check(counts == data["pitches"], "control pitch totals differ")
        report.update(assignments=18, resumed_changes=2, batting_moves=0, pitches=counts)
    check(
        len(changes) == len(expected), f"expected {len(expected)} {example} updates, got {len(changes)}"
    )
    for index, (actual, wanted) in enumerate(zip(changes, expected)):
        if actual != wanted:
            raise SnapshotMismatch(example, index, actual, wanted)
    return report


# A single Darwin datagram holds at most 113 full address/value pairs.
BLOCK = 384


def run(args, manifest, directory, reference, pc, *, block=None, verified_code=None):
    target = args.target
    probe = pc is None
    study.prepare(directory)
    user = directory / "profile"
    config = user / "Config/Dolphin.ini"
    config.write_text(config.read_text().replace("EmulationSpeed = 5.0", "EmulationSpeed = 0.0"))
    if target == "gecko":
        ini = user / "GameSettings/GYQE01.ini"
        code = (args.build / "gecko.txt").read_text(encoding="ascii")
        check(
            hashlib.sha256(bytes.fromhex(code)).hexdigest() == manifest["gecko"]["sha256"],
            "Gecko output changed. Rebuild the example",
        )
        ini.write_text(
            ini.read_text().replace("[Gecko_Enabled]", "$Feature\n" + code + "\n[Gecko_Enabled]")
            + "$Feature\n",
            encoding="ascii",
        )
    sites = {h["site"]: h["entry_offset"] for h in manifest["hooks"].values()}
    addresses = {MOD, 0x800030C8, *sites}
    if not probe:
        state = pc + manifest["code_bytes"]
        end = state + manifest["state_bytes"]
        if block is not None:
            start, stop = block
            addresses.update(range(start, stop, 4))
        else:
            addresses.update(range(state, end, 4))
            stop = min(state, pc + (113 - len(addresses)) * 4)
            check(stop >= pc + max(sites.values()) + 24, "state too large for one watcher sample")
            addresses.update(range(pc, stop, 4))
    check(len(addresses) <= 113, "watcher request too large")
    memory = dict.fromkeys(addresses, 0)
    watcher = user / "MemoryWatcher"
    watcher.mkdir()
    (watcher / "Locations.txt").write_text("".join(f"{a:08x}\n" for a in sorted(addresses)))
    updates, changes = [], []
    verified = False
    hud = user / "HudFiles/hud.json"
    stamp = None
    image = args.disc if target == "gecko" else args.build / "offline.iso"
    cmd = [
        "/usr/bin/sandbox-exec",
        "-p",
        OFFLINE,
        args.rio,
        "-u",
        user,
        "-b",
        "-v",
        "Null",
        "-m",
        directory / "offline.dtm",
        "-e",
        image,
    ]
    with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 65535)
        sock.bind(str(watcher / "MemoryWatcher"))
        sock.settimeout(1)
        check(
            subprocess.run(
                ["pgrep", "-x", "ProjectRio"], stdout=subprocess.DEVNULL, check=False
            ).returncode
            == 1,
            "close Project Rio before the offline replay",
        )
        proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            deadline = time.monotonic() + 160
            sample = 0
            while sample < 25560:
                check(time.monotonic() < deadline and proc.poll() is None, "replay stopped early")
                try:
                    packet = sock.recv(65535)
                except TimeoutError:
                    continue
                sample += 1
                check(len(packet) < 2048, "watcher packet exceeds test limit")
                if len(packet) > 1:
                    memory.update(decode(packet))
                    if (
                        memory[MOD] == 3
                        and memory[0x800030C8] == MOD
                        and all(memory[a] & 0xFC000003 == 0x48000000 for a in sites)
                    ):
                        for site, offset in sites.items():
                            branch = memory[site] & 0x03FFFFFC
                            dest = site + (branch if branch < 0x2000000 else branch - 0x4000000)
                            if probe:
                                check(0x81700000 < dest < 0x81800000, "unexpected Gecko location")
                                return dest
                            check(dest == pc + offset, "wrong hook destination")
                        if block is not None:
                            return b"".join(struct.pack(">I", memory[a]) for a in range(start, stop, 4))
                        if not verified:
                            code = b"".join(struct.pack(">I", memory[a]) for a in range(pc, stop, 4))
                            if (
                                code == verified_code[: len(code)]
                                if verified_code is not None
                                else hashlib.sha256(code).hexdigest() == manifest["code_sha256"]
                            ):
                                check(
                                    not any(memory[a] for a in range(state, end, 4)),
                                    "state already in use",
                                )
                                verified = True
                                prior = [0] * (manifest["state_bytes"] // 4)
                        if verified:
                            row = [memory[a] for a in range(state, end, 4)]
                            if row != prior:
                                changes.append(row)
                                prior = row
                check(verified or sample < 4600, "feature failed to load")
                if not probe and block is None:
                    try:
                        current = hud.stat().st_mtime_ns
                        if stamp != current:
                            value = study.try_json(hud)
                            if value is not None and "Event Num" in value:
                                stamp = current
                                if not updates or value != updates[-1]:
                                    updates.append(value)
                    except FileNotFoundError:
                        pass
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=6)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()
    reports = user / "StatFiles/MarioSuperstarBaseball"
    raw = [p for p in reports.glob("*.json") if not p.name.startswith("decoded.")]
    decoded = list(reports.glob("decoded.*.json"))
    check(len(raw) == len(decoded) == 1, "expected exactly one completed game")
    final = json.loads(raw[0].read_bytes())
    check(final["GameID"] == json.loads(decoded[0].read_bytes())["GameID"], "unpaired report")
    data = study.project(final, updates)
    differences = study.differences(data, reference)
    check(not differences, f"replay differs in {differences}")
    example = manifest["feature"]
    return {
        "example": example,
        "target": target,
        "score": data["score"],
        "pitches": len(data["events"]),
        "contacts": len(data["contacts"]),
        "updates": len(updates),
        "players": len(data["players"]),
        "measured": (
            check_rosters(example, changes, final, data, updates)
            if example in ("lineup", "defense", "players")
            else check_events(example, changes, final, data)
        ),
        "differences": differences,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("build", type=Path)
    ap.add_argument("--rio", type=Path, required=True)
    ap.add_argument("--disc", type=Path, help="original ISO for Gecko only")
    ap.add_argument("--target", choices=("gecko", "rel"), required=True)
    args = ap.parse_args()
    print(json.dumps(replay(args), indent=2))


def replay(args, *, lineup_fault=False):
    check(sys.platform == "darwin", "the isolated game runner requires macOS")
    manifest = json.loads((args.build / "manifest.json").read_text())
    check(args.target in manifest, "target missing from this build")
    check(
        manifest["feature"] in ("pitches", "contact", "attribution", "lineup", "defense", "players"),
        "use a bundled example",
    )
    source = SDK / "examples" / (manifest["feature"] + ".c")
    if lineup_fault:
        check(manifest["feature"] == "lineup", "the regression fixture requires the lineup feature")
        source = ROOT / "tests/mod_fixture/lineup.c"
    check(
        hashlib.sha256(source.read_bytes()).hexdigest() == manifest["source_sha256"], "example changed"
    )
    ref = study.check_inputs()
    with tempfile.TemporaryDirectory(dir="/private/tmp", prefix="mod.") as tmp:
        if args.target == "gecko":
            check(args.disc and args.disc.is_file(), "select the original US ISO with --disc")
            pc = run(args, manifest, Path(tmp) / "probe", ref, None)
        else:
            pc = manifest["rel"]["code"]
        code = None
        if manifest["code_bytes"] + manifest["state_bytes"] > BLOCK:
            end = pc + manifest["code_bytes"]
            code = b"".join(
                run(
                    args,
                    manifest,
                    Path(tmp) / f"boot-{start}",
                    ref,
                    pc,
                    block=(start, min(start + BLOCK, end)),
                )
                for start in range(pc, end, BLOCK)
            )
            check(hashlib.sha256(code).hexdigest() == manifest["code_sha256"], "loaded code differs")
        result = run(args, manifest, Path(tmp) / "game", ref, pc, verified_code=code)
    return result


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, study.Incomplete) as exc:
        sys.exit(f"Replay failed: {exc}")
