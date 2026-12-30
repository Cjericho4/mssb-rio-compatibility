"""Stage four hooks into a new copy of a pinned source tree. Never copy a disc or build."""
import argparse
from pathlib import Path
import shutil
from sources import verify

ROOT = Path(__file__).resolve().parents[1]
CONTACT = "batting/batter.c"
PITCH = "stats/stat_tracking.c"
BEGIN = "match_setup/match_flow.c"
EXIT = "match_setup/game_rel_entry.c"
HOOKS = {
    CONTACT: ("    g_Batter.hitContactPos.y = g_Batter.batPosition.y;\n    g_Batter.contactMadeInd = true;", "obsContact"),
    PITCH: ("    pitcher->pitchesThrown++;", "obsPitch"),
    BEGIN: ("        g_GameLogic.gameStartBannerShownInd = 1;", "obsBegin"),
    EXIT: ("void _epilog(void) {", "obsExit"),
}


def hook(source, key):
    match, name = HOOKS[key]
    if source.count(match) != 1:
        raise ValueError("Changed source anchor for "+key)
    indent = "        " if key == BEGIN else "    "
    return '#include "observer.h"\n'+source.replace(match, match+"\n"+indent+name+"();")


def stage(src, out):
    if out.exists() or src.resolve() in out.resolve().parents:
        raise ValueError("Select a fresh directory outside the checkout")
    verify(game=src)
    data = {f: hook((src/"src/game"/f).read_text(), f) for f in HOOKS}
    for name in ("src", "include", "config", "libs", "tools"):
        shutil.copytree(src/name, out/name, ignore=shutil.ignore_patterns("__pycache__", ".git"))
    for name in ("configure.py", "objects.py", "decompress.py", "LICENSE"):
        shutil.copy2(src/name, out/name)
    for key, text in data.items():
        (out/"src/game"/key).write_text(text)
    for f, sub in (("observer.h","include"), ("resident.c","src/main"), ("observer.c","src/game")):
        shutil.copyfile(ROOT/"probe"/f, out/sub/f)
    print("Staged",len(data),"hooks. No disc or compiler files copied.")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("source",type=Path)
    p.add_argument("destination",type=Path)
    args = p.parse_args()
    stage(args.source, args.destination)
