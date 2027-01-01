"""Build a US MSSB feature as a guarded Gecko code or an offline game.rel change."""

import argparse
import hashlib
import json
import struct
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

import game_rel as rel
from game_rel import check
from sources import verify

ROOT = Path(__file__).resolve().parents[1]
SDK = ROOT / "mods"
HOOKS = {
    "mssb_lineup": (
        "newPitch",
        0x8069E48C,
        "35e2b012d50752964619329901094e51f51bc95c23d3db3a616a9e5a477fc2ba",
    ),
    "mssb_defense": (
        "pauseMenu_resumeAfterLineupChange",
        0x806ECF6C,
        "ba3f1064134ff990261ba63500d934a2f34564ff0f485e39da57e4c9d377d45f",
    ),
    "mssb_pitch": (
        "incrementPitchCount",
        0x806B9C08,
        "41f6e36b1eeaaef0995f3fee958ce1ebe441837393bf897d353f6e72a805b4b2",
    ),
    "mssb_contact": (
        "calculateIfHitBall",
        0x80651E6C,
        "86f5d88754c7c16aaae7dc73afded1266b0a9b16ac4e2d0f566f59bd5e226664",
    ),
}
ROSTER = ("bss", 0x80353BE0, 0xB40)
IMPORTS = {"pauseControl", "g_GameLogic", "g_Stats", "g_Ball", "g_Batter"}
STUB = struct.Struct(">6I")


@dataclass(frozen=True)
class Feature:
    code: bytes
    state_bytes: int
    entries: dict
    references: tuple

    def targets(self):
        return ["rel"] if len(self.entries) > 1 else ["gecko", "rel"]

    def relocate(self, bss):
        code = bytearray(self.code)
        for at, kind, offset in self.references:
            rel.write_relocation(code, at, kind, bss + offset, 0)
        return bytes(code)


def entry_stub(at, function, state):
    # Save LR, obtain the current PC with bl, restore LR and tail-call C with state in r3.
    displacement = state - (at + 8)
    check(0 < displacement < 32768, "feature exceeds the state addressing range")
    branch = function - (at + 20)
    check(0 < branch < 1 << 25 and not branch % 4, "invalid callback offset")
    return STUB.pack(
        0x7C0802A6, 0x48000005, 0x7C6802A6, 0x7C0803A6, 0x38630000 | displacement, 0x48000000 | branch
    )


def read_object(stream, symbols):
    from elftools.elf.elffile import ELFFile

    elf = ELFFile(stream)
    check(
        elf.header.e_machine == "EM_PPC"
        and not elf.little_endian
        and elf.elfclass == 32
        and elf.header.e_type == "ET_REL",
        "expected a 32-bit big-endian PowerPC object",
    )
    text = elf.get_section_by_name(".text")
    tab = elf.get_section_by_name(".symtab")
    index = elf.get_section_index(".text")
    handlers = {
        s.name: s["st_value"]
        for s in tab.iter_symbols()
        if s["st_shndx"] == index and s.name in HOOKS and s["st_info"]["type"] == "STT_FUNC"
    }
    check(handlers, "no event registered. See the event macros in mods/include")
    check(
        {s.name for s in elf.iter_sections() if s["sh_flags"] & 2 and s.data_size} == {".text", ".bss"},
        "use only code and ModState. Static data and constant pools are unsupported",
    )
    (state,) = tab.get_symbol_by_name("mssb_state_size")
    n = state["st_size"]
    check(
        n == elf.get_section_by_name(".bss").data_size and state["st_value"] == 0,
        "place all persistent data in ModState",
    )
    check(
        0 < n < 0x01800000 and n % 4 == 0,
        "ModState must fit in game memory and contain whole 32-bit words",
    )
    prefix = STUB.size * len(handlers)
    state_at = prefix + text.data_size
    entries = {}
    code = bytearray()
    for name, offset in handlers.items():
        check(offset < text.data_size, "callback outside code section")
        entries[name] = len(code)
        code.extend(entry_stub(len(code), prefix + offset, state_at))
    code.extend(text.data())
    refs = []
    for section in elf.iter_sections():
        if section["sh_type"] not in ("SHT_REL", "SHT_RELA"):
            continue
        check(
            section["sh_type"] == "SHT_RELA" and section["sh_info"] == index,
            "unexpected relocation section",
        )
        for ref in section.iter_relocations():
            sym = tab.get_symbol(ref["r_info_sym"])
            name = sym.name
            kind = ref["r_info_type"]
            pos = ref["r_offset"]
            check(
                (name in IMPORTS or name == "inMemRoster")
                and sym["st_shndx"] == "SHN_UNDEF"
                and kind in (4, 6),
                f"unsupported reference {name!r} (relocation {kind}). Use inline code and SDK events",
            )
            if name == "inMemRoster":
                check(symbols.get(name) == ROSTER, "unexpected roster layout")
            group, base, size = symbols[name]
            check(
                group == "bss"
                and 0 <= ref["r_addend"] < size
                and pos % 4 == 2
                and pos + 2 <= text.data_size,
                f"invalid game data reference {name}",
            )
            value = base + ref["r_addend"]
            if name == "inMemRoster":
                # The roster lives in the main program, outside the relocated module.
                rel.write_relocation(code, prefix + pos, kind, value, 0)
            else:
                refs.append((prefix + pos, kind, value))
    return Feature(bytes(code), n, entries, tuple(refs))


def compile_feature(source, game, work, symbols):
    check(source.is_file() and source.suffix == ".c", "select one C feature file")
    zig = [sys.executable, "-m", "ziglang"]
    version = subprocess.check_output([*zig, "version"], text=True).strip()
    check(version == "0.14.1", "install the pinned Zig compiler from requirements.txt")
    obj = work / "feature.o"
    subprocess.run(
        [
            *zig,
            "cc",
            "-target",
            "powerpc-freestanding-eabihf",
            "-mcpu=750",
            "-O2",
            "-fno-unroll-loops",
            "-g0",
            "-ffreestanding",
            "-fno-stack-protector",
            "-fno-pic",
            "-fno-function-sections",
            "-fno-data-sections",
            "-fno-unwind-tables",
            "-fno-asynchronous-unwind-tables",
            "-nostdinc",
            "-std=c11",
            "-Wno-unknown-pragmas",
            "-Wno-ignored-attributes",
            "-Wno-pragma-pack",
            "-I",
            SDK / "include",
            "-I",
            game / "include",
            "-I",
            game / "libs/Dolphin/include",
            "-include",
            source,
            "-c",
            SDK / "adapter.c",
            "-o",
            obj,
        ],
        check=True,
    )
    with obj.open("rb") as stream:
        return read_object(stream, symbols)


def validate_sites(stock, symbols, feature):
    sections = rel.sections(stock)
    data = rel.linked(stock, rel.MOD, rel.BSS)
    check(all(0 <= off < sections[6][1] for _, _, off in feature.references), "BSS target out of range")
    sites = {}
    for event in feature.entries:
        name, address, digest = HOOKS[event]
        section, off, size = symbols[name]
        start = sections[1][0] + off
        at = start + size - 4
        check(
            section == "text"
            and rel.MOD + at == address
            and hashlib.sha256(data[start : start + size]).hexdigest() == digest
            and stock[at : at + 4] == bytes.fromhex("4e800020"),
            f"unexpected return site for {name}",
        )
        sites[event] = off + size - 4
    return sites


def gecko(feature):
    check(len(feature.entries) == 1, "multiple events share state. Select --target rel")
    (event,) = feature.entries
    address = HOOKS[event][1]
    body = feature.relocate(rel.BSS) + bytes(feature.state_bytes)
    # C2 owns the last word. Never use it for feature state.
    body += bytes(8 - len(body) % 8)
    pairs = [
        (0x200030C8, rel.MOD),
        (0x20000000 | (rel.MOD & 0x1FFFFFF), 3),
        (0x20000000 | (address & 0x1FFFFFF), 0x4E800020),
        (0xC2000000 | (address & 0x1FFFFFF), len(body) // 8),
        *struct.iter_unpack(">II", body),
        (0xE0000000, 0x80008000),
    ]
    return "".join(f"{a:08X} {b:08X}\n" for a, b in pairs)


def attach_feature(stock, feature, sites):
    result, start, records, fixed = rel.reserve_module(stock)
    state = start + len(feature.code)
    end = state + feature.state_bytes
    imp = (end + 31) & ~31
    check(imp + 16 <= len(stock), "feature exceeds game.rel capacity")
    result[start:state] = feature.code
    rel.PAIR.pack_into(result, 0x4C + 8 * 7, start | 1, len(feature.code))
    rel.PAIR.pack_into(result, 0x4C + 8 * 8, state, feature.state_bytes)
    records[3].extend((7, at, kind, 6, off) for at, kind, off in feature.references)
    hooks = {key: (sites[key], entry) for key, entry in feature.entries.items()}
    _, free = rel.finish_module(stock, result, start, records, imp, hooks)
    for delta in (0, 0x2000):
        linked = rel.linked(result, rel.MOD + delta, rel.BSS + delta)
        check(linked[start:state] == feature.relocate(rel.BSS + delta), "incorrect relocated code")
        check(not any(linked[state:end]), "initial state must be zero")
    return result, {
        "code": rel.MOD + start,
        "state": rel.MOD + state,
        "remaining": free,
        "prelinked_halfwords": fixed,
    }


def build(source, game, target, disc, output):
    verify(game=game)
    symbols = rel.symbols(game / "config/GYQE01/game/symbols.txt")
    symbols["inMemRoster"] = rel.symbols(game / "config/GYQE01/symbols.txt").get("inMemRoster")
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        feature = compile_feature(source, game, work, symbols)
        report = {
            "format": 1,
            "revision": "GYQE01-0",
            "feature": source.stem,
            "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            "targets": feature.targets(),
            "state_bytes": feature.state_bytes,
            "code_bytes": len(feature.code),
            "code_sha256": hashlib.sha256(feature.relocate(rel.BSS)).hexdigest(),
            "hooks": {
                k: {"function": HOOKS[k][0], "site": HOOKS[k][1], "entry_offset": v}
                for k, v in feature.entries.items()
            },
        }
        if "gecko" not in feature.targets():
            report["gecko_unavailable"] = "Multiple events need shared state. Use the REL target."
        if target == "inspect":
            return report
        targets = ["gecko", "rel"] if target == "both" else [target]
        check(set(targets) <= set(feature.targets()), "multiple events share state. Select --target rel")
        check(disc and output, "builds require --disc and --out")
        check(not output.exists() and not output.is_symlink(), "choose a new output directory")
        with disc.open("rb") as src:
            check(src.read(8) == b"GYQE01\x00\x00", "expected US GYQE01 disc 0 revision 0")
        check(output.parent.is_dir(), "output parent directory does not exist")
        pack = work / ("encode.exe" if sys.platform == "win32" else "encode")
        if "rel" in targets:
            subprocess.run(
                ["clang++", "-std=c++17", "-O2", ROOT / "tools/pack_rel.cpp", "-o", pack], check=True
            )
        with tempfile.TemporaryDirectory(dir=output.parent) as temp:
            stage = Path(temp) / "build"
            stage.mkdir()

            def transform(stock):
                sites = validate_sites(stock, symbols, feature)
                if "gecko" in targets:
                    code = gecko(feature)
                    (stage / "gecko.txt").write_text(code, encoding="ascii")
                    raw = bytes.fromhex(code)
                    report["gecko"] = {
                        "bytes": len(raw),
                        "state_offset": len(feature.code),
                        "sha256": hashlib.sha256(raw).hexdigest(),
                    }
                if "rel" in targets:
                    module, report["rel"] = attach_feature(stock, feature, sites)
                    return module, report
                return None, report

            dest = stage / "offline.iso" if "rel" in targets else None
            manifest = rel.transform_image(game, disc, transform, pack, dest)
            (stage / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
            stage.rename(output)
            return manifest


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path)
    cli.add_argument("--game", required=True, type=Path, help="pinned US decomp source tree")
    cli.add_argument("--target", required=True, choices=("inspect", "gecko", "rel", "both"))
    cli.add_argument("--disc", type=Path, help="original US ISO, read only")
    cli.add_argument("--out", type=Path, help="new private directory")
    args = cli.parse_args()
    try:
        report = build(args.source.resolve(), args.game.resolve(), args.target, args.disc, args.out)
    except (OSError, ValueError, ImportError, struct.error, subprocess.CalledProcessError) as exc:
        cli.error(str(exc))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
