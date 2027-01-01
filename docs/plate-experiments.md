# Test a single, a solo homer and a hit by pitch

**Experimental.** The runner can attempt these plays offline and check the result.
Each outcome occurred in an offline game. No single run verified all three. Keep the [six-play control](../suite/plans/contact.json) for regression tests.

Use the setup in [the runner guide](../suite/runner/README.md). Run the commands from the `suite` directory.

```sh
node runner/play.cjs --experimental --plan plans/experimental-plate.json --check
node runner/play.cjs --experimental --plan plans/experimental-plate.json --rio "ProjectRio.app" --disc "Baseball.iso" --out plate-1
```

Linux also needs the [image arguments](../suite/runner/LINUX.md).
Without `--experimental`, the runner rejects the three IDs. NetPlay and the five-game series always reject them.

## Input and proof

The input is an attempt. It never counts as the result.
In `review.json`, `inputIntent` records the input. `status` records whether the game proved the play.

| ID | Controller input | Observed outcome |
| --- | --- | --- |
| `single` | `charge`: hold A, then release | Both systems verified a single in the bottom of the first. |
| `homer` | `charge`: the same swing | The first Mac trial produced a solo homer. Later attempts produced different results. |
| `hbp` | `inside`: take the pitch. Move the pitcher’s stick left and the batter’s stick right. | Moving the batter toward the plate produced a hit by pitch on both systems. |

`single` and `homer` use the same swing. No known input here selects one over the other.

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
