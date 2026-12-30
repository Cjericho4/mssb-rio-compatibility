"""Load only the isolated fixture REL into an in-memory big-endian PowerPC test CPU."""
import argparse
from rio_compare import compare
import json
from pathlib import Path
import struct
import subprocess
import sys

from elftools.elf.elffile import ELFFile

if sys.platform == "darwin":
    size = subprocess.run(["/usr/sbin/sysctl","-n","hw.cachelinesize"], capture_output=True, text=True)
    if size.returncode or not size.stdout.strip().isdigit() or int(size.stdout) <= 0:
        raise SystemExit("PowerPC test requires access to the Mac CPU cache line size. Emulator not started.")

from unicorn import Uc, UC_ARCH_PPC, UC_MODE_PPC32, UC_MODE_BIG_ENDIAN
from unicorn.ppc_const import UC_PPC_REG_1, UC_PPC_REG_3, UC_PPC_REG_LR, UC_PPC_REG_MSR, UC_PPC_REG_PC

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe.reader import read, SIZE

BASE = 0x80000000
STOP = BASE+0x200
STACK = BASE+0x70000


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


class Module:
    def __init__(self, path, load):
        self.uc = Uc(UC_ARCH_PPC, UC_MODE_PPC32 | UC_MODE_BIG_ENDIAN)
        self.uc.mem_map(BASE,0x200000)
        self.uc.reg_write(UC_PPC_REG_MSR,0x2000)
        self.load = load
        with (path/"resident.elf").open("rb") as f:
            e = ELFFile(f)
            t = e.get_section_by_name(".symtab").get_symbol_by_name("mssbTrace")[0]
            self.trace = t["st_value"]
            check(t["st_size"] == SIZE, "ABI size")
        self.path = path
        self.link()

    def link(self):
        # DTK resolves module-local relative calls. This fixture has only HA/LO data imports.
        raw = (self.path/"trial.rel").read_bytes()
        words = struct.unpack_from(">12I", raw)
        module, n, table, ver, imports, byte_count = (words[i] for i in (0,3,4,7,10,11))
        check(ver == 3 and n < 24 and byte_count in (8,16) and module != 0,"unexpected REL")
        self.sections = {}
        self.extents = {}
        for i in range(n):
            offset, size = struct.unpack_from(">II",raw,table+8*i)
            if not size:
                continue
            offset &= ~3
            addr = self.load+offset if offset else self.load+0x10000
            self.sections[i] = addr
            self.extents[i] = size
            data = raw[offset:offset+size] if offset else bytes(size)
            check(len(data) == size and size <= 0x10000,"bad section")
            self.uc.mem_write(addr,data)
        for j in range(imports,imports+byte_count,8):
            target, stream = struct.unpack_from(">II",raw,j)
            check(target in (0,module),"unknown import")
            section = None
            while True:
                delta, op, idx, add = struct.unpack_from(">HBBI",raw,stream)
                stream += 8
                if op == 203:
                    break
                if op == 202:
                    section, pos = idx, 0
                    continue
                pos += delta
                check(section in self.sections and pos+2 <= self.extents[section],"bad relocation")
                check(op in (4,6),"unsupported relocation")
                if target == 0:
                    check(self.trace <= add < self.trace+SIZE,"unexpected resident reference")
                    addr = add
                else:
                    check(idx in self.sections and add < self.extents[idx],"invalid section reference")
                    addr = self.sections[idx]+add
                half = ((addr+0x8000)>>16 if op==6 else addr) & 65535
                self.uc.mem_write(self.sections[section]+pos,struct.pack(">H",half))
        self.symbols = {}
        with (self.path/"trial.plf").open("rb") as f:
            elf = ELFFile(f)
            for s in elf.get_section_by_name(".symtab").iter_symbols():
                if s.name and s["st_shndx"] in self.sections:
                    self.symbols[s.name]=(self.sections[s["st_shndx"]]+s["st_value"],s["st_size"])
        for i, name in enumerate(["_prolog","_epilog","_unresolved"]):
            check(self.symbols[name][0] == self.sections[raw[48+i]] + struct.unpack_from(">I",raw,52+4*i)[0],name)

    def call(self, name,*args):
        u = self.uc
        u.reg_write(UC_PPC_REG_1,STACK)
        u.reg_write(UC_PPC_REG_LR,STOP)
        for i, val in enumerate(args):
            u.reg_write(UC_PPC_REG_3+i,val & 0xffffffff)
        u.emu_start(self.symbols[name][0],STOP,count=15000)
        check(u.reg_read(UC_PPC_REG_PC)==STOP, "execution budget exceeded")
        return u.reg_read(UC_PPC_REG_3)

    def snapshot(self):
        return bytes(self.uc.mem_read(self.trace,SIZE))

    def state(self):
        names = ("g_Ball","g_GameLogic","g_Batter","g_Pitcher","g_Stats","g_Scores",
                 "inMemRoster","PitcherStats_P1_P2","hittableFrameInd","batContactRange","lineUpInfoStruct","pauseControl")
        return {n: bytes(self.uc.mem_read(*self.symbols[n])) for n in names}

    def unlink(self):
        for i,addr in self.sections.items():
            self.uc.mem_write(addr,bytes(self.extents[i]))


def run(root, rio, gecko):
    baseline = Module(root/"control",BASE+0xA0000)
    obs = Module(root/"observed",BASE+0x100000)
    samples = []
    def snapshot_positions(case):
        state = case.state()["g_GameLogic"]
        samples.append([struct.unpack_from(">I",state,16)[0],*struct.unpack_from(">40I",state,60)])
    checks = 0
    def both(name,*args):
        nonlocal checks
        a = baseline.call(name,*args)
        b = obs.call(name,*args)
        check(a==b or name not in ("count","didHit","character"), "return mismatch")
        check(baseline.state()==obs.state(), "game state diverged at "+name)
        checks += 1
        return b

    both("setup",1,1,2,1)
    both("_prolog")
    both("incrementPitchCount")
    check(both("character")==2,"first DK")
    both("swing",0,33,44,55)
    check(not both("didHit"),"miss expected")
    both("swapPitcher")
    both("incrementPitchCount")
    check(both("count",0,2)==1 and both("count",0,0)==1 and both("count",1,0)==0,"pitch attribution")
    check(both("character")==2,"second DK")
    both("swing",1,0x12345678,0xABCD0123,71)
    check(both("didHit")==1, "contact expected")
    ball = obs.state()["g_Ball"]
    contact = struct.unpack_from(">II",ball,0x1B4C)+(struct.unpack_from(">h",ball,0x1B64)[0],)
    obs.call("obsContact")
    obs.call("setReplay",1)
    obs.call("obsPitch")
    obs.call("obsContact")
    obs.call("setReplay",0)
    both("score",2,5,1)
    both("_epilog")
    check(baseline.snapshot() == bytes(SIZE), "control unexpectedly wrote a trace")
    saved = obs.snapshot()
    events, cursor = read(saved)
    check([e["kind"] for e in events]==[1,2,2,3,4],"event order")
    check([e["pitcher"] for e in events[1:4]]==[2,0,0],"actor sequence")
    check(events[1]["positions"][0]==2 and events[2]["positions"][2]==2,"field swap")
    check(events[1]["positions"][2]==0 and events[2]["positions"][0]==0,"pitch swap")
    check([events[3][k] for k in ("rng1","rng2","frames")]==[0x5678,0x123,71],"contact values")
    check((events[-1]["away"],events[-1]["home"])==(2,5),"score")
    check(read(saved,cursor)[0]==[],"duplicate read")
    obs.unlink()
    check(saved==obs.snapshot(),"resident data after module release")
    obs.load=BASE+0x140000
    obs.link()
    obs.call("setup",0,1,2,0)
    obs.call("_prolog")
    obs.call("incrementPitchCount")
    obs.call("swapPitcher")
    obs.call("incrementPitchCount")
    obs.call("_epilog")
    second, second_cursor=read(obs.snapshot(),cursor)
    check([e["kind"] for e in second]==[1,2,2,5] and second_cursor==(2,4),"new generation or exit")
    check(second[1]["side"]==0 and obs.call("count",1,2)==1,"reversed sides")
    rejected=[]
    def reject(name,sample):
        try:
            read(sample)
        except ValueError:
            rejected.append(name)
        else:
            raise ValueError("accepted "+name)
    reject("truncated",saved[:-4])
    for label,offset,value in (("schema",4,7),("torn sequence",32,0),("ambiguous roster",32+88+52,0xffffffff),
                               ("stale generation",36,10),("stale contact",32+88+40,3)):
        data=bytearray(saved)
        struct.pack_into(">I",data,offset,value)
        reject(label,data)
    obs.call("_prolog")
    for i in range(9):
        obs.call("incrementPitchCount")
    reject("overwritten events",obs.snapshot())
    matrix = []
    pitches = []
    for side in (0,1):
        for p1home in (0,1):
            for order in (0,1):
                case = Module(root/"observed",BASE+0x128000)
                case.call("setup",side,p1home,2,order)
                case.call("_prolog")
                case.call("incrementPitchCount")
                snapshot_positions(case)
                case.call("swapPitcher")
                case.call("incrementPitchCount")
                snapshot_positions(case)
                case.call("incrementPitchCount")
                snapshot_positions(case)
                case.call("swing",1,0x11112222,0x33334444,0xffff)
                case.call("_epilog")
                batch,_ = read(case.snapshot())
                p,c,last = batch[1:4]
                pitches.extend((p,c,last))
                check(last["pitcher"]==0 and last["count"]==2,"third pitch")
                check(case.call("count", side^p1home, 0)==2 and case.call("count", side^p1home, 2)==1,"native totals")
                check(p["pitcher"]==2 and c["pitcher"]==0 and p["side"]==c["side"]==side,"matrix actor")
                check(p["positions"][2]==0 and c["positions"][2]==2,"matrix position")
                check(p["count"]==1 and c["count"]==1 and case.call("count",1-(side^p1home),0)==0,"matrix team")
                check(batch[4]["frames"]==65535 and batch[4]["rng2"]==0x4444,"narrowing")
                matrix.append([side,p1home,order])
    return {"matrix_side_p1home_order": matrix, "scope":"Standalone PowerPC REL fixture. No full game or Rio client.",
            "matched_state_comparisons":checks, "trace_bytes":len(saved),"control_bytes":(root/"control/trial.rel").stat().st_size,"rel_bytes":(root/"observed/trial.rel").stat().st_size,
            "rio_subset":compare(rio,gecko,samples,contact,events[3],pitches),
            "events":events,"after_reload":second,"rejected":rejected}


if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("root",type=Path)
    p.add_argument("rio",type=Path)
    p.add_argument("gecko",type=Path)
    a=p.parse_args()
    print(json.dumps(run(a.root,a.rio,a.gecko),indent=2))
