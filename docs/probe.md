# Reproduce the REL compatibility probe

[Overview](../README.md) · [Source revisions and dependencies](dependencies.md) · [Machine-readable result](../results/probe.json)

## Scope of this test

This page describes the isolated PowerPC test. See the [in-game comparison](in-game.md) for the later test of a module linked from the original game. The full compiler rebuild remains a separate step.

## What ran

The test ran on ARM64 macOS 27.3.1 with Python 3.12.16 and Apple Clang 21.0.0. The source under test was Rio 2.3.1. The installed Rio app was 2.3.0. This initial fixture ran without a client. See the [separate Mac game tests](mac.md) for official Rio results.

| Check | Result | Limit |
| --- | --- | --- |
| Original US input files | `main.dol`, `game.rel`, `menus.rel` and `debug.rel` matched the [reference hashes](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/config/GYQE01/build.sha1). | This checks the inputs only. |
| Stock rebuild | Stopped at `/bin/sh: build/tools/wibo: Bad CPU type in executable`. | The [pinned launcher](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/configure.py#L180-L185) was x86_64 on this ARM Mac. The compiler did not rebuild the stock outputs. |
| Source hooks | Four unique anchors matched in a temporary source copy. | The copy has no new link configuration. |
| Isolated PowerPC RELs | A control module of 3,748 bytes and an observed module of 5,632 bytes ran. Twelve regions agreed at 16 checkpoints. | This size difference includes the test harness and link layout. Measure the full build separately. |
| Lifecycle | Received start, pitch, pitch, contact, end signal. A synthetic 2–5 score survived release. Reload at another address produced a new generation and an unfinished exit. | Start and exit were test calls. No score came from a played game. |
| Contact | A miss produced no contact. A hit yielded `0x5678`, `0x0123`, `71`. The three producer assignments and Rio typed reads agreed. Duplicate contact and replay calls added no events. | No live code handler or exact sampling time test. |
| Fielding | 8 arrangements × 3 pitches. The paired reader agreed on all 24 full position maps. The Rio subset agreed on 12. | This is a deliberately constructed order, with no live HUD or server result. |
| Rejections | Detected truncated data, wrong schema, torn sequence, invalid roster, stale generation, stale contact and lost records. | The reader requires a snapshot while the emulated CPU is stopped. |

### Exact comparison

The [builder](../tools/build_probe.py) extracts `incrementPitchCount` and `calculateIfHitBall` from the pinned decomp. It extracts the mapping part of `initRosterForMatch` before captain setup and the mapping part of `pauseMenu_applyFieldingPositions` before actor initialization. The [fixture](../tests/fixture.c) supplies synthetic game state and the actor handoff. Both variants use the same inputs. The observed variant also writes to a dedicated symbol outside the unloadable module.

The [test loader](../tools/ppc_test.py) maps only these generated REL v3 fixtures into a private big-endian PowerPC CPU. DTK resolves internal branches. The loader handles the two data fixups used by the fixtures. It checks entry points and resident references. It clears the fixture sections on unload. It does not implement the full console linker.

The [Rio comparison](../tools/rio_compare.py) compiles Rio's `FielderTracker` and `TrackerAdr` code with a [test MMU](../tests/rio_fixture.cpp). It feeds the same 40 game words to Rio and the paired reader. It also evaluates the three contact assignments from the matching public producer against synthetic input. It does not execute the embedded Gecko instruction stream.

The [character enum](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/include/mssbTypes.h#L35) assigns ID 2 to DK. [Position 0](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/include/mssbTypes.h#L421) is pitcher.

The primary control trial gives each pitcher one pitch. This can hide attribution errors in the totals. The separate matrix adds a third pitch. It varies fielding side, whether team 0 is home, and batting order. It holds native IDs, initial field positions and the swap constant. Slot 2 starts at pitcher. Slot 0 starts at position 2. After one pitch, the two swap. Slot 0 pitches twice.

| Read after the swap | Rows equal slots | Rows 0 and 2 reversed |
| --- | --- | --- |
| Game pitcher slots for the three pitches | 2 → 0 → 0 | 2 → 0 → 0 |
| Rio field map pitcher slots | 2 → 0 → 0 | 0 → 2 → 2 |
| Paired reader pitcher slots | 2 → 0 → 0 | 2 → 0 → 0 |
| Game `pitchesThrown` for slots 0 and 2 | 2, 1 | 2, 1 |
| Rio `pitch_count_by_position[0]` for slots 0 and 2 | 2, 1 | 1, 2 |
| Rio `batter_outs_by_position[0]` for one simulated out after pitch 3 | 1, 0 | 0, 1 |

The final row calls the Rio counter directly with one hypothetical out. No ball was fielded. Position 0 is pitcher. The internal pitch counter and the JSON pitching total are different quantities. The test never serialized a report. See [the data paths](dependencies.md#identity-through-swaps-and-trades).

## Rebuild without game files

The original run used 2.3.1. These commands now check 2.3.2. Use clean source trees at the [listed revisions](dependencies.md#scope). Set `RIO`, `GAME` and `GECKO` to the roots of the client, mssb-dtk and Gecko trees. Use absolute paths. Run the commands at the root of this project. Use Clang with the PowerPC target, a host C++17 compiler and Python 3.12. The reader and saved-result tests need only Python.

```sh
python3 -B -m unittest discover -s tests -v
python3 -B tools/inventory.py "$RIO" "$GAME" "$GECKO"
python3 -B tools/explorer.py
```

The check compares 42 public source inputs with [the file hashes](../tools/sources.json). Review changes to lines, structures and aliases before updating the pins. The scanner checks every expected read form in this revision. It is a source audit for this version. Do a new review if Rio adds a macro, a helper or a different access path.

Use a temporary tool directory. The following commands require network access only for public tool packages. Use the decomp's [tool downloader](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/tools/download_tool.py) for DTK and binutils. Keep the project directory and game checkout separate.

```sh
set -eu
T="$(mktemp -d)"
export ZIG_GLOBAL_CACHE_DIR="$T/zig-global" ZIG_LOCAL_CACHE_DIR="$T/zig-local"
python3 -m venv "$T/venv"
P="$T/venv/bin/python"
"$P" -m pip install -r requirements.txt
ZIG="$("$P" -c 'import pathlib, ziglang; print(pathlib.Path(ziglang.__file__).parent / "zig")')"
"$P" "$GAME/tools/download_tool.py" dtk "$T/dtk" --tag v1.7.1
"$P" "$GAME/tools/download_tool.py" binutils "$T/binutils" --tag 2.42-1
"$P" -B tools/build_probe.py "$GAME" "$T/dtk" "$T/binutils/powerpc-eabi-" "$ZIG" "$T/trial"
"$P" -B tools/ppc_test.py "$T/trial" "$RIO" "$GECKO" > "$T/result.json"
diff -u results/probe.json "$T/result.json"
```

Inspect differences. The test expects the pinned Rio mismatch. If a later reader fixes it, review the expected values. Stop for state divergence, a changed pitch owner, missing events or an unsupported relocation. Keep temporary binaries and extracted source fragments private. Remove the temporary directory after review. Two early attempts stopped during Unicorn startup in a restricted Mac process. The sandbox denied the CPU cache query. A preflight check now exits before emulator startup if that query fails. The successful run had access to the CPU information.

## What a supported game build would need

Use `python3 -B tools/stage.py "$GAME" "$T/staged"` to inspect four insertions in a separate source copy. This step requires a fresh destination. It excludes the disc and build tree. It does not create a bootable module or edit a checkout.

| Candidate site | Record |
| --- | --- |
| [Game start banner](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/game/match_setup/match_flow.c#L620-L624) | `obsBegin` starts a generation. Rio's start gate still applies. |
| [Pitch count](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/game/stats/stat_tracking.c#L435-L440) | `obsPitch` records the roster slot, both words for each fielding row and the updated pitch count. |
| [Contact](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/game/batting/batter.c#L939-L943) | `obsContact` records the two low halfwords and the frame count once per pitch. |
| [Module exit](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/game/match_setup/game_rel_entry.c#L101-L105) | `obsExit` records the current score and end flag. Test [earlier end transitions](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/game/match_setup/match_flow.c#L1288-L1356) too. Treat missing or late exit as incomplete. |

Link [resident.c](../probe/resident.c) with the main executable. Link [observer.c](../probe/observer.c) with the game REL. Reserve storage through the linker. Export a build-specific symbol map. Identify the record only for a recognized build and valid memory range. The test's synthetic addresses have no meaning in a game. Check the link map, section growth, alignment, remaining heap and every moved Rio or Gecko target before boot. Existing codes can still depend on the exact instruction at an old address.

### Record format

Use [observer.h](../probe/observer.h) and [reader.py](../probe/reader.py) together. All words are big-endian U32. The producer writes only the observer's own record. It does not read a clock, advance game RNG, allocate memory or write files.

| Offset in bytes | Meaning |
| --- | --- |
| 0–31 | Magic `MSOB`, version 1, total length 736, generation, last sequence, active, pitch number, contact flag |
| 32–735 | Eight 88-byte entries. Entry index is `(sequence − 1) mod 8`. Each record starts with sequence, generation, event type and pitch number. |
| Entry +16 | Fielding side, pitcher slot, batter slot and pitcher count. `0xFFFFFFFF` indicates an absent actor or side. |
| Entry +32 | Away score, home score, two contact values and the contact frame count |
| Entry +52 | Nine words in batting order. High 16 bits contain the roster slot. Low 16 bits contain the position. |

Read while the CPU is paused. Save the returned generation and sequence for the next sample. Reject gaps and unknown versions. A generation identifies one module session within this process. It is neither a Rio GameID nor a league player ID. Do not recover missed events by guessing. A mid-session attach can lose the beginning of a match. Reset the cursor on a known new process. The fixture does not model rollback, state restore, full resets or concurrent reads.

## Gates from the initial design

The [new game comparison](in-game.md) covers offline pairs on the original module and a fixed-layout link. The full rebuild and online gates remain open.

1. **Agree on a lineup contract.** Confirm whether a supported mod can permute batting rows independently. Require nine unique slot and position pairs. Confirm the current manual selection enum and the contact timing. Keep an explicit fallback for unsupported formats.
2. **Build the baseline on a compatible host.** Reproduce all four original hashes from rebuilt output. Stop for any mismatch. Compare the modified link map with the stock map before loading the observer. Confirm which existing Gecko hooks still apply.
3. **Run offline with the same Rio revision.** Record one normal game and a reordered case. Check the first HUD, a field swap, pitcher change, miss, contact, replay, inning transition, final and quit. Compare native stats, both HUD phases and all 18 final rows by slot. Confirm the end signal arrives before teardown. Stop on divergence or missing data.
4. **Test an approved private session only after offline agreement.** Use matching builds, mode and code versions. Inspect both clients' sync reports, raw files and PRSH feeds. Stop on a desync, changed behavior, duplicate events or disagreement. Keep the official eligibility checks in place.

A changed disc can be ineligible for official game modes. The small observer is a research build. A production path needs a supported loader or build agreement from Rio. No client change is required to review these artifacts.
