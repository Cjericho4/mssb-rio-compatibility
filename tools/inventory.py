"""Audit Rio's MSSB tracker against reviewed GYQE01 symbols and typed members."""
import argparse
from collections import defaultdict
import csv
from sources import verify
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
RIO = "d9ef8a4808b529c9a022634f98b6d472c1b6e4d3"
GAME = "653c8512ef44a32147ca7622671e17da012cd668"
GECKO = "56c8d024fff30ae8702157de286840ab47945555"
DECOMP = f"https://github.com/ProjectRio/mssb-dtk/blob/{GAME}/"
CORE = f"https://github.com/ProjectRio/client/blob/{RIO}/Source/Core/Core/"
CODES = f"https://github.com/ProjectRio/gecko/blob/{GECKO}/"
BASE = "MSB_StatTracker"
BSS = 0x808610E0
SPECIAL = {
    "aAB_ContactRandInt1": ("g_Ball.StaticRandomInt1", "Store Random Batting Ints", 21),
    "aAB_ContactRandInt2": ("g_Ball.StaticRandomInt2", "Store Random Batting Ints", 22),
    "aAB_ContactRandInt3": ("g_Ball.totalFramesAtPlay", "Store Random Batting Ints", 23),
    "aFielder_ManualSelectArg": ("MFS_STATE", "Manual Fielder Select", 11),
    "aAB_FinalResult": ("", "Clear Hit Result", 11),
}
INDEX = {
    "g_Controls": "batter port × 16, mask low four bits",
    "g_Fielders": "position × 616 (catcher uses position 1)",
    "g_Runners": "initial base × 340, slots 0–3",
    "PitcherStats_P1_P2": "(team × 9 + roster) × 30",
    "BatterStats_P1_P2": "(team × 9 + roster) × 38",
    "inMemRoster": "(team × 9 + roster) × 160",
    "Static_Stats_Tables": "team × 9 + roster for star flag",
}
NOTES = {
    "aTeamIsCPU": "Index by team number, even when team 0 is at home. Automatic fielding alone does not mark a team as CPU.",
    "aCPULevel": "Only read for a CPU team. Index by side, with away first. Rio keeps the low byte of the 32-bit level.",
    "aFielder_Pos_X": "U8 centre test reads first byte only. Position logging reads all four bytes.",
    "aFielder_Pos_Y": "Action offset, distinct from pos.y. Review the published label.",
    "aPitcher_BatterOuts": "The decomp calls this holds. Position outs use a separate accumulator.",
    "aPitcher_BattersFaced": "Reads only the low byte of a u16.",
    "aAB_PitchBallPosZStrikezone": "Uses estimatedEndingPos.x for a horizontal comparison.",
    "aAB_ContactRandInt3": "16-bit frame count at contact.",
    "aAB_ContactRandInt1": "Low 16 bits at contact.",
    "aAB_ContactRandInt2": "Low 16 bits at contact.",
    "aAB_FinalResult": "Native history byte. Built-in clears it for freshness.",
    "aAB_NumOutsDuringPlay": "HUD banner count. Verify against play outcomes.",
    "aFielder_ManualSelectArg": "One shared state byte. No guarantee the optional producer is active.",
    "aAB_ControlStickInput": "Low nibble of buttonInput.",
    "aLoadedRel": "Menu control word. Distinct from g_d_GameSettings.activeRel.",
    "aBattingOrderAndPosition_Home": "Reached by the Away-base calculation for side 1.",
    "aBattingOrderAndPosition_Away": "Rio treats batting row as roster slot. Read the preceding word for the actual slot.",
    "aAB_PitcherHasCtrlofPitch": "Rio tests equality to 1.",
    "aAB_StarPitch_Captain": "Rio ORs the captain and non-captain flags.",
}
TABLE = "aBattingOrderAndPosition_Away"


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def strip_comments(src):
    pattern = r'"(?:\\.|[^"\\])*"|//[^\n]*|/\*.*?\*/'
    return re.sub(pattern, lambda m: m[0] if m[0][0] == '"' else "\n"*m[0].count("\n"), src, flags=re.S)


def line_at(s, i):
    return s.count("\n", 0, i) + 1


def symbols(game):
    filename = "tools/cvt_rel_addr_to_mapped_addr.py"
    require(re.search(r'"game":\s*\{.*?"bss":\s*0x808610E0', (game/filename).read_text()), "game BSS base changed")
    rows = []
    for mod, part in [("game.rel", "game/"), ("main.dol", "")]:
        p = f"config/GYQE01/{part}symbols.txt"
        for i, line in enumerate((game/p).read_text().splitlines(), 1):
            m = re.match(r"(\w+) = \.(\w+):0x(\w+);.*?size:0x(\w+)", line)
            if m and (not part or m[2] == "bss"):
                start = int(m[3], 16) + (BSS if part else 0)
                rows.append((start, int(m[4], 16), mod, m[1], p, i))
    return rows


def scan(core):
    src = {ext: strip_comments((core/(BASE+"."+ext)).read_text()) for ext in ["h", "cpp"]}
    defs = {m[1]: (int(m[2], 16), line_at(src["h"], m.start())) for m in
            re.finditer(r"^static const u32 (a\w+)\s*=\s*(0x\w+);", src["h"], re.M)}
    wrappers = {}
    for m in re.finditer(r'TrackerAdr<(u\d+)> (\w+)\s*=\s*TrackerAdr<\1>\("([^"]+)", (\w+),', src["h"]):
        bits, name, label, key = m.groups()
        if key.startswith("0x"):
            defs[name] = int(key, 16), line_at(src["h"], m.start())
            key = name
        require(key in defs and name not in wrappers, "unexpected wrapper "+name)
        wrappers[name] = key, bits.upper(), label
    require(len(wrappers) == src["h"].count("= TrackerAdr<"), "unparsed TrackerAdr")
    sites = []
    for ext, source in src.items():
        aliases = {}
        method = ""
        seen = 0
        for n, line in enumerate(source.splitlines(), 1):
            fn = re.search(r"StatTracker::(\w+)\(", line) if ext == "cpp" else re.search(
                r"\b(initTracker|evaluateFielders|getBatterFielderPorts)\(", line)
            if fn:
                method = fn[1]
                aliases.clear()
            alias = re.search(r"\bu32 (a\w+)\s*=\s*(a[A-Z]\w+)\s*\+([^;]+);", line)
            if alias:
                aliases[alias[1]] = (alias[2], alias[2]+" +"+alias[3])
            for m in re.finditer(r"HostRead_(U\d+)\(guard,\s*((?:[^()]|\((?:[^()]|\([^()]*\))*\))+)\)", line):
                width, expr = m.groups()
                if expr in aliases:
                    _, expr = aliases[expr]
                keys = [k for k in re.findall(r"\b\w+", expr) if k in defs]
                require(keys and (len(keys) == 1 or "?" in expr), f"unmapped read {ext}:{n} {expr}")
                seen += 1
                sites.append((ext, n, m.start()+1, method, width, "direct", keys, expr))
            for m in re.finditer(r"(\w+)\.read_value\(guard\)", line):
                k, w, label = wrappers[m[1]]
                seen += 1
                sites.append((ext, n, m.start()+1, method, w, "TrackerAdr", [k], label))
        require(seen == source.count("HostRead_") + source.count(".read_value("), f"unparsed read {ext}")
        require("HostWrite_" not in source, "new tracker write")
    return defs, sites


def store(path, rows):
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=rows[0], lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def audit(core, game, gecko, dest, clang):
    verify(rio=core.parents[2], game=game, gecko=gecko)
    defs, sites = scan(core)
    fields = {r["key"]: r for r in csv.DictReader((ROOT/"tools/fields.csv").read_text().splitlines())}
    syms = symbols(game)
    uses = defaultdict(list)
    rows = []
    for ext, n, col, fn, width, kind, keys, expr in sites:
        link = f"{CORE}{BASE}.{ext}#L{n}"
        for k in keys:
            uses[k].append((width, fn, ext, n))
        rows.append(dict(file=BASE+"."+ext, line=n, column=col, method=fn, width=width, kind=kind,
                         fields=" or ".join(keys), operand_or_label=expr, source=link))
    require(fields.keys() <= defs.keys(), "obsolete annotation")
    checks = ['#include "layout.h"', '_Static_assert(sizeof(void*)==4,"32-bit pointers");']
    output = []
    for k, (addr, decl) in defs.items():
        reads = uses[k]
        typ = "read" if reads else "calculated alias" if k == "aBattingOrderAndPosition_Home" else "declaration only"
        access = ", ".join(sorted({w for w, *_ in reads}))
        source, code, ln = SPECIAL.get(k, ("", "", 0))
        gecko_url = ""
        if code:
            category = "Ranked" if k == "aFielder_ManualSelectArg" else "Rio Built-in"
            fp = f"Gecko Codes/{category}/{code}.c"
            require((gecko/fp).is_file(), "missing producer "+code)
            gecko_url = CODES+quote(fp)+f"#L{ln}"
        actual = addr + (4 if k.startswith("aBattingOrderAndPosition_") else 0)
        hits = [s for s in syms if s[0] <= actual < s[0]+s[1]]
        require(len(hits) == 1, f"{k} has {len(hits)} symbols")
        base, size, mod, owner, sympath, symline = hits[0]
        info = fields.get(k)
        offset, member, field_url = "", "", ""
        if info:
            member = info["expression"]
            require(member.startswith(owner+"[") or member.startswith(owner+"."), k+" owner mismatch")
            offset = int(info["byte"])
            field_url = DECOMP+info["header"]+"#L"+info["line"]
            text = (game/info["header"]).read_text().splitlines()[int(info["line"])-1]
            require(set(re.findall(r"\w+", member)) & set(re.findall(r"\w+", text)), k+" stale header line")
            if owner == "g_Controls":
                term = "__builtin_offsetof(InputStruct, buttonInput)"
            else:
                term = f"__builtin_offsetof(struct {{ __typeof__({owner}) data; }}, data{member[len(owner):]})"
            checks.append(f'_Static_assert({term} + {offset} == {actual-base}, "{k} offset");')
            if reads:
                width = max(int(w[1:])//8 for w, *_ in reads)
                checks.append(f'_Static_assert(sizeof({member}) >= {width+offset}, "{k} width");')
        elif source:
            mod, member, field_url = "Gecko scratch", source, gecko_url
        else:
            require(not reads, "no annotation for "+k)
            member = f"{owner} + 0x{actual-base:X}"
        indexing = INDEX.get(owner, "fixed")
        if k.startswith("aBattingOrderAndPosition_"):
            indexing = "base + 4 + side × 80 + batting row × 8 (Away base)" if k == TABLE else "Home base + 4 + batting row × 8"
        if k in ("aAwayTeam_Score", "aHomeTeam_Score"):
            indexing = "total or byInning[i] at +2 × (i+1)"
        if k == "aTeamIsCPU":
            indexing = "base + team number (0 or 1)"
            checks.append('_Static_assert(sizeof(g_GameLogic.teamIsCPU) == 2, "team flags");')
        if k == "aCPULevel":
            indexing = "base + side × 4 (away 0, home 1)"
            checks.append('_Static_assert(sizeof(g_GameLogic.AIDifficulty0Special3Weak) == 8, "difficulty levels");')
        if not reads and typ != "calculated alias":
            indexing = "unused identifier"
        output.append(dict(key=k, status=typ, module=mod, declared=f"0x{addr:08X}", first=f"0x{actual:08X}",
                           width=access, member=member, byte=offset, indexing=indexing,
                           producer=code or ("native" if reads or typ == "calculated alias" else "unused"), notes=NOTES.get(k,""),
                           methods=", ".join(sorted({fn for _,fn,_,_ in reads})),
                           sites=" ".join(f"{e}:{n}" for _,_,e,n in reads),
                           rio=CORE+BASE+f".h#L{decl}", definition=field_url,
                           symbol=DECOMP+sympath+f"#L{symline}", gecko=gecko_url))
    for expression, stride in (("g_Fielders[0]",616),("g_Runners[0]",340),("g_Controls[0]",16),
                               ("BatterStats_P1_P2[0][0]",38),("PitcherStats_P1_P2[0][0]",30),
                               ("inMemRoster[0][0]",160),("g_GameLogic.battingOrderAndPositionMapping[0]",80),
                               ("g_GameLogic.battingOrderAndPositionMapping[0][0]",8)):
        checks.append(f'_Static_assert(sizeof({expression}) == {stride}, "{expression} stride");')
    for owner, member, offset in (("g_GameLogic","battingOrderAndPositionMapping",60),
                                  ("g_Ball","StaticRandomInt1",0x1B4C),
                                  ("g_Ball","StaticRandomInt2",0x1B50),
                                  ("g_Ball","totalFramesAtPlay",0x1B64)):
        checks.append(f'_Static_assert(__builtin_offsetof(__typeof__({owner}), {member}) == {offset}, "{member}");')
    subprocess.run([clang, "-target","powerpc-unknown-eabi","-nostdinc","-std=gnu11","-Wno-everything",
                    "-fsyntax-only","-I"+str(ROOT/"tools"),"-I"+str(game/"include"),
                    "-I"+str(game/"libs/Dolphin/include"),"-x","c","-"], input="\n".join(checks),text=True,check=True)
    dest.mkdir(parents=True,exist_ok=True)
    store(dest/"reads.csv",rows)
    store(dest/"fields.csv",output)
    stat = dict(direct=sum(s[5]=="direct" for s in sites), wrapped=sum(s[5]=="TrackerAdr" for s in sites),
                sites=len(sites),fields=sum(x["status"]=="read" for x in output),
                declarations=len(output),assertions=len(checks)-1)
    for m in ("game.rel","main.dol","Gecko scratch"):
        stat[m] = sum(x["status"]=="read" and x["module"]==m for x in output)
    (dest/"counts.json").write_text(json.dumps(stat,indent=2)+"\n")
    print(json.dumps(stat))
    return output, rows, stat


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("rio",type=Path)
    p.add_argument("game",type=Path)
    p.add_argument("gecko",type=Path)
    p.add_argument("--out",type=Path,default=ROOT/"docs")
    p.add_argument("--clang",default="clang")
    a=p.parse_args()
    audit(a.rio/"Source/Core/Core",a.game,a.gecko,a.out,a.clang)
