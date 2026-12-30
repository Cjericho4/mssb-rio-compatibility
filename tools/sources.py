"""Check only the public source files used for the corresponding test."""
import hashlib
import json
from pathlib import Path

PINS = Path(__file__).with_name("sources.json")


def verify(**roots):
    manifest = json.loads(PINS.read_text())
    for name, root in roots.items():
        for relative, expected in manifest[name].items():
            path = root / relative
            if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
                raise ValueError(f"Source mismatch for {name}/{relative}. Check the pinned revision.")
