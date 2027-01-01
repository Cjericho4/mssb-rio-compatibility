# Check Project Rio reports and PRSH

Use Node.js 22 or later and Rio 2.3.2. Run each command from the extracted `Rio-practice` folder or the source `suite` folder.
Keep the plan, reports and logs private. Use a new output path for each game.
Keep the logs outside the kit and the temporary Rio profile.

## Capture one scoreboard

Use the local PRSH HUD source for scoreboard 1. Check the loopback port.
Start the watcher before pitch one. Use the same saved plan on each computer.

```sh
node watch.cjs plans/contact.json /tmp/rio-plan-one/HudFiles/decoded.hud.json board-one.jsonl 5260
```

Use the actual paths and port. Use the same argument order in PowerShell.
The watcher reads the local score.1 endpoint. It never sends controller input.
It saves the last sample in each phase. A missed HUD phase stops the capture.
At a possible finish, the watcher requests a board update immediately.
If the results screen follows a live sample from the same game and phase, the watcher keeps that live sample.
The field `resultsScreenSeen` identifies this transition. The results screen alone cannot supply a live sample.
It waits for the HUD folder to appear. It stops when that folder disappears.
For a persistent profile, leave the watcher running after the last play.
It stops after 65 seconds without a new HUD phase. Then check that the log includes the last phase.
Record the exit status and any error output. Investigate each nonzero exit.
On Windows, record the Node exit code separately from the PowerShell exit code.
After Ctrl+C, PowerShell can return 1 even when Node returns 0.
The watcher records samples. Use the peer check to verify them.
For an automatic NetPlay finish receipt, keep Stream Helper open through the separate 120-second finish check.

The watcher accepts v1 plans and ordered v2 plans.
It prints all plays for the half. Dots separate the play IDs in the log.
For manual play, replace the plan on each computer before the next half starts.
Keep the game settings, current half and completed halves unchanged.
Save the final plan for verification. Edits do not change a running controller movie.

## Check one offline game

Start the watcher first. Use a new absolute profile path for each game.
Add the following options to the [runner command](README.md) for your platform.

```sh
--profile-dir /tmp/rio-plan-one --prsh-port 5260 --report --keep-hud --out run-one
```

Use only one `--out` option. Start PRSH on the new HUD path when the runner creates the directory.
The runner waits up to 60 seconds for a local scoreboard response.
A response does not confirm the HUD source. Check that source in PRSH.

```sh
node runner/peers.cjs --single plans/contact.json run-one/decoded.private.json board-one.jsonl run-one/hud.private.jsonl
```

Use a decoded final with `Netplay: 0` for this one-machine check.
Omit the HUD path for a pitch-start check.

## Check two captures from one game

Use the decoded final and watcher log from each computer.
For field maps, also save the decoded HUD phases on each computer.
Use the runner HUD log or start this optional recorder before the HUD file exists.
Stop the recorder with Ctrl+C after the last phase.

```sh
node runner/peer-hud.cjs /path/to/HudFiles/decoded.hud.json fields-a.jsonl
```

Use one line per HUD phase. Keep each pair of reports and logs in machine order.
Use the two HUD logs as the last two arguments. Omit both for a pitch-start check.

```sh
node runner/peers.cjs game-plan.json final-a.json board-a.jsonl final-b.json board-b.jsonl fields-a.jsonl fields-b.jsonl
```

Both finals must have `Netplay: 1` and the same game ID.
The checker rejects repeated paths and links to the same file.
Keep independent captures. The checker cannot identify a copied file or prove where a log came from.

## Read the result

- `VERIFIED` (0) covers the scope shown in the result.
- `INCOMPLETE` (2) means a required input or observation is missing.
- `STOP` (1) means the evidence conflicts or cannot be read. Inspect the first issue.

When you supply HUD paths, the source check requires the full board state at each pitch start and end.
It also requires all 18 positions in every PRSH and HUD phase, including the final phase.
The result shows the available match counts. A missing required value gives `INCOMPLETE`.
A conflicting value gives `STOP`.
Omit the HUD paths for a pitch-start check if the capture lacks end fields or phase maps.
The checker still rejects conflicts in the supplied end fields.

Check the score in away, home order. Pitch numbers start at 1. HUD phase keys start at 0a.
The final check tracks runners, scorers, batting rotation and pitching changes by team and roster slot.
The batting order shows the observed cycle. The report cannot prove the intended lineup.
For each pitch, compare the start (`a`) and end (`b`) samples with the same event.
Both samples must match its inning, half, outs, balls, strikes, occupied bases, batter slot and pitcher slot.
The start score must match the score before the play.
The end score can show the score before the play or the full score after it.
The checker verifies the next event's score against the runners who scored.
For the last pitch, it uses the verified final score instead. This includes a walk-off.
An intermediate run total fails. A valid end sample cannot confirm when the display changed.
Check the final scoreboard and automatic box score separately.
The checker uses the PRSH home side for reversed scoreboards. Older logs assume the away score is on the left.

The HUD check validates all 18 slots, both field maps, pitching and catching positions,
recorded fielders and position totals. It compares each map with the corresponding PRSH map.
The logs omit runner names. They cannot confirm runner identity on the board.
Check the game, both OBS previews, animations and planned plays separately.
Game and code hashes show agreement only. They cannot establish online eligibility.
