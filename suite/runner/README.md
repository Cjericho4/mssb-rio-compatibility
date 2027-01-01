# Run a three-inning plan in Project Rio

Start with [one game](../START%20HERE.md). In the [builder](https://mssb.coltonjbradshaw.com/developer/gameplay-tests/), select **Swings and bunts**, **Build test plan**, then **Save plan and show commands**.
Save the plan in the repository’s `suite` directory. Run the commands from that directory.
Use `--report` to save `decoded.private.json` for **Compare**. Keep the file local.

**Automated execution (beta)** runs offline only.
Use Node.js 22 or later, official Project Rio 2.3.2 and your own US `GYQE01` ISO.
Close Rio. Run `node runner/setup.cjs` once before the first preflight.
See [setup instructions](../START%20HERE.md#prepare-the-practice-game-once) for the local file option.

| Test | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Six-play contact plan | Fixed inputs | Fixed inputs | Fixed inputs |
| Nine-play plan and other supported scripts | Local DSU controllers | Live timing | Live timing |

The runner uses a fresh profile, two controllers, single-core emulation and the Null video backend.
It requests 3× speed. It does not record video or use a NetPlay account.
On Windows, the launcher does not block network access at the OS level.

The source checkout also has an [experimental solo home run replay](../../docs/plate-experiments.md#replay-the-solo-home-run).
Use `--experimental --plan plans/experimental-homer.json` with `runner/play.cjs`.
Compare those games with `runner/check-homer.cjs` and their `review.json` files.
The commands below apply to the six-play contact plan.

## Check the contact plan

The default [Swings and bunts](https://mssb.coltonjbradshaw.com/developer/gameplay-tests/?plan=slap,charge,forced-run,bunt,forced-run,take) export is `mssb-three-innings-v1.json`.
The checkout includes the same plan as `plans/contact.json`. Use that unchanged file for the reference checks below.
The **Contact tracking** preset tests a different script.

Use two games per system to reproduce the original six-game study.
For [candidate qualification](#qualify-the-contact-plan), keep five new games per system.

### Verified reference games

We ran this plan twice each on Windows, macOS and Linux.
The visitors won **2–0** in all six games.
Each game produced 86 pitches, 172 HUD updates and the same 18 player records.
The numeric results matched. [Nine contact values used different number formats](#why-the-original-event-hashes-differ).

| Half | Play | Pitch numbers | Result in every game |
| --- | --- | --- | --- |
| Top 1 | `slap` | 1 | A fielder caught the visiting DK’s uncharged hit. |
| Bottom 1 | `charge` | 8 | The home DK hit a single with full charge. |
| Top 2 | `forced-run` | 18–33 | Four walks scored the visitor in slot 3. Slot 6 earned the RBI. |
| Bottom 2 | `bunt` | 43 | The batter in slot 4 bunted for a single. |
| Top 3 | `forced-run` | 53–68 | Four walks scored the visitor in slot 1. Slot 4 earned the RBI. |
| Bottom 3 | `take` | 78 | The batter in slot 8 took a strike. The game ended after pitch 86. |

Pitch numbers start at 1. Roster slots start at 0.
For pitches 1 and 8, each team used DK in slot 0 against the opposing DK in slot 0.
Rio recorded two strikes with the same pitch type (`Charge`), charge type (`Slider`), speed (138) and strike zone position (−0.0363892).
The visiting DK had zero swing charge. The home DK had a swing charge of 1.

This result covers one lineup and one recording on stock Rio.
It does not cover other plans, custom Gecko or REL builds, graphics, NetPlay, Stream Helper or OBS.

### Preflight

Run the preflight on each computer.
If you use the optional ZIP, [check its contents](../START%20HERE.md#check-and-extract-the-zip) first.

```sh
node runner/play.cjs --plan plans/contact.json --check
```

Expect six plays and **Deterministic controller movie**.
Require **Practice setup checksum matches**.
Require **Plan matches the contact reference**.
Check that all three computers print the same input, plan and emulation settings hashes.
Stop if the file is missing, the checksum fails or the runner selects live timing.
The preflight requires `runner/practice.txt` in the extracted ZIP. It also checks any file you supply with `--setup`.
In a source checkout without a setup file, the preflight checks the plan only.
This command does not launch Rio or check the installed app or disc.

| Input | SHA-256 check |
| --- | --- |
| `plans/contact.json` | `154f1f89aa05f72f7fc17b41ac6f3e2d7211c860772c4e53efd7268a61368cfa` |
| `runner/practice.txt` | `569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87` after line ending normalization |
| Controller movie | `deb879c32b304438fffe4d9c9b530f4fa86f18e16053e428c6802d087f76e04d` |
| Emulation settings | `ede1f77b8af3df399ddd2c81504dd83c9fea4ba270261d0d28309475e755bb67` |

The runner selects playback by the six ordered play IDs, one per half, with no separate procedures.
The reference check also requires the exact plan file. Even a change in JSON spacing changes its hash.

Rio reads each controller state when the game polls that pad, starting at boot.
The runner builds the Dolphin movie (DTM) from `runner/contact-inputs.json`.
It fixes the starting clock and supplies neutral inputs after the last action.
The host clock does not schedule the swings.
If the inputs end before the report, Rio pauses and the runner stops after a timeout. The same input can still produce a different game.
Use the comparison below to check the resulting events and player records.

## Start two games per system

Use a new output folder for each launch. Do not touch the controls.
Read `review.json` after each run. Wait for Rio to close before you start the next game.
Use Ctrl+C to cancel. Keep a stopped attempt separate from completed runs.

### Windows

In PowerShell, set the paths to the official executable and your ISO.
The launcher checks the SHA-256 of the Windows executable.
Use the official build with hash `b2a5927950c714f61725ef5f31f78e2c68b776c93f18ccdd764fcc86f449b7b1`.
The contact test needs no additional controller adapter.

```powershell
$Rio = 'C:\Rio\Project Rio.exe'
$Disc = 'D:\Baseball\GYQE01.iso'
Get-FileHash -Algorithm SHA256 -Path $Rio, 'plans/contact.json', 'runner/practice.txt'
node runner/play.cjs --plan plans/contact.json --rio $Rio --disc $Disc --out windows-1
```

After the first pass, run the last command again with `--out windows-2`.

### macOS

Double-click **Run plan.command** and select `plans/contact.json`.
Select the app and ISO if prompted. Repeat once. The launcher creates separate folders under **Runs**.

For named output folders, use Terminal instead. Adjust the app and ISO paths.

```sh
shasum -a 256 plans/contact.json runner/practice.txt
node runner/play.cjs --plan plans/contact.json --rio "$HOME/Desktop/ProjectRio.app" \
  --disc "$HOME/Desktop/Mario Superstar Baseball (US).iso" --out mac-1
```

After the first pass, repeat the game command with `--out mac-2`.

### Linux

Use [the Linux setup](LINUX.md) to select the extracted AppImage and local container image.
Run the contact command twice. Use `linux-1` and `linux-2` for the output folders.

## Check one game

A completed contact movie run writes `review.json` and `repeat.json`.
A **VERIFIED** review confirms that the scheduled plays occurred in that game.
Compare one receipt with the saved reference. Adjust the folder name.

```sh
node runner/check-contact.cjs --single windows-1/repeat.json
```

Require **VERIFIED** and scope `single baseline check`.
The field `strictOriginalEventMatch` is null because there is no second receipt to compare.
This check does not certify a new cross-platform test.

## Qualify the contact plan

Run the contact plan five times on each system. Use a new output folder for each launch.
Stop on the first failure. Keep all attempts. Copy each `repeat.json` into its own folder.
Run the following command with all 15 paths on the same computer.

```sh
node runner/check-contact.cjs --qualification mac-1/repeat.json mac-2/repeat.json mac-3/repeat.json mac-4/repeat.json mac-5/repeat.json linux-1/repeat.json linux-2/repeat.json linux-3/repeat.json linux-4/repeat.json linux-5/repeat.json windows-1/repeat.json windows-2/repeat.json windows-3/repeat.json windows-4/repeat.json windows-5/repeat.json
```

Require **VERIFIED**, five receipts per system and `numericEquivalent: true`.
This command checks the baseline and distinct launch IDs in the supplied files.
It cannot detect omitted attempts or prove which computer created a file.
Keep the launch log. The six-game comparison below covers the original study only.

## Compare all six games

Send only each run’s `repeat.json` to the computer that will compare the games.
Keep each file in its own folder. Use the following names or adjust the paths.
The builder’s **Compare** step needs full Rio reports. Use this command for the six receipts.

```sh
node runner/check-contact.cjs mac-1/repeat.json mac-2/repeat.json windows-1/repeat.json windows-2/repeat.json linux-1/repeat.json linux-2/repeat.json
```

Require exit code 0, **VERIFIED**, scope `cross-platform contact replay` and `numericEquivalent: true`.
Check the counts for `darwin`, `win32` and `linux`. Each platform needs at least two distinct launches.
A duplicate launch ID fails the check. Each platform must use one consistent number format.

The reference check validates all six plays, their pitch ranges, both DK controls and both scorers.
It requires the two DK pitches to match in pitch type, charge type, speed and strike zone position.
It checks each receipt against one of the two verified fingerprints in `runner/contact-baseline.json`.
The checker sorts object keys recursively and preserves array order before computing SHA-256.
Each fingerprint covers the entire receipt except `platform` and `runId`.
This includes the plan, setup, controller input, settings, every ordered event hash and all 18 slot hashes.
An unknown event hash or a changed fingerprint stops the check.

On **STOP**, keep the evidence. Inspect the reported difference before starting another set.
Do not substitute an old receipt for a failed attempt.

## Why the original event hashes differ

For the reference games, the check returned `numericEquivalent: true` and `strictOriginalEventMatch: false`.
It compared the parsed event values, including the original strings.
Windows and macOS wrote a comma between the thousands and hundreds digits.
Linux used plain digits. The differences occurred in three quoted integers on each of pitches 1, 8 and 43.
The fields were `Horiz Angle`, `RNG1` and `RNG2` under `Pitch.Contact`.
All other event values and all player records matched.

For a strict comparison that preserves the original strings, run this separate diagnostic.

```sh
node runner/repeat.cjs mac-1/repeat.json mac-2/repeat.json windows-1/repeat.json windows-2/repeat.json linux-1/repeat.json linux-2/repeat.json
```

With the reference receipts in that order, this diagnostic exits with code 1 at run 5, pitch 1.
That is the first Linux receipt. A difference in pitch details alone does not identify the cause.
Use the reference check above to confirm that the difference matches a verified format.

### Reproduce the number format check locally

The reference check needs no private report.
To repeat the number format check, add `--report` to one of the six game commands before you run it.
Keep that game’s receipt in the six-file set. Compare on the computer that created the report.
This example uses the first Mac launch as the reference.

```sh
node runner/locale.cjs mac-1/decoded.private.json mac-1/repeat.json mac-2/repeat.json windows-1/repeat.json windows-2/repeat.json linux-1/repeat.json linux-2/repeat.json
```

Never transfer `decoded.private.json`. Exchange only receipts and hash comparisons.
Remove the temporary decoded report after inspection.

The reference check uses these steps.

1. Check the practice setup and match the unmodified reference to one receipt, including every pitch and player slot.
2. Validate seven quoted unsigned 16-bit contact integers from 0 through 65535.
   These fields are `Frame of Swing Upon Contact`, `Ball Power`, `Vert Angle`, `Horiz Angle`, `RNG1`, `RNG2` and `RNG3`.
3. Make two copies of the events in memory. Write those fields with plain digits in one copy.
   In the other, insert a comma before the last three digits of values of 1000 or more.
   Preserve every other value.
4. Compare each complete event list and every ordered pitch hash with one of the two copies.
   Require the same score, pitch count, outcomes, contact controls and player records.
5. On copies of the receipts, align only the event hashes already proved equivalent.
   Run the strict comparison on those copies. Keep the original files unchanged.

The reference set contained both formats.
The baseline generator saved the event hash and one receipt fingerprint for each format.
The release check accepts only those fingerprints. It does not remove commas from new reports.
Keep the supplied baseline unchanged when you test a new build.

## Read a single result

| Status | Exit code | Meaning |
| --- | --- | --- |
| VERIFIED | 0 | All scheduled plays matched their pitch ranges and the final report passed the game checks. |
| INCOMPLETE | 1 | A play did not occur, a step could not start or a separate procedure remains. |
| STOPPED | 2 | The run failed or the evidence failed a check. Invalid input can stop before an output folder exists. |

A successful preflight also exits with 0. It supplies no game evidence.
A step marked **NOT_OBSERVED** had a different result. **UNTESTED** means the step did not start or finish.
Pitch numbers start at 1. Roster slots start at 0. Use the batting side and slot together.
The three entries in a base list give the slots at first, second and third. A null entry means an empty base.

The runner checks both HUD phases for every pitch. It checks the lineup, batter, pitcher, count, runners,
outs, score, swing and result against the final report. It checks all 18 rows for pitch counts, hits,
home runs, RBI, walks and strikeouts.

## Run a different plan with live timing

On Windows, macOS or Linux, open a half in the [test builder](https://mssb.coltonjbradshaw.com/developer/gameplay-tests/).
Add plays in order. Select **Save plan and show commands**.
A v1 plan has one slot per half. A v2 plan can have multiple steps per half.
The runner uses the play IDs. It does not execute embedded instructions.

Try the [nine-play plan](https://mssb.coltonjbradshaw.com/developer/gameplay-tests/?plan=take.looking.miss.swing-k,scoreless,walk,ball,forced-run,take).
Use `plans/nine-plays.json` or your saved plan. Replace `plans/contact.json` in both the preflight and launch commands.
Select a new output folder.
Expect **Live controller timing**. The runner reads the HUD for each pitch.
On macOS and Linux, it uses two controller pipes. On Windows, it starts a DSU server for two pads.
The server binds an available UDP port on `127.0.0.1` only. It stops with the game.
No external controller driver or account is required.
Host speed can affect swing timing. A live run does not qualify for the contact comparison.

| IDs | Start condition and input |
| --- | --- |
| `take`, `ball` | Start at 0–0. Pitch over the plate or outside. |
| `looking`, `swing-k` | Set up two strikes. Take or miss strike three. Start `looking` with empty bases. |
| `miss` | Start with zero strikes. Swing early. |
| `walk`, `forced-run` | Start at 0–0 with empty bases. Throw four balls or four full walks. |
| `scoreless` | Give this step its own half. Take all pitches. |
| `bunt` | Start with empty bases. Try a second bunt if the first pitch gives no batter result. |
| `slap`, `charge` | Use a timed swing. Check contact and swing charge. |
| `foul` | Start with empty bases. Attempt a late swing at two strikes. This input is experimental. |

Use `forced-run` in one visiting half to plan a lead. The game can omit Bottom 3 if the home team leads.
A tie can require extra innings. This runner stops after three.
It takes strikes to finish a half after the scripted steps. It pitches through empty halves.
If a step cannot start, the runner marks it untested and takes the pitch.

The runner rejects unsupported play IDs, explicit targets, custom fixtures and NetPlay comparisons.
It lists separate procedures without running them. Those plans stay incomplete.
A broadcast label does not start streaming.

## Verify a live series

Use `runner/streak.cjs run` in place of `runner/play.cjs` with the same launch arguments.
Select a new output directory. The runner launches five fresh games in order.
It stops on the first failure. Do not discard a failure or substitute a game from another series.
The run checks the plan hash on each launch. Changes require a new series.
Use a plan with a winning score. This qualification check rejects ties.
It requires one called strike per pitch after the last step until the side retires.

```sh
node runner/streak.cjs run --plan plans/nine-plays.json --rio "ProjectRio.app" --disc "Baseball.iso" --out series-mac
node runner/streak.cjs compare plans/nine-plays.json series-mac/series.json series-linux/series.json series-windows/series.json
```

Use the platform-specific app and ISO paths above. Linux also needs the local image arguments.
Inspect `strictEventMatch` and `eventVariants` separately. Live timing can change pitch details.
A pass covers the scheduled actions, observations, results outside the Pitch object and all 18 statistical records.
It does not certify identical pitch speeds, locations, PRSH displays or online operation.
The comparison checks consistency of the supplied receipts. It cannot authenticate their source.
Use only receipts from launches you controlled. Keep the log of attempts with the results.

Use [the separate PRSH check](PEERS.md) to capture the first game.
Use `--first-prsh-port` for the series instead of `--prsh-port`. Supply `--profile-dir`, `--keep-hud` and `--report`.
Start PRSH when the new HudFiles directory exists. The runner waits up to 60 seconds for the local API.
Only use a fresh, dedicated profile directory. Rio closes and the runner removes this directory after each game.
Keep private reports and HUD files on that computer. Delete the test copies after verification.

## Rebuild the practice setup from source

Use `node runner/setup.cjs` for normal setup. To reproduce the setup with the original C++ generator, start in a checkout without `runner/practice.txt`.
Use Python 3, Git and a C++20 compiler. Run the command from the `suite` directory.
Supply a Project Rio checkout with commit `d9ef8a4808b529c9a022634f98b6d472c1b6e4d3`.

```sh
python3 runner/make_fixture.py /path/to/ProjectRio
```

Use the same `suite` directory for all runner commands.
Use the supplied `plans/contact.json`. Check its hash before testing.
The generator uses Rio's Quick Match code to select Mario Stadium, two manual controllers,
three innings, no mercy and no star skills. The away team has three DKs. The home team has two.
Each team uses its first slot as pitcher and captain. The generator and launcher check the setup hash.

## Inspect a local final report

Add `--report` to a game command only if you need a private decoded final for the builder or a local comparison.
A normal contact comparison uses the saved summaries alone.

```sh
node runner/measure.cjs "mac-1/decoded.private.json"
```

The command sorts object keys and keeps the array order. It calculates three SHA-256 values.

| Field | Data |
| --- | --- |
| events | Every event field, including pitch type, speed and contact |
| outcomes | The event list with the Pitch object removed from each event |
| playerStats | All 18 entries in Character Game Stats |

Keep the decoded report on its original computer. Remove the temporary report after inspection.
