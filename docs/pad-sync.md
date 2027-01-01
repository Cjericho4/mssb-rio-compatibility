# Pair two running pads after the first pitch

[The pad sync tool](../tools/pad_sync.cjs) replaces the manual exchange of the two `opening.json` files in [Attach a local practice pad](attach-pad.md#arm-and-finish). Run one copy beside each running monitor. The two copies talk over a private channel that you already trust.

The tool does not log in, open a network connection, set up the lobby, start a program or arm a pad. Keep every lobby check and arm each pad yourself.

## Before you start

- Use Node.js 22 or later and the same copy of the tool on both computers.
- Start one monitor on each computer with opposite sides. Wait for `ready.json` in both output folders. Do not arm yet.
- Use an SSH connection to the other computer that already works without a prompt. The remote account must be able to write to that monitor's output folder.
- Start the command on a Linux or macOS computer. The other computer can use any system with Node.js and an SSH server. If both use Windows, exchange the files manually.

The output folders must support hard links. NTFS, APFS and the usual Linux file systems do. FAT and exFAT do not.

## Connect the two computers

This example starts on the away computer. To start on the home computer, swap `away` and `home`.

1. Set the local paths and the SSH name of the other computer. Use absolute paths. `PIPE` is a new file name in a private folder.

   ```sh
   SYNC="/absolute/path/to/tools/pad_sync.cjs"
   MONITOR_OUT="/absolute/path/to/away-output"
   PIPE="/absolute/private/path/pad-sync.pipe"
   PEER_HOST="other-computer"
   ```

2. Check that the connection works and prints nothing. Extra text from a login script stops the tool.

   ```sh
   ssh -T -o BatchMode=yes "$PEER_HOST" "node -e 0"
   ```

3. Start both copies. Replace the two paths inside the quotes with the paths on the other computer.

   ```sh
   mkfifo -m 600 "$PIPE"
   node "$SYNC" --side away --run "$MONITOR_OUT" < "$PIPE" |
     ssh -T -o BatchMode=yes "$PEER_HOST" \
       'node "/remote/path/to/tools/pad_sync.cjs" --side home --run "/remote/path/to/home-output"' > "$PIPE"
   ```

4. Wait for `Connected. Waiting for the first pitch.` from both copies. Both print to this terminal.
5. Follow the normal arming steps. Arm away first, then home.
6. After the first pitch, require `PAIRED away` and `PAIRED home` here. Then require `CONFIRMED away` and `CONFIRMED home` from the monitors.
7. Remove the pipe with `rm "$PIPE"`.

With a [source checkout](attach-pad.md#pair-the-two-computers), you can also compare the controller source. Add `--receipt` with the absolute path of each computer's **own** receipt to both commands. Use it on both computers or neither.

## What the tool does

1. Each copy checks its local folder. It stops if the run is stale, finished, already paired or for the other side.
2. Each copy waits for its monitor to write `opening.json` after the first pitch.
3. The copies compare the side, plan hash, game ID hash and optional source hash. Only these values and fixed message names cross the channel.
4. When both agree, away writes `peer.json`. It waits a quarter of a second and tells home. Home then writes its own `peer.json` and replies.

Each `peer.json` appears complete and never replaces an existing file. The tool leaves `peer.staged.json` beside it. Keep that file until the game ends.

## If it stops

Read the line that starts with `STOP:`. The exit code is 2.

- **Before the first pitch:** neither side is paired. If both monitors are still running, fix the problem, remove the pipe and run step 3 again.
- **After the first pitch:** each monitor waits three minutes for its `peer.json`. The tool stops agreeing after two and a half minutes. Use a new monitor run on both computers if time runs out.
- **If the message says that one monitor may have continued:** stop both monitors with Ctrl+C. Start again with new output folders.

The channel can fail after away is paired and before home is. No exchange can rule that out. The tool reports it but cannot stop a monitor.

`PAIRED` means that the files are in place. It does not prove that either monitor is still running or has read its file.

## Test without a game

```sh
node --test tests/pad-sync.cjs
```

The tests use synthetic files, two local processes and in-memory streams. They do not use SSH, Rio or a game.
