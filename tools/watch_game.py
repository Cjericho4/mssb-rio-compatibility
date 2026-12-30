"""Listen to a fresh local Rio game. The caller supplies the setup and movie."""
import argparse
import json
from pathlib import Path
from in_game import watched
from mac_probe import record


class Capture:
    def __init__(self, folder, layout, observed):
        self.path = folder / "profile/StatFiles/MarioSuperstarBaseball"
        self.words = dict.fromkeys(watched(layout,observed),0)
        self.end = False
        self.frame = 0

    def update(self, frame, delta):
        self.words.update(delta)
        if not self.end and frame - self.frame >= 40:
            self.frame = frame
            self.end = any(self.path.glob("decoded.*.json"))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("mode",choices=["stock","observed"])
    ap.add_argument("folder",type=Path)
    ap.add_argument("layout",type=Path)
    ap.add_argument("--timeout",type=int,default=1200)
    args = ap.parse_args()
    game = Capture(args.folder,json.loads(args.layout.read_text()),args.mode == "observed")
    record(args.folder,game,args.timeout)
    if not game.end:
        raise SystemExit("No completed report. Check the profile before using this capture.")
