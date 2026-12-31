# Repeat the fielding swap on official Rio 2.3.2

Run the original-game control for series B. Compare your computer with the recorded Mac run. The study used five DKs, three innings and a pause-menu swap after pitch 2. This control uses official Rio with its usual contact code and the Quick Match test lineup. It does not load the experimental REL, change the disc or test NetPlay. The private reader experiments require a separate build.

## Before you start

1. Use [official Project Rio 2.3.2](https://github.com/ProjectRio/client/releases/tag/2.3.2), Python 3.12 or newer and your own US GYQE01 ISO. Use an unpacked application. Do not pass an installer, an RVZ or a ZIP.
2. Extract the kit. Open a terminal in the folder containing both `replay` and `results`. No extra Python packages are required.
3. Close other Rio windows. Disconnect from the network before the game. The runner uses local files only. It does not enforce network isolation on the emulator.
4. Check the files with `python3 replay/study.py --self-test` or `py -3 replay\study.py --self-test` on Windows. This does not start a game.
5. Replace the example paths below with your local paths. Use a new output filename for each run. The runner refuses to overwrite a file.

### Windows PowerShell or Command Prompt

```powershell
py -3 replay\study.py --rio "C:\Rio\ProjectRio.exe" --disc "D:\Games\Baseball.iso" --output result-windows.json
```

### Linux

```sh
python3 replay/study.py --rio "/path/to/ProjectRio" --disc "/path/to/Baseball.iso" --output result-linux.json
```

### macOS

```sh
python3 replay/study.py --rio "/Applications/ProjectRio.app/Contents/MacOS/ProjectRio" --disc "/path/to/Baseball.iso" --output result-mac.json
```

Leave the controls alone. Allow up to eight minutes. Rio must be able to start its normal desktop application. The Null renderer suppresses gameplay video. The runner creates a temporary profile with one controller, single-core emulation, silent audio and 5× requested speed. It starts only its own Rio process and closes it after the final report. It removes the temporary profile on normal completion or a handled error. A power loss or forced process stop can leave a temporary directory.

## Read the result

| Status | Meaning | Next step |
| --- | --- | --- |
| MATCH (0) | All measured values matched the reference, including one stale defensive update. | Record the platform and result. |
| DIFFERENT (1) | The run completed. At least one measured value changed. | Check the first difference. Repeat with identical settings before attributing the difference to the operating system. |
| INCOMPLETE (2) | The game, configuration or capture could not be verified. | Check the game version, menu timing and output path. A missed update makes the capture unusable. |

Compare the result JSON files locally. The summary contains OS, processor architecture, Python and Rio versions, measurement counts and differences. It omits file paths, names, IDs, reports and game files. Nothing is sent. Share only a reviewed summary if you decide to share.

## What counts as a match

The [reference](baseline.json) came from a fresh official 2.3.2 run on an Apple silicon Mac. Fresh offline games matched it on macOS arm64 and Linux x86-64 with the `series-b-stock-2` runner. The Linux test used the official AppImage files in a Debian 13 container on a Rocky Linux host. A Windows game remains open. The visitors won 2–0. The home starter threw two pitches. The reliever threw 25. The visitor threw 30. The first contact on pitch 2 yielded 13988, 11929 and 132.

- Compare all 57 ordered pitch events, 12 contact triples with pitch numbers, 18 final player rows and all 18 pitching totals.
- Compare 114 ordered live updates. Check the event number, inning, half, score, pitcher and batter slots and the character, slot and position for both teams. At the start of pitch 3, the pitcher is slot 2 but the fielding list still puts slot 0 on the mound. It updates by pitch end.
- Compare stadium, scheduled and played innings, CPU levels, final score, rosters and captains. Check for a completed offline game. Use the game ID only to reject updates from another run.
- Use SHA-256 over sorted, compact JSON for the pitch events, selected live fields and final player rows. See `project` in [study.py](study.py) for the exact fields. The comparison excludes the rest of the report. A match does not prove that every field is correct.

## Why the comparison changed

The first runner reported a difference at pitch 2 in two Linux runs. The Mac wrote `"13,988"` for the first contact value. Linux wrote `"13988"`. The original event hashes compared these strings directly. The 12 contact events contained 28 formatting differences. All numeric values agreed.

Use the same runner version on both machines. Version `series-b-stock-2` compares four unsigned 16-bit contact fields as integers before it hashes the pitch. These fields are `Horiz Angle`, `RNG1`, `RNG2` and `RNG3`. It accepts an integer or a decimal string with optional comma grouping. It rejects invalid grouping and values outside 0 through 65535. Every other pitch field keeps its original type and value. The controller recording and the game settings did not change.

## Reproduce the inputs

The original experiment used a Quick Match setup from [the earlier Rio builder](https://github.com/Cjericho4/ProjectRio/blob/201a999bd8bb9d6c98504c009668b78a6839331a/Source/Core/Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp). The builder and the 2.3.2 runtime have different roles. The pinned builder plus [lineup.cpp](lineup.cpp) generated [quick-match.txt](quick-match.txt). It contains only the practice setup. The kit needs no compiler. The runner generates a 150,000-poll movie from [the input sequence](../results/rio-2.3.2-inputs.json).

To audit the setup, compile the builder at that revision with the lineup program and its public headers. The isolated build omitted the logging, GeckoCodeConfig and MSB_StatTracker includes and disabled logging macros. Compare its output with quick-match.txt using LF line endings. The runner checks the fixture and movie before launch.

The automated operating system checks run the input and comparison tests with synthetic reports. They do not launch Rio or use a game disc.
