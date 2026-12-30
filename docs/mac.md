# Five DKs on official Rio for Mac

[Overview](../README.md) · [Read the source map](dependencies.md) · [Build the test REL](probe.md) · [Review the measurements](../results/mac.json)

**Conclusion for mod authors** — Keep the roster slot with the position when you reorder the batting rows. A slot is unique on one side for one game. It can differ from the batting row. A character ID cannot identify a drafted player.

## Scope of this earlier test

This page describes the external observer on the original disc. See the [in-game comparison](in-game.md) for the later test of the linked module. The earlier measurements did not retain captain flags. Do not infer a captain from the pitcher slot.

## What ran

Official Project Rio 2.3.0 ran CPU games on the original US disc on Apple silicon. The test used a separate user directory for each game. Rio had no network access. The teams started at 0–0 in inning 1. The three-inning rule allowed extra innings. The third inning alone from an earlier setup check is excluded.

| Setup | Final away–home | Pitch records matched | HUD phases checked | Wrong positions per phase | 2.3.1 field maps matched |
| --- | --- | --- | --- | --- | --- |
| Standard · Null | 0–5 in 3 | 49/49 | 98 | 0 | 49/49 |
| Rows 0 and 2 exchanged · Null | 4–5 in 4 | 74/74 | 148 | 2 | 0/74 |
| Starting pitchers exchanged · Metal | 1–3 in 3 | 53/53 | 106 | 0 | 53/53 |

A pitch match checks the inning, half, pitcher slot, batter slot and both scores in order. The observer also checked each pitching total, roster slot and character ID against the final report. Each HUD phase checks the nine defenders. Rio writes two phases per pitch. The 2.3.1 column uses the compiled field tracker from the pinned source against the recorded game tables. Only the 2.3.0 client played the games.

### Does fast playback change this game?

**The visible game and the fast replay matched.** The fourth run repeated the defensive change. It is a control for the third game. Count those plays once in the contact totals below.

| Check | Visible Metal at 1.5× | Null at 5× |
| --- | ---: | ---: |
| Approximate elapsed time | 5 min 23 s | 1 min 37 s |
| Away–home score | 1–3 | 1–3 |
| Pitches by home slot 0 and away slot 2 | 31 and 22 | 31 and 22 |
| Pitch events | 53 | 53 |
| Contacts | 25 | 25 |
| Character stat rows | 18 | 18 |
| HUD updates | 106 | 106 |
| Memory change records through game end | 26,967 | 26,967 |

Each pair of counts represents equal contents. Only the game ID and the two dates differed in the final reports. Only the game ID differed in the HUD updates. Every recorded change to the watched words matched at the same sample number through the end signal at sample 28,406. The test did not compare all emulated memory.

The Null backend skips drawing the picture. The CPU still runs the game. Use Null for automated checks of this offline scenario. Use a visible renderer to check uniforms, camera views and overlay placement. Test NetPlay separately. Both the speed limit and the renderer changed. The time ratio measures these two configurations together.

#### Repeat the comparison

1. Use two fresh offline captures with the same game, Rio version, controller movie and game settings. Use single-core emulation. Keep the same movie start time. Store each movie as `offline.dtm` in its capture folder.
2. Use `-v Metal` with a speed of 1.5 for the first run. Use `-v Null` with a speed of 5.0 for the second run. Follow the recording procedure below. Obtain a complete report for each run.
3. Use the commands below. Set `FIRST` and `SECOND` to the two capture folders. Use the build paths from the recording procedure. Inspect the acceptance checks for each game. Equal outputs can contain the same error.
4. Compare the [counts](../results/backends.json). The [comparison tool](../tools/compare_games.py) requires identical movie bytes, game INI files and watch lists. It compares parsed reports, ordered HUD updates, observer results and timed changes to watched memory. It stops on a difference. It excludes game IDs and report dates.

```sh
for RUN in "$FIRST" "$SECOND"; do
    "$P" -B tools/mac_probe.py replay "$RUN" "$T/trial" "$RIO" "$GECKO" > "$RUN/review.json" || exit 1
done
"$P" -B tools/compare_games.py "$FIRST" "$SECOND"
```

### The failure in one play

In the first half inning of the reordered game the home pitcher was slot 2. Row 0 held **slot 2, pitcher**. Row 2 held **slot 0, second base**. The game and the HUD's pitcher field both identified slot 2. The HUD's roster table labelled slot 0 as pitcher.

In the final report, home slot 2 had **36 pitches thrown**. The position breakdown credited **18 batters at pitcher to slot 0**. Away slot 0 had **38 pitches thrown**. The breakdown credited **18 batters at pitcher to slot 2**. The mismatch affected both sides. The middle away DK in slot 1 stayed at shortstop.

The reordered test deliberately set the two row pairs before play. It proves a real failure for that table layout. It does not establish that a stock menu creates the layout. The visible game changed the starting defensive assignments before the game. The earlier [isolated trial](probe.md) used the pause menu's assignment logic for an in-game change. No live pause-menu change was tested here.

### Why contact timing matters

On 81 contacts, the three stored Gecko values matched all 81 stat records. At the first frame-end sample showing contact, the first live random value still matched on 3 of 81 contacts. The second matched on 81 and the frame count matched on 81.

[The current built-in code](https://github.com/ProjectRio/gecko/blob/56c8d024fff30ae8702157de286840ab47945555/Gecko%20Codes/Rio%20Built-in/Store%20Random%20Batting%20Ints.c#L12-L24) captures those values when contact occurs. [Game math](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/game/math/game_math.c#L17-L35) can update the first value afterwards. The comparison shows that sampling at the end of the frame is too late. It does not identify the exact subsequent call on each play. Keep the existing capture until a new observer at the same instruction boundary agrees on every contact.

## How the test works

1. A local test utility used the existing Rio Quick Match builder to generate offline setup data from a practice lineup. The client ran those settings as local codes. A controller movie pressed A in the menus. The CPU controlled both teams. The game did not use an online mode.
2. [Rio's frame callback](https://github.com/ProjectRio/client/blob/e586078a193a04231593da7b647acd62728874c0/Source/Core/Core/Core.cpp#L279-L291) sends changed memory words to MemoryWatcher. A local Unix datagram socket receives them. The observer reads selected game fields. It sends no inputs or writes back to the game.
3. [The adapter](../tools/mac_probe.py) copies the sampled words into the corresponding symbols in an isolated PowerPC test CPU. It calls the compiled observer when the start flag rises, the native pitch count advances, contact begins or the end signal appears. It skips replay frames. A missing count or inconsistent pitcher fails the check.
4. The test compares the observed data with the raw report and the local HUD updates. It replays the same field maps through [Rio 2.3.1 code](../tools/rio_compare.py). The observer uses a separate execution environment. There is no custom module inside the running disc.
5. The first game used captured data for analysis after the game. The other runs also executed the probe while the games ran. The script can repeat the comparisons after Rio exits. The package contains only summary data.

### Matched controls

The following values are zero-based. Each group lists the nine roster slots in order. Field positions follow Rio's numeric convention.

| Side | Character IDs | Starting positions |
| --- | --- | --- |
| Away | 2, 2, 2, 32, 48, 24, 25, 23, 3 | 0, 5, 4, 2, 7, 6, 8, 3, 1 |
| Home | 2, 26, 2, 35, 0, 36, 42, 43, 44 | 3, 5, 0, 4, 8, 2, 6, 1, 7 |

* **Standard** — Set each row to its matching slot and position.
* **Reordered** — Exchange the complete pairs for rows 0 and 2 on both sides. Keep each player's defensive assignment. Leave the pitcher reference unchanged. This requires a controlled mod or setup fixture.
* **Defensive change** — Restore the original row order. Exchange only the defensive assignments of slots 0 and 2. Set the new starting pitchers to away slot 2 and home slot 0. Use Metal to watch this game. The earlier two games used the Null video backend.

## Repeat the read-only check

Use the PowerPC tools and environment in [the build instructions](probe.md#rebuild-without-game-files). Use a new private working directory on a Mac. Choose a short path for the Unix socket. Start the listener before Rio.

```sh
RUN="$(mktemp -d /private/tmp/rio-practice.XXXXXXXX)/match"
"$P" -B tools/mac_probe.py record "$RUN" "$T/trial" "$RIO" "$GECKO"
```

The listener creates an empty profile and prints its path. In another terminal, use the path as the user directory for your own offline game. Supply your own game and any permitted practice setup. The listener does not install codes, change a profile or launch Rio. Start a fresh CPU game without a tag set. Complete the game. Wait for the report. The examples above describe the exact test cases. The private practice files and movie are excluded.

```sh
"$P" -B tools/mac_probe.py replay "$RUN" "$T/trial" "$RIO" "$GECKO"
```

Keep the recorded folder private. It can contain player names, game IDs, HUD files and game data. Remove that temporary folder after review. Do not point the listener at a normal profile. A second run needs a new folder.

### Acceptance checks

* Require the same final score, all 18 participants and all 18 pitching totals. Require a match for each pitch. Exclude non-pitch events such as pickoffs from pitch counts.
* Require both HUD phases for each pitch. Check all nine fielding slots each time. Treat missing phases or an incomplete event stream as incomplete evidence. An unpaced replay filled the local receive queue. A paced replay reproduced 49 pitches and 21 contacts. Check each capture for missing events.
* For an ordered roster, expect no position mismatches. For the deliberately permuted test, the pinned tracker is expected to disagree on slots 0 and 2. A corrected tracker must pass both cases.
* Review the three contact values separately. Require agreement with the saved Gecko values. An end-of-frame read of the live ball cannot replace the contact hook.
* Test a full in-game module, a controller-driven swap, a matching 2.3.1 client, PRSH and NetPlay separately. This Mac test does not establish compatibility with those paths.
