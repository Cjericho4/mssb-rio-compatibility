"""Run the good and faulty lineup features in four private Mac replays."""
import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import mod
import mod_replay
from game_rel import check


def swapped_rows(error):
    check(error.example == "lineup" and error.index == 1, "unexpected snapshot failure")
    check(len(error.expected) == len(error.actual) == 18, "incomplete lineup")
    swapped = list(error.expected)
    swapped[9], swapped[11] = swapped[11], swapped[9]
    check(error.actual == swapped and error.actual != error.expected,
          "expected exactly the two exchanged home rows")
    return {"update": error.index, "wrong_home_slots": [0, 2]}


def verify(game, disc, rio):
    check(sys.platform == "darwin", "run on macOS")
    check(rio.is_file() and rio.name == "ProjectRio", "choose the ProjectRio executable")
    version = subprocess.check_output(
        ["/usr/bin/plutil", "-extract", "CFBundleShortVersionString", "raw",
         rio.parents[1] / "Info.plist"], text=True
    ).strip()
    check(version == "2.3.2", "use Project Rio 2.3.2")
    check(subprocess.run(["pgrep", "-x", "ProjectRio"], stdout=subprocess.DEVNULL).returncode == 1,
          "close Rio before testing")
    mod_replay.study.check_inputs()
    results = []
    for variant, source in (
        ("control", mod.SDK / "examples/lineup.c"),
        ("fault", mod.ROOT / "tests/mod_fixture/lineup.c"),
    ):
        with tempfile.TemporaryDirectory(dir="/private/tmp", prefix="lineup-check.") as root:
            build = Path(root) / "lineup"
            manifest = mod.build(source, game, "both", disc, build)
            for target in ("gecko", "rel"):
                print(f"Running {variant} {target}", file=sys.stderr, flush=True)
                args = argparse.Namespace(build=build, target=target, disc=disc, rio=rio)
                result = {"variant": variant, "target": target, "source": manifest["source_sha256"],
                          "code": manifest["code_sha256"]}
                try:
                    replay = mod_replay.replay(args, lineup_fault=variant == "fault")
                except mod_replay.SnapshotMismatch as error:
                    if variant == "control":
                        raise
                    result.update(status="REJECTED", **swapped_rows(error))
                else:
                    check(variant == "control", "faulty feature passed")
                    check(replay["measured"] == {"moved_home_slots": [0, 2], "snapshots": 2}
                          and not replay["differences"], "control did not establish the swap")
                    result.update(status="ACCEPTED", **replay)
                results.append(result)
    return {"status": "VERIFIED", "version": version, "scope": "offline DK field exchange",
            "runs": results}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("game", "disc", "rio"):
        parser.add_argument("--" + name, type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(verify(args.game.resolve(), args.disc.resolve(), args.rio.resolve()), indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, mod_replay.study.Incomplete) as exc:
        sys.exit(f"Lineup test stopped: {exc}")
    except (OSError, subprocess.SubprocessError):
        sys.exit("Lineup test stopped. Check tool access and file paths.")
