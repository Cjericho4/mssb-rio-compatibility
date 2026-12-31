# Running the observer inside game.rel

See the [Rio 2.3.2 follow-up](rio-2.3.2.md) for the live swap, direct contact reader and two added CPU reads.

[Overview](../README.md) · [Measurements and pitch logs](../results/in-game.json) · [Field map](dependencies.md) · [Earlier external test](mac.md)

**Decision for a mod author** — Keep the existing Rio tracker active. The game can report a pitch and its contact data directly from the REL. Use the paired roster slot and position for defense. Compare each stream before changing Rio's file format or retiring a Gecko code.

## What ran on the Mac

Official Project Rio 2.3.0 ran offline on Apple silicon with the Null video backend at 5×. The test used the US release, three scheduled innings and two CPU teams. Each match used its own local profile. The emulator had no network access. The research build modified only the game module inside a private copy. The main executable, game settings for each pair, Rio client and stat tracker stayed the same.

Each row below represents two complete games. The table excludes a separate early run of the module before it could write its own captain record. The first used the original disc. The second used the same controller movie with the game module under test. Read the scores as away–home. All slot numbers start at zero.

| Setup | Score | Pitches matched | Contact triples matched | Correct HUD defense maps | All HUD updates equal to stock |
| --- | --- | --- | --- | --- | --- |
| Two DK captains | 1–0 | 48/48 | 21/21 | 96/96 | 100/100 |
| DK and Mario captains | 1–0 | 48/48 | 21/21 | 96/96 | 100/100 |
| Two DK captains, reversed rows | 1–0 | 48/48 | 21/21 | 0/96 | 100/100 |

**One pitch shows the defect.** With batting rows 0 and 2 exchanged, the first home fielding row held slot 2 and position 0 (pitcher). The third held slot 0 and position 3 (second base). The game observer reported slot 2 at pitcher. Rio's pitch record also identified slot 2. The HUD roster table assigned pitcher to slot 0. Each of 96 pitch phases reversed those two positions on the defending side. Pitcher and batter IDs still agreed.

| Reordered matchup | Pitcher in game | Correct pitch total in Rio | Slot credited with batters at pitcher in Rio |
| --- | --- | --- | --- |
| Home | Slot 2 | 28 | Slot 0 received 13 |
| Away | Slot 0 | 20 | Slot 2 received 9 |

The original disc reproduced this mismatch. The observer preserved it in Rio's output. A corrected reader must assign the position to the roster ID stored in each row. Do not index the position by batting row.

The same deterministic practice case ran under three setups. These are paired controls. They do not represent independent random games. Each game produced 50 Rio events. Two events (13 and 27) had no pitch. Rio emitted 100 HUD updates, including 96 pitch phases. Each linked module emitted 71 records, comprising one start, 48 pitches, 21 contacts and one end signal. All 21 contact triples in each case matched the stored values. The [earlier external test](mac.md#why-contact-timing-matters) often read the first value too late. The game module read the values at contact.

The [measurements](../results/in-game.json) include the captain slots, native IDs, batting rows, defensive assignments, per-slot pitch totals, position counters, pitch log and contact triples. Each contact entry contains the pitch number, two random values and frame count. Sample numbers index messages received by the listener. Do not treat them as emulated frame numbers.

## Why the two DK captains matter

The away lineup had DK in slots 0, 1 and 2. The home lineup had DK in slots 0 and 2. The home pitcher was slot 2. The home captain in the two-DK captain test was slot 0. A character ID alone cannot identify the correct player. The observer reads both captain slots and all 18 native character IDs at game start. The reader compares those IDs with the native roster and Rio's final rows. It checks the captain flags in every HUD update.

Two earlier stock attempts stayed at the captain menu. The first forced DK and DK at menu selection. The second forced DK and Mario. Removing the forced menu choices allowed normal menu progression. The practice lineup set the captain **roster slots** separately. Both final captain configurations completed in play. This verifies the in-game roles. The tool did not demonstrate that the normal captain menu can select a duplicate. This isolates the stall to the automated menu setup. It does not identify the specific menu instruction responsible.

## What makes this an in-game test

1. The game loaded the module from its normal archive. The [loader](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/main/system/rel_loader.c#L130-L150) used [OSLink](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/libs/Dolphin/src/os/OSLink.c#L234-L275) to relocate the observer. The host checked the loaded section addresses and all five calls. It checked the original returns in the stock pair.
2. [Game entry functions](../probe/game_entry.c) and the [observer](../probe/observer.c) ran on the emulated GameCube CPU. They wrote a 736-byte event buffer and a 96-byte lineup record in the module. No host CPU model synthesized these events. MemoryWatcher only transported the selected words.
3. [The reader](../tools/in_game.py) checked the event sequence. It used the recorded pitch side, pitcher, batter, score and count. It joined the native inning and half at the same sample. It matched every contact to its pitch number. It compared both random values and the frame count with the official Gecko capture and the Rio report.
4. The reader counted each pitch by side and slot. It checked all 18 pitching totals, including zeroes. It compared all nine fielders for both HUD phases of every pitch. It kept non-pitch events out of pitch totals. It compared the complete parsed Rio reports and ordered HUD data between runs. It excluded only the game ID and the report start and end dates.

| Return in game.rel | Record written |
| --- | --- |
| `newPitch` | Write the lineup and begin once after the start banner. Skip replays. |
| `incrementPitchCount` | Read the updated pitch count and nine slot-position pairs. |
| `calculateIfHitBall` | Read the three live values after the contact store. Rio's code at `0x80651E68` stays active. The observer uses the next instruction at `0x80651E6C`. |
| `endOfGameCheck` | Read the score when the game signals the end. |
| `_epilog` | Mark an unfinished exit if the match is still active. This path needs an early-exit test. |

## Why the existing addresses still work

[The linker](../tools/game_rel.py) accepts only the pinned US module. It resolves 8,390 absolute references to the fixed main executable before loading. This shortens the relocation tables. It uses two empty section entries for executable code and trace storage. The game loader still relocates references to game symbols. The new code uses 2,180 bytes. The two records use 832 bytes. The module size stays at 2,236,664 bytes. The game's BSS still starts at `0x808610E0`. The [encoder](../tools/pack_rel.cpp) fits the modified module into the existing compressed entry. The packed module used 960,332 of 1,000,528 available bytes. The build checks a full decompress round trip. It checks every byte outside that entry in the new disc copy.

The linker simulates relocation at the measured address and again with a different base. It compares all five original file-backed sections. The only allowed differences after relocation are the five return instructions. A second build reproduced the private test image byte for byte.

The in-game build uses module-local storage. Collect it before unloading. The [earlier standalone test](probe.md) exercised a resident record in a simulated main executable. This run does not prove that a module-local record survives unloading.

## Repeat privately

Use the pinned game source, Python 3.12, Zig 0.14.1, pyelftools 0.32, Apple Clang and PowerPC binutils 2.42-1. See the [tool setup](probe.md#rebuild-without-game-files). Set `GAME`, `P`, `ZIG` and `T` as described there. Use a short private path for `T`. Set `DISC` to your original US ISO. Use a new output directory.

```sh
"$P" -B tools/build_game.py "$GAME" "$DISC" "$ZIG" "$T/binutils/powerpc-eabi-ld" "$T/local-game"
MAP="$T/local-game/layout.json"
"$P" -B tools/watch_game.py stock "$T/stock" "$MAP"
```

The listener prints a new profile path. Use a second terminal to run the game offline with that profile. Use your own offline setup. Put the controller movie in the capture folder as `offline.dtm`. Start the stock disc first. Wait for a final report. Stop the game. Start the second listener. Repeat with `$T/local-game/offline.iso` and identical movie bytes, core settings and game INI. Use one match per folder.

```sh
"$P" -B tools/watch_game.py observed "$T/observed" "$MAP"
"$P" -B tools/in_game.py "$T/stock" "$T/observed" "$MAP"
```

Use the [starting lineups](mac.md#matched-controls). Select the captains by roster slot. For the reordered test, exchange the complete slot-position pairs for batting rows 0 and 2 on both sides before play. Keep the pitcher references and defensive assignments. The test used a local practice setup built from Rio's Quick Match generator and a controller movie that advanced menus. The setup used the Quick Match generator from local client revision `201a999bd8bb9d6c98504c009668b78a6839331a`. The private setup and movie are excluded. A different setup can yield a different game. Require agreement within each pair.

Stop on different reports, changed play, missing phases, a different captain, lost sequence numbers, incorrect pitch counts or contact mismatches. Check position mismatches separately. Stock Rio can report the same incorrect map on both discs. The reader rejected mismatched setup files and two captures of the same type. Keep all game images, raw captures and profiles private. Delete the temporary folder after verification.

## Limits

This is an offline compatibility test. It does not replace the full tracker. It does not prove that removing the contact code is safe. Test ordinary menu reordering, a live fielder swap, an interrupted game, a module reload, other game modes, PRSH and NetPlay separately. The tests used a purpose-built link of the original module. The full compiler rebuild remains unverified on this Mac. Rio 2.3.1 is the source inventory target. The official runtime here was 2.3.0.
