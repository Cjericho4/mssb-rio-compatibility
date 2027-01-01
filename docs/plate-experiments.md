# Test a single, a solo homer and a hit by pitch

**Experimental.** Use the [solo home run replay](../suite/plans/experimental-homer.json) for a fixed first swing.
Use the [five-step plan](../suite/plans/experimental-plate.json) to try all three plays with live timing.
No single game verified all three. Keep the [six-play control](../suite/plans/contact.json) for regression tests.

Use the setup in [the runner guide](../suite/runner/README.md). Run the commands from the `suite` directory.

## Replay the solo home run

Use the source checkout. Use official Rio 2.3.2, the same US ISO and a new output folder for each launch.
Run `node runner/setup.cjs` once. Close Rio before each game.
The runner uses a temporary offline profile and the Null video backend.

```sh
node runner/play.cjs --experimental --plan plans/experimental-homer.json --check
```

Require **Practice setup checksum matches** and **Experimental solo home run replay**.
Check the SHA-256 values.

| File or input | SHA-256 |
| --- | --- |
| Unchanged plan | `9fc65e7f33fbff92625f9196393cc40fa7edb09cb880a469159b24fa434e353e` |
| Controller movie | `db793a2fd3fcd71750cdb806cd062d5fb38ad48d4b5e6b6d269297eb1e3434de` |
| Emulation settings | `ede1f77b8af3df399ddd2c81504dd83c9fea4ba270261d0d28309475e755bb67` |

Use the command for your system. Set the file paths as in the [runner guide](../suite/runner/README.md#start-two-games-per-system).
For Linux, [select the runtime](../suite/runner/LINUX.md#select-the-runtime) first.

```sh
# macOS
node runner/play.cjs --experimental --plan plans/experimental-homer.json --rio "$HOME/Desktop/ProjectRio.app" --disc "$HOME/Desktop/Mario Superstar Baseball (US).iso" --out homer-1
# Linux
node runner/play.cjs --experimental --plan plans/experimental-homer.json --rio "$RIO_ROOT" --disc "$DISC" --linux-image "$IMAGE_ID" --out homer-1
```

```powershell
# Windows
node runner/play.cjs --experimental --plan plans/experimental-homer.json --rio $Rio --disc $Disc --out homer-1
```

Read `homer-1/review.json`. Require **VERIFIED** for the game and for pitch 1.
Repeat twice. Use `homer-2` and `homer-3`. Stop on a failure. Keep every attempt.

```sh
node runner/check-homer.cjs homer-1/review.json homer-2/review.json homer-3/review.json
```

Require three distinct launches on your system and `strictEventMatch: true`.
One file checks one game. It cannot show repeatability.
The checker cannot detect omitted attempts or authenticate a receipt.
The launcher checks the disc ID. Compare the full ISO SHA-256 locally before and after a series to check the disc contents.
Keep the ISO and any private reports on the original computer.

### What the replay checks

The movie reuses the boot inputs from the contact plan through the opening pitch.
The visiting DK holds A for 142 controller polls from poll 2164. He releases A at poll 2306.
Only the pitcher taps A for the rest of each half.

Pitch 1 must give the visiting DK a solo homer with full charge and 1 RBI.
The batter must reach home. Pitch 2 must show slot 1 up, no runners, no outs and a 1–0 lead.
The next 54 pitches must give 18 called strikeouts.
The runner checks both HUD phases for all 55 pitches and all 18 player records.
It compares all event fields, results and player records with the saved hashes.
The two accepted event hashes use the [same numeric values](../suite/runner/README.md#why-the-original-event-hashes-differ).
Only the thousands separators in pitch 1's `Horiz Angle`, `RNG1` and `RNG2` can differ.
The checker rejects a format change on the same system.

The solo replay writes `review.json`. The six-play control has its own `repeat.json` and verifier.
Both the solo replay and live plate experiments require `--experimental`.
NetPlay and the five-game live series reject these plays.

### Mac results on official Rio 2.3.2

The opening probe stopped after two pitches. One complete game set the reference.
Three consecutive launches with new profiles matched that reference.
All three had a homer on pitch 1 and a 1–0 final score.
All 55 events and all 18 player records matched exactly.
The first two launches used the reference check after the game. The third also ran it in the launcher.
This result covers one Mac and one ISO.

## Try the five-step plan with live timing

```sh
node runner/play.cjs --experimental --plan plans/experimental-plate.json --check
node runner/play.cjs --experimental --plan plans/experimental-plate.json --rio "ProjectRio.app" --disc "Baseball.iso" --out plate-1
```

Linux also needs the [image arguments](../suite/runner/LINUX.md).

## Input and proof

The input is an attempt. It never counts as the result.
In `review.json`, `inputIntent` records the input. `status` records whether the game proved the play.

| ID | Controller input | Observed outcome |
| --- | --- | --- |
| `single` | `charge`: hold A, then release | Both systems verified a single in the bottom of the first. |
| `homer` | `charge`: the same swing | The first Mac trial produced a solo homer. Later attempts produced different results. |
| `hbp` | `inside`: take the pitch. Move the pitcher’s stick left and the batter’s stick right. | Moving the batter toward the plate produced a hit by pitch on both systems. |

With live timing, `single` and `homer` use the same swing.
The fixed movie applies only to the solo replay.

Each play gets one pitch. It must start at 0–0 with empty bases.
A play is **VERIFIED** only if all of these checks pass:

| Check | `single` | `homer` | `hbp` |
| --- | --- | --- | --- |
| Rio result | `Single` | `HR` | `Walk (HBP)` |
| Pitch | Charged contact | Charged contact | No swing or contact, outside the zone |
| Batter | Safe at first | Scores | Safe at first |
| Next pitch | Batter's slot alone on first | Empty bases | Batter's slot alone on first |
| Outs | Same | Same | Same |
| Score and RBI | No run, 0 RBI | One run for the batting side, 1 RBI | No run, 0 RBI |

The next pitch must be in the same half, with a 0–0 count and the next batter.
The final report must match the HUD, score and all 18 player records.

An out, another hit type, a ball or a four-ball walk leaves the step **NOT_OBSERVED** and the run **INCOMPLETE**.

## Run the experiment

| Half | Step | Question |
| --- | --- | --- |
| Top 1 | `homer` | What does the charged swing do for the visiting DK? |
| Bottom 1 | `single` | Does the home DK's charged swing still give a single with live timing? |
| Top 2 | `forced-run` | Can four walks score the first runner? |
| Bottom 2 | `hbp` | Does the pitch hit the batter and put that slot on first? |
| Top 3 | `forced-run` | Score a run to make a tie less likely. |

1. Run five games. Use a new output folder each time.
2. Keep every `review.json`, including failures and stopped runs.
3. Record `status`, `result`, `contact`, `charge` and `toPitch` for each step.
4. Change one input at a time. Start a new set after each change.

Report the count, such as two singles in five games. Five games do not establish a rate.
## Offline trials on official Rio 2.3.2

The table gives the result of each attempt. The first four runs used earlier plans. The final two runs used the five-step plan above. One run on each system cannot establish a platform difference.

| System and plan | Pitches | Score (away–home) | Observations | Verdict |
| --- | ---: | --- | --- | --- |
| Mac, original four-step plan | 73 | 2–0 | Solo homer on pitch 1. Single on pitch 11. The inside pitch missed. | Incomplete |
| Mac, four stick combinations | 74 | 1–0 | No hit by pitch in four attempts. | Incomplete |
| Mac, batter moves toward the plate | 72 | 1–0 | Single on pitch 10. Hit by pitch on pitch 20. No home run. | Incomplete |
| Linux, batter moves toward the plate | — | Tie | No final report after three innings. | Stopped |
| Mac, five steps | 89 | 2–0 | The home run attempt was a single. All four other steps passed. | Incomplete |
| Linux, five steps | 86 | 2–0 | A fielder caught the line drive. All four other steps passed. | Incomplete |

Both five-step runs ended 2–0. Their opening plays differed. The verifier rejected both runs for the missing homer. Do not substitute a matching score for a matching play.

## Limits

- A homer that ends the game stays unverified because there is no next pitch.
- A single where the batter reaches second on an error stays unverified.
- The Mac hit by pitch showed `N/A` for `Dead Ball Reason`. Check the award and the next batter’s bases as well.
- The automated unit tests use synthetic reports. They check the verifier. The offline trials above test the controller.

## Next: steals and pickles

These IDs remain unsupported. `steal`, `caught-steal`, `double-steal`, `pickoff`, `pickle-safe` and `pickle-out` need this work first:

1. **Capture real reports.** Save one report each for a steal, a caught stealing and a rundown played by hand.
   Record the `Steal`, `Out Type`, `Runner Result Base` and `Bases Stolen` values.
2. **Add controls.** The live runner sends only A, B, Start and left or right. Find the runner and pickoff inputs, then add them to both pipes and DSU.
3. **Set up the runner.** Start with a four-ball walk. It is already supported and puts a known slot on first.
4. **Allow the base change.** The verifier rejects any runner movement on a pitch with no batter result. It also requires zero stolen bases.
   Permit only the scheduled runner and the matching credit.
5. **Prove a pickle.** `pickle-safe` has no result signal. `pickle-out` accepts any tag on the runner from first.
   Neither shows a rundown. Find throw or position evidence, or keep them as manual checks.
