# Rio 2.3.2 · live fielding changes and direct REL contacts

Private offline study on macOS 27.3.1, Apple silicon. The [official 2.3.2 release](https://github.com/ProjectRio/client/releases/tag/2.3.2) and [source revision d9ef8a4](https://github.com/ProjectRio/client/tree/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3) produced the same stock game reports and HUD updates. Each comparison used fresh profiles and identical controller input. The client had no IP network access. We did not run NetPlay or PRSH.

**The private client fixed the first HUD map after a swap. It also consumed all 12 contacts directly from the loaded game module.** The direct reader kept the fixed client's entire normalized report and all 114 HUD updates. The nine runs use one replay. The experimental client is private. Keep the official app for ordinary use.

## What changed

1. **Fielding.** The [official tracker](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.h#L1143-L1182) uses the batting row as the roster slot. Read the slot and position together. Require two permutations of 0 through 8. Refresh positions before writing the HUD. Count only a real pitch. Reject bad assignments before indexing any stat array.
2. **Contact.** The [official contact reader](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L802-L823) consumes three values. The offline test removed only Store Random Batting Ints. Resolve the MSOB v1 record through the loaded module queue. Validate the pitch, players, positions, generation and sequence. Read the two random values and frame count from the event. See the [reader contract](contact-reader.md).

The [observer](../probe/observer.c) and [game entry points](../probe/game_entry.c) produce the records. The private consumer and game are separate. The fielding correction works independently of the contact source.

## Primary comparison

The game had five DKs with native ID 2. Each captain was in slot 0. Home slot 0 threw two pitches. The controller opened the pause menu and exchanged the pitcher with slot 2 at second base. Slot 2 threw 25 pitches. The away starter threw 30. The final score was 2–0 to the visitors in three innings. All nine rows per team had the expected identities and pitch totals.

| Test | Contact code | Contact values source | Triples matching REL | Correct defensive maps |
| --- | --- | --- | ---: | ---: |
| Official app, observer disc | On | Gecko | 12/12 | 113/114 |
| Negative control, observer disc | Off | None | 0/12 | 113/114 |
| Interim test, writer disc | Off | REL writing the original scratch fields | 12/12 | 113/114 |
| Fielding fix, observer disc | On | Gecko | 12/12 | 114/114 |
| Fielding fix with direct reader, observer disc | Off | REL event record | 12/12 | 114/114 |

The first contact occurred on pitch 2. Its values were 13988, 11929 and 132. With both suppliers disabled, all recorded contact triples were zero. In the direct test all three scratch fields stayed zero. The recorder saw the original contact instruction in all 24,192 samples during active play. Rio logged one accepted event for each contact. No fallback supplied a value.

| Update | Pitcher slot | Official HUD, slots 0 and 2 | Corrected HUD, slots 0 and 2 |
| --- | ---: | --- | --- |
| 1b, second pitch ends | 0 | P, 2B | P, 2B |
| 2a, third pitch starts | 2 | P, 2B | 2B, P |
| 2b, third pitch ends | 2 | 2B, P | 2B, P |

On the normal lineup the fielding patch changed only those two position values at 2a. It left the final report unchanged. The direct reader then matched that corrected client on every update and every final field.

## Batting rows and roster slots

For this separate regression, exchange the complete slot and position pairs in batting rows 0 and 2 on both teams before play. Leave the pitcher reference and the native character IDs intact. Use the same pause-menu swap after two pitches. Both clients used the same observer disc. The corrected client used the normal Gecko contact path. This is a constructed input. It does not prove the stock lineup menu creates this row order.

| Measurement | Official 2.3.2 | Corrected client |
| --- | ---: | ---: |
| Correct defensive maps | 1/114 | 114/114 |
| Away slot 0, batters at pitcher | 0 | 9 |
| Away slot 2, batters at pitcher | 9 | 0 |
| Home slot 0, batters at pitcher | 12 | 1 |
| Home slot 2, batters at pitcher | 1 | 12 |

The score, all 57 pitch events and all 12 contact triples matched. Only four rows in the final report changed. They were slots 0 and 2 on each team. The two changed fields were Batters Per Position and Batter Outs Per Position. The one correct map on the official client occurred when the stale snapshot happened to match the new positions.

## Reproduction and exclusions

Use the [fixture below](#replay-setup) and [2.3.2 controller inputs](../results/rio-2.3.2-inputs.json). The first override starts at poll 4092 and spans 4660 polls. Check the first two pitches and the first position map. Do not compare runs across versions by score alone. The 2.3.0 count of 28 pitches for the second home DK belongs to a different replay.

Use one recorder per game. Check each sample for a new HUD file. Require all 114 phases in order and one complete report. Compare the 57 pitch records and both team rosters with the observer. Compare every contact against the game module. Check the actual instruction and scratch fields while play is active. Use the module layout from the exact build. See [sanitized measurements](../results/rio-2.3.2.json).

Remove only the per-run game ID and the two report dates for equality checks. When comparing a modified disc with the stock image, preserve and classify the different Code Hash and Game Hash fields. These were the only differences in the official observer and interim writer comparisons. They do not establish acceptance for online play.

The initial timing trial swapped after one pitch. Its two captures both lacked phase 7b. We excluded them. The local client also aborted at startup in the Homebrew SDL compatibility library. The matched builds used the project's pinned SDL and fmt libraries. No system library changed.

The local test build passed 3 fielding, 4 REL reader, 39 HUD loader, 8 new match, 21 roster and 17 Gecko tests. The suite includes a simulated module move, ring wrap, invalid addresses, invalid rows, duplicate records, an unload and a generation change. Live reload and interrupted games remain open. A permanent league ID still needs an external matchup roster. Do not send altered test reports to league systems.

The JSON includes a seven-phase window around the swap and aggregate counts for the full game. It cannot reconstruct every HUD or final report. The equality checks used private captures. The [evidence tests](../tests/test_232.py) check the published measurements. They do not replay the game.

## Source inventory

The [fields](fields.csv) and [read sites](reads.csv) cover 168 declarations and 216 reads across 21 functions in Rio 2.3.2. Rio uses 147 of the fields. The two new reads in [initPlayerInfo](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L2039-L2048) use different indexes. Both fields are in the game module. The inventory checks each offset and width against the pinned PowerPC layout.

| Key | Game member | How Rio chooses the value |
| --- | --- | --- |
| [aTeamIsCPU](https://mssb.coltonjbradshaw.com/developer/dependency-explorer/#aTeamIsCPU) | [teamIsCPU](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/include/game/match_setup/game_logic_types.h#L182) | Read one byte at 0x80892ACA plus the team number. |
| [aCPULevel](https://mssb.coltonjbradshaw.com/developer/dependency-explorer/#aCPULevel) | [AIDifficulty0Special3Weak](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/include/game/match_setup/game_logic_types.h#L127) | Only for a CPU team, read 32 bits at 0x808929A0 for away or 0x808929A4 for home. |

Run `python3 -B tools/check_232.py /path/to/ProjectRio` against an unmodified checkout of `d9ef8a4808b529c9a022634f98b6d472c1b6e4d3`. The tool checks the tracker file hashes and compares the reads without relying on source line numbers.

## Replay setup

[Run the portable control](../replay/README.md) to compare your computer with the Mac. This repeats the official stock run. The other configurations require the research builds. The nine original runs and the later verification runs use the same series B controller inputs.

Use a fresh offline profile and the US GYQE01 game. Disable CPUThread. Select the Null renderer at 5×. Use identical menu and boot settings. The private client is required to repeat the modified reader runs.

Use MSBQuickMatchCodeBuilder with stadium 0, inningsSelected 3, mercy 0, starSkills 0, firstBatter 1 and halfInning 0. Use batting order equal to roster order. Set the captain to the position of slot 0 on both teams.

| Side | Character IDs in roster order | Position numbers in roster order |
| --- | --- | --- |
| Home, P1, controller | 2,26,2,35,0,36,42,43,44 | 0,5,3,4,8,2,6,1,7 |
| Away, P2, CPU | 2,2,2,32,48,24,25,23,3 | 0,5,4,2,7,6,8,3,1 |

For each batting row, set the position in the batting order table. Use this position as the index in the character table. Verify the lineup and pause menu agree before the swap.

### Controller

Use a 256-byte DTM header. Set the game to GYQE01. Enable only port 0. Start from boot with no embedded config. Set frame and input counts to 150000. Set the 64-bit little-endian values at offsets 125 and 237 to 1735657200 and 10000000000000.

Use 150000 controller polls. Center both sticks at 128. Release both triggers. Press A on the first three polls of every twelve. Apply [these input changes](../results/rio-2.3.2-inputs.json) in order. Each row gives the zero-based start poll, poll count, button mask, stick X and stick Y. Later rows replace earlier inputs. Use Start 1, A 2, B 4, Up 64, Down 128 and Right 512. Keep bit 0x4000 set on every poll. Use the same file for each comparison.

Stop if the swap does not take effect between the second and third pitches. Verify slot 2 pitches at event 2a. Check the next position map at 2b. Derive the recorder addresses from the exact module build.
