# Test a three-inning plan

Use this private candidate for offline practice. Keep the files together.
Use Node.js 22 or later, official Project Rio 2.3.2 and your US GYQE01 ISO.

## Check and extract the ZIP

Open a terminal in the download directory. Use the name of your ZIP in the command below.
Compare the SHA-256 value with the value supplied with the download. Stop if the values differ.

- macOS: `shasum -a 256 "Rio-practice.zip"`
- Linux: `sha256sum "Rio-practice.zip"`
- Windows PowerShell: `Get-FileHash -Algorithm SHA256 -LiteralPath "Rio-practice.zip"`

Extract the entire ZIP to a writable folder. Open a terminal in the extracted `Rio-practice` directory.
Check each extracted file against `SHA256SUMS`. Stop if any file fails or is missing.

- macOS: `shasum -a 256 -c SHA256SUMS`
- Linux: `sha256sum -c SHA256SUMS`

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

## Pick a plan

- Use `plans/contact.json` for a recorded two-controller game. Expect six checks, 86 pitches and a 2–0 score.
- Use `plans/nine-plays.json` for a live test. The runner reads the current pitch before it moves each controller.
  Expect nine checks, 75 pitches and a 1–0 score.
- Use `plans/reordered.json` to test another order. This builder export has 12 steps.
  Top 1 includes a called strike, a swinging strikeout and a run from four walks.
  Check each step in `review.json`.
- Save another plan in the [builder](https://mssb.coltonjbradshaw.com/developer/gameplay-tests/).
  Use the offline baseline fixture. Check the IDs in [the guide](runner/README.md).
  Only a subset of the catalog has controller scripts.
- To work without a website, copy `plans/nine-plays.json` to a new file outside the kit.
  Move complete objects within a half's `steps` list. Keep each play ID with its script.
  For example, move the last two steps in Top 1 to the start. The order becomes
  `miss`, `swing-k`, `take`, `looking`. Keep the six halves in order.
  Save the file as UTF-8 JSON. Run the preflight on that file.

## Check and play

Close Rio. Check the plan and practice setup first.

```sh
node runner/play.cjs --check --plan plans/nine-plays.json
```

Use your chosen plan path. Require **Practice setup checksum matches**.
The check reads the extracted kit. It does not read the Rio app or ISO or start a game.

On macOS, open **Run plan.command** and select the plan.
On Windows, use PowerShell from this folder. Replace both paths.

```powershell
node runner/play.cjs --plan plans/nine-plays.json --rio "D:\Rio\Project Rio.exe" --disc "D:\Baseball\GYQE01.iso" --out game-1
```

On Linux, use the [isolated runtime instructions](runner/LINUX.md). Use a fresh output folder each time.
Leave the controls alone. Read `review.json` after Rio closes.
Only VERIFIED confirms every scheduled play. A preflight, a simulation or a final score alone cannot do this.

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

## Private NetPlay research

The [paired controller procedure](runner/NETPLAY.md) is experimental.
Check both lobby screens before play. The offline tests do not qualify NetPlay.
The launcher does not start NetPlay or record video. Do not share your game, profile, decoded reports or HUD files.
