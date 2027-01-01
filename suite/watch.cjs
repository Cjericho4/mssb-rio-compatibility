// Run on each computer before pitch one. The only network read is the local PRSH scoreboard.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const {setTimeout: sleep} = require("node:timers/promises");
const {index, halves, allow, group, audit, checkBoard, budget} = require("./engine.js");
const read = name => JSON.parse(fs.readFileSync(name, "utf8").replace(/^\uFEFF/,""));
const privateLine = obj => JSON.stringify(obj) + "\n";

const steps = id => id===null ? [] : id.split(".");
function validate(ids) {
  if (!Array.isArray(ids) || ids.length!==6 || Array.from(ids).some((id,i)=>id!==null &&
      (typeof id!=="string" || steps(id).length>24 || steps(id).some(s=>!allow(s,i)))))
    throw Error("Invalid half or play.");
}

function readPlan(filename) {
  if (fs.statSync(filename).size>524288) throw Error("Use a plan up to 512 KB.");
  const data = read(filename);
  const multi=data.format==="mssb-three-innings-v2";
  if ((!multi && data.format!=="mssb-three-innings-v1") || data.innings!==3 ||
      !Array.isArray(data.halves) || data.halves.length!==6) throw Error("Wrong plan format.");
  const targets=[];
  const ids = data.halves.map((half,i) => {
    if (half.half!==halves[i] || half.bat!==(i%2?"Home":"Away") ||
        half.field!==(i%2?"Away":"Home") || half.optional!==(i===5)) throw Error("Wrong half or side.");
    const list=multi?half.steps:[half];
    if (!Array.isArray(list) || list.length>24 || (multi?"id" in half:"steps" in half))
      throw Error("Invalid half steps.");
    targets.push(JSON.stringify(list.map(s=>s.target??"")));
    const plays=list.map(s=>{
      if ((multi && !s.id) || !allow(s.id,i) || (s.script && s.script.id!==s.id) ||
          (!multi && (s.script?.id??null)!==s.id) || typeof (s.target??"")!=="string")
        throw Error("Wrong half, side or script.");
      return s.id;
    });
    return plays.join(".") || null;
  });
  const setup=JSON.stringify([data.fixture,data.mode,data.comparison,data.feature,data.procedures]);
  return {ids,targets,setup};
}
const plans=filename=>readPlan(filename).ids;

function boardFields(board, game) {
  if (!board || board.game_id !== BigInt("0x" + game).toString() || board.game_over !== false) return null;
  const keep = ["inning","half_inning","outs","balls","strikes","batter_roster_index","pitcher_roster_index",
    "score_left","score_right","cbRioRunnerOn1","cbRioRunnerOn2","cbRioRunnerOn3"];
  const sample=Object.fromEntries(keep.map(k => [k,board[k]]));
  if ([1,2].includes(board.home_team)) sample.home_team=board.home_team;
  if (board.player?.[1]?.character || board.player?.[2]?.character) {
    sample.positions=[1,2].flatMap(t=>Array.from({length:9},(_,i)=>{
      const pos=board.player[t]?.character?.[i]?.position;
      return ["P","C","1B","2B","3B","SS","LF","CF","RF"].includes(pos)?pos:null;
    }));
  }
  return sample;
}

function awayFirst(rows) {
  return rows.map(row=>{
    const b=row?.board;
    if (b?.home_team!==1) return row;
    return {...row,board:{...b,score_left:b.score_right,score_right:b.score_left,
      positions:b.positions?.slice(9).concat(b.positions.slice(0,9))}};
  });
}

function script(ids, i) {
  const list=steps(ids[i]);
  return [halves[i], ...(list.length ? list.flatMap((id,n)=>{
    const c=index.get(id);
    return [(list.length>1?(n+1)+". ":"")+c.title,c.setup,"Bat · "+c.offense,"Field · "+c.defense,"Check · "+c.expect];
  }) : ["No assignment. Take strikes to finish."])].join("\n");
}

function session(input) {
  const unpack=value=>Array.isArray(value)?{ids:value,targets:[]}:value;
  let {ids,targets,setup}=unpack(input);
  validate(ids);
  ids=[...ids];
  let game, expected = 0, active = -1, pitches = 0, current, closed = false, possibleFinish = false;
  function update(value) {
    const next=unpack(value);
    validate(next.ids);
    if (closed || setup!==next.setup) throw Error("Locked game settings changed.");
    if (ids.some((id,i)=>i<=active && (next.ids[i]!==id || targets[i]!==next.targets[i])))
      throw Error("Locked half changed.");
    ids=[...next.ids];
    targets=next.targets;
  }
  function observe(hud) {
    const key = hud["Event Num"];
    if (closed || typeof key!=="string" || !/^(0|[1-9]\d*)[ab]$/.test(key) ||
        typeof hud.GameID!=="string" || !/^[a-f0-9]+$/i.test(hud.GameID)) throw Error("Invalid HUD.");
    if (hud["Innings Selected"] !== 3 || hud["Loaded from HUD"] !== 0 || hud.Version !== "2.3.2")
      throw Error("Require a fresh three-inning Rio 2.3.2 game.");
    if (!game) game = hud.GameID;
    if (game !== hud.GameID) throw Error("Game changed. Use a new capture.");
    if (current?.key === key) return null;
    const n = Number(key.slice(0,-1)) * 2 + Number(key.endsWith("b"));
    if (n !== expected++) throw Error("Missed a HUD phase before " + key + ". Stop and check the feed.");
    const i = group(hud);
    if (!Number.isInteger(i) || i < 0 || (i !== active && (i !== active+1 || !key.endsWith("a"))))
      throw Error("Unexpected half-inning.");
    const lines = [];
    if (i !== active) {
      active = i;
      pitches = 0;
      lines.push(i < 6 ? script(ids,i) : "Extra inning. No scripted test.");
    }
    if (i<6 && key.endsWith("a") && ++pitches === Math.max(12,...steps(ids[i]).map(budget))+1)
      lines.push("Setup budget reached. Mark unreached goals and close the half.");
    if (key.endsWith("b") && hud.Outs + hud["Num Outs During Play"] === 3 && active < 5)
      lines.push("Next if played\n" + script(ids,active+1));
    current = {key, game, id:ids[active] ?? null, half:active, board:null};
    const three=hud.Outs+hud["Num Outs During Play"]===3;
    const runs=["Batter","1B","2B","3B"].map(k=>hud["Runner "+k])
      .filter(r=>r?.["Runner Result Base"]===4 && r["Out Type"]==="None").length;
    possibleFinish=key.endsWith("b") && i>=4 && (i%2 ?
      three || (hud["Home Score"]<=hud["Away Score"] && hud["Home Score"]+runs>hud["Away Score"]) :
      three && hud["Home Score"]>hud["Away Score"]);
    return lines;
  }
  function sample(board) {
    if (!current || closed) return;
    // PRSH can replace the last live board with the results screen before the HUD closes.
    if (possibleFinish && board?.game_over===true && board.game_id===BigInt("0x"+game).toString()) {
      current.resultsScreenSeen=true;
      return;
    }
    current.board = boardFields(board, game);
  }
  function finish() { closed = true; }
  return {observe, sample, update, finish, get current() {return current;},get possibleFinish(){return possibleFinish;}};
}

async function watch(planFile, hudFile, output, port) {
  if (!/^\d+$/.test(port) || Number(port) < 1024 || Number(port) > 65535) throw Error("Give the local PRSH port.");
  const plan = readPlan(planFile);
  const state = session(plan);
  const started = Date.now();
  const fd = fs.openSync(output,"wx",0o600);
  let stop = false, lastStamp = null, planStamp = fs.statSync(planFile).mtimeMs, busy = false;
  const folder=path.dirname(hudFile);
  let observed=false;
  let lastUpdate = started;
  process.once("SIGINT", () => { stop = true; });
  console.log("Armed. Use a fresh HUD directory. Stop with Ctrl+C after the last play.\n" + script(plan.ids,0));
  async function poll() {
    const forRow = state.current;
    if (busy || !forRow) return;
    busy = true;
    try {
      const res = await fetch("http://127.0.0.1:" + port + "/api/v1/state?key=score.1",
        {redirect:"error",signal:AbortSignal.timeout(500)});
      const board = res.ok ? await res.json() : null;
      if (state.current === forRow) state.sample(board);
    } catch { if (state.current === forRow) state.sample(null); }
    finally { busy = false; }
  }
  const timer = setInterval(poll,125);
  try {
    while (!stop && Date.now()-started < 30*60*1000) {
      if (fs.existsSync(folder)) observed=true;
      else if (observed) {
        console.log("HUD directory closed. Capture stopped. Compare the final report.");
        break;
      }
      const edited = fs.statSync(planFile).mtimeMs;
      if (edited !== planStamp) {
        const next = readPlan(planFile);
        state.update(next);
        planStamp = edited;
        console.log("Future scripts refreshed.");
        const i = (state.current?.half ?? -1) + 1;
        if (i < 6) console.log(script(next.ids,i));
      }
      const stamp = fs.statSync(hudFile,{throwIfNoEntry:false})?.mtimeMs;
      if (stamp && stamp >= started && stamp !== lastStamp) {
        let hud;
        try { hud = read(hudFile); } catch { await sleep(25); continue; }
        const prev = state.current;
        const lines = state.observe(hud);
        if (lines) {
          lastUpdate = Date.now();
          if (state.possibleFinish) void poll();
        }
        if (lines && prev) fs.writeSync(fd,privateLine(prev));
        if (lines?.length) console.log(lines.join("\n"));
        lastStamp = stamp;
      }
      if (state.current && Date.now()-lastUpdate > 65000) {
        console.log("No new phase for 65 seconds. Capture stopped. Check the final report.");
        break;
      }
      await sleep(15);
    }
    if (!state.possibleFinish) throw Error("Incomplete capture. No possible regulation finish.");
  } finally {
    clearInterval(timer);
    state.finish();
    if (state.current) fs.writeSync(fd,privateLine(state.current));
    fs.closeSync(fd);
  }
}

function run(args) {
  if (args[0] === "check" && args.length === 3) {
    const report = read(args[1]);
    const checks = audit(report);
    const rows = fs.readFileSync(args[2],"utf8").trim().split(/\r?\n/).map(line => JSON.parse(line));
    const result = checkBoard(report,awayFirst(rows));
    console.log(JSON.stringify({issues:checks.errors, ...result},null,2));
    if (checks.errors.length || result.differences.length) process.exitCode = 1;
  } else if (args.length === 4) return watch(...args);
  else throw Error("Use node watch.cjs PLAN HUD OUTPUT PORT or node watch.cjs check REPORT OUTPUT");
}
if (require.main === module) Promise.resolve().then(() => run(process.argv.slice(2))).catch(e => {
  console.error(e instanceof SyntaxError ? "Check JSON file format." : e.message);
  process.exitCode = 1;
});
module.exports = {session, boardFields, plans, readPlan, script, awayFirst};
