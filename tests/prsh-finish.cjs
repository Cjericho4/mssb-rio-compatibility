"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluate } = require("../tools/prsh_finish.cjs");

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { spawnSync } = require("node:child_process");
const { compare } = require("../tools/prsh_visual.cjs");

const HOME_LEFT ={ homeTeam: 1, left: 4, right: 3 };
const HOME_RIGHT = { homeTeam: 2, left: 3, right: 4 };
const VERIFIED = { status: "VERIFIED", reason: "match", score: [3, 4] };

function snapshots({ homeTeam, left, right }) {
  return {
    final: {
      GameID: "1a2b3c",
      "Loaded from HUD": 0,
      "Quitter Team": "None",
      "Away Score": 3,
      "Home Score": 4,
    },
    board: {
      game_id: "1715004",
      home_team: homeTeam,
      game_over: true,
      half_inning: "Final",
      score_left: left,
      score_right: right,
    },
    postgame: {
      present: true,
      gameId: "1715004",
      meta: { wasQuit: false, homeSide: homeTeam },
      player: { 1: { score: left }, 2: { score: right } },
      capturedBy: "auto",
    },
  };
}

// Changes are keyed by dotted path. The JSON round trip drops undefined fields.
function outcome(changes = {}, layout = HOME_LEFT) {
  const input = snapshots(layout);
  for (const [path, value] of Object.entries(changes)) {
    const keys = path.split(".");
    const last = keys.pop();
    keys.reduce((node, key) => node[key], input)[last] = value;
  }
  const json = JSON.stringify(input);
  const { final, board, postgame } = JSON.parse(json);
  const result = evaluate(final, board, postgame);
  assert.equal(JSON.stringify({ final, board, postgame }), json, "inputs changed");
  return result;
}

function expectEach(status, cases) {
  for (const [path, reason, values] of cases) {
    for (const value of values) {
      const label = `${path}: ${JSON.stringify(value)}`;
      assert.deepEqual(outcome({ [path]: value }), { status, reason }, label);
    }
  }
}

test("verifies a settled game with home on either side", () => {
  assert.deepEqual(outcome({}, HOME_LEFT), VERIFIED);
  assert.deepEqual(outcome({}, HOME_RIGHT), VERIFIED);
});

test("compares hex and decimal IDs by exact value", () => {
  const withIds = (hex, decimal) =>
    outcome({
      "final.GameID": hex,
      "board.game_id": decimal,
      "postgame.gameId": decimal,
    }).status;

  assert.equal(withIds("f".repeat(13), "4503599627370495"), "VERIFIED");
  assert.equal(withIds("F".repeat(13), "4503599627370495"), "VERIFIED");
  assert.equal(withIds("f".repeat(13), "4503599627370494"), "REJECTED");
  assert.equal(withIds("1" + "0".repeat(13), "4503599627370496"), "REJECTED");
  assert.equal(withIds("123", "291"), "VERIFIED");
  assert.equal(withIds(123, "291"), "REJECTED");
});

test("rejects a malformed, loaded or quit final", () => {
  const badIds = ["", "0", "01a2b3c", "0x1a2b3c", "1a2b3c\n", "1a2b3g", ["1a2b3c"]];
  expectEach("REJECTED", [
    ["final", "final-game-id", [undefined, null, [], "text", 7]],
    ["final.GameID", "final-game-id", [undefined, null, ...badIds]],
    ["final.Loaded from HUD", "final-loaded-from-hud", [undefined, null, 1, "0", false]],
    ["final.Quitter Team", "final-quitter-team", [undefined, null, 0, 1, "-1"]],
    ["final.Away Score", "final-score", [undefined, null, -1, 3.5, "3", true, 2 ** 53]],
    ["final.Home Score", "final-score", [undefined, null, -1, 4.5, "4", true, 2 ** 53]],
  ]);
});

test("waits for missing or unsettled PRSH data", () => {
  expectEach("INCOMPLETE", [
    ["board", "board-game-id", [undefined, null, {}]],
    ["board.game_id", "board-game-id", [undefined, null, ""]],
    ["board.game_over", "board-game-over", [undefined, null, false]],
    ["board.half_inning", "board-half-inning", [undefined, null, "", "Top", "Bottom"]],
    ["board.home_team", "board-home-team", [undefined, null]],
    ["board.score_left", "board-score", [undefined, null]],
    ["board.score_right", "board-score", [undefined, null]],
    ["postgame", "postgame-present", [undefined, null, {}]],
    ["postgame.present", "postgame-present", [undefined, null, false]],
    ["postgame.gameId", "postgame-game-id", [undefined, null, ""]],
    ["postgame.capturedBy", "postgame-source", [undefined, null]],
    ["postgame.meta", "postgame-quit-flag", [undefined, null, {}]],
    ["postgame.player", "postgame-score", [undefined, null, {}, { 1: { score: 4 } }]],
  ]);
});

test("rejects malformed or mismatched PRSH data without coercion", () => {
  const notObjects = [[], "text", 7];
  expectEach("REJECTED", [
    ["board", "board-game-id", notObjects],
    ["board.game_id", "board-game-id", [1715004, "0", "01715004", "1a2b3c"]],
    ["board.game_over", "board-game-over", ["true", "false", 1, 0]],
    ["board.half_inning", "board-half-inning", [true, 3, ["Final"]]],
    ["board.home_team", "board-home-team", [0, 3, "1", true]],
    ["board.score_left", "board-score", ["4", 4.5, true, 3]],
    ["board.score_right", "board-score", ["3", 3.5, true, 4]],
    ["postgame", "postgame-present", notObjects],
    ["postgame.present", "postgame-present", ["true", "false", 1, 0]],
    ["postgame.gameId", "postgame-game-id", [1715004, "0", "01715004", "1a2b3c"]],
    ["postgame.capturedBy", "postgame-source", ["manual", "", true]],
    ["board.restored", "board-restored", [true]],
    ["postgame.meta", "postgame-quit-flag", notObjects],
    ["postgame.meta.wasQuit", "postgame-quit-flag", [true, "false", 0]],
    ["postgame.player", "postgame-score", notObjects],
    ["postgame.player.1", "postgame-score", notObjects],
    ["postgame.player.1.score", "postgame-score", ["4", true, 3]],
    ["postgame.player.2.score", "postgame-score", ["3", true, 4]],
  ]);
});

test("rejects sides that disagree with the report or each other", () => {
  const wrongBoard = { status: "REJECTED", reason: "board-score" };
  const wrongCapture = { status: "REJECTED", reason: "postgame-score" };

  assert.deepEqual(outcome({ "board.home_team": 2 }, HOME_LEFT), wrongBoard);
  assert.deepEqual(outcome({ "board.home_team": 1 }, HOME_RIGHT), wrongBoard);
  assert.deepEqual(outcome({ "postgame.meta.homeSide": 2 }, HOME_LEFT), wrongCapture);
  assert.deepEqual(outcome({ "postgame.meta.homeSide": 1 }, HOME_RIGHT), wrongCapture);
});

test("does not accept a score from before the last run", () => {
  const live = {
    "board.score_left": 3,
    "board.game_over": false,
    "board.half_inning": "Bottom",
  };

  assert.equal(outcome(live).status, "INCOMPLETE");
  assert.equal(outcome({ ...live, "board.game_over": true }).status, "INCOMPLETE");
  assert.equal(outcome({ ...live, "board.half_inning": "Final" }).status, "INCOMPLETE");
  assert.equal(outcome({ "board.score_left": 3 }).status, "REJECTED");
  assert.equal(outcome({ "postgame.player.1.score": 3 }).status, "REJECTED");
  assert.deepEqual(outcome(), VERIFIED);
});

test("never verifies another game, even when everything else matches", () => {
  const other = "1715003";
  const waiting = { status: "INCOMPLETE", reason: "postgame-game-id" };
  const wrongGame = { status: "REJECTED", reason: "board-game-id" };

  assert.deepEqual(outcome({ "postgame.gameId": other }), waiting);
  assert.deepEqual(outcome({ "postgame.gameId": other, "postgame.meta.wasQuit": true }), waiting);
  assert.deepEqual(outcome({ "board.game_id": other }), wrongGame);
  assert.deepEqual(outcome({ "board.game_id": other, "postgame.gameId": other }), wrongGame);
});

test("ignores unrelated fields and never returns input values", () => {
  const withExtras = (changes) =>
    outcome({
      "final.Home Player": "Private Name",
      "board.game_completed": false,
      "board.title": "Private Name",
      "postgame.meta.file": "Private Name",
      ...changes,
    });

  assert.deepEqual(withExtras({}), VERIFIED);
  assert.deepEqual(withExtras({ "board.game_id": "Private Name" }), {
    status: "REJECTED",
    reason: "board-game-id",
  });
  assert.deepEqual(withExtras({ "board.half_inning": "Private Name" }), {
    status: "INCOMPLETE",
    reason: "board-half-inning",
  });
  assert.deepEqual(withExtras({ "postgame.gameId": "Private Name" }), {
    status: "REJECTED",
    reason: "postgame-game-id",
  });
});

test("never throws on arbitrary JSON arguments", () => {
  const { final, board } = snapshots(HOME_LEFT);
  for (const value of [undefined, null, true, 7, "text", [], [[]], {}, { 1: null }]) {
    assert.equal(evaluate(value, value, value).status, "REJECTED");
    assert.notEqual(evaluate(final, value, value).status, "VERIFIED");
    assert.notEqual(evaluate(final, board, value).status, "VERIFIED");
  }
});

test("a late walk-off capture only verifies once the displayed score also settles", () => {
  const { final, board, postgame } = snapshots(HOME_RIGHT);
  final["Home Score"]=1;
  final["Away Score"]=0;
  board.half_inning="Bottom";
  board.game_over=false;
  board.score_left=board.score_right=0;
  postgame.player["1"].score=0;
  postgame.player["2"].score=1;
  assert.equal(evaluate(final,board,null).status,"INCOMPLETE");
  assert.equal(evaluate(final,board,postgame).status,"INCOMPLETE");
  board.half_inning="Final";
  board.game_over=true;
  assert.equal(evaluate(final,board,postgame).status,"REJECTED");
  board.score_right=1;
  assert.equal(evaluate(final,board,{...postgame,capturedBy:"manual"}).status,"REJECTED");
  assert.deepEqual(evaluate(final,board,postgame),{status:"VERIFIED",reason:"match",score:[0,1]});
});

function chunk(type, body = Buffer.alloc(0)) {
  const size = Buffer.alloc(4);
  const crc = Buffer.alloc(4);
  const content = Buffer.concat([Buffer.from(type), body]);
  size.writeUInt32BE(body.length);
  crc.writeUInt32BE(zlib.crc32(content));
  return Buffer.concat([size, content, crc]);
}

function pngParts(width, height, scanlines, colorType = 6) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = colorType;
  return [
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(Buffer.from(scanlines.flat()))),
    chunk("IEND"),
  ];
}

const png = (...args) => Buffer.concat(pngParts(...args));

test("the visual check compares decoded pixels for every PNG filter", () => {
  const rows = [[10, 20, 30, 255, 40, 50, 60, 255], [11, 22, 33, 255, 44, 55, 66, 255]];
  const plain = png(2, 2, rows.map((row) => [0, ...row]));
  const encoded = [
    [1, 11, 22, 33, 255, 33, 33, 33, 0],
    [2, 1, 2, 3, 0, 4, 5, 6, 0],
    [3, 6, 12, 18, 128, 19, 19, 20, 0],
    [4, 1, 2, 3, 0, 4, 5, 6, 0],
  ];
  for (const second of encoded)
    assert.equal(compare(plain, png(2, 2, [[0, ...rows[0]], second])).status, "MATCH", `filter ${second[0]}`);
  const rgb = png(2, 2, rows.map((row) => [0, ...row.slice(0, 3), ...row.slice(4, 7)]), 2);
  assert.equal(compare(plain, rgb).status, "MATCH");

  const changed = png(2, 2, [[0, ...rows[0]], [0, ...rows[1].slice(0, 4), 45, 55, 66, 255]]);
  const result = compare(plain, changed);
  assert.equal(result.status, "DIFFERENT");
  assert.equal(result.changedPixels, 1);
  assert.deepEqual(result.changedArea, { left: 1, top: 1, width: 1, height: 1 });

  for (const bad of [Buffer.alloc(0), Buffer.from("text"), plain.subarray(0, -12), png(2, 2, [[0]]), png(1, 1, [[0, 1, 2, 3, 4]])])
    assert.equal(compare(plain, bad).status, "INCOMPLETE");
});

test("the visual check never matches corrupt, misordered or unsupported PNG data", () => {
  const [signature, header, data, end] = pngParts(1, 1, [[0, 1, 2, 3, 255]]);
  const file = (...chunks) => Buffer.concat([signature, ...chunks]);
  const good = file(header, data, end);
  const body = data.subarray(8, -4);
  const split = [chunk("IDAT", body.subarray(0, 4)), chunk("IDAT", body.subarray(4))];
  const text = chunk("tEXt", Buffer.from("Comment\0test"));
  const gamma = chunk("gAMA", Buffer.from([0, 0, 0xb1, 0x8f]));
  const animation = chunk("acTL", Buffer.from([0, 0, 0, 1, 0, 0, 0, 0]));
  const withHeader = (at, value) => {
    const changed = Buffer.from(header.subarray(8, -4));
    changed[at] = value;
    return file(chunk("IHDR", changed), data, end);
  };
  const corrupt = (at) => {
    const changed = Buffer.from(good);
    changed[at] ^= 1;
    return changed;
  };

  assert.equal(compare(good, good).status, "MATCH");
  assert.equal(compare(good, file(header, text, ...split, text, end)).status, "MATCH");
  assert.equal(compare(file(header, gamma, data, end), file(header, gamma, data, end)).status, "MATCH");

  for (const [name, bad] of Object.entries({
    "header CRC": corrupt(8 + header.length - 1),
    "data CRC": corrupt(8 + header.length + data.length - 1),
    "end CRC": corrupt(good.length - 1),
    "data byte": corrupt(8 + header.length + 10),
    "chunk type": corrupt(8 + header.length + 4),
    "bit depth": withHeader(8, 16),
    "palette color": withHeader(9, 3),
    "compression method": withHeader(10, 1),
    "filter method": withHeader(11, 1),
    interlace: withHeader(12, 1),
    "short header": file(chunk("IHDR", Buffer.alloc(12)), data, end),
    "missing header": file(data, end),
    "late header": file(text, header, data, end),
    "duplicate header": file(header, header, data, end),
    "header after data": file(header, data, header, end),
    "missing data": file(header, end),
    "split data run": file(header, split[0], text, split[1], end),
    "swapped data": file(header, split[1], split[0], end),
    "extra compressed data": file(header, data, chunk("IDAT", Buffer.from([0])), end),
    "missing end": file(header, data),
    "end with content": file(header, data, chunk("IEND", Buffer.from([0]))),
    "data after end": file(header, data, end, text),
    "late color data": file(header, data, gamma, end),
    palette: file(header, chunk("PLTE", Buffer.alloc(3)), data, end),
    transparency: file(header, chunk("tRNS", Buffer.alloc(6)), data, end),
    "animation control": file(header, animation, data, end),
    "animation frame": file(header, chunk("fcTL", Buffer.alloc(26)), data, end),
    "animation data": file(header, data, chunk("fdAT", Buffer.alloc(5)), end),
    "unknown chunk": file(header, chunk("teSt"), data, end),
    "different color data": file(header, gamma, data, end),
  })) {
    assert.equal(compare(good, bad).status, "INCOMPLETE", name);
    assert.equal(compare(bad, good).status, "INCOMPLETE", name);
  }

  const [, rgbHeader, rgbData] = pngParts(1, 1, [[0, 1, 2, 3]], 2);
  const rgb = file(rgbHeader, rgbData, end);
  const transparent = file(rgbHeader, chunk("tRNS", Buffer.from([0, 1, 0, 2, 0, 3])), rgbData, end);
  assert.equal(compare(good, rgb).status, "MATCH");
  assert.equal(compare(rgb, transparent).status, "INCOMPLETE");
  assert.equal(compare(transparent, transparent).status, "INCOMPLETE");
});

// The live result is a stand-in. tests/peers.cjs covers the real live check.
test("the paired check needs live results, home sides and both finishes", (t) => {
  const peers = require("../suite/runner/peers.cjs");
  const pairPath = require.resolve("../tools/prsh_pair.cjs");
  const verified = { endSlots: "VERIFIED", positions: "VERIFIED" };
  let live;
  t.mock.method(peers, "run", () => live);
  delete require.cache[pairPath];
  const { run, files } = require(pairPath);
  t.after(() => delete require.cache[pairPath]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "private-pair-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const folders = ["private-a", "private-b"].map((name) => path.join(dir, name));

  const attempt = (edit = () => {}) => {
    live = { status: "VERIFIED", issues: [], machines: [{ prsh: { ...verified } }, { prsh: { ...verified } }] };
    const text = {};
    for (const folder of folders) {
      fs.rmSync(folder, { recursive: true, force: true });
      fs.mkdirSync(folder);
      const { final, board, postgame } = snapshots(HOME_LEFT);
      board.player = { 1: { rioName: "Private Name" } };
      text[folder] = {
        final: JSON.stringify({ ...final, "Home Player": "Private Name" }),
        board: '{"board":{"home_team":1}}\r\n{"board":{"home_team":1}}\r\n',
        score: JSON.stringify(board),
        postgame: JSON.stringify({ ...postgame, file: "/home/Private Name" }),
      };
    }
    edit(text[folders[1]], live);
    for (const folder of folders)
      for (const [name, value] of Object.entries(text[folder]))
        fs.writeFileSync(path.join(folder, files[name]), value);
    const result = run(["plan.json", ...folders]);
    assert.doesNotMatch(JSON.stringify(result), /private-|Private Name|1715004|1a2b3c/);
    return result;
  };

  assert.equal(attempt().status, "VERIFIED");
  for (const [edit, status, issue] of [
    [(_, l) => (l.machines = []), "INCOMPLETE", /Machine 1 PRSH · Missing live phase results/],
    [(_, l) => delete l.machines[1].prsh.endSlots, "INCOMPLETE", /Machine 2 PRSH · Missing live phase results/],
    [(_, l) => (l.machines[1].prsh.positions = "INCOMPLETE"), "INCOMPLETE", /Missing live phase results/],
    [(f) => (f.board = '{"board":{"home_team":1}}\n{"board":{}}\n'), "INCOMPLETE", /Machine 2 PRSH · Missing home side/],
    [(f) => delete f.board, "INCOMPLETE", /board\.jsonl · Missing/],
    [(f) => (f.board = "Private Name"), "STOP", /board\.jsonl · Unreadable/],
    [(f) => delete f.final, "INCOMPLETE", /Could not compare the final score/],
    [(f) => delete f.score, "INCOMPLETE", /score\.json · Missing/],
    [(f) => delete f.postgame, "INCOMPLETE", /postgame\.json · Missing/],
    [(f) => (f.score = ""), "INCOMPLETE", /score\.json · Missing/],
    [(f) => (f.score = '{"title":"Private Name"'), "STOP", /score\.json · Unreadable/],
    [(f) => (f.postgame = '["Private Name"]'), "STOP", /postgame-present/],
  ]) {
    const result = attempt(edit);
    assert.equal(result.status, status, String(edit));
    assert.match(result.issues.join(","), issue, String(edit));
    assert.equal(result.score, undefined);
  }
});

test("the visual CLI writes a private side-by-side page without replacing one", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prsh-visual-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [baseline, current, out] = ["private-a.png", "private-b.png", "review.html"].map((name) => path.join(dir, name));
  fs.writeFileSync(baseline, png(1, 1, [[0, 1, 2, 3, 255]]));
  fs.writeFileSync(current, png(1, 1, [[0, 1, 2, 4, 255]]));
  const cli = (...args) =>
    spawnSync(process.execPath, [require.resolve("../tools/prsh_visual.cjs"), ...args], { encoding: "utf8" });
  const args = ["--baseline", baseline, "--current", current];

  const first = cli(...args, "--out", out);
  assert.equal(first.status, 1, first.stderr);
  const html = fs.readFileSync(out, "utf8");
  assert.equal(html.match(/data:image\/png;base64,/g).length, 4);
  assert.doesNotMatch(first.stdout + html, /private-/);
  assert.equal(cli(...args, "--out", out).status, 2);
  assert.equal(fs.readFileSync(out, "utf8"), html);
  assert.equal(cli("--baseline", baseline, "--current", baseline).status, 2);
  assert.equal(cli("--baseline", baseline).status, 2);
  fs.copyFileSync(baseline, current);
  assert.equal(cli(...args).status, 0);
});

test("the board and capture each identify their own home side", () => {
  const capture=snapshots(HOME_RIGHT).postgame;
  assert.deepEqual(outcome({postgame:capture},HOME_LEFT),VERIFIED);
  assert.deepEqual(outcome({postgame:capture,"board.score_left":3,"board.score_right":4},HOME_LEFT),
    {status:"REJECTED",reason:"board-score"});
  assert.deepEqual(outcome({"postgame.meta.homeSide":undefined}),
    {status:"INCOMPLETE",reason:"postgame-home-side"});
  assert.deepEqual(outcome({"postgame.meta.homeSide":"1"}),
    {status:"REJECTED",reason:"postgame-home-side"});
});
