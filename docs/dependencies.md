# From a game event to a stat file

See the [Rio 2.3.2 follow-up](rio-2.3.2.md) for the live swap, direct contact reader and two added CPU reads.

[Overview](../README.md) · [Inside the game](in-game.md) · [External Mac tests](mac.md) · [Fields](fields.csv) · [Read sites](reads.csv) · [Test procedure](probe.md)

## Scope

Use the US disc layout `GYQE01`. These links pin the sources.

| Source | Revision | Use |
| --- | --- | --- |
| [ProjectRio/client](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp) | `d9ef8a4808b529c9a022634f98b6d472c1b6e4d3` · 2.3.2 | Tracker, MMU reads, built-ins and outputs |
| [ProjectRio/mssb-dtk](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/config/GYQE01/game/symbols.txt) | `653c8512ef44a32147ca7622671e17da012cd668` | Symbols, types and game logic |
| [ProjectRio/gecko](https://github.com/ProjectRio/gecko/blob/56c8d024fff30ae8702157de286840ab47945555/Gecko%20Codes/Rio%20Built-in/Store%20Random%20Batting%20Ints.c) | `56c8d024fff30ae8702157de286840ab47945555` | Named producer code. Check the actual mode version before use. |
| [ProjectRioStreamHelper](https://github.com/matt-gree/ProjectRioStreamHelper/blob/d2c6475b436a6422aa530db9797f72ab5d313aa2/server/rio/hud_watcher.py) | `d2c6475b436a6422aa530db9797f72ab5d313aa2` | Downstream file consumers |

The inventory counts each memory read expression in `MSB_StatTracker.cpp` and `MSB_StatTracker.h`. It expands [TrackerAdr](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/TrackerAdr.h#L64-L76) calls at the caller. It excludes comments, writes, other games and separate emulator features. Examples outside this count include the draft timer, on-screen practice metrics, HUD restore, controller routing and NetPlay checksum. A site inside a loop counts once. A conditional site can reference two keys. The counts do not measure reads per frame.

## System diagram

```mermaid
flowchart TD
  subgraph Game["US game on each peer"]
    D["main.dol · 41 keys<br/>settings, input, roster and totals"]
    M["game.rel · 102 keys<br/>play state, actors, positions and scores"]
    G["Gecko · four scratch keys<br/>three contact values and optional selection state"]
    C["Clear Hit Result"]
    M -->|contact| G
    C -->|clear native result| M
  end
  subgraph Client["Rio on each peer"]
    R["Frame tracker"]
    S["Session, accounts, rules, time and build"]
    H["HudFiles · live snapshots"]
    F["StatFiles · local game reports"]
    X["NetPlay checksum · separate path"]
    D --> R
    M --> R
    G --> R
    S --> R
    R --> H
    R --> F
  end
  H --> P["PRSH on that peer"]
  F --> P
  R -->|eligible ongoing and final reports| A["Rio API"]
  K["Gecko Checksum"] --> X --> N["Other peer via NetPlay"]
  M -.->|proposed typed events| T["Resident record"]
  T -.-> Q["Comparison reader only"]
```

### Read the data files

* [fields.csv](fields.csv) has 147 used keys, one calculated home alias and 20 unused declarations. Filter on `status`. An unused address can overlap live data.
* [reads.csv](reads.csv) has 180 direct reads and 36 typed reads. Join `fields` to `key`. Split alternatives on ` or `. Use `source` to see the read. Use `rio` for the declaration. Use `definition` for the member or producer and `symbol` for the containing storage. For scratch bytes, the enclosing symbol does not identify the producer.
* `declared` gives the base in Rio. `first` gives the first addressed word or byte before runtime indexing. `byte` is the offset in the named member. The game is big-endian. A byte at +3 of a word is the low byte. U32 can carry a float's bit pattern. See each site for masks, casts and conditions.
* [inventory.py](../tools/inventory.py) checks the source hashes, address containment, field offsets and widths. It checks eight table strides and four fixture offsets. [320 compiler checks](counts.json) passed for a 32-bit PowerPC target. A matching offset proves the storage location. It cannot establish that two labels have the same meaning.
* For `game.rel`, add the section offset to the [measured BSS base](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/tools/cvt_rel_addr_to_mapped_addr.py#L28-L37) of `0x808610E0`. The loader allocates BSS separately. The text load address is `0x8063F094`. Menus reuse that text address. Check the active module. Measure each new build after link. Never infer a new BSS address from the text address.

## How Rio samples a match

| Stage | Source and behavior |
| --- | --- |
| Frame | [PatchEngine](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/PatchEngine.cpp#L333-L363) calls [RunRioFunctions](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/Core.cpp#L230-L269) before the Gecko handler in that pass. A write later in the pass cannot supply the earlier read. Hooked game instructions can also run between passes. |
| Start | [Tracker start](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L175-L207) checks the game REL, a previously observed start movie, the game type and a rising start flag. It captures the HUD restore flag once. [Game code](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/game/match_setup/match_flow.c#L620-L624) sets that flag. A mod that skips the match movie can miss the tracker gate. Distinguish this from skipping the title movie. |
| Teams | [Player mapping](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L1991-L2077) and [port selection](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.h#L1414-L1428) map team indices to ports. [Start of an event](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L229-L270) initializes the field maps by away/home. Native stat arrays use team index. |
| Appearance | [Event sample](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L748-L800) reads score, inning, bases, count, stars and roster locations. [Pitch sample](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L309-L347) evaluates the defensive side. [Contact and pitch](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L802-L901) include motion, controller and contact data. |
| Play | [Fielders](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L1759-L1864) and [outcomes](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L906-L1047) combine runner data, catches, bobbles, contact, live-ball state and play results. Some labels and counts come from Rio's state machine. They have no single RAM address. |
| Close | [Summary](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L651-L747) samples both teams and nine roster slots per team. [Quit handling](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L2085-L2121) checks the module before reading pause state. Check reset and unload separately. |

### Identity through swaps and trades

The [in-game comparison](in-game.md) and the [earlier Mac trial](mac.md) reproduced the row error with an explicitly reordered table. Check both the pitch actors and the position table. They can disagree in the same HUD file.

1. Keep the permanent league player ID outside the game. Save a frozen list of nine actual roster slots per side for each game. Record the league matchup ID and the final Rio GameID. Save the team and uniform that applied on that date.
2. Use `(GameID, away/home, roster slot)` to look up a participant in that game. Join that row to the frozen league player ID. A Rio account represents the human. A character ID identifies a character type. Neither identifies a particular drafted copy.
3. [Roster setup](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/game/match_setup/roster_init.c#L44-L66) maps team to side with `team XOR team0IsHome`. Row zero names the pitcher. Rows 1–9 contain `(rosterSlot, fieldingPosition)` in batting order. [The pause menu](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/game/match_setup/pause_menu.c#L1077-L1104) uses the first word to change the second. [Pitch count](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/game/stats/stat_tracking.c#L435-L440) uses the team and the row-zero pitcher.
4. [Rio initialization and evaluation](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.h#L1144-L1184) read the second word at `0x808929D0 + side × 80 + row × 8 + 4` for zero-based row 0–8. The tracker keys the map by row. For independent slots, read both words. Reject duplicate slots, duplicate positions, out-of-range values or a conflicting pitcher. This test assumes nine active fielders. Designate a separate format for a DH or a substitute.
5. Compare [HUD Fielding Position](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L1523-L1538) and [Batter Outs Per Position](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L1188-L1199) with [current position and derived counts](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.h#L1225-L1247). Also check [live position arrays](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L2403-L2410). The direct [pitcher roster read](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L748-L781) and [per-player pitch total](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L681-L716) follow different paths. Do not infer errors in those fields from the position test.
6. Confirm the final slot map after lineup normalization. If two identical characters have no independent identity evidence, mark the join unresolved. Never guess by appearance, batting number or selection order. On a trade, change future lineup records only.

## Gecko dependencies

[LoadCodes](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.cpp#L139-L202) builds the list for GYQE01. [SetActiveCodes](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCode.cpp#L73-L121) retains built-ins with or without a tag set. With a tag set it adds the supplied list. Without one it admits enabled local codes. A HUD restore can also generate [one-match setup code](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.cpp#L186-L202). Save the actual mode, loaded code version IDs and build for a test. A public source file alone does not establish what a specific lobby loaded.

| Code and evidence | What depends on it | What to preserve |
| --- | --- | --- |
| [Store Random Batting Ints](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L87-L97) · [producer](https://github.com/ProjectRio/gecko/blob/56c8d024fff30ae8702157de286840ab47945555/Gecko%20Codes/Rio%20Built-in/Store%20Random%20Batting%20Ints.c#L7-L24) | `logContact` reads U16 at `0x802EC010`, `0x802EC012` and `0x802EC014`. The hook at `0x80651E68` saves two low halfwords of `g_Ball.StaticRandomInt1/2` and `totalFramesAtPlay`. The third value is a frame count. | Capture once when [contact becomes true](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/game/batting/batter.c#L936-L943). Reading later can sample a new value. |
| [Clear Hit Result](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L78-L85) · [producer](https://github.com/ProjectRio/gecko/blob/56c8d024fff30ae8702157de286840ab47945555/Gecko%20Codes/Rio%20Built-in/Clear%20Hit%20Result.c#L8-L15) | `aAB_FinalResult` reads native `storedInningInfo.atBatResultHistory[0]` at `0x80893BAA`. A hook at `0x806BBF88` clears the old result. | Test consecutive plays, fouls and interrupted plays. Give each result an event number and validity flag before replacing this reset. |
| [Manual Fielder Select](https://github.com/ProjectRio/gecko/blob/56c8d024fff30ae8702157de286840ab47945555/Gecko%20Codes/Ranked/Manual%20Fielder%20Select.c#L9-L18) | Optional U8 at `0x802EBF97`. Rio samples it [on collection and bobble](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L1776-L1855). The example source defines 0/1/2 as none/select/undo. [Rio labels](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.h#L496-L502) 1/2 as pitcher/catcher. | Confirm the mode's producer version and expected enum. Treat missing evidence as unknown. This value is shared across fielders. |
| [Checksum](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L296-L376) · [producer](https://github.com/ProjectRio/gecko/blob/56c8d024fff30ae8702157de286840ab47945555/Gecko%20Codes/Rio%20Built-in/Checksum.c#L12-L83) | Separate U32 at `0x802EBFB8`. [Core](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/Core.cpp#L252-L260) sends it every 60 frames in NetPlay. The public code samples menu, roster, star, actor, count, score and contact state. | Preserve independently. Agreement on this sum cannot prove stat equality. Recheck every address if symbols move. |

### Remaining client code entries

The preceding table includes three built-ins. These are the other twelve named entries in the pinned header. No dedicated tracker value was traced to these twelve. They can still change the events Rio observes.

| Group | Entries | Check |
| --- | --- | --- |
| Optional settings | [Night Mario Stadium](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L52), [Disable Replays](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L65) | Check the options for the current session and replay suppression. |
| Audio and controller | [Bat Sound On Game Start](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L74), [Enable Controller Rumble](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L111), [Control Stick Overrides DPad](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L115) | Confirm the button mask at contact. |
| Selection and rules | [Fix Random Captain](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L127), [Unlock Everything](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L135), [Default Mercy On](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L146), [Captain Swap](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L150) | Compare selected settings, captain and final lineup. |
| Timing and gameplay | [Remove Baserunner Lockout](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L99), [Restore Inning Transition](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L275), [Boot to Main Menu](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/GeckoCodeConfig.h#L378) | Compare runner events, inning changes and entry into the match. |

### Check these meanings before porting

| Rio key | Decomp finding | Verification |
| --- | --- | --- |
| `aPitcher_BatterOuts` | Reads `holds`. [Game logic](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/src/game/stats/stat_tracking.c#L2114-L2115) adds hold eligibility. | Separate the read from the derived outs by position. |
| `aFielder_Pos_Y` and `aFielder_Pos_X` | Y reads `actionYOffset`. The [pitcher center check](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L340-L347) reads one byte of X. Other reads take four. | Compare the intended coordinate and near-zero values. |
| `aAB_PitchBallPosZStrikezone` | Reads `estimatedEndingPos.x`. | Check the horizontal zone comparison. |
| `aAB_NumOutsDuringPlay` | Reads the HUD out banner count. | Compare multi-out plays and skipped transitions. |
| `aPitcher_BattersFaced` | Uses the low byte of a 16-bit count. | Confirm the intended width. |
| `aAB_ControlStickInput` | Masks the low nibble of the batter port's button input. | Distinguish button direction from analog angle. |
| `aLoadedRel` | Reads `g_MenuControl.rel`. | Check this field on load and unload. |

## Inputs outside game memory and outputs

| Dependency | Source and consumer |
| --- | --- |
| Session and identity | [Local players, CPU and NetPlay accounts](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L1867-L1914), [mode, HUD restore and versions](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L190-L207), [GameID](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L1952-L1987). The joining client can have a placeholder before it receives the host ID. Reconcile it before joining reports. |
| Timing and provenance | [Local time and paths](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L1049-L1071), [flags, times, ping, lag spikes, revision, code and game hashes](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L1075-L1129). Allow absent hashes. Keep names, IDs and raw files private. |
| Live output | Each client uses its [user directory](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Common/FileUtil.cpp#L838-L846) and [path names](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Common/CommonPaths.h#L61-L63). It replaces `HudFiles/decoded.hud.json` and `HudFiles/hud.json` at [phase A](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L309-L330) and [phase B](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L517-L543). A detected desync blocks those writes. [PRSH](https://github.com/matt-gree/ProjectRioStreamHelper/blob/d2c6475b436a6422aa530db9797f72ab5d313aa2/server/rio/hud_watcher.py#L55-L87) watches the decoded file and parses it with pyrio. |
| Final output | [Local report writer](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L601-L631) saves decoded and raw JSON under `StatFiles/MarioSuperstarBaseball/`. Names include local time, both names and the game ID. [PRSH postgame lookup](https://github.com/matt-gree/ProjectRioStreamHelper/blob/d2c6475b436a6422aa530db9797f72ab5d313aa2/server/postgame/files.py#L106-L135) matches the game ID and skips HUD reloads. Verify on both streamers' machines. |
| Network | [Submission eligibility](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L1915-L1923) requires the original game, a tag set and no CPU. [Ongoing reports](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.h#L1384) use `/populate_db/ongoing_game/` for [start](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L2363-L2381) and [updates](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L2500-L2512). [Final submission](https://github.com/ProjectRio/client/blob/d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_StatTracker.cpp#L618-L627) uses `/populate_db/`. A local file proves neither upload nor league credit. |

Preserve the official file contract. Keep a league-specific crosswalk outside PRSH. Check both final reports, the scheduled start, all 18 participants and a legal finish before awarding credit. Reject practices, quits, resumes and repeated imports under the league policy. These are league decisions, separate from the Rio submission gate.
