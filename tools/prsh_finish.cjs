"use strict";

const HEX_ID = /^[1-9a-f][0-9a-f]{0,12}$/i;
const DECIMAL_ID = /^[1-9][0-9]*$/;

// Stands in for a field of something that is not an object. It matches nothing.
const MALFORMED = Symbol("malformed");

const isMissing = (value) => value === undefined || value === null;
const isText = (value) => typeof value === "string";
const isScore = (value) => Number.isSafeInteger(value) && value >= 0;
const isFalse = (value) => value === false;
const isEmpty = (value) => value === "";

// PRSH keeps the previous capture until it stores the next one.
const isEmptyOrOtherGame = (value) =>
  isEmpty(value) || (isText(value) && DECIMAL_ID.test(value));

const rejected = (reason) => ({ status: "REJECTED", reason });

function read(value, ...keys) {
  for (const key of keys) {
    if (isMissing(value)) return undefined;
    if (typeof value !== "object" || Array.isArray(value)) return MALFORMED;
    value = value[key];
  }
  return value;
}

// Missing values, and values isPending allows, can still settle. Any other
// difference is wrong. The reason names the check and never holds input data.
function check(actual, expected, reason, isPending) {
  if (actual === expected) return null;
  const canSettle = isMissing(actual) || isPending?.(actual);
  return canSettle ? { status: "INCOMPLETE", reason } : rejected(reason);
}

function evaluate(final, board, postgame) {
  const hexId = read(final, "GameID");
  const away = read(final, "Away Score");
  const home = read(final, "Home Score");
  if (!isText(hexId) || !HEX_ID.test(hexId)) return rejected("final-game-id");
  if (read(final, "Loaded from HUD") !== 0) return rejected("final-loaded-from-hud");
  if (read(final, "Quitter Team") !== "None") return rejected("final-quitter-team");
  if (!isScore(away) || !isScore(home)) return rejected("final-score");

  if (read(board, "restored") === true) return rejected("board-restored");

  const id = BigInt(`0x${hexId}`).toString();
  const homeTeam = read(board, "home_team");
  const homeOnLeft = homeTeam === 1;
  const left = homeOnLeft ? home : away;
  const right = homeOnLeft ? away : home;
  const postHome = read(postgame, "meta", "homeSide");
  const postHomeOnLeft = postHome === 1;

  return (
    check(read(board, "game_id"), id, "board-game-id", isEmpty) ??
    check(read(board, "game_over"), true, "board-game-over", isFalse) ??
    check(read(board, "half_inning"), "Final", "board-half-inning", isText) ??
    check(homeTeam, homeOnLeft ? 1 : 2, "board-home-team") ??
    check(read(board, "score_left"), left, "board-score") ??
    check(read(board, "score_right"), right, "board-score") ??
    check(read(postgame, "present"), true, "postgame-present", isFalse) ??
    check(read(postgame, "gameId"), id, "postgame-game-id", isEmptyOrOtherGame) ??
    check(read(postgame, "capturedBy"), "auto", "postgame-source") ??
    check(read(postgame, "meta", "wasQuit"), false, "postgame-quit-flag") ??
    check(postHome, postHomeOnLeft ? 1 : 2, "postgame-home-side") ??
    check(read(postgame, "player", "1", "score"), postHomeOnLeft ? home : away, "postgame-score") ??
    check(read(postgame, "player", "2", "score"), postHomeOnLeft ? away : home, "postgame-score") ??
    { status: "VERIFIED", reason: "match", score: [away, home] }
  );
}

module.exports = { evaluate };
