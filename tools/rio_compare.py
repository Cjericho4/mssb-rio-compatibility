"""Compile pinned Rio field tracking and typed reads against an in-memory fixture."""
from pathlib import Path
import re
import subprocess
import tempfile
from sources import verify

ROOT = Path(__file__).resolve().parents[1]


def run_fixture(rio, gecko, samples, contact=None):
    verify(rio=rio, gecko=gecko)
    core = rio / "Source/Core/Core"
    h = (core/"MSB_StatTracker.h").read_text()
    adm = (core/"TrackerAdr.h").read_text()
    cfg = (gecko/"Gecko Codes/Rio Built-in/Store Random Batting Ints.c").read_text()
    labels = re.search(r"static const std::map<u8, std::string> cPosition = \{.*?\};",h,re.S)[0]
    fields = h[h.index("    struct FielderInfo{"):h.index("    std::array<FielderTracker,")]
    names = ("cRosterSize","cNumOfPositions","aBattingOrderAndPosition_Away","cRoster_Offset",
             "cBattingOrderAndPosition_Offset","aAB_ContactRandInt1","aAB_ContactRandInt2","aAB_ContactRandInt3")
    declarations = [re.search(r"^static const \w+ "+name+r"\s*=[^;]+;",h,re.M)[0] for name in names]
    assignments = re.findall(r"^\s*BattingRandomInt[123] = .*?;",cfg,re.M)
    rng = re.findall(r"^\s*TrackerAdr<u16> rng[123] .*?;",h,re.M)
    if len(assignments)!=3 or len(rng)!=3:
        raise ValueError("changed contact code")
    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)
        (d/"tracker.inc").write_text(adm[adm.index("template <typename T>"):])
        (d/"fielding.inc").write_text("\n".join(declarations+[labels,fields]))
        (d/"gecko.inc").write_text("\n".join(assignments))
        (d/"rng.inc").write_text("\n".join(rng))
        exe = d/"fielding"
        subprocess.run(["c++","-std=c++17","-I"+tmp,ROOT/"tests/rio_fixture.cpp","-o",exe],check=True)
        if any(len(sample)!=41 or sample[0] not in (0,1) for sample in samples):
            raise ValueError("expected side and 40 map words")
        values = [len(samples)//3 if contact is not None else 0]
        values.extend(n for sample in samples for n in sample)
        if contact is not None:
            values.extend(contact)
        out = subprocess.run([exe],text=True,input=" ".join(map(str,values)),check=True,capture_output=True)
    return out.stdout.splitlines()


def field_maps(rio, gecko, samples):
    lines = run_fixture(rio, gecko, samples)
    maps = [list(map(int,line.split()[1:])) for line in lines if line.startswith("positions ")]
    if len(maps) != len(samples):
        raise ValueError("incomplete field map replay")
    return maps


def compare(rio, gecko, samples, contact, contact_event, pitches):
    lines = run_fixture(rio, gecko, samples, contact)
    positions = [list(map(int,l.split()[1:])) for l in lines if l.startswith("positions ")]
    result = list(map(int,next(l for l in lines if l.startswith("contact ")).split()[1:]))
    if len(positions)!=len(samples) or result!=[contact_event[key] for key in ("rng1","rng2","frames")]:
        raise ValueError("unexpected Rio comparison")
    totals = [list(map(int,l.split()[1:])) for l in lines if l.startswith("totals ")]
    outs = [list(map(int,l.split()[1:])) for l in lines if l.startswith("outs ")]
    if outs != [[1,0],[0,1]]*4:
        raise ValueError("unexpected hypothetical batter out")
    if totals != [[2,1],[1,2]]*4:
        raise ValueError("unexpected pitch totals")
    cases = []
    for n, (rio_pos,e) in enumerate(zip(positions,pitches,strict=True)):
        expected = [e["positions"][k] for k in range(9)]
        mismatch = [i for i in range(9) if rio_pos[i]!=expected[i]]
        side,*words = samples[n]
        start = 20*side
        roster = words[start+2:start+20:2]
        field = words[start+3:start+20:2]
        if side != e["side"] or sorted(roster)!=list(range(9)) or sorted(field)!=list(range(9)):
            raise ValueError("invalid mapping")
        by_slot = dict(zip(roster,field))
        if by_slot!=e["positions"] or by_slot[words[start]]!=0:
            raise ValueError("paired row comparison failed")
        permuted = bool((n//3)%2)
        if mismatch != ([0,2] if permuted else []):
            raise ValueError("unexpected row mapping")
        cases.append(dict(mapping="permuted" if permuted else "identity", side=side, pitch=e["pitch"],
                          team0_home=(n//6)%2, paired_pitcher=roster[field.index(0)],
                          reported_pitcher=rio_pos.index(0), actual_pitcher=e["pitcher"], differing_rows=mismatch))
    counts = []
    for i, total in enumerate(totals):
        group = cases[i*3:i*3+3]
        paired = [sum(c["paired_pitcher"]==slot for c in group) for slot in (0,2)]
        if paired != [2,1]:
            raise ValueError("unexpected paired total")
        counts.append(dict(side=group[0]["side"],team0_home=group[0]["team0_home"],
                           mapping=group[0]["mapping"],native=[2,1],rio_position=total,paired=paired,synthetic_out_at_pitcher=outs[i]))
    return dict(contact=result,positions=cases,slot_0_and_2_totals=counts,paired_matches=len(cases),
                rio_matches=sum(not c["differing_rows"] for c in cases))
