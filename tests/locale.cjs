"use strict";

const assert = require("node:assert/strict");
const {test} = require("node:test");
const {randomUUID} = require("node:crypto");
const {spawnSync} = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {fixture} = require("./suite.cjs");
const {players} = require("../suite/runner/plan.cjs");
const {expected:inputHash} = require("../suite/runner/contact.cjs");
const {configHash} = require("../suite/runner/play.cjs");
const {createRun,planHash,repeat} = require("../suite/runner/repeat.cjs");
const {buildProof,proveLocale} = require("../suite/runner/locale.cjs");
const {buildBaseline,qualify,qualifyFifteen} = require("../suite/runner/check-contact.cjs");

function game(grouped) {
  const report = Object.assign(fixture(),{Netplay:0,TagSetID:-1,"Away CPU Level":null,"Home CPU Level":null,
    "Away Score":2,"Player Name":"private text"});
  for (const [i,team] of ["Away","Home"].entries()) players[i].forEach((CharID,n)=>
    Object.assign(report["Character Game Stats"][team+" Roster "+n],{CharID,Team:String(i),Captain:Number(n===0),
      Superstar:0,"Fielding Hand":"Right","Batting Hand":"Right"}));
  const actions = Array(84).fill("take");
  report.Events=actions.map((_,i)=>({"Event Num":i,Pitch:{"Pitch Type":"Charge","Pitch Speed":138}}));
  function swing(id,pitch,batter,swing,result) {
    const walk=id==="forced-run", contact=swing!=="None";
    const fromPitch=walk?pitch-15:pitch;
    actions.fill(walk?"ball":id,fromPitch-1,pitch);
    return {id,step:1,fromPitch,toPitch:pitch,batter,pitcher:0,swing,result,contact,
      status:"VERIFIED",rbi:Number(walk),outs:Number(result==="Out"),countBefore:[walk?3:0,0],
      basesBefore:walk?[batter-1,batter-2,batter-3]:[null,null,null],
      ...(contact?{charge:Number(id==="charge")}:{}),
      ...(walk?{scorer:batter-3,basesAfter:[batter,batter-1,batter-2]}:{})};
  }
  const observations=[
    swing("slap",1,0,"Slap","Out"),swing("charge",8,0,"Charge","Single"),
    swing("forced-run",33,6,"None","Walk (BB)"),swing("bunt",43,4,"Bunt","Out"),
    swing("forced-run",65,4,"None","Walk (BB)"),swing("take",75,7,"None","None")
  ];
  for (const [i,o] of observations.entries()) {
    o.half=(i%2?"Bottom ":"Top ")+(Math.floor(i/2)+1);
    if (!o.contact) continue;
    const e=report.Events[o.toPitch-1];
    Object.assign(e,{"Half Inning":i%2,"Batter Roster Loc":o.batter,"Pitcher Roster Loc":0,
      "Runner Batter":{"Runner Char Id":"DK"}});
    Object.assign(e.Pitch,{"Pitcher Team Id":1-i%2,"Pitcher Char Id":"DK","Type of Swing":o.swing,
      "Charge Type":"Slider","Ball Position - Strikezone":-0.03,"In Strikezone":1,Contact:{
        "Contact Result - Primary":"Fair","Frame of Swing Upon Contact":"0","Ball Power":"42",
        "Vert Angle":"999","Horiz Angle":grouped?"1,000":"1000",RNG1:grouped?"65,535":"65535",
        RNG2:grouped?"1,303":"1303",RNG3:"1",other:"1,234"
      }});
  }
  const receipt={format:"mssb-controller-run-v1",version:"2.3.2",speed:3,status:"VERIFIED",innings:3,
    setupHash:"569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87",
    actions,observations,events:84,phases:168,rows:18,away:2,home:0,separateChecksNotRun:[],
    script:observations.map(o=>[o.id])};
  return {report,receipt};
}

function attempt(platform,grouped,mutate=()=>{}) {
  const {report,receipt}=game(grouped);
  mutate(report);
  return {...createRun({runId:randomUUID(),protocol:"rio-dtm-2p-v1",inputHash,configHash,planHash},
    receipt,report),platform};
}
function batch() {
  return ["darwin","linux","win32"].flatMap(os=>[0,1].map(()=>attempt(os,os!=="linux")));
}

test("either reference builds the same two-format baseline for independent new launches",()=>{
  const baseline=buildBaseline(game(true).report,batch());
  assert.deepEqual(buildBaseline(game(false).report,batch()),baseline);
  assert.doesNotMatch(JSON.stringify(baseline),/private text|GameID|Player Name|runId|character game stats/i);
  const runs=batch();
  const result=qualify(runs,false,baseline);
  assert.equal(result.scope,"cross-platform contact replay");
  assert.equal(result.status,"VERIFIED");
  assert.deepEqual(result.counts,{darwin:2,linux:2,win32:2});
  assert.deepEqual(result.formats,{darwin:"grouped",linux:"plain",win32:"grouped"});
  assert.equal(result.strictOriginalEventMatch,false);
  assert.equal(result.numericEquivalent,true);
  assert.deepEqual(result.differences,baseline.differences);
  assert.deepEqual(result.eventDigests,{darwin:runs[0].comparison.events,linux:runs[2].comparison.events,
    win32:runs[4].comparison.events});
  for (const grouped of [true,false]) {
    const same=runs.map(r=>attempt(r.platform,grouped));
    const strict=qualify(same,false,baseline);
    assert.equal(strict.strictOriginalEventMatch,true);
    assert.deepEqual(strict.differences,[]);
    assert.throws(()=>buildBaseline(game(grouped).report,same),/No verified .* sample/);
  }
});

test("a single baseline check makes no claim about another platform or repeat",()=>{
  const baseline=buildBaseline(game(false).report,batch());
  for (const run of [attempt("linux",false),attempt("win32",true)]) {
    const result=qualify([run],true,baseline);
    assert.equal(result.scope,"single baseline check");
    assert.equal(result.status,"VERIFIED");
    assert.equal(result.strictOriginalEventMatch,null);
    assert.deepEqual(result.differences,[]);
    assert.deepEqual(Object.keys(result.formats),[run.platform]);
    assert.deepEqual(result.eventDigests,{[run.platform]:run.comparison.events});
    assert.equal(result.counts[run.platform],1);
    assert.equal(Object.values(result.counts).reduce((a,b)=>a+b),1);
    assert.throws(()=>qualify([run],false,baseline),/two launches/);
  }
  assert.throws(()=>qualify(batch(),true,baseline),/one file/);
});

test("contact qualification requires exactly five distinct baseline receipts per system",()=>{
  const baseline=buildBaseline(game(true).report,batch());
  const runs=["darwin","linux","win32"].flatMap(os=>Array.from({length:5},()=>attempt(os,os!=="linux")));
  const result=qualifyFifteen(runs,baseline);
  assert.equal(result.status,"VERIFIED");
  assert.deepEqual(result.counts,{darwin:5,linux:5,win32:5});
  for (const bad of [batch(),runs.slice(1),[...runs,attempt("linux",false)]])
    assert.throws(()=>qualifyFifteen(bad,baseline),/15 total/);
  assert.throws(()=>qualifyFifteen([...runs.slice(1),runs[1]],baseline),/duplicate launch/);
  assert.throws(()=>qualifyFifteen([...runs.slice(1),attempt("linux",false)],baseline),/five launches/);
});

test("six identical reports cannot qualify against a different trusted baseline",()=>{
  const baseline=buildBaseline(game(true).report,batch());
  for (const [mutate,message] of [
    [f=>f.Events[12].Pitch["Pitch Speed"]++,/unrecognized event data/],
    [f=>f["Character Game Stats"]["Home Roster 4"]["Offensive Stats"].Hits++,/differs from the verified contact baseline/]
  ]) {
    const runs=batch().map(r=>attempt(r.platform,true,mutate));
    assert.equal(repeat(runs).status,"VERIFIED");
    assert.throws(()=>qualify(runs,false,baseline),message);
    assert.throws(()=>qualify([runs[0]],true,baseline),message);
  }
});

test("qualifying against a baseline still requires six complete independent runs and stable formats",()=>{
  const baseline=buildBaseline(game(false).report,batch());
  for (const [change,message] of [
    [r=>r.splice(4,2,attempt("darwin",true),attempt("linux",false)),/two independent runs on win32/],
    [r=>r[3]=attempt("linux",true),/number format changed/],
    [r=>r[5].runId=r[0].runId,/duplicate launch/],
    [r=>r[0].receipt.phases--,/Incomplete pitch/],
    [r=>r[3].receipt.status="INCOMPLETE",/Incomplete or stopped/],
    [r=>r[1]={status:"STOPPED"},/Missing repeat evidence/],
    [r=>r.pop(),/two launches/]
  ]) {
    const runs=batch();
    change(runs);
    assert.throws(()=>qualify(runs,false,baseline),message);
  }
});

test("prove both complete renderings from either original without changing the inputs or strict result",()=>{
  for (const grouped of [true,false]) {
    const {report}=game(grouped),runs=batch();
    const before=structuredClone({report,runs});
    assert.throws(()=>repeat(runs),/pitch 1/);
    const summary=proveLocale(report,runs);
    assert.deepEqual({report,runs},before);
    assert.throws(()=>repeat(runs),/pitch 1/);
    assert.equal(summary.strictOriginalEventMatch,false);
    assert.equal(summary.numericEquivalent,true);
    assert.equal(summary.originalRendering,grouped?"grouped":"plain");
    assert.deepEqual(summary.platforms.linux,{runs:2,rendering:"plain"});
    assert.deepEqual(summary.platforms.win32,{runs:2,rendering:"grouped"});
    assert.deepEqual(summary.differences,[1,8,43].map(pitch=>({pitch,fields:["Horiz Angle","RNG1","RNG2"]})));
    const proof=buildProof(report);
    for (const [i,key] of [[0,"grouped"],[2,"plain"]]) {
      assert.equal(proof.renderings[key].events,runs[i].comparison.events);
      assert.deepEqual(proof.renderings[key].eventHashes,runs[i].eventHashes);
    }
    assert.doesNotMatch(JSON.stringify({summary,proof}),/private text|GameID|Player Name|Character Game Stats|1,303/);
  }
});

test("report strict matches only when originals agree and require an untouched reference",()=>{
  const runs=batch().map(r=>attempt(r.platform,false));
  const result=proveLocale(game(false).report,runs);
  assert.equal(result.strictOriginalEventMatch,true);
  assert.deepEqual(result.differences,[]);
  assert.throws(()=>proveLocale(game(true).report,runs),/untouched reference/);
});

test("reject missing fields, malformed quoted uint16s and mixed reference formats",()=>{
  for (const invalid of [undefined,null,1303,"","-1","+1","000","00,001","1,30","1,30,3","1,000,000","65536",
    "65,536"," 1,303","1303\n","1.303","1e3","1 303"]) {
    const {report}=game(true);
    report.Events[42].Pitch.Contact.RNG2=invalid;
    assert.throws(()=>buildProof(report),/pitch 43 .*RNG2/);
  }
  const {report}=game(true);
  delete report.Events[0].Pitch.Contact["Frame of Swing Upon Contact"];
  assert.throws(()=>buildProof(report),/Frame of Swing/);
  assert.throws(()=>buildProof(gameWithChange()),/Mixed number formats/);
  function gameWithChange() {
    const {report}=game(true);
    report.Events[7].Pitch.Contact.RNG1="65535";
    return report;
  }
});

test("reject changed numeric values, unlisted punctuation, malformed variants and different player stats",()=>{
  const {report}=game(true);
  for (const change of [
    f=>f.Events[0].Pitch.Contact.RNG2="1304",
    f=>f.Events[7].Pitch.Contact.other="1234",
    f=>f.Events[42].Pitch.Contact.RNG1="65,535",
    f=>delete f.Events[42].Pitch.Contact["Ball Power"],
    f=>f.Events[42].Pitch.Contact.RNG3="01",
    f=>f.Events[12].Pitch["Pitch Speed"]++,
    f=>f["Character Game Stats"]["Away Roster 6"]["Offensive Stats"].Hits++
  ]) {
    const runs=batch();
    runs[2]=attempt("linux",false,change);
    assert.throws(()=>proveLocale(report,runs),/Run 3/);
  }
});

test("reject mixed same-platform runs, missing controls, wrong event and player hashes, stale or partial launches",()=>{
  const {report}=game(true);
  for (const [change,message] of [
    [r=>r[3]=attempt("linux",true),/one platform/],
    [r=>r[2].comparison.outcomes="a".repeat(64),/outcomes/],
    [r=>r[2].contactControls.charge.eventHash=r[0].contactControls.charge.eventHash,/charge control/],
    [r=>delete r[2].contactControls.slap,/slap control/],
    [r=>r[2].playerHashes.pop(),/player slot/],
    [r=>r[2].eventHashes.reverse(),/ordered pitch/],
    [r=>r[2].comparison.events=r[0].comparison.events,/ordered pitch/],
    [r=>r.forEach(x=>x.inputHash="a".repeat(64)),/controller input/],
    [r=>r[5].receipt.status="INCOMPLETE",/Incomplete/],
    [r=>r[5]=r[4],/Duplicate/],
    [r=>r.pop(),/independent runs/]
  ]) {
    const runs=batch();
    change(runs);
    assert.throws(()=>proveLocale(report,runs),message);
  }
  report.StadiumID="Other";
  assert.throws(()=>proveLocale(report,batch()),/fixture/);
  report.StadiumID="Mario Stadium";
  report["Character Game Stats"]["Away Roster 2"].CharID="Mario";
  assert.throws(()=>proveLocale(report,batch()),/roster/);
});

test("CLI produces only the comparison, without disclosing a malformed private reference",t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"rio-locale-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const files=[game(false).report,...batch()].map((data,i)=>{
    const name=path.join(dir,i+".json");
    fs.writeFileSync(name,JSON.stringify(data));
    return name;
  });
  const cli=()=>spawnSync(process.execPath,[require.resolve("../suite/runner/locale.cjs"),...files],{encoding:"utf8"});
  const valid=cli();
  assert.equal(valid.status,0,valid.stderr);
  assert.equal(JSON.parse(valid.stdout).numericEquivalent,true);
  fs.writeFileSync(files[0],"private text");
  const bad=cli();
  assert.equal(bad.status,1);
  assert.doesNotMatch(bad.stdout+bad.stderr,/private text/);
});
