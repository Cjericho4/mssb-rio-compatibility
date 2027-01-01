# Check the final score in Stream Helper

Use these checks for three-inning games in Project Rio 2.3.2 with Project Rio Stream Helper 2.1.0.
For NetPlay, [watch the finish](#watch-a-netplay-finish) on each computer. Then [compare the projected files](#check-saved-data-from-two-computers).
Use a private test profile. Keep the decoded report on this computer.

## Why the last pitch is insufficient

The HUD gives the score before the play. It can miss the last run of a walk-off win.
Stream Helper watches the stat directory for a finished game.
It matches the file to the active scoreboard and sets the label to **Final**.
The postgame data from an earlier game can remain available until the current game finishes.

Check the two game IDs against the decoded report before you compare scores.
Use `score.1.home_team` to interpret the live board. Use `postgame.1.meta.homeSide` to interpret the captured box score.
A value of 1 identifies the left side. A value of 2 identifies the right side.
Both displays must identify the same winner. The home team can occupy a different side on each display.

See the [file watcher](https://github.com/matt-gree/ProjectRioStreamHelper/blob/d2c6475b436a6422aa530db9797f72ab5d313aa2/server/postgame/watch.py),
[automatic capture](https://github.com/matt-gree/ProjectRioStreamHelper/blob/d2c6475b436a6422aa530db9797f72ab5d313aa2/server/postgame/capture.py)
and [board states](https://github.com/matt-gree/ProjectRioStreamHelper/blob/d2c6475b436a6422aa530db9797f72ab5d313aa2/server/boards.py).

## Check a new game before cleanup

Use the source checkout for this procedure. The public offline beta does not include the finish check.
Use Node.js 22 or later. Prepare the [practice setup](../suite/runner/README.md#rebuild-the-practice-setup-from-source).
Use a new output folder. Keep its contents private.

1. Choose a new profile path. Use an existing private parent folder and a name that starts with `rio-plan-`.
2. Stop the test instance of Stream Helper. Set scoreboard 1 to use the new profile. Enable automatic capture.
3. From the repository root, run the command below. Set `RIO`, `DISC`, `SETUP` and `PROFILE` to absolute paths. Set `PORT` to the local Stream Helper port. On Linux, add the [runtime options](../suite/runner/LINUX.md#select-the-runtime).

```sh
node suite/runner/play.cjs --plan suite/plans/nine-plays.json \
  --rio "$RIO" --disc "$DISC" --setup "$SETUP" --out run-one \
  --profile-dir "$PROFILE" --prsh-port "$PORT" --report --verify-prsh-finish
```

4. Start Stream Helper when the runner prints **Ready for a local HUD watcher**. The runner waits up to 60 seconds for the local scoreboard.
5. Compare `run-one/review.json` with `run-one/board-review.json`. Require **VERIFIED** in both files.

The runner keeps the profile until the finish check returns or times out.
An incomplete or incorrect scoreboard fails the combined check. It does not change a verified game result.
The runner deletes its temporary profile. The private report stays in the output folder.
Remove the private report after the comparison.

## Check a retained report

1. Start Stream Helper on the test computer. Point scoreboard 1 at the current Rio profile. Enable automatic capture.
2. Use the [game runner](../suite/runner/README.md) with `--report`. Require a verified offline game. Keep the local Stream Helper instance open.
3. Run the command from the repository root. Set `FINAL` to the absolute path of this game's `decoded.private.json`. Set `PORT` to the local Stream Helper port.

```sh
node tools/watch_prsh_finish.cjs --final "$FINAL" --port "$PORT"
```

The checker reads only `score.1` and `postgame.1` from the local state API. It allows ten seconds for automatic capture.
It sends no game data. The output omits player names, identifiers and file paths.

| Exit | Result | Interpretation |
| --- | --- | --- |
| 0 | VERIFIED | The board and automatic box score match the local game and both run totals. The score lists away first. |
| 1 | REJECTED | The input or evidence failed a check. Check the version, game, team order and totals. |
| 2 | INCOMPLETE | The checker could not confirm a settled board and capture. Keep this result separate from a score mismatch. |

A completed game can have an incomplete capture if the profile closes before Stream Helper processes the file.
Preserve the original result. Label a replay of saved data separately.
Check the [live pitch samples](../suite/runner/PEERS.md) separately.
This procedure cannot certify a broadcast image, an OBS scene or a second computer.

## Watch a NetPlay finish

Use the source checkout and Node.js 22 or later on each computer.
Enable automatic capture for scoreboard 1. Set `PORT` to the local Stream Helper port.
To check the API field types, run this optional command from the repository root.

```sh
node tools/live_game.cjs check --port "$PORT"
```

Read the results for `score.1` and `postgame.1` separately.
`PENDING` can mean an idle board. `UNREACHABLE` means the request failed.
`INVALID` or `DIFFERENT` means the response or its field types failed a check.
`MATCH` confirms field types only.

1. Start the [board watcher](attach-pad.md#arm-and-finish) before pitch one. Keep it running.
2. Confirm the opening on both computers. Start the command below while the game is active.
   Use the absolute monitor output path for `MONITOR_OUT`.
   Set `STATS_DIR` to the same absolute `StatFiles/MarioSuperstarBaseball` path as the monitor.
   Rio can create the last folder during the game.

```sh
node tools/live_game.cjs finish --run "$MONITOR_OUT" --stats-dir "$STATS_DIR" --port "$PORT"
```

3. Check for the message that the active scoreboard matches the admitted game.
   Keep Stream Helper open. Do not start another game.
4. Wait for the finish check to exit. Require `VERIFIED` on each computer.
   [Project the board log](attach-pad.md#compare-the-projected-prsh-captures) on each computer.
   Continue at step 5 of the [paired check](#check-saved-data-from-two-computers).

The helper requires an active scoreboard for the admitted game.
It replays both HUD phases of each pitch with the pinned controller logic.
It compares the review and the projected final with the replay and the local Rio report.
It stops waiting for a review after 65 seconds without HUD log growth or 30 minutes from arming.

After the replay passes, the helper checks the board and automatic box score for 120 seconds.
Both states must match for at least the last two seconds.
If the board leaves **Final** during a sample, the check fails even if **Final** returns.
The helper waits 200 milliseconds between pairs of requests. Each request can take up to 900 milliseconds.
Changes between samples or after the last sample can go undetected.

A pass creates one local `finish.projected.json`. The helper never replaces an existing receipt.
It keeps the API responses in memory. A local pass covers the finish only.
The paired check still requires complete board samples and field maps.
Keep any `STOP` or `INCOMPLETE` result. A later manual snapshot cannot establish that the board stayed at **Final**.

## Check saved data from two computers

Use this check after one shared NetPlay game. It joins the live phases, field maps and final scores from both computers.
The pair check makes no network requests. Run the commands from the repository root.
Keep decoded reports, watch logs and finish states on the computer that made them. Compare only the projected files.
For existing automatic receipts, start at step 5. Use steps 1 through 4 for a manual snapshot.

1. On each computer, follow [Arm and finish](attach-pad.md#arm-and-finish) and [project the board log](attach-pad.md#compare-the-projected-prsh-captures).
   The monitor folder then holds `final.projected.json`, `hud.projected.jsonl` and `board.projected.jsonl`.
2. Wait until scoreboard 1 shows **Final**. Keep Stream Helper open, and do not start another game.
3. Set `PORT` to the local Stream Helper port. Set `LOCAL` to a private folder outside the monitor folder. Save both finish states there.

```sh
curl --fail --silent --show-error "http://127.0.0.1:$PORT/api/v1/state?key=score.1" --output "$LOCAL/score.json"
curl --fail --silent --show-error "http://127.0.0.1:$PORT/api/v1/state?key=postgame.1" --output "$LOCAL/postgame.json"
```

4. Set `FINAL` to this game's original decoded report and `MONITOR_OUT` to the monitor folder. Create the finish receipt on the same computer.

```sh
node tools/prsh_pair.cjs project-finish "$FINAL" "$LOCAL/score.json" "$LOCAL/postgame.json" "$MONITOR_OUT"
```

   The command checks the game ID, sides and scores against the original report. It also checks that the projected final came from that report.
   It writes `finish.projected.json` only if every check passes. It never replaces a receipt.
5. Copy only these four files from each computer into its own folder in a private workspace:
   `final.projected.json`, `board.projected.jsonl`, `hud.projected.jsonl` and `finish.projected.json`.
6. Run the check with the plan from the game.

```sh
node tools/prsh_pair.cjs --projected game-plan.json computer-a computer-b
```

The receipt holds the hashed game ID, a hash of the projected final, the scores and the side of the home team on each display.
If the board supplied all 18 character names, it also holds one fingerprint for each roster slot. It holds no names, native game IDs or paths.
Hashes are not encryption. Someone can guess a character name or a short game ID and compare hashes. Keep the projected files private.
Receipts are not signed. The check detects a stale or mismatched receipt, but not one that someone wrote by hand to match.

Without `--projected`, the command reads the older raw file names. Use that form only for evidence that is already on one computer. Do not copy raw reports to use it.

| Exit | Result | Interpretation |
| --- | --- | --- |
| 0 | VERIFIED | Every live phase and field map matches. Both boards and box scores match the same game and final score. |
| 1 | STOP | Evidence conflicts, is reused or cannot be read. Inspect the first issue. |
| 2 | INCOMPLETE | A file, phase or settled final score is missing. This is not a pass. |

The result gives the away score first. It omits names, game IDs and file paths.
The [live check](../suite/runner/PEERS.md#read-the-result) compares both samples with the same pitch.
At pitch end, Stream Helper can already show the runs from that play.
The checker accepts the pre-play score or the full score with those runs.
It rejects a different count, half, inning, occupied base or roster slot.
The last live sample can still show the score before a walk-off.
The finish receipt always requires the winning run on the board and in the box score.

`finalRoster` has its own result because saved character names are optional:

- `MATCHED`: both final boards list the same character names in each roster slot.
- `NOT_COMPARED`: only this computer supplied all 18 names.
- `NOT_OBSERVED`: this board did not supply all 18 names, or its finish check did not pass.
- `DIFFERS`: the names conflict. The overall result is `STOP`.

The check rejects duplicate runner slots in the decoded reports. The live board log records only occupied bases.
It cannot show which runner the board displayed, or a change of names or icons during a pitch.
It cannot detect swapped rows for identical characters when their positions also match.
Every result lists these limits in `notChecked`. The check cannot prove that the folders came from different computers.

## Compare saved board images

Save a lossless PNG of the board at a fixed size. Review it by eye, then keep it as the baseline.
For each later check, load the same game state and save another PNG at the same size.

```sh
node tools/prsh_visual.cjs --baseline board-good.png --current board-new.png --out board-review.html
```

`MATCH` (0) means every visible pixel is the same. `DIFFERENT` (1) gives the changed pixel count and area.
`INCOMPLETE` (2) means the images cannot be compared. The check has no tolerance, so animation and video backgrounds cause differences.
Open the optional page to review both images and their difference. The page contains the full images. Keep it private.

A match cannot show that the baseline is correct or that an image came from a particular game.
Identical icons look the same after a swap. Check their roster slots in the saved data.
