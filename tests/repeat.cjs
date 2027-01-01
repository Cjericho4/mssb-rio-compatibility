"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {spawnSync} = require("node:child_process");
const {fixture} = require("./suite.cjs");
const {createRun,repeat,planHash} = require("../suite/runner/repeat.cjs");
const {expected:inputHash} = require("../suite/runner/contact.cjs");
const {configHash} = require("../suite/runner/play.cjs");

function example(change=()=>{}) {
  const meta = {
    runId:randomUUID(),protocol:"rio-dtm-2p-v1",inputHash,configHash,planHash
  };
  const report = fixture();
  report.Netplay=0;
  report["Away Score"]=2;
  const actions=Array(86).fill("take");
  const observations=[];
  function play(id,half,fromPitch,batter,swing,result) {
    const walk=id==="forced-run";
    const toPitch=fromPitch+(walk?15:0);
    const contact=swing!=="None";
    const before=[1,2,3].map(n=>(batter+9-n)%9);
    actions.fill(walk?"ball":id,fromPitch-1,toPitch);
    observations.push({id,half,fromPitch,toPitch,step:1,status:"VERIFIED",batter,pitcher:0,swing,result,
      contact,charge:contact?Number(id==="charge"):undefined,outs:Number(result==="Out"),rbi:Number(walk),
      countBefore:walk?[3,0]:[0,0],basesBefore:walk?before:[null,null,null],
      ...(walk?{scorer:before[2],basesAfter:[batter,before[0],before[1]]}:{})});
  }
  play("slap","Top 1",1,0,"Slap","Single");
  play("charge","Bottom 1",11,0,"Charge","Single");
  play("forced-run","Top 2",21,7,"None","Walk (BB)");
  play("bunt","Bottom 2",46,4,"Bunt","Out");
  play("forced-run","Top 3",53,5,"None","Walk (BB)");
  play("take","Bottom 3",78,7,"None","None");
  const receipt={
    format:"mssb-controller-run-v1",version:"2.3.2",status:"VERIFIED",speed:3,innings:3,
    setupHash:"569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87",
    events:86,phases:172,rows:18,away:2,home:0,actions,observations,separateChecksNotRun:[],
    script:observations.map(o=>[o.id])
  };
  report.Events=actions.map((action,i)=>({"Event Num":i,Pitch:{"Pitch Speed":130,"Pitch Type":"Curve",
    "Type of Swing":observations.find(o=>o.toPitch===i+1)?.swing || "None","In Strikezone":Number(action!=="ball")}}));
  for (const [team,o] of observations.slice(0,2).entries()) {
    const e=report.Events[o.toPitch-1];
    Object.assign(e,{"Half Inning":team,"Batter Roster Loc":o.batter,"Pitcher Roster Loc":o.pitcher,
      "Runner Batter":{"Runner Char Id":"DK"}});
    Object.assign(e.Pitch,{"Pitcher Team Id":1-team,"Pitcher Char Id":"DK","Charge Type":"N/A",
      "Ball Position - Strikezone":-0.0363892,Contact:{"Contact Result - Primary":"Fair"}});
  }
  change(report,receipt,meta);
  return createRun(meta,receipt,report);
}

function batch(change) {
  return ["darwin","darwin","linux","linux","win32","win32"].map(platform=>({...example(change),platform}));
}

test("six matching independent launches, no private report fields",()=>{
  const runs=batch();
  const result=repeat(JSON.parse(JSON.stringify(runs)));
  assert.equal(result.status,"VERIFIED");
  assert.deepEqual(result.counts,{darwin:2,linux:2,win32:2});
  const safe=example((f,r,m)=>{
    f["Player Name"]=r.GameID=m.disc=r.observations[0].extra="private input";
  });
  assert.equal(safe.platform,process.platform);
  assert.doesNotMatch(JSON.stringify(safe),/GameID|private input|Character Game Stats|Pitch Speed/);
});

test("one partial, stopped, old or repeated attempt cannot qualify",()=>{
  const runs=batch();
  assert.throws(()=>repeat([...runs,example((_,r)=>r.status="INCOMPLETE")]),/Run 7 .*Incomplete/);
  assert.throws(()=>repeat([...runs,{status:"STOPPED"}]),/Missing repeat evidence/);
  assert.throws(()=>repeat([runs[0].receipt]),/Missing repeat evidence/);
  assert.throws(()=>repeat(runs.slice(0,5)),/two independent runs on win32/);
  runs[5].runId=runs[0].runId;
  assert.throws(()=>repeat(runs),/Duplicate launch/);
});

test("six matching launches must all use the current movie, configuration and saved plan",()=>{
  assert.equal(planHash,"154f1f89aa05f72f7fc17b41ac6f3e2d7211c860772c4e53efd7268a61368cfa");
  for (const [field,expected] of [["inputHash",/controller input/],["configHash",/emulation settings/],["planHash",/saved contact plan/]]) {
    const stale=batch((_,r,m)=>m[field]="0".repeat(64));
    assert.equal(new Set(stale.map(run=>run[field])).size,1);
    assert.throws(()=>repeat(stale),expected);
    const missing=batch((_,r,m)=>delete m[field]);
    assert.throws(()=>repeat(missing),field==="planHash"?expected:/Missing input or configuration digest/);
  }
});

test("reject substituted plan, protocol, settings, movie or incomplete receipt",()=>{
  for (const [change,expected] of [
    [r=>r.protocol="timer",/protocol/],
    [r=>r.planHash="a".repeat(64),/saved contact plan/],
    [r=>r.inputHash="c".repeat(64),/controller input/],
    [r=>r.configHash="f".repeat(64),/emulation settings/],
    [r=>r.receipt.speed=2,/emulation settings/],
    [r=>r.receipt.setupHash=r.inputHash,/practice setup/],
    [r=>r.receipt.phases--,/HUD/],
    [r=>r.receipt.rows--,/roster/],
    [r=>r.receipt.observations.pop(),/six observations/],
    [r=>r.receipt.observations[1].status="NOT_OBSERVED",/Bottom 1 charge/],
    [r=>r.receipt.observations[2].scorer=3,/runner credit/],
    [r=>r.receipt.observations[3].contact=false,/fair bunt/],
    [r=>r.receipt.actions[0]="take",/actions/],
    [r=>r.receipt.script.reverse(),/in order/],
    [r=>r.receipt.separateChecksNotRun=["netplay"],/Incomplete/],
    [r=>delete r.comparison.events,/final digests/],
    [r=>r.eventHashes.pop(),/Incomplete pitch/],
    [r=>r.playerHashes.pop(),/roster/]
  ]) {
    const runs=batch();
    change(runs[3]);
    assert.throws(()=>repeat(runs),expected);
  }
});

test("the first changed pitch fails even when the other event fields and all player stats match",()=>{
  const runs=batch();
  const last=example(f=>{ f.Events[12].Pitch["Pitch Speed"]++; f.Events[31].Pitch["Pitch Type"]="Charge"; });
  assert.equal(last.comparison.outcomes,runs[0].comparison.outcomes);
  assert.equal(last.comparison.playerStats,runs[0].comparison.playerStats);
  assert.notEqual(last.comparison.events,runs[0].comparison.events);
  assert.throws(()=>repeat([...runs,last]),/Run 7 .*pitch 13 \(pitch details only\)/);
});

test("report both strikes without treating the same speed as the same location",()=>{
  const {contactControls:c}=repeat(batch());
  assert.deepEqual([c.slap.pitch,c.charge.pitch],[1,11]);
  assert.deepEqual([c.slap.batterTeam,c.charge.batterTeam],[0,1]);
  assert.deepEqual([c.slap.swing,c.charge.swing],["Slap","Charge"]);
  assert.deepEqual([c.slap.pitchType,c.charge.speed,c.charge.chargeType],["Curve",130,"N/A"]);
  assert.deepEqual([c.slap.position,c.charge.position,c.positionDelta,c.identicalPosition],[-0.0363892,-0.0363892,0,true]);
  const runs=batch(f=>f.Events[10].Pitch["Ball Position - Strikezone"]=-0.0363891);
  assert.equal(new Set(runs.map(run=>run.comparison.events)).size,1);
  assert.equal(runs[0].contactControls.identicalPosition,false);
  assert.throws(()=>repeat(runs),/differ in position/);
  for (const run of runs) Object.assign(run.contactControls,{positionDelta:0,identicalPosition:true});
  assert.throws(()=>repeat(runs),/differ in position/);
});

test("bind the control summaries to their recorded pitches and launch metadata",()=>{
  const runs=batch();
  const {contactControls:c,eventHashes}=runs[0];
  assert.equal(c.slap.eventHash,eventHashes[0]);
  assert.equal(c.charge.eventHash,eventHashes[10]);
  c.charge.eventHash=c.slap.eventHash;
  assert.throws(()=>repeat(runs),/wrong event digest/);
  assert.throws(()=>example((_,r,m)=>r.playback={...m,runId:randomUUID()}),/differ in runId/);
  assert.throws(()=>example((_,r,m)=>r.playback={...m,inputHash:"c".repeat(64)}),/differ in inputHash/);
});

test("contact controls use the recorded pitches, both native DK identities and both team IDs",()=>{
  for (const [change,pattern] of [
    [e=>e["Runner Batter"]["Runner Char Id"]="Diddy",/DK vs DK/],
    [e=>e.Pitch["Pitcher Char Id"]="Diddy",/DK vs DK/],
    [e=>e.Pitch["Pitcher Team Id"]=1,/opposite sides/],
    [e=>e["Half Inning"]=0,/opposite sides/],
    [e=>e.Pitch["Type of Swing"]="Slap",/wrong swing/],
    [e=>e.Pitch["In Strikezone"]=0,/missing strike/],
    [e=>delete e.Pitch["Ball Position - Strikezone"],/position/],
    [e=>e.Pitch["Pitch Type"]="Charge",/pitchType.*Curve vs Charge/],
    [e=>e.Pitch["Pitch Speed"]=138,/speed.*130 vs 138/],
    [e=>e.Pitch["Charge Type"]="Slider",/chargeType/],
    [e=>delete e.Pitch.Contact,/missing contact result/]
  ]) {
    const bad=example(f=>change(f.Events[10]));
    assert.throws(()=>repeat([bad]),pattern);
  }
  const bad=example();
  bad.contactControls.identicalPosition=false;
  assert.throws(()=>repeat([bad]),/Inconsistent strike/);
  bad.contactControls.identicalPosition=true;
  bad.contactControls.positionDelta=0.0000001;
  assert.throws(()=>repeat([bad]),/Inconsistent strike/);
  delete bad.contactControls;
  assert.throws(()=>repeat([bad]),/Missing contact controls/);
});

test("compare all player slots, plays and aggregate digests independently",()=>{
  const runs=batch();
  const changed=example(f=>f["Character Game Stats"]["Home Roster 8"]["Offensive Stats"].Hits++);
  assert.throws(()=>repeat([...runs,changed]),/Home Roster 8/);
  const other=example();
  other.receipt.observations[1].charge=0.98;
  assert.throws(()=>repeat([...runs,other]),/Bottom 1 charge differs in charge/);
  for (const field of ["events","playerStats","outcomes"]) {
    const next=example();
    next.comparison[field]="f".repeat(64);
    assert.throws(()=>repeat([...runs,next]),new RegExp("Different final "+field));
  }
  assert.throws(()=>example(f=>f.Netplay=1),/completed offline/);
  assert.throws(()=>example(f=>f["Away Score"]++),/different scores/);
});

test("CLI reads saved bundles, exits nonzero on replayed or missing input",t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"rio-repeat-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const files=batch().map((run,i)=>{
    const file=path.join(dir,"run "+i+".json");
    fs.writeFileSync(file,JSON.stringify(run));
    return file;
  });
  const cli=(...args)=>spawnSync(process.execPath,[require.resolve("../suite/runner/repeat.cjs"),...args],{encoding:"utf8"});
  const pass=cli(...files);
  assert.equal(pass.status,0,pass.stderr);
  assert.equal(JSON.parse(pass.stdout).status,"VERIFIED");
  assert.equal(cli(...files,files[0]).status,1);
  assert.equal(cli(...files,path.join(dir,"missing.json")).status,1);
});
