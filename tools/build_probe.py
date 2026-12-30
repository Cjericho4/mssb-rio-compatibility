"""Build the control and observed RELs from a local decomp checkout."""
from pathlib import Path
import argparse
from sources import verify
import subprocess
import re
from stage import ROOT, CONTACT, PITCH, hook


def function(src, name):
    match = re.search(r"^void "+name+r"\(void\) \{.*?^\}",src,re.M|re.S)
    if not match:
        raise ValueError("missing function "+name)
    return match[0]


def ppc_flags(game, zig):
    return [zig,"cc","-target","powerpc-freestanding-eabihf","-mcpu=750","-mhard-float","-O2","-g0","-fno-asynchronous-unwind-tables","-fno-unwind-tables","-ffreestanding",
              "-fno-stack-protector","-fno-pic","-fno-function-sections","-fno-data-sections",
              "-nostdinc","-std=c99","-Wno-unknown-pragmas","-Wno-ignored-attributes","-Wno-pragma-pack",
              "-I"+str(game/"include"),"-I"+str(game/"libs/Dolphin/include"),"-I"+str(ROOT/"probe")]


def build(game, dtk, prefix, zig, out, control=False):
    out.mkdir(exist_ok=True,parents=True)
    def call(*args):
        subprocess.run(args, cwd=out, check=True)

    cflags = ppc_flags(game, zig)
    src = ("#define CONTROL 1\n" if control else "") + (ROOT/"tests/fixture.c").read_text()
    for key, name in [(PITCH,"incrementPitchCount"),(CONTACT,"calculateIfHitBall")]:
        raw = (game/"src/game"/key).read_text()
        src += "\n"+function(raw if control else hook(raw,key),name)+"\n"
    for filename, fn, boundary in [
        ("roster_init.c","initRosterForMatch","    g_GameLogic.Team_CaptainRosterLoc[0] ="),
        ("pause_menu.c","pauseMenu_applyFieldingPositions","    initFielders();"),
    ]:
        body = function((game/"src/game/match_setup"/filename).read_text(), fn)
        if body.count(boundary) != 1:
            raise ValueError("Unexpected function boundary "+fn)
        src += body.split(boundary)[0] + "\n}\n"
    (out/"case.c").write_text(src)
    (out/"shell.c").write_text('#include "observer.h"\nvoid _start(void) {}\nunsigned int marker=1;\n')
    for f in (ROOT/"probe/resident.c",ROOT/"probe/observer.c",out/"case.c",out/"shell.c"):
        call(*cflags, "-fcommon" if f.name == "observer.c" else "-fno-common", "-c",f,"-o",f.stem+".o")
    call(prefix+"ld","-Ttext=0x80004000","-Tdata=0x80006000","-Tbss=0x80007000",
         "-o","resident.elf","shell.o","resident.o")
    (out/"sections.ld").write_text("SECTIONS { .text : { *(.text*) } .rodata 0 : { *(.rodata*) } .data 0 : { *(.data*) } .bss 0 : { *(.bss*) *(COMMON) } }")
    call(prefix+"ld","-r","-d","-T","sections.ld","-o","trial.plf","case.o",*(() if control else ("observer.o",)))
    call(dtk,"rel","make","-v","3","resident.elf","trial.plf")


if __name__ == "__main__":
    p=argparse.ArgumentParser()
    for name in ("game","dtk","prefix","zig","out"):
        p.add_argument(name,type=Path)
    args=p.parse_args()
    verify(game=args.game)
    for mode in ("control","observed"):
        build(args.game.resolve(),args.dtk.resolve(),str(args.prefix.resolve()),args.zig.resolve(),
              args.out.resolve()/mode,mode=="control")
