"""Check the change in tracker reads between the atlas and Rio 2.3.2."""
from collections import Counter
import csv
from hashlib import sha256
from pathlib import Path
import sys

from inventory import scan

DOCS = Path(__file__).resolve().parents[1] / "docs"
HASHES = {
    "MSB_StatTracker.h": "18c3cf88f931a9ae4a064d72882902372c00d3dabbd545893d2dbddb1b39fb9a",
    "MSB_StatTracker.cpp": "4e66dcf4546e8ef2cec335b61a4414f4da461b9063a42b57d22dc4694092d3b5",
}


def rows(name):
    with (DOCS / name).open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream))


def check(core):
    for name, expected in HASHES.items():
        if sha256((core / name).read_bytes()).hexdigest() != expected:
            raise ValueError(f"Expected the unmodified Rio 2.3.2 {name} with LF line endings")
    definitions, sites = scan(core)
    addresses = {f["key"]: int(f["declared"], 16) for f in rows("fields.csv")}
    addresses.update(aTeamIsCPU=0x80892ACA, aCPULevel=0x808929A0)
    if addresses != {name: address for name, (address, _) in definitions.items()}:
        raise ValueError("Unexpected field address or declaration")

    columns = ("file", "method", "width", "kind", "fields", "operand_or_label")
    expected = Counter(tuple(row[c] for c in columns) for row in rows("reads.csv"))
    for width, field, expression in [
        ("U8", "aTeamIsCPU", "aTeamIsCPU + team"),
        ("U32", "aCPULevel", "aCPULevel + (is_away ? 0 : 4)"),
    ]:
        expected["MSB_StatTracker.cpp", "initPlayerInfo", width, "direct", field, expression] += 1
    actual = Counter((f"MSB_StatTracker.{ext}", method, width, kind, " or ".join(keys), expr)
                     for ext, _, _, method, width, kind, keys, expr in sites)
    if actual != expected:
        raise ValueError("Unexpected read expression, method, width or frequency")
    return len(definitions), len(sites), len({site[3] for site in sites})


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python3 tools/check_232.py PATH_TO_RIO")
    print("%d declarations, %d reads, %d functions" % check(Path(sys.argv[1]) / "Source/Core/Core"))
