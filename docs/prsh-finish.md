# Check the final score in Stream Helper

Use this check for one offline three-inning game in Project Rio 2.3.2 with stock Project Rio Stream Helper 2.1.0.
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
