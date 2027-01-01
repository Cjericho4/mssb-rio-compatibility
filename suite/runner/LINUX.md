# Run the controller test on Linux

**Automated execution (beta)** runs offline only.
Save a plan from the [builder](https://mssb.coltonjbradshaw.com/developer/gameplay-tests/) in the repository’s `suite` directory.
Open a terminal there.
Rio runs in a local Docker container with no network and no sound.
Xvfb supplies a virtual screen. The Null backend does not record video.

## Prerequisites

- Linux x86-64, a local Docker daemon, Node.js 22 or later. Live timing also requires `mkfifo`.
- A readable CPU sensor named Tctl or Package id 0. The run stops at 92 °C.
- The official Linux Project Rio 2.3.2 AppImage, extracted to a folder.
- A trusted local image with bash, xvfb-run, Xvfb, xauth and the libraries for Rio.
- Your US `GYQE01` ISO.

Close any running instance of Rio. Use a private directory for the test.
Use the same user ID in the container and on the host.
Keep the disc and application separate from the output folder.
Run `node runner/setup.cjs` once. See [setup instructions](../START%20HERE.md#prepare-the-practice-game-once).

## Select the runtime

Set the paths in your shell. Use an existing image. The launcher does not pull one.

```sh
RIO_ROOT="/path/to/extracted/squashfs-root"
DISC="/path/to/Mario Superstar Baseball (US).iso"
IMAGE_ID=$(docker image inspect --format '{{.Id}}' your-local-runtime:tag)
```

The tested host used Node 24 and Rocky Linux 9.9.
Its system libraries did not meet the AppImage requirements.
The runtime used Debian 13 libraries with glibc 2.41.
The launcher verifies the Rio executable and AppRun before startup.
It sets a 1 GiB shared memory limit. The default Docker limit of 64 MiB caused a bus error before the first pitch.

If your runtime requires a separate library folder, supply `--linux-extra /path/to/libraries`.
Use a dedicated folder of trusted libraries only. The test host supplied libgpg-error.so.0 this way.
The launcher mounts the app, ISO and any extra libraries read-only.
It mounts just the temporary profile for host writes. It deletes that profile at exit.

## Run a saved plan

First [select the runtime](#select-the-runtime). Use the saved filename in both commands.
The example uses the default **Swings and bunts** export.

```sh
node runner/play.cjs --check --plan "mssb-three-innings-v1.json"
```

Require **Practice setup checksum matches**. Use a fresh output folder for each game.

```sh
node runner/play.cjs --plan "mssb-three-innings-v1.json" --rio "$RIO_ROOT" --disc "$DISC" \
  --linux-image "$IMAGE_ID" --out "run-1" --report
```

Read `run-1/review.json`. Require **VERIFIED**.
Use `run-1/decoded.private.json` in **Compare**. Keep that report on this computer.

## Replay the contact plan

Use the same saved contact plan, US ISO, practice setup and verifier on all three systems.
The runner builds the two-controller recording on the host.
Rio reads it from `/profile/inputs.dtm` inside the container.
Check the [plan and setup hashes](README.md#check-the-contact-plan).

```sh
sha256sum plans/contact.json runner/practice.txt
node runner/play.cjs --plan plans/contact.json --check
```

Require six plays and **Deterministic controller movie**.
Require **Plan matches the contact reference**.
Compare the input, plan and emulation settings hashes with the Mac and Windows preflight results.
If they match, run the first game.

```sh
node runner/play.cjs --plan plans/contact.json --rio "$RIO_ROOT" --disc "$DISC" \
  --linux-image "$IMAGE_ID" --out linux-1
```

Read `linux-1/review.json`. Require **VERIFIED** for all six steps.
Wait for Rio to close. Run the game command again with `--out linux-2`.
Check the second review. Stop on an incomplete run or a failed check.

Check both results against the verified reference.

```sh
node runner/check-contact.cjs --single linux-1/repeat.json
node runner/check-contact.cjs --single linux-2/repeat.json
```

Require **VERIFIED** for each. Send only the two `repeat.json` files for the [six-game comparison](README.md#compare-all-six-games).
The two Linux reference games finished 2–0 with 86 pitches each.
Linux wrote nine quoted contact integers without the commas that Windows and macOS used.
The [strict diagnostic](README.md#why-the-original-event-hashes-differ) reports this difference at pitch 1.
The release check verifies the complete receipt against a known format.
Keep the ISO, game files and any decoded reports on this computer.

## Try the nine-play plan

This separate test uses two controller pipes on the host.
The host times each input. Do not use these results for the fixed-input comparison.

```sh
node runner/play.cjs --plan plans/nine-plays.json --check
node runner/play.cjs --plan plans/nine-plays.json --rio "$RIO_ROOT" --disc "$DISC" \
  --linux-image "$IMAGE_ID" --out nine-linux
```

Read `nine-linux/review.json`. Check the play, half, pitch range, batter and outcome.
