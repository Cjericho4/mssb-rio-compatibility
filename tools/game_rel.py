"""Link the observer into the pinned US game REL for offline comparison."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import struct
import subprocess
from sources import verify

MOD = 0x8063EFC0
BSS = 0x808610E0
PAIR = struct.Struct(">II")
REC = struct.Struct(">HBBI")
HOOKS = {"newPitch": "obsNewPitch", "incrementPitchCount": "obsPitch",
         "calculateIfHitBall": "obsContact", "endOfGameCheck": "obsCheckEnd", "_epilog": "obsExit"}
SLOTS = {"g_Stats", "g_Batter", "g_GameLogic", "g_Ball", "g_Scores"}
TRACE_BYTES = 736
LINEUP_BYTES = 96


def check(ok, message):
    if not ok:
        raise ValueError(message)


def sections(data):
    n, at = PAIR.unpack_from(data, 12)
    return [(off & ~1, size) for off, size in
            struct.iter_unpack(">II", data[at:at+8*n])]


def imports(data):
    start, size = PAIR.unpack_from(data, 0x28)
    for module, at in struct.iter_unpack(">II", data[start:start+size]):
        source = None
        while True:
            gap, kind, target, value = REC.unpack_from(data, at)
            at += 8
            if kind == 203:
                break
            if kind == 202:
                source, offset = target, 0
                continue
            check(source is not None, "missing relocation section")
            offset += gap
            if kind != 201:
                yield module, source, offset, kind, target, value


def encode(entries):
    body = bytearray()
    last = None
    for section, offset, kind, target, value in sorted(entries):
        if last != section:
            body.extend(REC.pack(0, 202, section, 0))
            last, at = section, 0
        while offset-at > 65535:
            body.extend(REC.pack(65535, 201, 0, 0))
            at += 65535
        body.extend(REC.pack(offset-at, kind, target, value))
        at = offset
    body.extend(REC.pack(0, 203, 0, 0))
    return body


def write_relocation(buf, at, kind, dest, pc):
    if kind in (4, 6):
        value = dest if kind == 4 else (dest + 0x8000) >> 16
        struct.pack_into(">H", buf, at, value & 65535)
    elif kind == 1:
        struct.pack_into(">I", buf, at, dest)
    elif kind == 10:
        dist = dest - pc
        check(-(1 << 25) <= dist < (1 << 25) and not dist % 4, "REL24 out of range")
        old = struct.unpack_from(">I", buf, at)[0]
        check(old >> 26 == 18 and not old & 2, "expected relative branch")
        struct.pack_into(">I", buf, at, old & 0xfc000003 | dist & 0x3fffffc)
    else:
        raise ValueError(f"unsupported relocation {kind}")


def linked(data, base, bss):
    out = bytearray(data)
    table = sections(data)
    for mod, src, offset, kind, target, addend in imports(data):
        start, size = table[src]
        check(start and offset + (2 if kind in (4, 6) else 4) <= size, "bad source")
        dest = addend
        if mod:
            check(mod == 3 and table[target][1], "unexpected import")
            dest += bss if target == 6 else base + table[target][0]
        write_relocation(out, start+offset, kind, dest, base+start+offset)
    return out


def symbols(config):
    pattern = r"^(\w+) = \.(\w+):0x(\w+);.*?size:0x(\w+)"
    return {name: (section, int(off,16), int(size,16))
            for name,section,off,size in re.findall(pattern, config.read_text(), re.M)}


def reserve_module(stock):
    check(hashlib.sha1(stock).hexdigest() == "24a9d049c5620aa1dbc76aad7d3ed89ac06e01ac", "wrong game.rel")
    original = sections(stock)
    check(original[7:9] == [(0,0),(0,0)], "occupied observer sections")
    start = (struct.unpack_from(">I",stock,0x28)[0] + 31) & ~31
    end = max(pos+size for pos,size in original if pos)
    check(end <= start, "observer overlaps game sections")
    result = bytearray(stock[:start] + bytes(len(stock)-start))
    records = {3:[], 0:[]}
    fixed = 0
    # DOL halfwords have absolute targets on this build. They need no load address.
    for module, src, offset, kind, target, value in imports(stock):
        if module == 0 and kind in (4,6):
            write_relocation(result, original[src][0]+offset, kind, value, 0)
            fixed += 1
        else:
            records[module].append((src, offset, kind, target, value))
    return result, start, records, fixed


def finish_module(stock, result, start, records, imp, hooks):
    original = sections(stock)
    check(imp + 16 <= len(stock), "mod exceeds REL capacity")
    calls = {}
    for name, (offset, entry) in hooks.items():
        at = original[1][0] + offset
        check(offset % 4 == 0 and 0 <= offset <= original[1][1]-4 and
              stock[at:at+4] == bytes.fromhex("4e800020"), "expected return for " + name)
        check(not any(s == 1 and offset <= o < offset+4 for group in records.values()
                      for s,o,*_ in group), "return has relocation")
        result[at:at+4] = bytes.fromhex("48000000")
        records[3].append((1,offset,10,7,entry))
        calls[name] = (at,start+entry)
    loc = imp + 16
    struct.pack_into(">II",result,0x24,loc,imp)
    struct.pack_into(">I",result,0x48,loc)
    for i,module in enumerate((3,0)):
        PAIR.pack_into(result,imp+8*i,module,loc)
        data = encode(records[module])
        check(loc+len(data) <= len(stock), "REL would move game BSS")
        result[loc:loc+len(data)] = data
        loc += len(data)
    check(len(result) == len(stock) and sections(result)[:7] == original[:7], "layout drift")
    for delta in (0,0x2000):
        before = linked(stock,MOD+delta,BSS+delta)
        after = linked(result,MOD+delta,BSS+delta)
        for at, dest in calls.values():
            value = struct.unpack_from(">I",after,at)[0]
            check(value == (0x48000000 | (dest-at)), "wrong observer entry")
            after[at:at+4] = before[at:at+4]
        for offset,size in original[1:6]:
            check(after[offset:offset+size] == before[offset:offset+size], "stock content changed")
    return calls, len(result)-loc


def attach(stock, obj, game):
    from elftools.elf.elffile import ELFFile
    verify(game=game)
    result, start, records, fixed = reserve_module(stock)
    original = sections(stock)
    config = game / "config/GYQE01"
    syms = symbols(config / "game/symbols.txt")
    pitcher = symbols(config / "symbols.txt")["PitcherStats_P1_P2"][1]
    roster = symbols(config / "symbols.txt")["inMemRoster"][1]
    check(pitcher == 0x803535c8 and roster == 0x80353be0, "DOL symbol moved")
    with obj.open("rb") as stream:
        elf = ELFFile(stream)
        check(elf.header.e_machine == "EM_PPC" and not elf.little_endian, "expected big-endian PowerPC")
        check([s.name for s in elf.iter_sections() if s["sh_flags"] & 2 and s.data_size] == [".text"],
              "unhandled allocatable section")
        text = elf.get_section_by_name(".text").data()
        trace = (start + len(text) + 31) & ~31
        result[start:start+len(text)] = text
        PAIR.pack_into(result,0x4c+8*7,start|1,len(text))
        PAIR.pack_into(result,0x4c+8*8,trace,TRACE_BYTES+LINEUP_BYTES)
        tab = elf.get_section_by_name(".symtab")
        index = elf.get_section_index(".text")
        table = {s.name: s["st_value"] for s in tab.iter_symbols() if s["st_shndx"] == index}
        rels = elf.get_section_by_name(".rela.text")
        check(rels and rels["sh_info"] == index, "missing observer relocations")
        for r in rels.iter_relocations():
            symbol = tab.get_symbol(r["r_info_sym"]).name
            target = r["r_addend"]
            pos, kind = r["r_offset"], r["r_info_type"]
            if symbol in SLOTS:
                section, off, size = syms[symbol]
                check(section == "bss" and off+size <= original[6][1], "moved game symbol")
                group, target = 6, target + off
            elif symbol == "mssbTrace":
                group = 8
            elif symbol == "mssbLineup":
                group, target = 8, target + TRACE_BYTES
            elif symbol in table:
                group, target = 7, target + table[symbol]
            elif symbol in ("PitcherStats_P1_P2","inMemRoster") and kind in (4,6):
                address = pitcher if symbol == "PitcherStats_P1_P2" else roster
                write_relocation(result,start+pos,kind,address+target,0)
                continue
            else:
                raise ValueError(f"unresolved symbol {symbol}")
            records[3].append((7,pos,kind,group,target))
    hooks = {}
    for name, observer in HOOKS.items():
        section, off, size = syms[name]
        check(section == "text", "unexpected hook section")
        hooks[name] = (off + size - 4, table[observer])
    calls, remaining = finish_module(stock, result, start, records,
                                     trace + TRACE_BYTES + LINEUP_BYTES, hooks)
    return result, {"module":MOD, "bss":BSS, "trace":MOD+trace, "code":MOD+start,
                    "code_bytes":len(text), "trace_bytes":TRACE_BYTES, "lineup_bytes":LINEUP_BYTES, "rel_bytes":len(result),
                    "prelinked_halfwords":fixed, "space_left":remaining,
                    "return_sites":{k:MOD+v[0] for k,v in calls.items()},
                    "destinations":{k:MOD+v[1] for k,v in calls.items()}}

def disc_parts(src):
    check(src.read(6) == b"GYQE01", "expected original US disc")
    src.seek(0x420)
    dol, fst, size = struct.unpack(">III", src.read(12))
    src.seek(dol)
    header = struct.unpack(">54I", src.read(216))
    src.seek(dol)
    main = src.read(max(i+j for i,j in zip(header[:18],header[36:])))
    check(hashlib.sha1(main).hexdigest() == "8a7f951cd701a9db6ed13a0bd59456d7a44b6fbb", "wrong main.dol")
    src.seek(fst)
    files = src.read(size)
    count = struct.unpack_from(">I",files,8)[0]
    check(0 < count*12 < size, "invalid filesystem")
    for i in range(1,count):
        name, at, length = struct.unpack_from(">III",files,i*12)
        if not name >> 24 and files.startswith(b"aaaa.dat\0", count*12+name):
            src.seek(at)
            archive = src.read(length)
            check(hashlib.sha256(archive).hexdigest() ==
                  "bb6d63ca59149df4bbc2ac6d7a5c80318a518e93b246b984bebf4457e93cd009", "wrong archive")
            return main, archive, at
    raise ValueError("missing game archive")


def transform_image(game, disc, transform, pack, dest):
    import importlib.util
    import shutil
    check(hashlib.sha256((game/"decompress.py").read_bytes()).hexdigest() ==
          "86eaaf3d043ad54e48be3352b30ac3451b9e628a5f5e561091ead38c9e98618c", "wrong decomp decoder")
    spec = importlib.util.spec_from_file_location("decompress",game/"decompress.py")
    codec = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(codec)
    with disc.open("rb") as src:
        main, archive, at = disc_parts(src)
        start, capacity, length = codec.find_rels(main, len(archive))[1]

        def unpack(blob):
            return codec.ArchiveDecompressor(blob, 11, 4, length).decompress()[:length]

        stock = unpack(archive[start:start+capacity])
        observed, info = transform(stock)
        if observed is None:
            check(dest is None, "expected a modified module")
            return info
        data = subprocess.run([pack.resolve()],input=observed,stdout=subprocess.PIPE,check=True).stdout
        check(len(data) <= capacity, "archive growth")
        replacement = data.ljust(capacity,b"\0")
        check(unpack(replacement) == observed, "compression mismatch")
        src.seek(0)
        with dest.open("xb") as out:
            shutil.copyfileobj(src, out, 4*1024*1024)
            out.seek(at+start)
            out.write(replacement)
        check(disc.stat().st_size == dest.stat().st_size, "disc size mismatch")
        with dest.open("rb") as out:
            src.seek(0)
            while buf := src.read(4*1024*1024):
                offset = src.tell()-len(buf)
                low = max(0, at+start-offset)
                high = min(len(buf), at+start+capacity-offset)
                if low < high:
                    idx = offset+low-at-start
                    buf = buf[:low]+replacement[idx:idx+high-low]+buf[high:]
                check(buf == out.read(len(buf)), "unexpected output bytes")
    return dict(info, packed_bytes=len(data), capacity=capacity,
                observer_sha256=hashlib.sha256(observed).hexdigest())


def build_image(game, disc, obj, pack, dest):
    return transform_image(game, disc, lambda stock: attach(stock, obj, game), pack, dest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("game","disc","object","encoder","new_image"):
        parser.add_argument(arg,type=Path)
    args = parser.parse_args()
    print(json.dumps(build_image(args.game,args.disc,args.object,args.encoder,args.new_image),indent=2))
