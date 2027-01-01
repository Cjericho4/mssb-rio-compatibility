# Project Rio stat tracking and relocatable game modules

[Architecture](https://mssb.coltonjbradshaw.com/developer/) · [Interactive REL study](https://mssb.coltonjbradshaw.com/developer/stats-rel/) · [Search the dependencies](https://mssb.coltonjbradshaw.com/developer/dependency-explorer/)

## Plan a three-inning game

1. [Open the test builder](https://mssb.coltonjbradshaw.com/developer/gameplay-tests/). Keep **Swings and bunts** and select **Build test plan**.
2. Select **Save plan and show commands**. Put the saved JSON file in the [suite](suite/) directory of this checkout.
3. [Run the commands](suite/START%20HERE.md) from `suite`. Check `review.json` for **VERIFIED**. Use the local decoded reports in **Compare**.

**Automated execution (beta)** runs offline only. Use Node.js 22 or later, official Project Rio 2.3.2 and your own US `GYQE01` ISO.
The scripts support 12 play types. The reference plans cover 11. Foul contact is experimental.
NetPlay, Stream Helper and OBS require separate tests.

[Review the results](https://mssb.coltonjbradshaw.com/developer/testing/#qualification) · [Optional ZIP and rebuild instructions](suite/START%20HERE.md#check-and-extract-the-zip)

### Research tools in the source checkout

[Open the gameplay test guide](suite/README.md). Choose one or more plays for each half. Print the instructions or save a plan for both operators. Check the two Rio reports and the Stream Helper feeds locally.

[Try a single, home run and hit by pitch](docs/plate-experiments.md). These optional offline attempts are experimental. The runner checks the actual outcome of each pitch.

[Check the controller connection](docs/attach-pad.md). Run the Mac check offline before you try the experimental paired controls. Use [first-pitch synchronization](docs/pad-sync.md) to compare the two monitors. Keep the two-player result separate from a local practice game.

[Verify the Stream Helper finish](docs/prsh-finish.md). Match the settled board and automatic box score to the decoded report. Keep the last live pitch separate.

## Build one feature for Gecko or game.rel

[Start with the mod framework](mods/README.md). Write a pitch, contact, lineup or fielding handler in C. Build a guarded Gecko code for the original disc or a private image with a changed match module. Use the REL target when two events need shared state. The examples include an offline replay check for pitcher attribution across the DK swap.

[Test a deliberate lineup fault](docs/mod-regression.md). Run a correct and a faulty build in each format. Check the two DK roster rows after a fielding swap.

## Repeat the official 2.3.2 control

[Run the three-inning fielding swap](replay/README.md) with your own US ISO. The Python runner builds a controller movie and checks the local results against the Mac reference. [Windows, macOS and Linux](https://mssb.coltonjbradshaw.com/developer/cross-platform/#platforms) reproduced the stale field at the start of pitch three. Use the [portable comparison](https://github.com/Cjericho4/mssb-rio-compatibility/tree/413feda244f982c77e8c5a3fbdc6ee97e2ae21db/replay) for Linux contact values. The automated checks use synthetic data only.

## Latest experiment · Rio 2.3.2

**Can two DKs change places without losing credit?** In a three-inning offline game, home slot 0 pitched twice. Slot 2 took over for 25 pitches. Official Rio named the right pitcher but showed the old positions on the first HUD update after the swap. Refreshing the map before the HUD write raised agreement from 113/114 to **114/114**.

**Can a REL replace the contact Gecko code?** In a separate pass through the same replay, the experimental client read all **12/12** contact triples from the loaded module. The original instruction stayed in place. The scratch words stayed zero. The corrected control and the direct reader produced identical normalized final reports and all 114 live updates. A control without either source matched 0/12.

[Read the experiment](docs/rio-2.3.2.md) · [Inspect nine run summaries](results/rio-2.3.2.json) · [Review the reader contract](docs/contact-reader.md) · [Verify the published inventory](tools/check_232.py)

These results cover a private research client on macOS. Official Rio still uses Gecko. This repository contains the public observer, test inputs and sanitized measurements. It excludes the modified client, game files, account data and raw reports. No online or Stream Helper compatibility claim follows from this test.

## Earlier experiment · Rio 2.3.0

Can Rio use events from a relocatable game module (REL) while it keeps its current tracker and JSON files? We tested an observer alongside the tracker in three pairs of offline games.

**The observer preserved Rio’s output.** The original disc and the instrumented copy produced the same gameplay reports in each pair. In a deliberately reordered lineup, both runs assigned a defensive stat to the wrong DK. Home slot 2 threw 28 pitches. Rio credited slot 0 with 13 batters faced at pitcher. The [first pitch](docs/in-game.md#what-ran-on-the-mac) shows where the two reads diverge.

The first test points to one rule. **Read the roster ID and the position together.** The game stores both values in a batting row. A batting row can move. A player can change position. Two players can have the same character ID.

| Review the work | What it covers |
| --- | --- |
| [Game module comparison](docs/in-game.md) · [Pitch logs and results](results/in-game.json) | The Mac ran an observer inside game.rel. Compare each modified game to its original-disc control. |
| [Read the earlier Mac game results](docs/mac.md) · [Check the data](results/mac.json) | Three CPU games and one matched replay in official Rio. Compare the pitch log, HUD, position counters and contact timing. |
| [Open the field explorer](docs/index.html) | Download and open locally. Search addresses, C members, functions and Gecko codes. No server required. |
| [Read the dependency map](docs/dependencies.md) | Trace the game, Rio, Gecko, stat files and Stream Helper. Check the 15 client code entries and optional producers. |
| [Inspect the 168 fields](docs/fields.csv) · [Inspect the 216 read sites](docs/reads.csv) | Follow links to the exact pinned source. Distinguish active fields, aliases and unused declarations. |
| [Review the test](docs/probe.md) · [Inspect the results](results/probe.json) | Rebuild the two small PowerPC modules. Repeat the swap. Check the limits. |

## Check the evidence without a disc

Use Python 3.12 in the repository root. The unit tests use the standard library. They check the inventory, record reader and saved comparisons. They do not start Rio.

```sh
python3 -B -m unittest discover -s tests -v
```

Review the [game entry points](probe/game_entry.c), [event writer](probe/observer.c), [record format](probe/observer.h) and [reader](probe/reader.py). Follow the [build instructions](docs/probe.md#rebuild-without-game-files) for the separate PowerPC test.

The in-game comparison requires a private copy of the US game and matching controller inputs. This repository contains the observer and comparison tools. It excludes the game, raw reports and private client builds. The kit regenerates the series B controller recording. Series A used Rio 2.3.0. Series B and the source inventory use Rio 2.3.2.

## What ran inside the game

**The game produced the records.** Official Rio 2.3.0 loaded an offline test image with the observer linked into game.rel. The first matched lineup had five DKs, with one captain on each side. All 48 pitches, 21 contacts, 18 roster rows and 18 pitching totals matched Rio. All 100 HUD updates and the final report matched the original-disc control after excluding game IDs and dates. The [comparison](docs/in-game.md) separates the fielding error from the pitch totals.

## What happened in the earlier Mac games

Official Rio 2.3.0 kept the five DKs separate in the pitching totals. The roster table in the HUD failed when the test deliberately reversed batting rows 0 and 2 while keeping the players in their field positions.

Home slot 2 threw **36 pitches**. The HUD identified slot 2 as pitcher on each of those pitches. The field map listed slot 0 as pitcher. The final position breakdown then assigned **18 batters at pitcher to slot 0**. Both teams showed this error in both HUD phases. The ordinary lineup passed. The [Mac report](docs/mac.md) explains how to repeat the test and which parts of the tracker to change.

**Fast replay matched visible play.** The same controller movie produced a 3–1 home win on Metal and Null. All 53 pitches, 25 contacts, 18 player stat rows and 106 HUD updates agreed after excluding run metadata. See the [comparison](docs/mac.md#does-fast-playback-change-this-game).

**Keep the contact hook for now.** The game can update a batting value before the frame ends. The Gecko snapshot matched the stat report. Reading the live ball at frame end often missed the value that produced the hit.

## Isolated PowerPC comparison

The inventory covers [Rio 2.3.2](https://github.com/ProjectRio/client/tree/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3) and the US game (`GYQE01`). The tracker uses **147 read keys**. The game module owns 102. The main executable owns 41. Four read values from addresses used by Gecko codes. A separate Gecko code clears a native result byte.

The initial test ran compiled PowerPC code in an isolated CPU. It compared the game's lineup table with the [Rio fielding tracker](https://github.com/ProjectRio/client/blob/e586078a193a04231593da7b647acd62728874c0/Source/Core/Core/MSB_StatTracker.h#L1131-L1171) compiled against the same data. Each of two players had character ID 2. Slot 2 pitched once. Slot 0 then pitched twice.

| Lineup in the test | Native pitches by slot 0, 2 | Rio internal counts at the pitcher position | Read both words | Full position maps that agreed with the game |
| --- | --- | --- | --- | --- |
| Batting rows equal roster slots | 2, 1 | 2, 1 | 2, 1 | Rio 12/12 · paired 12/12 |
| Batting rows 0 and 2 reversed | 2, 1 | 1, 2 | 2, 1 | Rio 0/12 · paired 12/12 |

The two groups used the same fielding swap. **The row order caused the difference in this fixture.** The ordinary lineup passed with duplicate characters and the swap. The mismatch affects the tested position map and counters. Rio also reads the pitcher's roster ID and pitching totals through separate paths.

This is a compatibility case for mods. Standard setup can [assign the same index to both fields](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/main/frontend/mb_subfunc.c#L1374-L1385). A [debug roster loader](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/game/match_setup/game_rel_entry.c#L196-L216) can assign them independently. The offline test intentionally supplied the second table. A standard exhibition menu has yet to produce it in these tests.

## Remaining checks

1. Determine whether normal lineup menus can produce the constructed row order. Check other modes and early exits.
2. Test a real module unload, reload and reset. Reject incomplete reports explicitly. Agree on version negotiation before distributing a reader.
3. Confirm private NetPlay synchronization, both Stream Helper outputs and the rules for online reporting with the developers. Keep the normal client and eligibility checks in place.

The fixed-layout link uses the original module as input. A full compiler rebuild remains unverified.
