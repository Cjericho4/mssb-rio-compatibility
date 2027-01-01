"use strict";

const assert = require("node:assert/strict");
const {test} = require("node:test");
const {createHash} = require("node:crypto");
const {buildMovie,encode,supported} = require("../suite/runner/contact.cjs");
const {makePlan} = require("../suite/engine.js");
const {compile} = require("../suite/runner/plan.cjs");
const {checkHomer,verifyReplay,planHash}=require("../suite/runner/check-homer.cjs");
const {movieMetadata}=require("../suite/runner/play.cjs");
const homerBytes=require("node:fs").readFileSync(require.resolve("../suite/plans/experimental-homer.json"));
const homer=compile(JSON.parse(homerBytes),{experimental:true});

const setup = "569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87";
const ids = ["slap","charge","forced-run","bunt","forced-run","take"];
const plan = compile(makePlan(ids,[],"single",""));
const pad = (file,poll,port) => [...file.subarray(256+16*poll+8*port,264+16*poll+8*port)];
const neutral = [0,64,0,0,128,128,128,128];

test("boot recording preserves the controller order and returns both sticks to neutral",()=>{
  const file=encode({polls:5,ports:[[[1,2,2,128]],[[0,1,0,255],[3,1,4,128]]]});
  assert.equal(file.subarray(0,10).toString("ascii"),"DTM\x1aGYQE01");
  assert.deepEqual([...file.subarray(10,13)],[0,3,0]);
  assert.equal(file[137],0);
  assert.equal(Number(file.readBigUInt64LE(21)),(file.length-256)/8);
  assert.equal(file.readBigUInt64LE(129),1735657200n);
  assert.equal(file.readBigUInt64LE(237),874800000000n);
  assert.deepEqual(pad(file,0,0),neutral);
  assert.deepEqual(pad(file,0,1),[0,64,0,0,255,128,128,128]);
  for(const i of [1,2]) assert.deepEqual(pad(file,i,0),[2,64,0,0,128,128,128,128]);
  assert.deepEqual(pad(file,3,0),neutral);
  assert.deepEqual(pad(file,3,1),[4,64,0,0,128,128,128,128]);
  for(const port of [0,1]) assert.deepEqual(pad(file,3604,port),neutral);
});

test("a changed plan or a separate procedure cannot silently replay the reference",()=>{
  assert.ok(supported(plan));
  assert.throws(()=>buildMovie(plan,"other"),/setup/);
  assert.equal(buildMovie({...plan,separate:["unverified"]},setup),null);
  const extra=structuredClone(plan);
  extra.script[0].push({id:"take"});
  assert.equal(buildMovie(extra,setup),null);
  for(const i of ids.keys()){
    const copy=structuredClone(plan);
    copy.script[i][0].id="ball";
    assert.equal(buildMovie(copy,setup),null);
  }
});

test("reject overlapping, truncated or non-controller data",()=>{
  for(const first of [[[0,10,2,128],[1,1,2,128]],[[9,2,0,255]],[[1,1,8,128]],[[0,1,0,256]],[[1,-1,2,128]]])
    assert.throws(()=>encode({polls:10,ports:[first,[]]}));
  assert.throws(()=>encode({polls:1e9,ports:[[],[]]}));
  assert.throws(()=>encode({polls:3,ports:[[]]}));
});

test("the two DK contact controls use neutral pitching sticks",()=>{
  const file=buildMovie(plan,setup);
  assert.equal(createHash("sha256").update(file).digest("hex"),"deb879c32b304438fffe4d9c9b530f4fa86f18e16053e428c6802d087f76e04d");
  for(const [port,start,width,button] of [[0,2306,10,2],[1,7528,142,2],[1,30224,384,4]]) {
    assert.equal(pad(file,start-1,port)[0],0);
    for(let i=0;i<width;i++) assert.equal(pad(file,start+i,port)[0],button);
    assert.equal(pad(file,start+width,port)[0],0);
  }
  for (const [port,from,to] of [[1,1900,2370],[0,7200,7800]])
    for(let poll=from;poll<to;poll++)
      assert.deepEqual(pad(file,poll,port).slice(4,6),[128,128]);
});

test("solo homer fixes the swing and all six pitching windows without changing the contact movie",()=>{
  const original=buildMovie(plan,setup);
  const file=buildMovie(homer,setup);
  assert.equal(createHash("sha256").update(file).digest("hex"),"db793a2fd3fcd71750cdb806cd062d5fb38ad48d4b5e6b6d269297eb1e3434de");
  assert.equal(movieMetadata(file,homerBytes).planHash,planHash);
  assert.deepEqual(file.subarray(256,256+16*2164),original.subarray(256,256+16*2164));
  for (let i=2164;i<2306;i++) {
    assert.deepEqual(pad(file,i,0),[2,...neutral.slice(1)]);
    assert.deepEqual(pad(file,i,1),neutral);
  }
  assert.deepEqual(pad(file,2306,0),neutral);
  const boundaries=[2916,9366,15876,22386,28896,35406,41916];
  for (let i=0;i<6;i++) {
    for (let poll=boundaries[i];poll<boundaries[i+1];poll++) {
      assert.deepEqual(pad(file,poll,i%2),neutral);
      assert.equal(pad(file,poll,1-i%2)[0],(poll-boundaries[i])%30<12?2:0);
    }
  }
  for (const port of [0,1]) for (const poll of [41916,44999,48599])
    assert.deepEqual(pad(file,poll,port),neutral);
  assert.deepEqual(buildMovie(plan,setup),original);
  assert.throws(()=>buildMovie(homer,"different"),/setup/);
  assert.equal(buildMovie({...homer,separate:["extra"]},setup),null);
  const extra=structuredClone(homer);
  extra.script[1].push({id:"single"});
  assert.equal(buildMovie(extra,setup),null);
  assert.equal(buildMovie(compile(require("../suite/plans/experimental-plate.json"),{experimental:true}),setup),null);
});

function homerReview() {
  const playback=movieMetadata(buildMovie(homer,setup),homerBytes);
  return {
    format:"mssb-controller-run-v1",version:"2.3.2",status:"VERIFIED",setupHash:setup,speed:3,
    innings:3,events:55,phases:110,rows:18,away:1,home:0,separateChecksNotRun:[],
    execution:{platform:"darwin",transport:"movie",runId:playback.runId,planHash,configHash:playback.configHash},
    playback,script:[["homer"],[],[],[],[],[]],actions:["charge",...Array(54).fill("take")],
    observations:[{
      id:"homer",half:"Top 1",step:1,experimental:true,inputIntent:"charge",status:"VERIFIED",
      fromPitch:1,toPitch:1,batter:0,pitcher:0,swing:"Charge",result:"HR",contact:true,charge:1,
      outs:0,rbi:1,countBefore:[0,0],basesBefore:[null,null,null],basesAfter:[null,null,null],
      scoreBefore:[0,0],scoreAfter:[1,0]
    }],
    comparison:{format:"mssb-run-comparison-v1",score:[1,0],pitches:55,
      events:"9c0c3069829709986423eb90bcc722aa17920fc1718b7b4479bcd6dc06d0087b",
      outcomes:"5cfd1ff5055d786425ba75c622ab00a88552b73eeece1a1349a8398e49e3e068",
      playerStats:"de45ef3efface29cdfdc6c55d7eb4e7e924ae914f984ee6330c6a2b362cd2a7f"}
  };
}

test("solo homer comparison distinguishes a single game, a duplicate and distinct receipts",()=>{
  const a=homerReview(), b=homerReview();
  verifyReplay(a);
  assert.equal(a.status,"VERIFIED");
  assert.equal(checkHomer([a]).strictEventMatch,null);
  assert.equal(checkHomer([a,b]).strictEventMatch,true);
  assert.throws(()=>checkHomer([]));
  assert.throws(()=>checkHomer([a,structuredClone(a)]),/Duplicate/);
  b.comparison.events="7207933fa40199351a17dcbf62648ea61975261bef2626091f319524e848e6b4";
  assert.throws(()=>checkHomer([a,b]),/format changed/);
  b.execution.platform="linux";
  assert.equal(checkHomer([a,b]).strictEventMatch,false);
  assert.deepEqual(checkHomer([a,b]).counts,{darwin:1,linux:1});
});

test("solo replay cannot pass on score alone, another input or changed pitch or roster data",()=>{
  const base=homerReview();
  for (const change of [
    r=>r.status="INCOMPLETE", r=>r.rows--, r=>r.phases--, r=>r.home++, r=>r.setupHash="other",
    r=>r.playback.inputHash=require("../suite/runner/contact.cjs").expected,
    r=>r.execution.transport="pipes", r=>r.playback.runId="other",
    r=>r.execution.planHash=r.playback.planHash="other", r=>r.playback.configHash=r.execution.configHash="other",
    r=>r.actions[1]="ball", r=>r.script[1].push("single"),
    r=>{r.actions.push("take"); r.events++; r.phases+=2; r.comparison.pitches++;},
    r=>r.observations[0].charge=0.4, r=>r.observations[0].result="Single",
    r=>r.observations[0].rbi=0, r=>r.observations[0].toPitch=2,
    r=>r.observations[0].basesAfter[0]=0, r=>r.observations[0].scoreAfter=[0,1],
    ...["events","outcomes","playerStats"].map(key=>r=>r.comparison[key]="1".repeat(64))
  ]) {
    const altered=structuredClone(base);
    change(altered);
    assert.throws(()=>checkHomer([altered]),String(change));
    verifyReplay(altered);
    assert.equal(altered.status,"INCOMPLETE");
  }
});
