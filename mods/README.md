# One C feature, two delivery options

Use this kit to observe pitches, contact and lineup changes in the US release of Mario Superstar Baseball. Register a C function once. Ask the builder which formats it supports. Test one output at a time in an offline game.

[Measured results](../results/mod-framework.json) · [Test protocol](#check-a-build-in-rio) · [Compatibility issue 20](https://github.com/Cjericho4/mssb-rio-compatibility/issues/20)

| Example | Gecko on an original ISO | Modified game.rel | What the feature records |
| --- | --- | --- | --- |
| [pitches.c](examples/pitches.c) | Yes | Yes | Live pitches and replays by side and roster slot |
| [contact.c](examples/contact.c) | Yes | Yes | Two random values and a frame count at the last live contact |
| [attribution.c](examples/attribution.c) | No | Yes | Contacts by pitcher, once per live pitch |
| [lineup.c](examples/lineup.c) | Yes | Yes | Both teams when the next pitch is ready |
| [defense.c](examples/defense.c) | Yes | Yes | The field after a confirmed change |
| [players.c](examples/players.c) | No | Yes | Player assignments, changes and pitches by slot |

Each Gecko callback has its own storage in the code list. The combined examples need shared state across callbacks. This builder supports that arrangement only in the match module. A request for both formats stops before it writes either one.

## Start without a disc

Use Python 3.12. Run commands from the repository root. Use a virtual environment. On Windows, use the Python executable in `.venv\Scripts` after you create the environment.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m unittest discover -s tests -p test_mod.py -v
```

These tests compile the examples against synthetic fields and run the instructions in an isolated PowerPC CPU. They need no emulator profile, disc or decomp checkout. Check that the compiled tests ran. They skip if the dependencies are absent.

For builds, use the [pinned decomp source](https://github.com/ProjectRio/mssb-dtk/tree/653c8512ef44a32147ca7622671e17da012cd668). Set `GAME` to the root with `config/GYQE01` and `decompress.py`. Use an unmodified tree with the original line endings. The builder verifies the pinned sources and compiles the feature with Zig 0.14.1.

```sh
export GAME="/path/to/mssb-dtk"
python tools/mod.py mods/examples/pitches.c --game "$GAME" --target inspect
```

Read `targets`, `hooks`, `code_bytes` and `state_bytes`. Inspection checks the source and compiler output. Only a full build checks the actual game image and available archive space.

## Build a private copy

Use your own unmodified US ISO, disc 0, revision 0. Keep it outside the repository. Install a C++17 host compiler named `clang++` for the REL packer. Gecko alone does not use the packer. Use an existing private parent folder and a new output name.

```sh
export ISO="/path/to/original.iso"
export OUT="/path/to/private/Pitch test"
python tools/mod.py mods/examples/pitches.c --game "$GAME" --target both --disc "$ISO" --out "$OUT"
```

Choose `gecko`, `rel` or `both`. The builder checks the revision, source pins, original executable, archive and target functions. It stages all requested files before it creates the output directory. It refuses to overwrite a build.

| File | Use |
| --- | --- |
| `manifest.json` | Inspect the source digest, supported targets, hooks, code and state sizes. A target has its own result object only when built. |
| `gecko.txt` | Use the generated code pairs in an isolated profile with the original disc. The replay runner loads them for you. |
| `offline.iso` | Run the new image with the modified match module. Leave the generated Gecko code off. Keep the original ISO unchanged. |

Keep all normal Rio codes enabled. Never stack two features on the same return. Use a fresh process and profile for each test. Keep images, profiles and raw logs private. Do not use these builds for league games or NetPlay.

## Write a feature

Copy one example to your own C file. Include `mssb.h`. Define `ModState` with whole 32-bit words and at most four-byte alignment. The builder supplies zeroed storage on initial load. Register a function with `MSSB_PITCH` or `MSSB_CONTACT`. A file can register both.

```c
#include "mssb.h"

typedef struct {
    unsigned pitches[2][9];
} ModState;

static void count(volatile ModState *state, MssbPitch p) {
    if (!p.replay) state->pitches[p.side][p.pitcher]++;
}

MSSB_PITCH(count)
```

- `MssbPitch.side` is 0 for visitors and 1 for home. `pitcher` is the current roster slot from 0 through 8. The adapter rejects out-of-range values. `replay` distinguishes instant replays from live pitches.
- `MssbContact` carries the low 16 bits of `rng1`, `rng2` and `frames`. The adapter rejects replays and calls without contact. The game can call a handler again. Use the pitch event to count at most one contact per pitch.
- Keep persistent data in `ModState`. Use inline integer operations. The builder rejects extra data sections and unknown imports. Compile only trusted source. The SDK does not sandbox C code.
- The state belongs to this load. Start a fresh session for a new game. Bind side and slot to a verified matchup before joining to a league player ID. Neither a character ID nor a slot alone identifies a player across games.
- The SDK records state in game memory. It does not add a Rio stat field, change PRSH or publish a result. For a custom reader, resolve the live branch at the hook site, subtract `entry_offset`, then add `code_bytes` to locate state. Confirm the linked module and code digest first. Read big-endian words while the emulated CPU is stopped.

## Check a build in Rio

The game runner supports the six bundled examples on macOS. Close Rio. Set `RIO` to the executable in official Project Rio 2.3.2. Run these commands for the pitch build.

```sh
export RIO="/path/to/ProjectRio.app/Contents/MacOS/ProjectRio"
python tools/mod_replay.py "$OUT" --target gecko --disc "$ISO" --rio "$RIO"
python tools/mod_replay.py "$OUT" --target rel --rio "$RIO"
```

Repeat with `contact.c` in a new folder. Build `attribution.c` with `--target rel` and use only the REL command. The runner blocks IP traffic, creates a temporary profile, uses the Null renderer and removes the profile after the run. Gecko needs a short first launch to locate the code. The runner prints only the comparison summary.

The [controller replay](../replay/README.md) swaps the two home DKs after two pitches. Check for a 2–0 visitor win in three innings. Require 57 pitches, 12 contact triples, 114 live updates, 18 roster rows and an empty differences list. The reference contains the known one-update fielding delay at event 2a. Agreement preserves that behavior.

| Check | Visiting slot 0 | Home slot 0 | Home slot 2 |
| --- | ---: | ---: | ---: |
| Live pitches | 30 | 2 | 25 |
| Instant replays | 1 | 0 | 0 |
| Contacts allowed | 2 | 1 | 9 |

The combined test checks all 69 state changes in order. A missing update, wrong hook, changed counter or mismatched report fails the test. A watcher can miss multiple changes in a single frame. These checks establish the results of this replay only.

## Track a player through a position change

Use [mssb_lineup.h](include/mssb_lineup.h). Define your state before you register an event. Use the following examples as separate builds.

| Register | When it runs | What to check |
| --- | --- | --- |
| `MSSB_LINEUP(save)` | The game prepares a live pitch. | Expect a complete map. A pitch can repeat the same map. |
| `MSSB_DEFENSE(save)` | The pause menu finishes loading a changed defense. | Expect the new map before the next pitch. Ignore the menu preview. |
| `MSSB_PLAYERS(roster, changed)` | The first valid lineup and each later difference. | Supply an `MssbRoster roster` member. Use the REL target. This macro registers both events above. |

The adapter reads the game’s batting table by side. It converts the side to the game’s team index before it reads the native character and captain. Each team must use all nine slots and all nine positions exactly once. The designated pitcher must occupy position zero. The adapter skips incomplete maps and instant replays.

Read `event->side` and `event->slot` in the callback. Use `event->before` and `event->after` for the two placements. Treat the data as valid only during that call. Check the flags in `event->changes`.

- `MSSB_ASSIGNED` marks the first observation of a slot. Ignore the previous value.
- `MSSB_BATTING_MOVED` marks a new batting index. `MSSB_FIELD_MOVED` marks a new field position. Both can apply.
- `MSSB_RESUMED` in `event->phase` identifies a change at menu exit. A repeated observation at the next pitch produces no new event.

Read the full map after the callback sequence ends. A change to the native character or captain invalidates the binding. A defensive change before the first lineup also sets `conflict`. Stop credit when this flag is set. Discard the state at game end, reset or reload. The module does not verify a new game or clear itself on every restart.

### Match the roster to the league

Use [the player lookup](../tools/player_events.py) with the league manager’s trusted, confirmed starter list. Keep a separate snapshot for each game. Supply the expected book, fixture and start IDs from the scheduled matchup. Verify the live game ID independently. A generated start ID can differ from the live game ID.

```python
from tools.player_events import Matchup

game = Matchup.from_lineup(
    locked_lineup, book_id=book_id, scheduled_game=fixture_id,
    start_id=expected_start, live_game=verified_game_id,
)
opening = game.snapshot(verified_game_id, opening_bytes, opening=True)
roles = game.roles(raw_hud, score_board, decoded=decoded_hud)
pitcher_id = roles.pitcher.player_id
on_first = roles.runners[0]
```

Use the `mssb-stock-lineup-v1` player order by confirmed roster slot. For another trusted source, construct a `Matchup` with an immutable tuple of 18 `Player` rows. Put visitors first. Read the 72 bytes of `MssbLineup` in slot order. Each row contains character, batting index, position and captain. Call `snapshot` with `opening=False` for later observations.

For a broadcast, pair a raw Rio pitch start with the corresponding Stream Helper `score.1` state. Check the event sequence separately. The lookup rejects a wrong game, wrong board, invalid field, conflicting pitcher or mismatched player ID. Withhold attribution on missing data or a mismatch. A stale field at update 2a is one such case. Never infer identity from a shared character name. A stock file cannot distinguish two otherwise identical players if the initial slot agreement was wrong.

Use `roles.defense` in field position order. Read `roles.runners` from first to third base. The lookup checks the batter, pitcher and occupancy. Pass the matching decoded update to check the names and the board field. When the board supplies all three runner indices, the lookup checks each one. Otherwise, `roles.board_has_runner_slots` is false. The raw Rio runner slots still identify the players. Stop on partial indices, a runner on two bases or a runner still at bat.

Key season totals by permanent player ID. Keep team membership on the original game record. A trade requires a new confirmed lineup. This library does not write to the league, install textures, override a board or submit results.

### Reproduce the lineup checks

Build `lineup.c` and `defense.c` separately with `--target both`. Run both outputs of each. Build `players.c` with `--target rel` and run the REL output. Follow [Check a build in Rio](#check-a-build-in-rio). Large callbacks exceed a single watcher packet. The runner checks successive blocks on separate short boots. It verifies their combined digest. On the game run it checks the hook destinations, code prefix, initial state and each state change.

The [five offline runs](../results/lineup-events.json) used one recording. Two home slots exchanged the mound and second base. The combined build recorded 18 assignments, two changed players and zero batting changes. Its 59 states comprise the opening lineup, one exchange and 57 pitches. The batting reorder, trade and invalid input cases use synthetic tests. The Windows–Linux private game tests the host lookup separately. It does not run the new hooks.

## How delivery works

1. The [adapter](adapter.c) uses the game types in the pinned headers. The [compiler](../tools/mod.py) reads the resulting 32-bit big-endian object once. It accepts known game data references and checks the original function before it selects a return.
2. Each entry saves the return address, computes the address of the state and restores the return address. The entry passes the state in register 3 and branches to the C callback. The game resumes at the original caller.
3. Gecko resolves data against the tested load address. The code checks the linked module pointer, module ID and original return instruction before installing a C2 branch. The final branch word is separate from the state. Other codes still affect total list capacity.
4. The [REL linker](../tools/game_rel.py) adds code and state to unused sections 7 and 8 of the existing match module. It relocates game references and return branches. It checks the original sections at two load addresses and round-trips the packed module. Only the selected archive entry may change in the new ISO.

To add another event, verify a function in the pinned decomp. Check its return type, lifetime, side effects, competing hooks and replay behavior. Add its site, linked function digest and permitted symbols. Define a typed event and exercise valid, invalid and repeated callbacks. Compare both outputs against the same game control before advertising support.

This version supports four verified return sites. It cannot install a general main-program hook, convert arbitrary Gecko codes, load new models or modify stadium geometry. Reset, other revisions, real Windows and Linux game runs, rendering and NetPlay still need separate tests.
