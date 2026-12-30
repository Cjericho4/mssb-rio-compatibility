"""Create a private offline test image and a layout in a new directory."""
import argparse
import json
from pathlib import Path
import subprocess
from build_probe import ppc_flags
from stage import ROOT
from game_rel import build_image
from sources import verify


def build(game, disc, zig, linker, out):
    verify(game=game)
    out.mkdir(mode=0o700)
    flags = ppc_flags(game,zig)
    objects = []
    for name in ("observer","game_entry"):
        obj = out / (name+".o")
        subprocess.run([*flags,"-fcommon","-c",ROOT/"probe"/(name+".c"),"-o",obj],check=True)
        objects.append(obj)
    module = out/"observer-linked.o"
    subprocess.run([linker,"-r",*objects,"-o",module],check=True)
    pack = out/"encode"
    subprocess.run(["clang++","-std=c++17","-O2",ROOT/"tools/pack_rel.cpp","-o",pack],check=True)
    layout = build_image(game, disc, module, pack, out/"offline.iso")
    (out/"layout.json").write_text(json.dumps(layout,indent=2)+"\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("game","disc","zig","linker","new_directory"):
        parser.add_argument(arg,type=Path)
    opts = parser.parse_args()
    build(*(p.resolve() for p in vars(opts).values()))
