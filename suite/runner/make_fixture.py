"""Build the offline fixture with the Project Rio 2.3.2 new-match code."""
import argparse
import hashlib
from pathlib import Path
import subprocess
import tempfile

REVISION = "d9ef8a4808b529c9a022634f98b6d472c1b6e4d3"
EXPECTED = "569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87"
HERE = Path(__file__).resolve().parent


def build(repo, output):
    def source(name):
        return subprocess.check_output(
            ["git", "show", REVISION + ":" + name], cwd=repo, text=True
        )

    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        (root / "Common/Logging").mkdir(parents=True)
        (root / "Core").mkdir()
        for name in ("Common/CommonTypes.h", "Core/GeckoCode.h", "Core/MSB_Roster.h",
                     "Core/MSB_NewMatch.h", "Core/MSB_NewMatch.cpp",
                     "Core/MSB_GenerateQuickMatchSetupGeckoCode.h",
                     "Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp"):
            (root / name).write_text(source("Source/Core/" + name))
        (root / "picojson.h").write_text(source("Externals/picojson/picojson.h"))
        (root / "Common/Logging/Log.h").write_text("".join(
            f"#define {level}_LOG_FMT(...) ((void)0)\n" for level in ("WARN", "INFO", "ERROR")
        ))
        roster = source("Source/Core/Core/MSB_Roster.cpp")
        stats = source("Source/Core/Core/MSB_StatTracker.h")
        start = stats.index("static const std::set<u8> cCaptainTypeCharIds")
        # Compile the roster checks without loading the emulator's settings or storage.
        (root / "roster.cpp").write_text(
            '#include "Core/MSB_Roster.h"\n#include <algorithm>\n#include <set>\n'
            'namespace MSBRoster {\n'
            + stats[start:stats.index("};", start) + 2] + "\n"
            + roster[roster.index("std::vector<Problem> GetProblems"):roster.index("void SetPosition(")]
            + roster[roster.index("bool CanBeCaptain"):roster.index("// The game's own values: Batting")]
            + "\n}\n"
        )
        subprocess.run(["c++", "-std=c++20", "-I.", HERE / "lineup.cpp", "roster.cpp",
                        "Core/MSB_NewMatch.cpp", "Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp",
                        "-o", "fixture"], cwd=root, check=True)
        data = subprocess.check_output([root / "fixture"])
        if hashlib.sha256(data).hexdigest() != EXPECTED:
            raise ValueError("Unexpected Quick Match fixture")
        with output.open("xb") as stream:
            stream.write(data)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rio_checkout", type=Path)
    parser.add_argument("--out", type=Path, default=HERE / "practice.txt")
    args = parser.parse_args()
    build(args.rio_checkout, args.out)
