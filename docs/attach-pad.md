# Attach a local practice pad to official Rio

Use Node.js 22 or later, official Rio 2.3.2 and an already configured test player on each computer. Run [the companion](../tools/attach_pad.cjs) from a [source checkout](#run-from-a-source-checkout) or with the [private kit](#run-with-the-private-kit). Use the same choice and the same revision on both computers.

## Run from a source checkout

You do not need the private ZIP. Check out the same commit of this repository on both computers. Set `ATTACH` to the absolute path of `tools/attach_pad.cjs` in that checkout. Add `--source` to every companion command on this page. You can run the commands from any folder.

The companion checks [its source manifest](../tools/attach_pad.sha256) and every file in it before it runs any other repository code. The manifest lists the controller, its dependencies and the nine-play plan. The companion then runs the exact text it checked. It stops if a file is changed, missing or a symbolic link, or if the code asks for a repository file outside the manifest. Windows line endings are accepted. Changes to guides and other files do not matter.

The check detects a changed or mixed checkout. It cannot detect a replaced companion, so get the commit from a source you trust.

### Pair the two computers

Finish [setup](#check-the-controller-paths) on both computers first. Then make a receipt on each one. Set `RECEIPT` to the absolute path of a new file outside the Rio directories.

```sh
node "$ATTACH" receipt --source --side "$SIDE" --rosters-dir "$ROSTERS" --out "$RECEIPT"
```

The receipt contains the side and hashes of the plan, the two installed practice rosters and the controller source. It has no account, address, path or game ID. Exchange the two receipts through your authorized private channel. Set `PEER` to the other computer's file and check it:

```sh
node "$ATTACH" pair --source --side "$SIDE" --rosters-dir "$ROSTERS" --peer "$PEER"
```

Continue only when both computers pass. The source monitor repeats this check before it opens the pad. In source mode it uses the checked plan, so replace `--plan` with the roster and peer paths:

```sh
node "$ATTACH" monitor --source --side "$SIDE" --rosters-dir "$ROSTERS" --peer "$PEER" --hud "$HUD" --stats-dir "$STATS" --out "$MONITOR_OUT"
```

For `project-board`, add `--source` and leave out `--plan`.

A receipt does not prove who made it or that the other pad is running. It does not check the Rio version, the disc or the lobby. You still need every lobby check, the separate arming step and the exchange of `opening.json` after pitch one.

Where this page mentions the kit's **Protect the lobby**, **Set three innings in the lobby** or **Arm the two pads** instructions, use those sections of [the NetPlay guide](../suite/runner/NETPLAY.md). Skip its **Start one local pad** section, which describes a different controller command.

The optional watcher and final peer check are in `suite`. Run those `node watch.cjs` and `node runner/peers.cjs` commands from that folder. They run directly from the checkout without the manifest check.

### Update the source manifest

After you review a change to a listed file, print new hashes to a separate file:

```sh
node tools/attach_pad.cjs pins --source > new-pins.txt
```

Review the difference and replace the contents of `tools/attach_pad.sha256`. Set `sourceDigest` in `tools/attach_pad.cjs` to the value printed in the terminal. If the controller needs a new file, add a line for it to the manifest before you run the command. Then run `node --test tests/attach-pad.cjs`.

## Run with the private kit

Run these commands from the extracted `Rio-practice` folder. Use an absolute path to the companion.

Verify the ZIP SHA-256 before extraction. Use the revision with SHA-256 `0771b43d1be248a83b492f20f06a8fbb2947228bed167e8977f7457ad9850f4c`.
The setup and monitor commands check the exact manifest and all 31 files before use.
The revised controller waits for the local socket to send the neutral state before shutdown.
A successful local send does not prove that the game received the packet.
After a stop, check that the stick has centered and the buttons are released.

Rio handles the accounts and lobby in its own desktop interface. The companion does not read account files. Online Play still uses Rio's normal account validation and lobby browsing requests. The official join protocol passes key data between Rio clients. Use a restricted direct route that admits only the two trusted participants.

## Check the controller paths

Use the test profile's actual directories. On Linux, the controller configuration can be in a separate tree from `GameSettings`, `Rosters`, `HudFiles` and `StatFiles`. Use a dedicated test profile. Attach one local controller per NetPlay computer.
Rio can rewrite controller settings during startup. A profile for the first controller can also clear the mappings of later local controllers.
Keep the native way you normally start this profile. Use `-u` only if that profile already uses an explicit single user directory.

```sh
node "$ATTACH" preflight --config-dir "$CONFIG" --game-settings-dir "$GAMESETTINGS" --rosters-dir "$ROSTERS"
```

Preflight checks paths and file metadata. It confirms that `GCPadNew.ini` is a nonempty regular file. Only Rio can confirm that it contains a valid controller mapping. When the active test profile already maps port 1 to `DSUClient/0/RioPractice` and has both practice rosters, skip setup. Otherwise stop Rio, select a new private setup output directory, and run:

```sh
node "$ATTACH" setup --config-dir "$CONFIG" --game-settings-dir "$GAMESETTINGS" --rosters-dir "$ROSTERS" --out "$SETUP_OUT"
```

Setup adds a uniquely named controller mapping and a `GYQE01r0.ini` containing only the port-1 profile selection. It stops if that game settings file already exists. It creates the `Rosters` directory if absent, adds missing practice rosters and preserves files with the same names. Confirm any existing practice roster in the game UI. Keep the setup journal. Cleanup removes a directory it created only when the directory is empty.

## Start the neutral pad and open Rio

Use a separate new monitor output directory. Set `SIDE` to `away` on one computer and `home` on the other. Set `HUD` to Rio's exact `HudFiles/decoded.hud.json` path and `STATS` to its exact `StatFiles/MarioSuperstarBaseball` directory.

```sh
node "$ATTACH" monitor --side "$SIDE" --plan plans/nine-plays.json --hud "$HUD" --stats-dir "$STATS" --out "$MONITOR_OUT"
```

In source mode, substitute the [source monitor command](#pair-the-two-computers) above for this command.

Wait for `ready.json`. Leave the helper terminal running. Add the `rioArgs` array to the ordinary official desktop launch. Keep the profile choice and its selected Online Player in Rio. The arguments use a loopback-only DSU address and apply for this Rio process. Rio can still save its own UI preferences. Use the dedicated preconfigured test profile if those preference writes are acceptable.

On macOS or Linux, use the executable or AppImage from a separate terminal. With `jq` installed, read only the helper's generated file. Check that the first command succeeds before running the second. Replace the profile options if your ordinary launch uses them.

```sh
jq -e '.rioArgs | arrays | select(length > 0)' "$MONITOR_OUT/ready.json"
jq -j '.rioArgs[] + "\u0000"' "$MONITOR_OUT/ready.json" | xargs -0 "$RIO"
```

Use this form only when the ordinary launch takes no other arguments. If the native launch uses an explicit profile, put its original `-u` and profile path after `"$RIO"` before the generated arguments. On Windows PowerShell, pass the generated arguments as an array:

```powershell
$ready = Join-Path $MonitorOut "ready.json"
$rioArgs = @((Get-Content -Raw -LiteralPath $ready | ConvertFrom-Json).rioArgs)
& $Rio @rioArgs
```

Use the kit's **Protect the lobby** and **Set three innings in the lobby** instructions. In particular, clear **Public Match** every time the host setup opens. Choose **No Game Mode** and verify this in both lobbies. Leave the normal integrity checks enabled. Choose **No Save Data** and leave UPnP, Discord join sharing and streaming off. Use only the expected players and require **Game Status: OK** for both. Each computer uses local controller 1. Assign the away player to in-game port 1 and the home player to in-game port 2. Do not expose the host port beyond the restricted route.

## Arm and finish

If you need a PRSH check, start the kit's watcher on each computer before pitch one. Use a new local log and the port for that computer's PRSH instance.

```sh
node watch.cjs plans/nine-plays.json "$HUD" "$BOARD_LOG" "$PRSH_PORT"
```

Use the kit's **Arm the two pads** procedure. Wait until both operators see the first batter and confirm the registered settings before arming. Away arms first and stays neutral. Home arms second and throws the first pitch. The companion stops if a fresh HUD arrives before arming or a pitch advances before peer confirmation.

For an automatic exchange, [connect both monitors](pad-sync.md) before arming. Follow that guide through confirmation. Do not use both exchange methods.

For a manual exchange, send only the two `opening.json` files through your authorized private channel. Require opposite sides and equal plan and game hashes. Place Home's file into Away's monitor output as `peer.json` first. Then place Away's file into Home's output. Stop both helpers with Ctrl+C if either side reports an error, loses input, shows a menu or desyncs.

The board watcher stops after 65 seconds without a new HUD phase. Count from the end of pitch one to the start of pitch two.
If you need an [automatic finish receipt](prsh-finish.md#watch-a-netplay-finish), start the finish check after both monitors confirm the opening. Keep the board watcher running.

Require a local `VERIFIED` in each `review.json`. The projected HUD and final keep only known gameplay fields, including the nested pitch, contact and roster data used by the verifiers. The companion replaces the native game ID with its hash. It reads only the admitted game's new decoded final and leaves the original game files in Rio. Keep the projected evidence private.

## Compare the projected PRSH captures

After the watcher and companion finish, project each local watch log. The command checks the admitted game, saved plan, HUD phase order and the scoreboard fields present in the log. It replaces the native game ID with the same hash used in the projected final and HUD. It writes a separate new file.

```sh
node "$ATTACH" project-board --run "$MONITOR_OUT" --plan plans/nine-plays.json \
    --board "$BOARD_LOG" --out "$MONITOR_OUT/board.projected.jsonl"
```

An absent sample stays absent, even if the log records the results screen. A missing phase row, a different game, a conflicting value or an unexpected field stops projection. The projection's summary counts local samples. Use the kit's peer check for the verdict.

Keep the original watcher logs and game files on their source computers. For comparison, use only the two sets of projected files in a private workspace. Arrange them in the order shown.

```sh
node runner/peers.cjs plans/nine-plays.json \
    away/final.projected.json away/board.projected.jsonl \
    home/final.projected.json home/board.projected.jsonl \
    away/hud.projected.jsonl home/hud.projected.jsonl
```

With both HUD paths, require `VERIFIED` for the [full board and field checks](../suite/runner/PEERS.md#read-the-result).
The source checker compares the count, occupied bases and roster slots at both ends of each pitch.
The last live score can precede the last run. Check the finish receipt separately.
If required samples or maps are missing, retain the peer check's limited result.

## Remove temporary controller files

After Rio closes, use the setup journal to remove only the temporary files that still match the additions:

```sh
node "$ATTACH" cleanup --config-dir "$CONFIG" --game-settings-dir "$GAMESETTINGS" --rosters-dir "$ROSTERS" --out "$SETUP_OUT" --confirm
```

If a confirmed addition changed, cleanup stops before removing any files. If setup stopped before it recorded an addition's ownership, cleanup reports the unconfirmed journal entry and leaves the addition in place. Preserve the journal and inspect the affected temporary file locally before restarting setup.

## Check the temporary mapping offline on macOS

Close Rio. Use official Rio 2.3.2 and your original US `GYQE01` revision 0 disc. From the compatibility checkout, run these commands.

```sh
node suite/runner/setup.cjs
node tests/attach-mac-smoke.cjs --source --rio "/Applications/ProjectRio.app" --disc "/absolute/path/to/original.iso"
```

This checks the source manifest and the generated offline fixture. To test the separate ZIP, verify and extract it as described in its **START HERE** file. Use this command instead.

```sh
node tests/attach-mac-smoke.cjs \
    --kit "/absolute/path/to/Rio-practice" \
    --rio "/Applications/ProjectRio.app" \
    --disc "/absolute/path/to/original.iso"
```

The ZIP check reads all 31 manifest entries. Both checks use the unchanged nine-play plan. Each check starts Rio in a new disposable profile. Rio can exchange UDP with the one loopback DSU server. Its sandbox denies other outbound network traffic and permits incoming UDP only on loopback. Leave the controls alone.

Controller 1 uses the companion's temporary DSU mapping. Its original pipe stays in place and receives zero writes. Controller 2 uses a separate explicit pipe profile.
Rio [loads controller profiles in sequence](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6e4d3/Source/Core/InputCommon/InputConfig.cpp#L74-L101).
Loading the first profile can clear the second controller's default mapping.
The test creates the profile directories and the second mapping before it attaches controller 1. Require `VERIFIED`, a 1–0 score, 75 pitches, 150 phases and DSU swings on pitches 4 and 6. Require `companionEntriesRemoved` equal to 5 and an empty `errors` list.
The test compares the companion's additions before and after each operation. It records Rio's file rewrites separately.
The test also checks that the original settings retain their values. Rio can omit the default zero dead zone. The scratch profile is removed at exit. This check covers the Mac offline controller path. A paired NetPlay game has separate checks.
