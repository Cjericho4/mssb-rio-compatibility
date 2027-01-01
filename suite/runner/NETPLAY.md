# Run a private three-inning Quick Match

Use official Rio 2.3.2 and two trusted computers. Use the same stock US `GYQE01` disc revision.
Run one game per row. Use a new lobby and separate evidence for each game.
These steps describe a test. They do not certify an online result.

| Host and away team | Guest and home team |
| --- | --- |
| macOS | Windows |
| Windows | macOS |
| macOS | Linux |
| Linux | macOS |
| Windows | Linux |
| Linux | Windows |

This order reverses hosting and team assignments together.
To isolate hosting, change the host and keep the same computer on each team.
Assign ports and select rosters again. Rio can keep a player's old lineup after a port change.

## Prepare both computers offline

1. Use Node.js 22 or later. Use Terminal or PowerShell in the extracted `Rio-practice` folder or the source `suite` folder.
   For paired controllers, use [Start one local pad](#start-one-local-pad) to generate the rosters.
   For manual play, run these two commands. Use a new private directory.

   ```sh
   node runner/netplay-preflight.cjs rosters practice-rosters
   node runner/netplay-preflight.cjs check plans/nine-plays.json practice-rosters
   ```

2. Compare all three SHA-256 values on both computers.
   The check reads the plan format and verifies the two files byte for byte.
   It cannot see the lobby or determine whether a controller supports a play.

   | File | SHA-256 |
   | --- | --- |
   | `plans/nine-plays.json` | `a105f9161738465969b1c24153af826c3e3ddef998cbee88022dfd94afb1d8f5` |
   | `Practice Away.json` | `f4043571de2cdecfad3785d304f8db72479678a5357082ec9aa34a46cb0eed9e` |
   | `Practice Home.json` | `44d5b698698824c624e813999770dca073685d84f011f1b3221e2faa8470629a` |

3. For manual play only, use **Rosters → Open Rosters Folder** to find the test profile's `Rosters` directory.
   Close Rio. Copy only the two roster files into that directory. Do not overwrite existing teams.
   Use the installed directory in the next check. Replace `PROFILE` with the actual path.

   ```sh
   node runner/netplay-preflight.cjs check plans/nine-plays.json "PROFILE/Rosters"
   ```

4. Check that both computers can display Rio and accept one local GameCube controller on port 1.
   Use the normal desktop application at normal speed. Leave integrity checks active.
   Do not use the offline launcher, `practice.txt`, a movie, external game codes or a modified disc.
   The offline launcher starts a separate game with two local controllers.

## Start one local pad

Skip this section for manual play. Use this experimental controller only for the unchanged nine-play plan.
Each authorized operator runs one process on their own computer.
Use a private folder outside the kit for the new profile and a separate new folder for evidence.
Use an absolute profile path with a final component such as `rio-plan-game1`.
Use existing parent directories. Replace `PROFILE` and `OUTPUT` in all commands below.
Use `away` on one computer and `home` on the other.

```sh
node runner/netplay-pad.cjs --side away --plan plans/nine-plays.json --profile-dir "PROFILE" --out "OUTPUT"
```

Wait for `ready.json`. Leave this terminal open.
The process creates a fresh profile and connects one virtual controller through local UDP.
It does not open Rio, create a lobby or join a game.
In a second terminal, create and check the two rosters in the fresh profile.

```sh
node runner/netplay-preflight.cjs rosters "PROFILE/Rosters"
node runner/netplay-preflight.cjs check plans/nine-plays.json "PROFILE/Rosters"
```

Open the official desktop executable with `-u "PROFILE"` on the same computer.
Use the executable inside the app bundle on macOS. Use the desktop AppImage on Linux.
Use the Windows executable from PowerShell with the call operator `&`.
Use the same profile directory as the controller. Keep the profile private.
Configure the stock game and authorized Online Player locally in Rio.
Do not copy a personal profile into the test directory.
Check **Background Input** and the `DSUClient/0/RioPractice` mapping for controller 1.
The new profile selects direct connections and disables listings, UPnP, save sync, save writes and Discord presence.
Verify these settings in Rio. Opening the lobby setup selects **Public Match** again.
If the pad is missing, stop. Use a fresh pair of directories for a retry.
The controller times out if you do not arm it within 15 minutes.

## Protect the lobby

Use only authorized test profiles with a valid **Online Player** on each computer.
Keep profiles, logs, account details and connection details private.
The stock join protocol passes Rio key data to connected peers.
Limit access to the two trusted participants. Stop if you cannot restrict access.
Disable **Show Current Game on Discord** if present. It can advertise a way to join.
Keep streaming and recording off.

**Online Play** validates the account, retrieves game modes and refreshes the lobby list.
Direct connections can also trigger a public IP lookup.
Click the labeled buttons. Avoid Enter or Return in this window.
Do not select **Internet Test**. It opens an external site.
If the test requires zero external requests, stay offline.

1. Select **Online Play**. On the host, select **Host Match** and the original game.
   **Clear Public Match every time you open this window.** Rio selects it again on open.
   A password on a listed game still leaves a listing.
2. Select **No Game Mode**. Check this separately from **Public Match**.
   A game mode can enable live and final statistics uploads even in an unlisted room.
3. Use the same connection type on both computers.
   For **Direct Connection**, use an existing restricted route. Leave **Forward port (UPnP)** off.
   Select **Host**. On the guest, open **Join Match**, enter the private IP address and port and select **Connect**.
   For **Traversal Server**, select **Host** and use the private **Host Code** in **Join Match**.
   Do not select a browser listing.
4. Verify two expected players, matching revisions, **Game Status** of **OK** for both and
   `Game Mode: none` in the lobby. Stop on a warning, missing check or unexpected connection.

## Set three innings in the lobby

1. On the host, select **Data → No Save Data** and **Network → Fair Input Delay**.
   Record the buffer. Rio suggests the ping in milliseconds divided by 8, rounded up.
2. Open **Assign Controller Ports**. Map Away to 1 and Home to 2. Leave 3 and 4 empty.
   Each computer uses its first local controller. Neither player should select **Spectator**.
3. Leave **Fast Reset** and **Night Mario Stadium** off. Select **Quick Match Set-up** in the lobby.
   Local settings in Rio Config do not configure a NetPlay game.
4. Set **Home team** to the player on port 2. Select **Mario Stadium**.
   Change **Innings** from **9** to **3**. Clear **Star skills** and **Mercy**.
5. Each player selects their own roster. Check **Practice Away** on port 1 and **Practice Home** on port 2.
   Away has DK in slots 0, 1 and 2. Home has DK in slots 0 and 2.
   Both teams use slot 0 as captain and pitcher. All players bat and throw right-handed.
6. Verify all settings on both screens. Select **Ready** on both computers.
   Verify readiness again after any change. Do not start if either screen differs.

## Choose the first pitch procedure

For paired controllers, go to [Arm the two pads](#arm-the-two-pads).
For manual play, use the following opening check.

Start the [optional PRSH and HUD recorders](PEERS.md) before play.
Use a fresh HUD path. If an old HUD exists, preserve it outside the active HUD directory.
Run this command on both computers just before the host selects **Start**.

```sh
node runner/netplay-preflight.cjs check plans/nine-plays.json "PROFILE/Rosters" "PROFILE/HudFiles/decoded.hud.json"
```

Wait for both commands to report that they are waiting. The timeout is three minutes.
For the manual nine-play plan, Home throws a centered pitch and Away takes it.
Rio writes `0a` when the first pitch starts. It cannot confirm lobby safety before play.
Before pitch two, require exit code 0, `Opening HUD only` and matching `gameIDHash` values.
The HUD lacks a NetPlay flag. Confirm the game type in both finals.

The check rejects a stale file, a missed start, a game mode, wrong settings or changes to any of the 18 slots.
It sends no controller input. Stop both sides on any failure, control loss, disconnect or desync.
Preserve the first difference. An ID mismatch can occur if the guest still has a temporary game ID.
Do not merge captures across game IDs.

## Arm the two pads

Start any [PRSH watchers](PEERS.md) before the first pitch.
The host selects **Start**. Wait for the first batter in Top 1 on both screens.
Check the correct pitchers, sides, names, empty bases and score.
If the game stops in a menu or a prompt appears, stop both controllers with Ctrl+C.
Do not arm either controller until both screens and both lobby checks pass.

1. On **Away first**, prepare the following UTF-8 JSON outside the watched output folder.
   Use only confirmed settings. Compare the hash and side with `ready.json`.
   Move the complete file into the local output folder as `arm.json`.

   ```json
   {
     "side": "away",
     "planHash": "a105f9161738465969b1c24153af826c3e3ddef998cbee88022dfd94afb1d8f5",
     "unlisted": true,
     "noGameMode": true,
     "threeInnings": true,
     "readyAtPlate": true
   }
   ```

2. Wait for `ARMED away`. Away can wait up to 45 seconds for the first pitch.
   On **Home**, use the same fields with `"side": "home"`.
   Move the complete file into its own output folder as `arm.json`.
   Expect `ARMED home`. Home presses A once for 100 milliseconds. Away stays neutral.
   Rio writes `0a` only after the pitch starts. Stop if it does not appear within eight seconds of arming Home.
   The acknowledgments cannot inspect the lobby or prevent an upload.
3. Wait for both controllers to stop sending input after one called strike.
   Each writes `opening.json` with exactly `side`, `planHash` and `gameIDHash`.
   Check opposite sides, equal plan hashes and equal game ID hashes. Stop on any difference.
4. Exchange only those two opening files over an authorized private channel.
   On **Away first**, place the complete **Home** opening file in Away's output folder as `peer.json`.
   Wait for `CONFIRMED away`. Away stays neutral until pitch two starts.
   On **Home**, place the **Away** opening file as `peer.json`. Expect `CONFIRMED home`.
   Do not edit the files. Complete the exchange within three minutes of the first strike.
5. Monitor both games. Stop **both** processes with Ctrl+C on any error, unexpected menu,
   lost input, desync or disconnect. The processes have no shared stop signal.
   Allow up to 30 seconds for the local final after the last play.
   Require a `VERIFIED` result in both `review.json` files. Each review covers local evidence only.
   Keep `hud.private.jsonl` and the game reports private.

## Finish and compare

Follow the same saved plan. Away bats in each top half. Home bats in each bottom half.
Keep the port assignments fixed. Finish each half with strikes after the scheduled plays.
Allow Rio to end the game. A home lead can omit Bottom 3.
Treat extra innings, a manual stop and a nine-inning game stopped after three as incomplete.

Use each computer's new `StatFiles/MarioSuperstarBaseball/decoded.*.json`. Require matching game IDs,
`Netplay` 1, `TagSetID` −1, `Loaded from HUD` 0 and three innings selected and played.
Verify the score, ordered events, 18 player records and planned outcomes.
The opening files contain hashes. They cannot prove the identity of either computer or a completed game.
If you captured PRSH, use the [two-computer comparison](PEERS.md).
Check each display against its own game. Inspect each OBS preview separately.
Without board logs, leave PRSH unverified. Record only the pair, roles, settings, hashes and results.

## Source checks

Use Project Rio commit `d9ef8a4808b529c9a022634f98b6d472c1b6e4d3` under `Source/Core`.

| Check | Source |
| --- | --- |
| Account validation, index and join | `DolphinQt/MainWindow.cpp` 1518–1544, 1836–1873. `DolphinQt/NetPlay/NetPlaySetupDialog.cpp` 460, 513, 635–641, 715–723, 793–846. `Core/NetPlayServer.cpp` 191–220, 238–244, 512–553. |
| Discord and IP lookup | `DolphinQt/NetPlay/NetPlayDialog.cpp` 1018–1070, 1233–1237. |
| Mode and uploads | `Common/TagSet.h` 226–229. `Core/NetPlayClient.cpp` 1657–1697, 1744–1753. `Core/MSB_StatTracker.cpp` 616–626, 1915–1923, 2364, 2501. The submission message can appear before the upload check. |
| Settings and ports | `DolphinQt/Config/MatchSettingsWidget.cpp` 58–105. `Core/NetPlayServer.cpp` 858–917. `Core/NetPlayClient.cpp` 3161–3205. `Core/NetPlayQuickMatch.cpp` 119–217. |
| Opening HUD and ID | `Core/MSB_StatTracker.cpp` 309–328, 1442–1535, 1952–1990. |
| Roster format | `Core/MSB_Roster.h` 24–58. `Core/MSB_Roster.cpp` 220–318, 362–416. `Core/MSB_NewMatch.cpp` 72–128. |

The generated rosters passed Rio's parser and roster checks in an offline source test.
After a JSON round trip, the Quick Match builder produced the same 9,774 bytes as the [offline setup](README.md).
This test covered the setup only. It did not start a client or connect two machines.
