"""Build a reproducible practice kit from an explicit file list."""
import argparse
import hashlib
from pathlib import Path
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = "569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87"
QUALIFIED = "c4b2a4eafd2afb0d4f55391dd0d22159d9fab825"
FILES = (
    "START HERE.md", "Run plan.command", "cases.js", "engine.js", "watch.cjs",
    "plans/contact.json", "plans/nine-plays.json", "plans/reordered.json",
    "runner/README.md", "runner/LINUX.md", "runner/PEERS.md", "runner/NETPLAY.md",
    "runner/netplay-preflight.cjs", "runner/netplay-pad.cjs",
    "runner/check-contact.cjs", "runner/contact-baseline.json", "runner/contact-inputs.json",
    "runner/contact.cjs", "runner/dsu.cjs", "runner/linux.cjs", "runner/locale.cjs",
    "runner/live-evidence.cjs", "runner/measure.cjs", "runner/peer-hud.cjs", "runner/peers.cjs", "runner/plan.cjs",
    "runner/play.cjs", "runner/repeat.cjs", "runner/sequence.cjs", "runner/streak.cjs",
)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def beta_files():
    files = {}
    for name in FILES:
        if name.startswith("runner/netplay-") or name == "runner/NETPLAY.md":
            continue
        if name.endswith(".md"):
            files[name] = (ROOT / name).read_bytes().replace(b"\r\n", b"\n")
        else:
            files[name] = subprocess.check_output(["git", "show", f"{QUALIFIED}:suite/{name}"], cwd=ROOT)
    files["runner/setup.cjs"] = (ROOT / "runner/setup.cjs").read_bytes().replace(b"\r\n", b"\n")
    return files


def build(setup, output, *, beta=False):
    if beta:
        files = beta_files()
    else:
        current = FILES + ("plans/experimental-homer.json", "runner/check-homer.cjs")
        files = {name: (ROOT / name).read_bytes() for name in current}
        data = setup.read_bytes().replace(b"\r\n", b"\n")
        if sha(data) != FIXTURE:
            raise ValueError("Wrong practice setup")
        files["runner/practice.txt"] = data
    files["SHA256SUMS"] = "".join(f"{sha(data)}  {name}\n" for name, data in sorted(files.items())).encode()
    with zipfile.ZipFile(output, "x") as archive:
        for name, data in sorted(files.items()):
            item = zipfile.ZipInfo("Rio-practice/" + name)
            item.create_system = 3
            item.external_attr = (0o100755 if name.endswith(".command") else 0o100644) << 16
            archive.writestr(item, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    with zipfile.ZipFile(output) as archive:
        if archive.testzip() or len(files) != len(archive.namelist()):
            raise ValueError("Archive integrity check failed")
    print(sha(output.read_bytes()), output.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--beta", action="store_true", help="Use the qualified offline runner and generate the setup locally on first use.")
    options.add_argument("--setup", type=Path, default=ROOT / "runner/practice.txt")
    args = parser.parse_args()
    build(args.setup, args.output, beta=args.beta)
