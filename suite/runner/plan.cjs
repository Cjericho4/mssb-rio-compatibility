"use strict";

const {halves, allow, audit, find, group, index} = require("../engine.js");
const {isDeepStrictEqual:equal} = require("node:util");
const supported = new Set(["take","looking","miss","swing-k","scoreless","slap","charge","bunt","ball","walk","forced-run","foul"]);
// Controller input for each unqualified play. The input never counts as proof of the result.
const experimentalInputs = {single:"charge",homer:"charge",hbp:"inside"};
const experimental = new Set(Object.keys(experimentalInputs));
const sides = ["Away","Home"];
const requireThat = (condition, message) => { if (!condition) throw Error(message); };

function compile(input,{experimental:optIn=false}={}) {
  const multi = input?.format === "mssb-three-innings-v2";
  requireThat((multi || input?.format === "mssb-three-innings-v1") && input.innings === 3 &&
    Array.isArray(input.halves) && input.halves.length === 6, "Open a saved three-inning plan (v1 or v2).");
  const blocked = [];
  if (input.comparison && input.comparison !== "baseline") blocked.push("Select an offline baseline plan in the builder.");
  if (input.fixture && input.fixture !== "synthetic-a") blocked.push("Custom practice fixtures need a separate setup.");

  const script = input.halves.map((half,i) => {
    requireThat(half?.half === halves[i] && half.optional === (i === 5) &&
      half.bat === sides[i%2] && half.field === sides[1-i%2], "Wrong sides or order at " + halves[i]);
    const steps = multi ? half.steps : half.id === null ? [] : [half];
    requireThat(Array.isArray(steps) && steps.length <= 24, "Invalid steps at " + halves[i]);
    return steps.map((step,n) => {
      const id = step?.id;
      const position = halves[i] + " · step " + (n+1);
      requireThat(typeof id === "string" && allow(id,i), "Invalid play at " + position);
      if (step.script && step.script.id !== id) throw Error("Conflicting script ID at " + position);
      const play = position + " · " + index.get(id).title;
      if (experimental.has(id)) {
        if (!optIn) blocked.push(play + " is experimental. Use runner/play.cjs with --experimental.");
      } else if (!supported.has(id)) blocked.push(play + " has no controller script.");
      if (step.target) blocked.push(play + " requires another fixture for targeted players.");
      if (id === "scoreless" && steps.length !== 1) blocked.push(play + " needs its own half.");
      return {id,half:i,step:n+1};
    });
  });
  requireThat(script.flat().length, "The plan has no plays.");
  requireThat(!blocked.length, "Cannot drive this plan. No game started.\n" + blocked.join("\n"));
  const separate = input.procedures ?? [];
  requireThat(Array.isArray(separate) && separate.every(id=>index.get(id)?.area === "Separate checks"),"Invalid separate procedure.");
  return {script,separate};
}

const bases = e => ["Runner 1B","Runner 2B","Runner 3B"].filter(k => e[k]).length;
const runners = e => [e["Runner Batter"],e["Runner 1B"],e["Runner 2B"],e["Runner 3B"]];
const runnerSlots = e => runners(e).slice(1).map(r=>r?.["Runner Roster Loc"] ?? null);
const runnerIds = e => runners(e).map(r=>r && [r["Runner Roster Loc"],r["Runner Char Id"],r["Runner Initial Base"]]);
const endsHalf = e => e.Outs + e["Num Outs During Play"] === 3;
const plate = e => e["Result of AB"];
function fixture(hud) {
  requireThat(hud.Version === "2.3.2" && hud["Innings Selected"] === 3 && hud["Loaded from HUD"] === 0 &&
    hud.TagSetID === -1 && hud.StadiumID === "Mario Stadium" && hud["Mercy On"] === 0 && hud["Star Skills On"] === 0 &&
    sides.every((team,i) => hud[team+" Port"] === i && hud[team+" CPU Level"] === null),
    "Expected the two-controller offline practice fixture.");
  requireThat(typeof hud.GameID === "string" && /^[0-9a-f]+$/i.test(hud.GameID), "Missing game ID.");
}

function checkStart(id,e) {
  if ((experimental.has(id) || ["take","slap","ball","walk","forced-run"].includes(id)) && (e.Balls || e.Strikes))
    return "Expected a fresh count";
  if (id === "miss" && e.Strikes) return "Expected zero strikes";
  if ((experimental.has(id) || ["walk","scoreless","bunt","looking","forced-run","foul"].includes(id)) && bases(e))
    return "Expected empty bases";
  if (id === "scoreless" && (e.Outs || e.Strikes || e.Balls)) return "Expected a fresh half";
  return "";
}

function motion(id,e) {
  if (id === "swing-k") return e.Strikes === 2 ? "miss" : "take";
  if (id === "walk" || id === "forced-run") return "ball";
  if (id === "foul") return e.Strikes === 2 ? "foul" : "take";
  if (["looking","scoreless"].includes(id)) return "take";
  if (experimental.has(id)) return experimentalInputs[id];
  return id || "take";
}
function complete(id,e,start) {
  if (id === "forced-run") return bases(start) === 3 && plate(e) !== "None";
  if (id === "foul") return start.Strikes === 2 || plate(e) !== "None";
  if (id === "scoreless") return endsHalf(e);
  if (id === "bunt") return plate(e) !== "None" || start.Strikes >= 1;
  if (["looking","swing-k","walk"].includes(id)) return plate(e) !== "None";
  return true;
}


const players = [
  ["DK","DK","DK","Toad(P)","Dry Bones(Gy)","Noki(B)","Noki(R)","Pianta(Y)","Diddy"],
  ["DK","Noki(G)","DK","Magikoopa(G)","Mario","Magikoopa(Y)","Koopa(R)","Paratroopa(G)","Shy Guy(B)"]
];
const positions = [
  ["P","SS","3B","1B","CF","LF","RF","2B","C"],
  ["P","SS","2B","3B","RF","1B","LF","C","CF"]
];
const fields = ["Inning","Half Inning","Outs","Balls","Strikes","Away Score","Home Score","Pitcher Roster Loc",
  "Batter Roster Loc","Star Chance","Away Stars","Home Stars","Pitcher Stamina","Chemistry Links on Base"];
function pitchSummary(e) {
  const p = structuredClone(e.Pitch);
  // Rio 2.3.2 quotes hang time only in the final report.
  if (Number.isInteger(p.Contact?.["Ball Hang Time"])) p.Contact["Ball Hang Time"] = String(p.Contact["Ball Hang Time"]);
  return [e.RBI,e["Dead Ball Reason"],plate(e),p];
}
function verifyRoster(rows, live=true) {
  sides.forEach((team,side) => players[side].forEach((name,n) => {
    const row = rows?.[team+" Roster "+n];
    requireThat(row?.CharID === name && row.RosterID === n && row.Captain === Number(n === 0) &&
      row.Team === String(side) && row.Superstar === 0 && (!live || row["Fielding Position"] === positions[side][n]) &&
      row["Batting Hand"] === "Right" && row["Fielding Hand"] === "Right",
      "Wrong practice lineup at "+team+" slot "+n);
  }));
}

function verifyCredits(report,slots) {
  for (const {key,row} of slots) {
    const bat = report.Events.filter(e => e["Half Inning"] === Number(row.Team) &&
      e["Batter Roster Loc"] === row.RosterID);
    const pitch = report.Events.filter(e => e["Half Inning"] !== Number(row.Team) &&
      e["Pitcher Roster Loc"] === row.RosterID);
    const count = (events,result) => events.filter(e=>plate(e)===result).length;
    const offense = row["Offensive Stats"], defense = row["Defensive Stats"];
    requireThat(offense.Strikeouts === count(bat,"Strikeout") && defense.Strikeouts === count(pitch,"Strikeout") &&
      offense["Walks (4 Balls)"] === count(bat,"Walk (BB)") && defense["Batters Walked"] === count(pitch,"Walk (BB)"),
      "Walk or strikeout credits differ for "+key);
    const offenseCounts = {
      "At Bats":bat.filter(e=>!["None","Walk (BB)","Walk (HBP)","SacFly","Bunt"].includes(plate(e))).length,
      Singles:count(bat,"Single"),Doubles:count(bat,"Double"),Triples:count(bat,"Triple"),
      "Walks (Hit)":count(bat,"Walk (HBP)"),"Sac Flys":count(bat,"SacFly"),
      "Successful Bunts":count(bat,"Bunt"),"Star Hits":0,"Bases Stolen":0
    };
    const defenseCounts = {
      "Batters Faced":pitch.length-count(pitch,"None"),"Batters Hit":count(pitch,"Walk (HBP)"),
      "Hits Allowed":pitch.filter(e=>hits.includes(plate(e))).length,"HRs Allowed":count(pitch,"HR"),
      "Runs Allowed":pitch.reduce((sum,e)=>sum+scored(e),0),
      "Outs Pitched":pitch.reduce((sum,e)=>sum+e["Num Outs During Play"],0),"Star Pitches Thrown":0
    };
    for (const [stats,expected] of [[offense,offenseCounts],[defense,defenseCounts]]) {
      for (const [name,value] of Object.entries(expected))
        requireThat(stats[name] === value,name+" credits differ for "+key);
    }
  }
}

class Session {
  constructor(plan) {
    this.plan = plan;
    this.steps = structuredClone(plan.script);
    this.events = [];
    this.half = 0;
    this.batters = [0,0];
    this.outs = 0;
    this.phase = "";
  }
  observe(hud) {
    const phase = hud["Event Num"];
    if (phase === this.phase && hud.GameID === this.game) {
      requireThat(equal(hud,this.last),"Conflicting duplicate HUD update at "+phase);
      return false;
    }
    const begin = !this.open;
    const i = this.events.length;
    requireThat(phase === i + (begin ? "a" : "b"), "Skipped or out-of-order HUD update at pitch "+(i+1));
    fixture(hud);
    if (!this.game) this.game = hud.GameID;
    requireThat(hud.GameID === this.game, "Game changed during the plan");
    verifyRoster(hud);
    requireThat(this.half < 6 && this.half === group(hud) && this.outs === hud.Outs &&
      this.batters[this.half%2] === hud["Batter Roster Loc"] && hud["Pitcher Roster Loc"] === 0,
      "Unexpected half, outs or lineup at pitch "+(i+1));
    if (begin) {
      requireThat(i ? equal(hud["Previous Event"],this.last["Previous Event"]) : hud["Previous Event"] == null,
        "Stale previous event at pitch "+(i+1));
      this.last = structuredClone(hud);
      this.phase = phase;
      const step = this.steps[this.half].find(s => s.end === undefined);
      if (step && step.start === undefined) {
        step.start = i;
        const reason = checkStart(step.id,hud);
        if (reason) {
          step.blocked = reason;
          step.end = i;
        }
      }
      const active = step?.blocked ? null : step;
      this.open = {hud:this.last,step:active,action:motion(active?.id,hud)};
      return true;
    }
    const {hud:start,step,action} = this.open;
    const prev = hud["Previous Event"];
    requireThat(prev?.Pitch && fields.every(k=>start[k]===hud[k]) && equal(runnerIds(start),runnerIds(hud)),
      "Pitch start and end differ at pitch "+(i+1));
    const event = {...prev,Outs:start.Outs,"Num Outs During Play":hud["Num Outs During Play"]};
    requireThat(Number.isInteger(event["Num Outs During Play"]),"Missing outs");
    this.last = structuredClone(hud);
    this.phase = phase;
    this.events.push({header:fields.map(k=>start[k]),runners:runners(this.last),pitch:pitchSummary(event),
      action,result:plate(event),swing:event.Pitch["Type of Swing"],outs:event["Num Outs During Play"]});
    if (step) {
      if (complete(step.id,event,start)) step.end = i;
      else if (i-step.start >= (step.id === "forced-run" ? 17 : 11)) {
        step.end = i;
        step.blocked = "Setup pitch limit reached";
      }
    }
    if (plate(event) !== "None") this.batters[this.half%2] = (this.batters[this.half%2]+1)%9;
    this.outs += event["Num Outs During Play"];
    if (this.outs === 3) {
      this.outs = 0;
      ++this.half;
    }
    this.open = null;
    return true;
  }
  verify(report,mode='offline') {
    requireThat(['offline','netplay'].includes(mode),'Unknown game type');
    const online=mode==='netplay';
    requireThat(!this.open && this.events.length && this.events.length === report?.Events?.length &&
      this.game === report.GameID && report.Netplay === Number(online) && report.TagSetID === -1 &&
      report.StadiumID === "Mario Stadium" && report["Innings Played"] === 3 &&
      sides.every(team=>report[team+" CPU Level"] === null),online ? "Missing or mismatched NetPlay final" : "Missing or mismatched offline final");
    verifyRoster(report["Character Game Stats"],false);
    const result = audit(report);
    requireThat(!result.errors.length,result.errors[0]);
    verifyCredits(report,result.slots);
    for (const {key,row} of result.slots) {
      for (const stat of ["Offensive Stats","Defensive Stats"])
        requireThat(equal(row[stat],this.last[key][stat]),"Last HUD and final credits differ for "+key);
    }
    this.events.forEach((entry,i)=>{
      const e = report.Events[i];
      requireThat(entry.header.every((value,n)=>value === e[fields[n]]) && entry.outs === e["Num Outs During Play"] &&
        e["Catcher Roster Loc"] === positions[1-e["Half Inning"]].indexOf("C") &&
        equal(entry.pitch,pitchSummary(e)) && equal(entry.runners,runners(e)),
        "HUD and final disagree at pitch "+(i+1));
    });
    const invalid = report.Events.map((e,i,events)=>!validPitch(e,events[i-1],events[i+1]) ||
      (this.events[i].action === "take" && !take(e)));
    const firstInvalid = invalid.indexOf(true);
    const observations = this.steps.flat().map(step => {
      const {id,half,start,end} = step;
      const trial = experimental.has(id);
      const record = {id,half:halves[half],step:step.step,
        ...(trial ? {experimental:true,inputIntent:experimentalInputs[id]} : {})};
      if (end === undefined || step.blocked)
        return {...record,status:"UNTESTED",reason:step.blocked || "Half ended before the requested play"};
      const e = report.Events[end];
      const segment = report.Events.slice(start,end+1);
      const next = report.Events[end+1];
      const hit = !invalid.slice(start,end+1).some(Boolean) && find(report,id,half).includes(end) &&
        checkPlay(id,segment,next);
      return {...record,fromPitch:start+1,toPitch:end+1,batter:e["Batter Roster Loc"],pitcher:e["Pitcher Roster Loc"],
        swing:e.Pitch["Type of Swing"],result:plate(e),contact:Boolean(e.Pitch.Contact),
        charge:e.Pitch.Contact?.["Charge Power Up"],outs:e["Num Outs During Play"],rbi:e.RBI,
        countBefore:[e.Balls,e.Strikes],basesBefore:runnerSlots(e),
        ...(id==="forced-run" ? {scorer:e["Runner 3B"]?.["Runner Roster Loc"],basesAfter:runnerSlots(next || {})} : {}),
        ...(trial ? {basesAfter:next ? runnerSlots(next) : null,scoreBefore:scores(e),scoreAfter:next ? scores(next) : null} : {}),
        status:hit?"VERIFIED":"NOT_OBSERVED",
        expected:index.get(id).expect};
    });
    return {format:"mssb-controller-run-v1",version:report.Version,source:online ? "NetPlay · one local controller" : "offline Rio · two controller pipes",
      status:firstInvalid < 0 && !this.plan.separate.length && observations.every(s=>s.status==="VERIFIED") ? "VERIFIED" : "INCOMPLETE",
      ...(firstInvalid < 0 ? {} : {reason:"Inconsistent count, runners, swing or result at pitch "+(firstInvalid+1)}),
      innings:3,events:result.count,phases:2*result.count,rows:result.slots.length,away:result.away,home:result.home,
      scope:"Recorded play outcomes only. Check controller timing, graphics, mod behavior and separate procedures independently.",
      observations,separateChecksNotRun:this.plan.separate,actions:this.events.map(e=>e.action)};
  }
}
const take = e => !e.Pitch.Contact && e.Pitch["Type of Swing"] === "None";
const called = e => take(e) && e.Pitch["In Strikezone"] === 1;
const hits = ["Single","Double","Triple","HR"];
const scores = e => sides.map(team=>e[team+" Score"]);
const scored = e => runners(e).filter(r=>r?.["Out Type"]==="None" && r["Runner Result Base"]===4).length;

function validRunners(e,next) {
  const after = [null,null,null];
  let outs = 0;
  for (const r of runners(e).filter(Boolean)) {
    const to = r["Runner Result Base"], out = r["Out Type"];
    if (out !== "None") {
      if (out === "Strike-out") {
        if (r !== e["Runner Batter"] || plate(e) !== "Strikeout" || to !== 0) return false;
      } else if (!["Tag","Caught","Force","Force Back"].includes(out) || to !== 255) return false;
      outs++;
      continue;
    }
    if (to === 4 || (r === e["Runner Batter"] && to === 0 && plate(e) === "None")) continue;
    if (!Number.isInteger(to) || to < 1 || to > 3 || after[to-1] !== null) return false;
    after[to-1] = r["Runner Roster Loc"];
  }
  if (["Strikeout","None"].includes(plate(e)) && (scored(e) || !equal(after,runnerSlots(e)))) return false;
  return e["Num Outs During Play"] === outs && (!next || endsHalf(e) || equal(after,runnerSlots(next)));
}

function validPitch(e,prev,next) {
  const p = e.Pitch, swing = p["Type of Swing"], ab = plate(e);
  const zone = p["In Strikezone"], contact = p.Contact?.["Contact Result - Primary"];
  const b = e["Runner Batter"], out = b["Out Type"], n = e["Num Outs During Play"];
  if ((!prev || endsHalf(prev)) && (e.Balls || e.Strikes || bases(e))) return false;
  if (group(e) === 5 && e["Home Score"] > e["Away Score"]) return false;
  if (![0,1].includes(zone) || !["None","Slap","Charge","Bunt"].includes(swing) || p["Star Pitch"] !== 0 ||
      !["Curve","Charge","ChangeUp"].includes(p["Pitch Type"]) ||
      !Number.isInteger(p["Pitch Speed"]) || p["Pitch Speed"] <= 0 || !Number.isFinite(p["Ball Position - Strikezone"]) ||
      (p.Contact && (swing === "None" || !["Fair","Out","Fielded","Foul"].includes(contact))) ||
      e.RBI > scored(e) || !validRunners(e,next)) return false;
  if (ab !== "None" && next && (next.Balls || next.Strikes)) return false;
  const foul = contact === "Foul";
  if (foul !== (e["Dead Ball Reason"] === "Foul Ball") ||
      (!p.Contact && e["Dead Ball Reason"] !== "N/A")) return false;
  if (ab === "None") {
    if (!next || n || b["Runner Result Base"] !== 0 || (p.Contact && !foul)) return false;
    const ball = take(e) && zone === 0;
    return next.Balls === e.Balls + Number(ball) &&
      next.Strikes === (foul ? Math.min(2,e.Strikes+1) : e.Strikes + Number(!ball));
  }
  if (ab === "Strikeout") return e.Strikes === 2 && n === 1 && out === "Strike-out" &&
    (called(e) || (swing !== "None" && (!p.Contact || (swing === "Bunt" && foul))));
  if (ab === "Walk (BB)" || ab === "Walk (HBP)") return take(e) && zone === 0 && !n &&
    b["Runner Result Base"] === 1 && (ab !== "Walk (BB)" || e.Balls === 3) && e.RBI === scored(e);
  if (!p.Contact || foul || out === "Strike-out") return false;
  if (hits.includes(ab)) return out === "None" && b["Runner Result Base"] >= hits.indexOf(ab)+1 && contact !== "Out";
  if (["Caught line-drive","Caught","Foul catch"].includes(ab)) return out === "Caught" && contact === "Out";
  return ["Out","Ground ball double Play","SacFly"].includes(ab) ?
    n > 0 : ["Bunt","Error","Batter safe, throw elsewhere"].includes(ab);
}

function checkWalkSequence(id,events,next) {
  const walks = id === "walk" ? 1 : id === "forced-run" ? 4 : 0;
  if (!walks || events.length !== walks*4 || !next) return false;
  const start = events[0];
  const slot = n => (start["Batter Roster Loc"] + n) % 9;
  const score = sides[start["Half Inning"]] + " Score";
  return [...events,next].every((e,i) => {
    const completed = Math.floor(i/4);
    const batter = slot(completed);
    if (group(e) !== group(start) || e.Outs !== start.Outs || e["Batter Roster Loc"] !== batter ||
        e.Balls !== i%4 || e.Strikes !== 0 || e[score] !== start[score] + Number(completed === 4)) return false;
    const after = i === events.length;
    const ballFour = i%4 === 3;
    if (!after && (!e.Pitch || !take(e) || e.Pitch["In Strikezone"] !== 0 || e["Num Outs During Play"] !== 0 ||
        plate(e) !== (ballFour ? "Walk (BB)" : "None") || e.RBI !== Number(ballFour && completed === 3))) return false;
    return runners(e).every((r,base) => {
      if (base > completed) return r == null;
      return r?.["Runner Roster Loc"] === slot(completed-base) && r["Runner Initial Base"] === base &&
        (after || (r["Runner Result Base"] === base + Number(ballFour) && r["Out Type"] === "None"));
    });
  });
}

// The next pitch must show the result, so a game-ending homer stays unverified.
function checkExperiment(id,events,next) {
  const [e] = events;
  if (events.length !== 1 || !next || group(next) !== group(e) || e.Balls || e.Strikes || bases(e) ||
      e["Num Outs During Play"] !== 0 || next.Outs !== e.Outs || next.Balls || next.Strikes) return false;
  const slot = e["Batter Roster Loc"], batter = e["Runner Batter"], run = Number(id === "homer");
  if (next["Batter Roster Loc"] !== (slot+1)%9 || batter["Runner Roster Loc"] !== slot ||
      batter["Out Type"] !== "None" || batter["Runner Result Base"] !== (run ? 4 : 1) || e.RBI !== run ||
      !equal(runnerSlots(next),run ? [null,null,null] : [slot,null,null]) ||
      !equal(scores(next),scores(e).map((score,side)=>score + (side === e["Half Inning"] ? run : 0)))) return false;
  if (id === "hbp") return take(e) && e.Pitch["In Strikezone"] === 0 && plate(e) === "Walk (HBP)";
  const power = e.Pitch.Contact?.["Charge Power Up"];
  return e.Pitch["Type of Swing"] === "Charge" && Number.isFinite(power) && power > 0 &&
    plate(e) === (run ? "HR" : "Single");
}

function checkPlay(id,events,next) {
  if (experimental.has(id)) return checkExperiment(id,events,next);
  const last = events.at(-1);
  const p = last.Pitch;
  const credited = next && group(next) === group(last) ?
    next["Batter Roster Loc"] === (last["Batter Roster Loc"]+1)%9 && !next.Balls && !next.Strikes : endsHalf(last);
  const setup = events.slice(0,-1);
  const miss = p["Type of Swing"] === "Slap" && !p.Contact && p["In Strikezone"] === 1;
  if (id === "take") return called(last);
  if (id === "ball") return take(last) && p["In Strikezone"] === 0;
  if (id === "miss") return miss;
  if (id === "looking" || id === "swing-k") return credited && setup.every(called) &&
    (id === "looking" ? called(last) : miss);
  if (id === "walk" || id === "forced-run") return checkWalkSequence(id,events,next);
  if (id === "foul") return setup.every(called) && p["Type of Swing"] === "Slap" &&
    p.Contact?.["Contact Result - Primary"] === "Foul" && plate(last) === "None";
  if (id === "bunt") return credited && setup.every(e=>e.Pitch["Type of Swing"]==="Bunt") &&
    !["Foul Ball","Home Run"].includes(last["Dead Ball Reason"]) && plate(last) !== "Foul catch" &&
    ["Fair","Out"].includes(p.Contact?.["Contact Result - Primary"]) &&
    (last["Num Outs During Play"] === 1 ? !next || !bases(next) :
      last["Num Outs During Play"] === 0 && next?.["Runner 1B"]?.["Runner Roster Loc"] === last["Batter Roster Loc"]);
  if (id === "scoreless") return events.length === 9 && events.every(called) && endsHalf(last);
  if (id === "slap") return p.Contact?.["Charge Power Up"] === 0;
  return id === "charge" && Number.isFinite(p.Contact?.["Charge Power Up"]) && p.Contact["Charge Power Up"] > 0;
}

module.exports = {compile,Session,supported,experimental,players,checkWalkSequence,checkExperiment};
