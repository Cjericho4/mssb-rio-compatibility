# Check roster-slot attribution in both mod formats

Use the pinned tools from [the mod build guide](../mods/README.md#start-without-a-disc).
Run this command from the repository root.

```sh
python -B -m unittest discover -s tests -p test_mod_regression.py -v
```

Require four passes and zero skips. macOS must permit the CPU cache-line query for Unicorn.
The test compiles the bundled [lineup feature](../mods/examples/lineup.c) and the [deliberate fault](../tests/mod_fixture/lineup.c).
The fault records the opening order correctly. It then assigns the new fielder at each position to the row of the original fielder.
Use the positions from `replay/lineup.cpp`. The home pitcher starts in roster slot 0. The other DK starts in slot 2 at field position 3.
The correct feature writes the player into the row for the player's roster slot.
Both snapshots agree at the start. The fault moves the records for home roster slots 0 and 2 when the two DKs exchange positions.

The test executes both Gecko payloads for both team index orders in an isolated PowerPC CPU.
It executes the RELs from their linked return branches at two load addresses for both team index orders.
The existing replay verifier accepts all six correct comparisons and rejects all six faulty comparisons at the second snapshot.
The Gecko test executes the payload directly. The REL test uses a synthetic module and the production section and relocation writer.
These tests need no game image, Rio profile or network access.

## Repeat the fault in an offline Mac game

Use official Rio 2.3.2, your own unmodified US ISO and the pinned game source from [the mod build guide](../mods/README.md#build-a-private-copy).
Close Project Rio. Use the same Python environment as the synthetic test.
Set `GAME` to the pinned source directory. Set `ISO` to the original disc image.
Use the executable inside the app bundle for `RIO`.

```sh
python -B tools/check_lineup_game.py --game "$GAME" --disc "$ISO" --rio "$RIO" > trial.json
```

The command uses two temporary builds of the lineup example. It runs Gecko and REL separately.
It opens Rio with a new offline profile for each replay. It also starts short probes to check loaded code.
The build tool reads your original ISO. Only the REL run uses a temporary modified copy.
The runner removes the temporary images and profiles when it finishes.

Require exit code zero and `status` equal to `VERIFIED`.
Check all four entries in `runs`.

| Feature | Gecko | REL |
| --- | --- | --- |
| Original lineup | ACCEPTED | ACCEPTED |
| Position-based fault | REJECTED | REJECTED |

For each control, require two lineup snapshots, moved home slots 0 and 2 and no game differences.
For each fault, require the same game results and the correct first snapshot.
The second snapshot must exchange exactly the rows for home slots 0 and 2.
A build failure, an interrupted game or an unrelated difference stops the trial.

A passing trial confirms that the lineup verifier detects this fault.
The stock score and final statistics alone cannot identify it.
The trial does not test NetPlay or a different modification.
