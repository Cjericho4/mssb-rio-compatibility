"use strict";

const Engine = (() => {
  const lib = typeof module === "undefined" ? library : require("./cases.js");
  const index = new Map(lib.cases.map(item => [item.id, item]));
  const halves = ["Top 1", "Bottom 1", "Top 2", "Bottom 2", "Top 3", "Bottom 3"];
  const group = e => 2 * (e.Inning - 1) + e["Half Inning"];
  const numeric = (n, max = Infinity) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  const runners = e => [1, 2, 3].map(n => e["Runner " + n + "B"]);
  const hits = ["Single", "Double", "Triple", "HR"];
  const present = e => runners(e).filter(Boolean).length;
  const halfEnd = e => e.Outs + e["Num Outs During Play"] === 3;
  const plate = e => e["Result of AB"];
  const sameBatter = (e, n) => n && group(n) === group(e) && n["Batter Roster Loc"] === e["Batter Roster Loc"];
  const score = (e, home) => e[home ? "Home Score" : "Away Score"];
  const increase = (e, n) => n && score(n, e["Half Inning"]) - score(e, e["Half Inning"]);
  const fielders = c => [c?.["First Fielder"], c?.["Second Fielder"]].filter(Boolean);
  const result = (r, base) => r?.["Runner Result Base"] === base && r["Out Type"] === "None";
  const legal = r => r["Quitter Team"] === "None" && r["Loaded from HUD"] === 0;
  const signals = {
    called: x => x.take && x.e.Strikes === 0 && x.e.Balls === 0 && x.strike,
    miss: x => x.swung && !x.c && x.strike,
    looking: x => x.ab === "Strikeout" && x.take && x.e.Strikes === 2 && x.outs === 1,
    swingK: x => x.ab === "Strikeout" && x.swung && x.e.Strikes === 2 && x.outs === 1,
    ball: x => x.take && !x.e.Balls && !x.e.Strikes && x.same && x.next.Balls === 1,
    walk: x => x.ab === "Walk (BB)" && x.e.Balls === 3 && !x.bases && result(x.b, 1),
    hbp: x => x.ab === "Walk (HBP)" && !x.bases && result(x.b, 1),
    loadedWalk: x => x.bases === 3 && x.ab === "Walk (BB)" && x.rbi === 1 && x.runs === 1,
    slap: x => x.swing === "Slap" && x.c,
    charge: x => x.swing === "Charge" && x.c?.["Charge Power Up"] > 0,
    bunt: x => x.swing === "Bunt" && x.c && x.ab !== "None" && x.ab !== "Strikeout",
    sacBunt: x => x.swing === "Bunt" && x.outs === 1 && x.e.Outs === 0 && result(x.first, 2),
    foul: x => x.e["Dead Ball Reason"] === "Foul Ball" && x.e.Strikes === 2 && x.same && x.next.Strikes === 2,
    foulCatch: x => x.ab === "Foul catch" && x.outs === 1,
    single: x => x.ab === "Single" && !x.bases && result(x.b, 1) && !x.outs,
    double: x => x.ab === "Double" && !x.bases && result(x.b, 2) && !x.outs,
    triple: x => x.ab === "Triple" && !x.bases && result(x.b, 3) && !x.outs,
    solo: x => !x.bases && x.ab === "HR" && x.rbi === 1 && x.runs === 1,
    slam: x => x.ab === "HR" && x.bases === 3 && x.rbi === 4 && x.runs === 4 &&
      [x.first, x.second, x.third, x.b].every(r => result(r, 4)),
    sacFly: x => x.ab === "SacFly" && x.e.Outs < 2 && x.outs === 1 && result(x.third, 4),
    error: x => x.ab === "Error" && !x.bases && result(x.b, 1),
    choice: x => x.first?.["Out Type"] === "Force" && result(x.b, 1) && x.outs === 1 && !hits.includes(x.ab),
    curve: x => x.p["Pitch Type"] === "Curve",
    fast: x => x.p["Pitch Type"] === "Charge",
    change: x => x.p["Pitch Type"] === "ChangeUp",
    perfect: x => x.p["Charge Type"] === "Perfect",
    starPitch: x => x.p["Star Pitch"] === 1,
    starHit: x => x.swing === "Star" && x.c && hits.includes(x.ab),
    starMiss: x => x.swing === "Star" && !x.c && (x.strike || x.ab === "Strikeout"),
    relief: x => x.prev && group(x.prev) === group(x.e) &&
      x.prev["Pitcher Roster Loc"] !== x.e["Pitcher Roster Loc"],
    advance: x => x.ab === "Single" && result(x.first, 3) && result(x.b, 1),
    hold: x => result(x.first, 2) && result(x.second, 3) && result(x.b, 1),
    steal: x => x.steal(x.first) && result(x.first, 2) && !x.second,
    caughtSteal: x => x.steal(x.first) && x.first["Out Type"] === "Tag" && x.outs === 1,
    doubleSteal: x => x.steal(x.first) && x.steal(x.second),
    tag: x => x.first?.["Out Type"] === "Tag" && x.outs === 1,
    tagUp: x => x.b?.["Out Type"] === "Caught" && result(x.second, 3),
    forceBack: x => x.first?.["Out Type"] === "Force Back" && x.outs === 2,
    homeTag: x => x.third?.["Out Type"] === "Tag" && x.runs === 0,
    twoRbi: x => hits.includes(x.ab) && x.rbi === 2 && x.runs === 2 && result(x.second, 4) && result(x.third, 4),
    thirdForce: x => x.e.Outs === 2 && x.bases === 3 && x.outs === 1 && x.runs === 0 &&
      [x.first, x.b].some(r => r?.["Out Type"] === "Force"),
    ground: x => !x.bases && x.b?.["Out Type"] === "Force" && x.b["Out Location"] === 0 && x.outs === 1,
    fly: x => x.ab === "Caught" && x.outs === 1,
    line: x => x.ab === "Caught line-drive" && x.outs === 1,
    dp: x => x.ab === "Ground ball double Play" && x.outs === 2 && x.first?.["Out Type"] === "Force" &&
      x.b?.["Out Type"] === "Force" && x.first["Runner Roster Loc"] !== x.b["Runner Roster Loc"],
    tp: x => x.outs === 3 && x.e.Outs === 0 && x.first && x.second,
    bobble: x => fielders(x.c).some(f => ["Fumble", "Bobble"].includes(f["Fielder Bobble"])),
    wall: x => fielders(x.c).some(f => [3, "Walljump"].includes(f["Fielder Action"])),
    sliding: x => x.b?.["Out Type"] === "Caught" && fielders(x.c).some(f => [2, "Sliding"].includes(f["Fielder Action"])),
    homer: x => x.ab === "HR",
    groundDouble: x => x.e["Dead Ball Reason"] === "Ground Rule Double" && x.ab === "Double",
    quiet: x => halfEnd(x.e) && x.report.Events.filter(e => group(e) === group(x.e) && plate(e) !== "None")
      .map(plate).join() === "Strikeout,Strikeout,Strikeout" && x.runs === 0,
    score: x => hits.includes(x.ab) && x.runs > 0,
    changeHalf: x => halfEnd(x.e) && x.next && group(x.next) === group(x.e) + 1 && x.next.Outs === 0,
    awayWin: x => x.end && group(x.e) === 5 && halfEnd(x.e) && x.away > x.home,
    skip: x => x.end && group(x.e) === 4 && halfEnd(x.e) && x.home > x.away,
    walkoff: x => x.end && group(x.e) === 5 && hits.includes(x.ab) && x.runs > 0 &&
      x.home > x.away && x.outs + x.e.Outs < 3,
    extras: x => group(x.e) === 5 && halfEnd(x.e) && x.next && group(x.next) === 6,
    draw: x => x.end && group(x.e) === 5 && halfEnd(x.e) && x.home === x.away
  };

  function context(report, i) {
    const e = report.Events[i], prev = report.Events[i - 1], next = report.Events[i + 1];
    const p = e.Pitch || {}, swing = p["Type of Swing"];
    const [first, second, third] = runners(e);
    const same = sameBatter(e, next);
    return {report, e, prev, next, p, swing, c:p.Contact, ab:plate(e), b:e["Runner Batter"],
      first, second, third, bases:present(e), outs:e["Num Outs During Play"], rbi:e.RBI, same,
      runs:increase(e, next || report), strike:same && next.Strikes === e.Strikes + 1,
      take:swing === "None", swung:["Slap","Charge","Star"].includes(swing),
      steal:r => ["Normal","Perfect"].includes(r?.Steal), end:!next && legal(report),
      away:score(report, false), home:score(report, true)};
  }

  function find(report, id, half) {
    const signal = index.get(id).signal;
    const matches = [];
    report.Events.forEach((e, i) => {
      if (group(e) === half && (!signal || signals[signal](context(report, i)))) matches.push(i);
    });
    return matches;
  }

  function audit(report) {
    const errors = [];
    const bad = message => { if (errors.length < 10) errors.push(message); };
    if (!report || !Array.isArray(report.Events) || !report.Events.length ||
        typeof report.StadiumID !== "string" || !report["Character Game Stats"])
      throw Error("Choose Rio’s decoded game report. A HUD update or a raw report cannot verify a game.");
    const events = report.Events, roster = report["Character Game Stats"];
    if (report.Version !== "2.3.2") bad("Check this Rio version against the 2.3.2 field definitions.");
    if (typeof report.GameID !== "string" || !/^[a-f0-9]+$/i.test(report.GameID)) bad("Missing game ID.");
    if (report["Innings Selected"] !== 3) bad("This is not a three-inning fixture.");
    if (!legal(report)) bad("Interrupted, resumed or unknown finish.");
    const slots = Array.from({length:18}, (_, i) => {
      const key = (i < 9 ? "Away" : "Home") + " Roster " + (i % 9);
      const row = roster[key];
      if (!row || row.RosterID !== i % 9 || typeof row.CharID !== "string") bad("Missing or invalid " + key);
      return {key, row, pitches:0, hits:0, rbi:0, hrs:0};
    });
    if (Object.keys(roster).length !== 18) bad("Expected 18 roster rows.");
    let home = 0, away = 0, outs = 0, half = 0;
    for (const [i, e] of events.entries()) {
      const h = e["Half Inning"], batter = e["Batter Roster Loc"], pitcher = e["Pitcher Roster Loc"];
      const n = e["Num Outs During Play"];
      if (e["Event Num"] !== i || !numeric(h, 1) || !numeric(e.Inning) || e.Inning < 1 ||
          !numeric(batter, 8) || !numeric(pitcher, 8) || !numeric(e.Outs, 2) || !numeric(n, 3 - e.Outs) ||
          !numeric(e.Balls, 3) || !numeric(e.Strikes, 2) || !numeric(e.RBI, 4) || typeof plate(e) !== "string")
        throw Error("Missing, duplicate or malformed Rio event at index " + i + ".");
      if (group(e) !== half || e.Outs !== outs) bad("Wrong half or out count at event " + i);
      if (score(e, 0) !== away || score(e, 1) !== home) bad("Run total differs at event " + i);
      const active = [e["Runner Batter"], ...runners(e)].filter(Boolean);
      const ids = active.map(r => r["Runner Roster Loc"]);
      if (!e["Runner Batter"] || ids[0] !== batter || !ids.every(s => numeric(s, 8)) || new Set(ids).size !== ids.length)
        bad("Runner slots differ at event " + i);
      for (const [base,r] of [e["Runner Batter"], ...runners(e)].entries()) {
        if (!r) continue;
        if (r["Runner Initial Base"] !== base || r["Runner Char Id"] !== slots[9*h+r["Runner Roster Loc"]]?.row?.CharID)
          bad("Runner identity differs at event " + i);
      }
      const atBat = slots[9*h+batter], throwing = slots[9*(1-h)+pitcher];
      if (e.Pitch) {
        if (e.Pitch["Pitcher Char Id"] !== throwing.row?.CharID || e.Pitch["Pitcher Team Id"] !== 1-h)
          bad("Pitcher differs at event " + i);
        throwing.pitches++;
      } else bad("Missing pitch at event " + i);
      atBat.hits += Number(hits.includes(plate(e)));
      atBat.hrs += Number(plate(e) === "HR");
      atBat.rbi += e.RBI;
      const runs = active.filter(r => result(r, 4)).length;
      if (h) home += runs;
      else away += runs;
      outs += n;
      if (outs === 3) { half++; outs = 0; }
    }
    if (score(report, 0) !== away || score(report, 1) !== home) bad("Final score disagrees with runners.");
    if (report["Innings Played"] !== events.at(-1).Inning) bad("Last inning differs from the report.");
    const end = events.at(-1);
    if (!(group(end) >= 4 && (halfEnd(end) ? (group(end)%2 === 1 || home > away) :
        group(end)%2 === 1 && home > away && score(end, 1) <= away)))
      bad("No regulation finish. Check mercy or interruption separately.");
    for (const s of slots) {
      const o = s.row?.["Offensive Stats"], d = s.row?.["Defensive Stats"];
      if (s.pitches !== d?.["Pitches Thrown"] || s.hits !== o?.Hits ||
          s.hrs !== o?.Homeruns || s.rbi !== o?.RBI) bad("Final credits differ for " + s.key);
    }
    return {errors, slots, home, away, count:events.length};
  }

  function compare(a, b) {
    if (!a.GameID || a.GameID !== b.GameID) return "Game IDs differ.";
    function differs(x, y, contact = false) {
      if (x === y) return false;
      if (!x || !y || typeof x !== "object" || typeof y !== "object" ||
          Array.isArray(x) !== Array.isArray(y)) return true;
      const keys = Object.keys(x);
      if (keys.length !== Object.keys(y).length) return true;
      return keys.some(k => {
        if (!Object.hasOwn(y,k)) return true;
        if (contact && ["Horiz Angle","RNG1","RNG2","RNG3"].includes(k) &&
            typeof x[k] === "string" && typeof y[k] === "string") {
          const normalize = s => /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replaceAll(",", "") : s;
          return normalize(x[k]) !== normalize(y[k]);
        }
        return differs(x[k], y[k], k === "Contact");
      });
    }
    for (const k of ["Version","Game Hash","Code Hash","TagSetID","StadiumID","Netplay",
          "Loaded from HUD","Innings Selected","Innings Played","Quitter Team","Away Score","Home Score"]) {
      if (a[k] !== b[k]) return k + " differs.";
    }
    if (a.Events.length !== b.Events.length) return "Event counts differ.";
    const i = a.Events.findIndex((e,i) => differs(e, b.Events[i]));
    if (i !== -1) return "First event difference at " + i + ".";
    if (differs(a["Character Game Stats"], b["Character Game Stats"])) return "Roster credits differ.";
    return "";
  }

  function allow(id, half) {
    if (id === null) return true;
    const item = index.get(id);
    return Boolean(item && item.area !== "Separate checks" && (!lib.rules[id] || lib.rules[id].includes(half)));
  }

  function verifyPlan(ids) {
    if (!Array.isArray(ids) || ids.length !== 6 || Array.from(ids).some((id,i) => !allow(id,i)))
      throw Error("Select six valid half-innings. Use an empty slot to skip a test.");
  }

  function checkBoard(report, rows, ids) {
    const differences = [];
    let matched = 0;
    if (rows.length !== report.Events.length * 2) differences.push("Incomplete HUD phase count.");
    for (const [i,e] of report.Events.entries()) {
      const start = rows[i*2], end = rows[i*2+1];
      if (!report.GameID || start?.game !== report.GameID || end?.game !== report.GameID ||
          start?.key !== i+"a" || end?.key !== i+"b" ||
          start.half !== group(e) || end.half !== group(e) ||
          (ids && (start.id !== (ids[group(e)] ?? null) || end.id !== start.id))) {
        differences.push("Wrong game, script or phase at event " + i);
        continue;
      }
      const b = start.board;
      const expected = {
        inning:e.Inning, half_inning:e["Half Inning"] ? "Bottom" : "Top", outs:e.Outs,
        balls:e.Balls, strikes:e.Strikes, batter_roster_index:e["Batter Roster Loc"],
        pitcher_roster_index:e["Pitcher Roster Loc"], score_left:score(e,0), score_right:score(e,1),
        cbRioRunnerOn1:!!e["Runner 1B"], cbRioRunnerOn2:!!e["Runner 2B"], cbRioRunnerOn3:!!e["Runner 3B"]
      };
      const diff = Object.keys(expected).filter(k => b?.[k] !== expected[k]);
      if (diff.length) differences.push(i+"a · "+(b ? diff.join(", ") : "no board sample"));
      else matched++;
    }
    return {matched, total:report.Events.length, differences};
  }

  function budget(id) {
    if (["forced-run","slam","fatigue"].includes(id)) return 18;
    return 12;
  }

  const supported = new Set([null, "looking", "take", "scoreless", "charge", "walk", "ball"]);
  function controls(id) {
    if (!supported.has(id)) return null;
    return {
      bat:id === "charge" ? "swing" : "take",
      field:id === "walk" || id === "ball" ? "outside" : "center",
      until:id === "walk" || id === "ball" ? id : "half-end"
    };
  }

  function makePlan(ids, targets, mode, fixture) {
    verifyPlan(ids);
    return {format:"mssb-three-innings-v1", innings:3, mode, fixture,
      halves:ids.map((id,i) => ({
        half:halves[i], optional:i===5, bat:i%2 ? "Home" : "Away", field:i%2 ? "Away" : "Home",
        id, target:targets[i] || "", script:id ? index.get(id) : null
      }))};
  }

  return {index, halves, signals, allow, verifyPlan, audit, find, compare, group, checkBoard, controls, makePlan, budget};
})();
if (typeof module !== "undefined") module.exports = Engine;
