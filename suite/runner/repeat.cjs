"use strict";

const fs = require("node:fs");
const {isDeepStrictEqual:equal} = require("node:util");
const {measure,digest} = require("./measure.cjs");

const format = "mssb-contact-repeat-v1";
const planHash = "154f1f89aa05f72f7fc17b41ac6f3e2d7211c860772c4e53efd7268a61368cfa";
const setupHash = "569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87";
const plays = ["slap","charge","forced-run","bunt","forced-run","take"];
const platforms = ["darwin","linux","win32"];
const slots = ["Away","Home"].flatMap(side=>Array.from({length:9},(_,i)=>side+" Roster "+i));
const check = (ok,message) => { if (!ok) throw Error(message); };
const hash = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const pick = (obj,keys) => Object.fromEntries(keys.filter(k=>obj[k]!==undefined).map(k=>[k,obj[k]]));
const playFields = ["id","half","step","status","fromPitch","toPitch","batter","pitcher","swing","result",
  "contact","charge","outs","rbi","countBefore","basesBefore","scorer","basesAfter"];

function contactControls(receipt,events) {
  function sample(step) {
    const pitch = receipt.observations[step]?.toPitch;
    const e = events[pitch-1];
    const p = e?.Pitch;
    if (!p) return null;
    return {
      pitch,eventHash:digest(e),batterTeam:e["Half Inning"],batterSlot:e["Batter Roster Loc"],batterChar:e["Runner Batter"]?.["Runner Char Id"],
      pitcherTeam:p["Pitcher Team Id"],pitcherSlot:e["Pitcher Roster Loc"],pitcherChar:p["Pitcher Char Id"],
      pitchType:p["Pitch Type"],speed:p["Pitch Speed"],chargeType:p["Charge Type"],
      inStrikezone:p["In Strikezone"],position:p["Ball Position - Strikezone"],swing:p["Type of Swing"],
      contactResult:p.Contact?.["Contact Result - Primary"] ?? null
    };
  }
  const slap = sample(0), charge = sample(1);
  const located = Number.isFinite(slap?.position) && Number.isFinite(charge?.position);
  return {slap,charge,positionDelta:located ? charge.position-slap.position : null,
    identicalPosition:located ? charge.position===slap.position : null};
}

function createRun(meta,receipt,report) {
  const comparison = measure(report);
  if (receipt.playback) {
    for (const key of ["runId","protocol","inputHash","configHash","planHash"])
      check(receipt.playback[key]===meta[key],"Playback and receipt differ in "+key);
  }
  check(comparison.pitches===receipt.events && equal(comparison.score,[receipt.away,receipt.home]),
    "Final and receipt have different scores or pitch counts");
  const rows = report["Character Game Stats"];
  const playerHashes = slots.map(key=>{
    check(rows[key],"Missing "+key);
    return digest(rows[key]);
  });
  return {
    format,platform:process.platform,...pick(meta,["runId","protocol","inputHash","configHash","planHash"]),
    receipt:{...pick(receipt,["format","version","status","setupHash","speed","innings","events","phases",
      "rows","away","home","separateChecksNotRun","script","actions"]),
      observations:receipt.observations.map(o=>pick(o,playFields))},
    contactControls:contactControls(receipt,report.Events),
    comparison,eventHashes:report.Events.map(e=>digest(e)),playerHashes
  };
}

const slot = n => Number.isInteger(n) && n >= 0 && n < 9;
const count = n => Number.isSafeInteger(n) && n >= 0;
const hashes = (values,n) => Array.isArray(values) && values.length===n && values.every(hash);

function verifyPlays(r) {
  check(equal(r.script,plays.map(id=>[id])),"Expected the six contact plays in order");
  check(Array.isArray(r.observations) && r.observations.length===6,"Expected six observations");
  const actions = Array(r.events).fill("take");
  let last = 0;
  for (const [i,id] of plays.entries()) {
    const half = ["Top ","Bottom "][i%2]+(1+Math.floor(i/2));
    const o = r.observations[i];
    const expect = (ok,message) => check(ok,half+" "+id+" · "+message);
    expect(o?.id===id && o.half===half && o.step===1,"wrong script position");
    expect(o.status==="VERIFIED","play did not verify");
    const from=o.fromPitch, to=o.toPitch, width=to-from+1;
    expect(count(from) && count(to) && from>last && to>=from && to<=r.events &&
      (id==="forced-run" ? width===16 : width===1 || (id==="bunt" && width===2)),"invalid pitch range");
    expect(slot(o.batter) && o.pitcher===0 && (i>=2 || o.batter===0),"wrong batter or pitcher");
    expect(count(o.outs) && o.outs<=3 && count(o.rbi) && typeof o.result==="string" && o.result,"missing play details");
    if (id==="forced-run") {
      const before = [1,2,3].map(n=>(o.batter+9-n)%9);
      expect(o.swing==="None" && o.contact===false && o.result==="Walk (BB)" && !o.outs && o.rbi===1 &&
        equal(o.countBefore,[3,0]) && equal(o.basesBefore,before) && o.scorer===before[2] &&
        equal(o.basesAfter,[o.batter,before[0],before[1]]),"wrong walk or runner credit");
    } else {
      expect(equal(o.basesBefore,[null,null,null]) && equal(o.countBefore,[0,width-1]),"wrong starting state");
      if (id==="take") expect(o.swing==="None" && o.contact===false && o.result==="None" && !o.outs && !o.rbi,"wrong take");
      if (id==="slap") expect(o.swing==="Slap" && o.contact===true && o.charge===0,"missing slap contact");
      if (id==="charge") expect(o.swing==="Charge" && o.contact===true && Number.isFinite(o.charge) && o.charge>0,"missing charged contact");
      if (id==="bunt") expect(o.swing==="Bunt" && o.contact===true && !["None","Strikeout"].includes(o.result),"missing fair bunt");
    }
    actions.fill(id==="forced-run" ? "ball" : id,from-1,to);
    last=to;
  }
  check(r.observations[0].fromPitch===1,"Expected the first slap at pitch 1");
  check(equal(r.actions,actions),"Controller actions disagree with the play intervals");
}

function verifyControls({contactControls:controls,receipt,eventHashes}) {
  check(controls?.slap && controls.charge,"Missing contact controls");
  const {slap,charge} = controls;
  for (const [team,sample] of [slap,charge].entries()) {
    const play = receipt.observations[team];
    const at = play.id+" at pitch "+play.toPitch+" · ";
    check(sample.pitch===play.toPitch && sample.eventHash===eventHashes[play.toPitch-1],at+"wrong event digest");
    check(sample.swing===play.swing,at+"wrong swing");
    check(sample.batterTeam===team && sample.pitcherTeam===1-team &&
      sample.batterSlot===play.batter && sample.pitcherSlot===play.pitcher &&
      sample.batterChar==="DK" && sample.pitcherChar==="DK",at+"expected DK vs DK on opposite sides");
    check(sample.inStrikezone===1 && Number.isFinite(sample.position),at+"missing strike or position");
    check(["Curve","Charge","ChangeUp"].includes(sample.pitchType) && count(sample.speed) && sample.speed>0 &&
      ["N/A","Charged Captain Star","Slider","Perfect"].includes(sample.chargeType),at+"missing pitch details");
    check(["Fair","Out","Fielded","Foul"].includes(sample.contactResult),at+"missing contact result");
  }
  for (const field of ["pitchType","chargeType","speed","position"])
    check(slap[field]===charge[field],"Slap and charge differ in "+field+" ("+slap[field]+" vs "+charge[field]+")");
  check(controls.positionDelta===0 && controls.identicalPosition===true,"Inconsistent strike positions");
}

function validate(run) {
  check(run?.format===format,"Missing repeat evidence. Old, stopped or unwrapped receipts cannot qualify");
  check(platforms.includes(run.platform),"Unsupported platform");
  check(typeof run.runId==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(run.runId),"Missing launch UUID");
  check(run.protocol==="rio-dtm-2p-v1","Unexpected input protocol");
  check(run.planHash===planHash,"Wrong saved contact plan");
  check(hash(run.inputHash) && hash(run.configHash),"Missing input or configuration digest");
  check(run.inputHash===require("./contact.cjs").expected,"Different controller input from the current movie");
  check(run.configHash===require("./play.cjs").configHash,"Different emulation settings from the current runner");
  const {receipt:r,comparison:c} = run;
  check(r?.format==="mssb-controller-run-v1" && r.version==="2.3.2" && r.setupHash===setupHash,"Wrong receipt, Rio version or practice setup");
  check(r.status==="VERIFIED" && equal(r.separateChecksNotRun,[]),"Incomplete or stopped run");
  check(r.innings===3 && r.rows===18 && count(r.events) && r.events>0 && r.phases===2*r.events &&
    hashes(run.eventHashes,r.events) && hashes(run.playerHashes,18),"Incomplete pitch, HUD or roster evidence");
  check(Number.isFinite(r.speed) && r.speed>=0,"Missing speed setting");
  check(c?.format==="mssb-run-comparison-v1" && c.pitches===r.events && count(r.away) && r.away>=2 &&
    count(r.home) && equal(c.score,[r.away,r.home]),"Missing or conflicting score and pitch count");
  check(hash(c.events) && hash(c.outcomes) && hash(c.playerStats),"Incomplete final digests");
  verifyPlays(r);
  verifyControls(run);
}

function compare(a,b) {
  check(a.receipt.speed===b.receipt.speed,"Different emulation settings");
  const n = Math.min(a.eventHashes.length,b.eventHashes.length);
  for (let i=0;i<n;i++) {
    check(a.receipt.actions[i]===b.receipt.actions[i],"Controller action differs at pitch "+(i+1));
    check(a.eventHashes[i]===b.eventHashes[i],"Event differs at pitch "+(i+1)+
      (a.comparison.outcomes===b.comparison.outcomes ? " (pitch details only)" : ""));
  }
  check(a.eventHashes.length===b.eventHashes.length,"One game ended after pitch "+n);
  check(equal(a.contactControls,b.contactControls),"Contact controls differ");
  for (const [i,play] of a.receipt.observations.entries()) {
    for (const key of playFields) check(equal(play[key],b.receipt.observations[i][key]),play.half+" "+play.id+" differs in "+key);
  }
  for (const [i,key] of slots.entries()) check(a.playerHashes[i]===b.playerHashes[i],"Player stats differ at "+key);
  for (const key of ["score","events","outcomes","playerStats"])
    check(equal(a.comparison[key],b.comparison[key]),"Different final "+key);
}

function repeat(runs) {
  const ids = new Set();
  const counts = Object.fromEntries(platforms.map(p=>[p,0]));
  for (const [i,run] of runs.entries()) {
    try {
      validate(run);
      check(!ids.has(run.runId),"Duplicate launch UUID");
      ids.add(run.runId);
      counts[run.platform]++;
      if (i) compare(runs[0],run);
    } catch (error) {
      throw Error("Run "+(i+1)+" · "+error.message);
    }
  }
  for (const platform of platforms) check(counts[platform]>=2,"Need two independent runs on "+platform);
  return {status:"VERIFIED",counts,contactControls:runs[0].contactControls,comparison:runs[0].comparison};
}

if (require.main===module) {
  try {
    const files = process.argv.slice(2);
    check(files.length,"Usage: node repeat.cjs <repeat.json> ...");
    const runs = files.map((file,i)=>{
      try { return JSON.parse(fs.readFileSync(file,"utf8")); }
      catch { throw Error("Cannot read JSON for run "+(i+1)); }
    });
    console.log(JSON.stringify(repeat(runs),null,2));
  } catch (error) {
    console.error("STOP:",error.message);
    process.exitCode=1;
  }
}

module.exports = {createRun,repeat,planHash,validate,compare};
