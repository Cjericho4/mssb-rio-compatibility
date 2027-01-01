# Test a three-inning plan

**Automated execution (beta)** runs offline only. Use Node.js 22 or later, official Project Rio 2.3.2 and your own US `GYQE01` ISO.
Close Rio. The scripts use a temporary profile and control both teams with video off.

## Pick a plan

1. Open the [test builder](https://mssb.coltonjbradshaw.com/developer/gameplay-tests/). Keep **Swings and bunts**.
2. Select **Build test plan**, then **Save plan and show commands**.
3. Put `mssb-three-innings-v1.json` in the repository’s `suite` directory. Open a terminal there.

The checkout includes the same script in `plans/contact.json`. To skip the browser, use that path for both `--plan` arguments.

## Prepare the practice game once

Run this command from `suite` before the first game.

```sh
node runner/setup.cjs
```

Setup checks one [Project Rio source file](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp) from GitHub.
It builds `runner/practice.txt` locally. It does not read your game or profile.
For offline setup, save the raw file on another computer. Run `node runner/setup.cjs --source "path/to/MSB_GenerateQuickMatchSetupGeckoCode.cpp"`.

## Check and play

```sh
node runner/play.cjs --check --plan "mssb-three-innings-v1.json"
```

Require **Practice setup checksum matches**. If the check says **Plan check only**, run setup first.
For the default plan, expect six plays and **Plan matches the contact reference**.
This check does not start Rio or read the app or disc.

Replace both paths below. Use `ProjectRio.app` on macOS or `Project Rio.exe` on Windows.
On Linux, follow the [Linux instructions](runner/LINUX.md). Use the extracted AppImage folder and add `--linux-image "LOCAL_IMAGE_ID"`.
Use a new output folder for each run.

```sh
node runner/play.cjs --plan "mssb-three-innings-v1.json" --rio "PATH_TO_RIO" --disc "PATH_TO_US_ISO" --out "run-1" --report
```

Leave the controls alone. After Rio closes, read `run-1/review.json`.
Require the status **VERIFIED** to confirm all scheduled plays. The default reference game had 86 pitches and a 2–0 score.

For **Compare**, use the `decoded.private.json` files from two distinct runs of the same plan.
Keep both files local. The `--report` option saves this private report.
If you only need the play results, omit `--report`. On macOS, you can also open **Run plan.command** and select the plan.

## Try another script

- Use the offline baseline in the [builder](https://mssb.coltonjbradshaw.com/developer/gameplay-tests/).
  Choose [supported plays](runner/README.md#run-a-different-plan-with-live-timing). Use the saved filename in both commands.
- Use `plans/nine-plays.json` for live timing. The scripts read each pitch before they move the controllers.
  The reference game had nine checks, 75 pitches and a 1–0 score.
- Use `plans/reordered.json` to test another order. This builder export has 12 steps.
  Top 1 includes a called strike, a swinging strikeout and a run from four walks.
  Check each step in `review.json`.
- To edit a plan offline, make a copy of `plans/nine-plays.json`.
  Move complete objects within a half’s `steps` list. Keep each play ID with its script.
  For example, move the last two steps in Top 1 to the start. The order becomes
  `miss`, `swing-k`, `take`, `looking`. Keep the six halves in order.
  Save the file as UTF-8 JSON. Run the preflight on that file.

## Repeat a live plan

Use `node runner/streak.cjs run` with the same flags as `play.cjs`.
Select a new output folder for the series. The command stops on the first failure.
Keep `series.json` from all three computers. Do not combine separate attempts.

```sh
node runner/streak.cjs compare plans/nine-plays.json mac/series.json linux/series.json windows/series.json
```

The check requires five consecutive launches per computer. It compares all scheduled plays, controller actions,
outcomes and player credits. Inspect `strictEventMatch` separately. Live pitch details can differ.
Use [the 15-game contact check](runner/README.md#qualify-the-contact-plan) for the recorded plan.
Keep the first five attempts on each system. Do not replace a failed attempt.
Use [the Stream Helper checks](runner/PEERS.md) for a separate broadcast verdict.

## Limits

The runner supports 12 scripted plays. The three reference plans cover 11. Foul contact is experimental.
The supplied practice setup uses fixed teams. It does not install your mods or start a network game.
Keep automated runs out of league games. Check NetPlay and live streams separately.
Do not share your game, profile, decoded reports or HUD files.

## Check and extract the ZIP

This [published ZIP](https://mssb.coltonjbradshaw.com/files/rio-practice-0.1.0-beta.1.zip) is optional.
It uses the [tested controller revision](https://github.com/Cjericho4/mssb-rio-compatibility/tree/c4b2a4eafd2afb0d4f55391dd0d22159d9fab825/suite).
It omits the experimental NetPlay controller. Setup generates the practice file locally.

Open a terminal in the download directory.
Check the [SHA-256 value](https://mssb.coltonjbradshaw.com/files/rio-practice-0.1.0-beta.1.zip.sha256). Stop if it differs from `5ee24cc50f31d22d4b04c65e561f79486572b304ce555829f8359c9284352af4`.

- On macOS, run `shasum -a 256 "rio-practice-0.1.0-beta.1.zip"`.
- On Linux, run `sha256sum "rio-practice-0.1.0-beta.1.zip"`.
- In Windows PowerShell, run `Get-FileHash -Algorithm SHA256 -LiteralPath "rio-practice-0.1.0-beta.1.zip"`.

Extract the entire ZIP to a writable folder. Open a terminal in the extracted `Rio-practice` directory.
Check each extracted file against `SHA256SUMS`. Stop if any file fails or is missing.

- On macOS, run `shasum -a 256 -c SHA256SUMS`
- On Linux, run `sha256sum -c SHA256SUMS`

In Windows PowerShell, run these commands. Expect **All files match SHA256SUMS**.

```powershell
& {
    $entries = @(Get-Content -LiteralPath "SHA256SUMS" -ErrorAction Stop)
    if ($entries.Count -eq 0) { throw "SHA256SUMS is empty" }
    foreach ($entry in $entries) {
        $expected, $file = $entry -split "  ", 2
        $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $file -ErrorAction Stop).Hash
        if ($actual -ne $expected) { throw "Checksum differs for $file" }
    }
    Write-Output "All files match SHA256SUMS"
}
```

Use the extracted `Rio-practice` folder in place of `suite` for [setup and play](#prepare-the-practice-game-once).

### Rebuild the published ZIP

Use a full Git checkout at [tag practice-v0.1.0-beta.1](https://github.com/Cjericho4/mssb-rio-compatibility/releases/tag/practice-v0.1.0-beta.1).
Check that `git rev-parse HEAD` prints `64e1509bd5d9431dd291f0c8eb21e151efbb0380`.
The bundle includes the documentation from that checkout. Keep the files unchanged.
From the repository root, choose an unused output path.

```sh
python3 suite/runner/bundle.py --beta rio-practice-0.1.0-beta.1.zip
```

Compare the printed SHA-256 value with the published value above.
