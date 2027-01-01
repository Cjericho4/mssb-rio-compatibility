"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluate } = require("../tools/prsh_finish.cjs");

const HOME_LEFT = { homeTeam: 1, left: 4, right: 3 };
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
