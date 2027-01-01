# Three-inning gameplay tests

Open the [test builder](https://mssb.coltonjbradshaw.com/developer/gameplay-tests/) and start with **Swings and bunts**.
Select **Build test plan**, then **Save plan and show commands**.
Follow the [first game instructions](START%20HERE.md) from this directory.
**Automated execution (beta)** controls both teams offline only.

## Choose a test

| Goal | Method | What counts as evidence |
| --- | --- | --- |
| Repeat the [contact plan](https://mssb.coltonjbradshaw.com/developer/gameplay-tests/?plan=slap,charge,forced-run,bunt,forced-run,take) | Replay the same two-controller recording twice each on Windows, macOS and Linux. | [Compare all six games](runner/README.md#compare-all-six-games). Require matching pitches, plays and 18 roster records. |
| Try another sequence of supported plays | Use [live timing](runner/README.md#run-a-different-plan-with-live-timing) on Windows, macOS or Linux. | Check each requested play in the HUD updates and final report. Timing can vary between runs. |
| Inspect NetPlay, stadium changes or both streams | Use the manual procedure below. | Keep each game report. Check each affected display and its data source. |

The six reference games finished 2–0. Each game had 86 pitches, 172 HUD updates and matching credits for all 18 roster slots.
Windows and macOS used thousands separators in nine contact values. Linux wrote plain digits.
The [reference check](runner/README.md#compare-all-six-games) verifies both recorded formats.
For [candidate qualification](runner/README.md#qualify-the-contact-plan), run five fresh games per system.
The [strict diagnostic](runner/README.md#why-the-original-event-hashes-differ) reports the first difference at pitch 1.

A controller recording supplies button and stick inputs at each game poll.
It covers one plan and one setup. Editing the plays does not create a new recording.

For a manual two-computer run, use the same plan on both computers. Assign an ordered list of plays to each half. Schedule required plays in the first five halves. Keep bottom three optional. If the home team leads after top three, the game can end there.

**A planned case is not a result.** A matched event identifies a play to inspect. Verify the setup, the action and the result before you record a pass.

## Build a plan for manual testing

1. Open [index.html](index.html) in a browser. The page works offline. It does not start a game or send inputs.
2. Select a preset or clear the plan. Select a half. Choose a case from **Test library**. Search for an action such as `pickle`, `climb` or `star`.
3. Select one machine, two machines, or two broadcasts. Enter a short fixture reference. Keep account names and paths out of the text fields.
4. Record the target team, slot, character, position and controller settings on each card. Select the correct role. Top means the visitors bat. Bottom means the home team bats.
5. Save the plan. Send the same file to the other operator. Compare the order, targets and settings. Print it for a controller-only session.
6. Lock the first card before setup. Execute only its actions. Finish the half. Move to the next card. Replace an unstarted case if the setup becomes impossible. Save and exchange the revised plan before that half starts.
7. Open **Review results**. Load the decoded final report from each machine. For two broadcasts, load both local board logs. Inspect each matching event. Record the observed result. Export the review before closing the tab.

Opening a saved plan starts a new run. This prevents an old result from entering a new test. The page holds reviews in memory. Changing report files clears the review. Save results before opening other files.

## First manual run

Use [calibration.json](calibration.json) in private practice. This is the interchange example for the controller runners. Replace the synthetic fixture name. Put a distinct hitter and pitcher in the target slots. Use a fresh launch. Select three innings. Match both game revisions, rule settings and stadium files. Disable mercy for the control where available.

| Half | Away controls | Home controls | Evidence to inspect |
| --- | --- | --- | --- |
| Top 1 | Take | Pitch over the plate | Three called strikes. One out and one new hitter. |
| Bottom 1 | Pitch over the plate | Hold and release the swing | Charged contact, hitter slot and fielder result. |
| Top 2 | Take | Pitch outside for one walk | Fourth ball, new hitter, count reset and original slot at first. |
| Bottom 2 | Pitch over the plate | Take | One called strike at a fresh count. |
| Top 3 | Hold and release the swing | Pitch over the plate | Charged contact with sides reversed. |
| Bottom 3 | Pitch over the plate | Take if played | Close the game. No required case. |

Use this setup to calibrate the controls. Use **Score a run** for scoring. Use **Runners and tags** for steals and rundowns. Use **At the fence** for a controlled park comparison. Use **Two broadcasts** for the on-screen display. Use **Two copies** for player identity.

## Make a run repeatable

- Give each fixture a revision. Retain the game build, disc revision, mode, stadium and wall revision, character pack, controller mapping, input delay, renderer and operator sides in a short private fixture record.
- Fix the batting order, field positions, handedness, active captain, star settings and starting star balance. Write down the slot numbers. A duplicate character name cannot identify the player.
- Use an ordinary practice pitch to verify each controller. Check swing, hold, release, stick direction and throw. Measure release timing against the local pitch start. Do not copy a millisecond value between machines without calibration.
- Use the same controller recording for deterministic offline comparisons when supported. For a live game, verify the situation from the actual pitch and runner data. Timing alone cannot guarantee a hit.
- Set up with real plays. Do not write runners, scores, stars or positions into game memory. Do not restore a save state during a run.
- Allow at most 12 setup pitches per half. Allow 18 for a grand slam, a bases-loaded walk or fatigue. Stop at three outs. Stop outside pitches after the target walk or ball. If the count, hitter or runner is uncertain, release inputs and inspect the game.
- If the setup fails, mark **Not reached**. Close the half with called strikes. Requeue the case in another short game. Never count a walk as a hit.
- Use **Fail** when the setup was correct and the result was wrong. Use **Blocked** for an unavailable capability or missing evidence. Mark a skipped half **Not played**. Keep interrupted runs separate.
- Stop on a sync warning, missing phase, incompatible game ID, stuck controller or loss of the agreed fixture. A partial game can reproduce a bug. It cannot establish a complete pass.
- An extra-inning, mercy, interruption or reset study needs a separate fixture and a separate end condition. The normal report checker deliberately holds unusual finishes for review.

## Character and stadium controls

Use **Characters** to select an ability. Export the CSV to track each target. The checklist covers 54 original US character IDs and separates color variants. It starts with 705 character checks and 14 separate integration checks. Each row starts at **Not run**. Add rows for custom players, new abilities and changed rules. Retain the same player ID across trades. Use the team and roster slot within a frozen game.

The stock expectations come from the US character table. Check the 54 row IDs at offset `0x24` of each `0xA0` row. Use the ability mask at `0x20`, the captain move at `0x34`, and non-captain swing and pitch types at `0x35` and `0x36`. See the decomp files `include/game/character_stats.h`, `src/game/stats/stat_lookups.c` and `src/game/match_setup/roster_init.c`. Use the ability bits for the selected mode. The stock table does not include a league change that gives Noki a wall jump.

For each special action, run a positive case with an eligible player. Repeat the same action with an ineligible player. Repeat after a position change. A wall jump, a wall climb, a slide, a roll and a rolling ball require separate observations. The [Rio 2.3.2 field definitions](https://github.com/ProjectRio/ProjectRio/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.h#L362-L494) do not identify every animation.

For a wall edit, mark the wall segment and the old and new dimensions. Repeat the same launch on the original park and the changed park. Compare contact location, launch velocity and first impact before you compare the ruling. Mark unmatched launches inconclusive. Test a low rebound, clearance above both walls, a flight between the two heights, distance, a seam and an unchanged neighbor. Check foul territory, hazards, player movement and camera coverage separately. Record both player and ball collision. A picture of the wall cannot show a rebound by itself.

## Observe two broadcasts

Use a private, unlisted practice game with normal integrity checks. Keep both PRSH scoreboards and both OBS previews visible. Check the game window, roster, positions, pitcher card, hitter card and last play on each side. Do not enable a continuous recording.

The optional watcher uses Node.js 22 or later. It reads the local HUD and the PRSH `score.1` endpoint on loopback. It sends no inputs. Start it on both sides before the first pitch. Give each log a different name. Use the actual loopback port for that PRSH instance. Use a new output path outside the repository.

```sh
node watch.cjs game-plan.json "/path to/HudFiles/decoded.hud.json" side-a.jsonl 5260
```

Use the same argument order in PowerShell. Use the Windows paths on that machine. Run from the extracted suite folder. For a plan change, replace the watched JSON file on both sides before the next half starts. Check the new cue on each side. The watcher rejects a changed ID in an active or completed half. It stops if it misses a phase. Stop it with Ctrl+C after the final update. It stops after 65 seconds without an update or 30 minutes total.

The watcher saves the last local board sample for each phase. It checks the game ID, inning, half, outs, count, score, batter and pitcher slots and occupied bases at pitch start. A corrected end sample cannot hide a stale start. A board log contains the game ID. Keep it private. It cannot prove a TV picture, runner identity or every on-screen change. Inspect both displays. Use the field map and both pitch phases for defensive exchanges.

```sh
node watch.cjs check "/path to/StatFiles/decoded.game.json" side-a.jsonl
```

The report check compares event order, score from runners, out counts, roster slots and final pitch, hit, home run and RBI totals. It checks all 18 rows. It compares both decoded event streams and final character stats. It permits thousands separators in four contact fields. It excludes account names, wall-clock times and network latency. It checks a normal finish. It does not grant league credit or validate every baseball rule.

## Keep small evidence

1. Save the plan, review, fixture reference and event numbers. Keep one useful cropped image of each PRSH display when a visual check needs it.
2. For motion, save two or three frames or a short muted clip of only the play. Verify the subject and game pixels. Keep the desktop and microphones out of the capture.
3. Keep only the first difference for a failure, with the expected and actual result. Keep raw reports and board logs private until the comparison finishes.
4. Remove only disposable test copies and captures after verification. Keep original games, retained profiles and the reusable scene intact.

## Validate the suite

Run the local checks from the repository root. They do not launch Rio.

```sh
node --test tests/suite.cjs tests/runner.cjs tests/linux-movie.cjs tests/movie-driver.cjs tests/contact.cjs tests/repeat.cjs tests/locale.cjs
```

Use the browser mappings to plan a test. Verify the actual play in the game report.
Keep unsupported cases under operator control until an adapter verifies the setup, stop conditions and results.
