"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {fixture} = require("./suite.cjs");
const {compile,Session,players,checkWalkSequence} = require("../suite/runner/plan.cjs");
const {drive} = require("../suite/runner/play.cjs");
const {makePlan} = require("../suite/engine.js");

function plan(ids=["take","scoreless","looking","take","looking",null]) {
  return makePlan(ids,[],"single","");
}
function ordered(...ids) {
  const p=plan();
  p.format="mssb-three-innings-v2";
  p.halves=p.halves.map(({half,bat,field,optional,id},i)=>({
    half,bat,field,optional,steps:(i ? (id?[id]:[]) : ids).map(id=>({id}))
  }));
  return p;
}
function practice() {
  const r=fixture();
  Object.assign(r,{Netplay:0,TagSetID:-1,"Away Port":0,"Home Port":1,
    "Home CPU Level":null,"Away CPU Level":null,"Mercy On":0,"Star Skills On":0});
  for (const [i,team] of ["Away","Home"].entries()) for(let n=0;n<9;n++) {
    const row=r["Character Game Stats"][team+" Roster "+n];
    Object.assign(row,{CharID:players[i][n],Captain:Number(!n),Team:String(i),Superstar:0,
      "Batting Hand":"Right","Fielding Hand":"Right",
      "Fielding Position":[["P","SS","3B","1B","CF","LF","RF","2B","C"],["P","SS","2B","3B","RF","1B","LF","C","CF"]][i][n]});
    Object.assign(row["Offensive Stats"],{Strikeouts:1,"Walks (4 Balls)":0,"At Bats":1,Singles:0,Doubles:0,Triples:0,
      "Walks (Hit)":0,"Sac Flys":0,"Successful Bunts":0,"Star Hits":0,"Bases Stolen":0});
    Object.assign(row["Defensive Stats"],{Strikeouts:n?0:9,"Batters Walked":0,"Batters Faced":n?0:9,"Outs Pitched":n?0:9,
      "Hits Allowed":0,"HRs Allowed":0,"Runs Allowed":0,"Batters Hit":0,"Star Pitches Thrown":0});
  }
  for(const e of r.Events) {
    Object.assign(e.Pitch,{"In Strikezone":1,"Pitch Speed":138,"Ball Position - Strikezone":0,"Star Pitch":0});
    e["Dead Ball Reason"]="N/A";
    e["Catcher Roster Loc"]=e["Half Inning"] ? 8 : 7;
    e["Runner Batter"]["Runner Char Id"]=players[e["Half Inning"]][e["Batter Roster Loc"]];
  }
  return r;
}
function frames(r) {
  const {Events,"Character Game Stats":rows,...metadata}=r;
  const previous = e=>e ? {Pitch:e.Pitch,RBI:e.RBI,"Result of AB":e["Result of AB"],"Dead Ball Reason":e["Dead Ball Reason"]}:null;
  return Events.flatMap((e,i)=>["a","b"].map(phase=>({
    ...metadata,...rows,...e,"Event Num":e["Event Num"]+phase,"Previous Event":previous(phase==="b"?e:Events[i-1])
  })));
}
function replay(p,r) {
  const session = new Session(compile(p));
  for(const hud of frames(r)) assert.equal(session.observe(hud),true);
  return session;
}
test("accept v1 and ordered v2, fail before launch for unknown fixtures, targets or scripts",()=>{
  assert.deepEqual(compile(plan()).script[5],[]);
  assert.deepEqual(compile(ordered("take","looking")).script[0].map(x=>x.id),["take","looking"]);
  for(const partial of [{comparison:"modified"},{fixture:"other"},{innings:9},{format:"v3"},{halves:[]}])
    assert.throws(()=>compile({...plan(),...partial}));
  for (const id of ["dive","bogus","wall"]) assert.throws(()=>compile(ordered(id)));
  const p=plan();
  p.halves[0].target="Away 1";
  assert.throws(()=>compile(p),/targeted/);
  p.halves[0].target="";
  p.halves[0].script={id:"bunt"};
  assert.throws(()=>compile(p),/Conflicting/);
  assert.throws(()=>compile(ordered("scoreless","take")),/own half/);
});
test("drive each side from the actual pitch phase, never swing for a taken pitch",()=>{
  const state={half:0,phase:"0a",open:{action:"take"}};
  assert.equal(drive(state,4,2.38)[0][0],"");
  state.open.action="slap";
  assert.equal(drive(state,4.15,2.38)[0][0],"A");
  state.half=1;
  state.open.action="bunt";
  assert.equal(drive(state,4.15,2.38)[1][0],"B");
  state.open.action="ball";
  assert.equal(drive(state,4,1)[0][1],1);
  assert.equal(drive(state,4,1)[1][1],0.5);
});
test("verify each step on its own pitch with two complete HUD phases",()=>{
  const report=practice();
  const receipt=replay(ordered("take","looking"),report).verify(report);
  assert.equal(receipt.status,"VERIFIED");
  assert.deepEqual(receipt.observations.slice(0,2).map(s=>[s.fromPitch,s.toPitch]),[[1,1],[2,3]]);
  assert.deepEqual([receipt.events,receipt.phases,receipt.rows],[54,108,18]);
  assert.doesNotMatch(JSON.stringify(receipt),/GameID|Player Name|Username/);
});
test("a different outcome, a blocked step and an unplayed step cannot pass",()=>{
  const r=practice();
  const summary=replay(ordered("miss","take","looking","looking","looking","take"),r).verify(r);
  assert.equal(summary.status,"INCOMPLETE");
  assert.deepEqual(summary.observations.slice(0,6).map(s=>s.status),
    ["NOT_OBSERVED","UNTESTED","VERIFIED","VERIFIED","VERIFIED","UNTESTED"]);
});
test("reject lost phases, new games and position changes",()=>{
  const [a,b,c]=frames(practice());
  const s=new Session(compile(plan()));
  s.observe(a);
  assert.equal(s.observe(a),false);
  assert.throws(()=>s.observe(c),/Skipped/);
  assert.throws(()=>s.observe({...b,GameID:"FF"}),/Game changed/);
  assert.throws(()=>s.observe({...b,"Batter Roster Loc":1}),/Unexpected/);
  assert.throws(()=>s.observe({...b,"Away Roster 1":a["Away Roster 0"]}),/lineup/);
  assert.throws(()=>s.observe({...b,"Home CPU Level":1}),/fixture/);
});
test("a quit, a different game, a changed swing or wrong slot credit invalidates the report",()=>{
  const r=practice(),session=replay(plan(),r);
  for(const invalid of [{Netplay:1},{"Loaded from HUD":1},{"Quitter Team":"Away"},{GameID:"CC"},{Events:r.Events.slice(1)}])
    assert.throws(()=>session.verify({...r,...invalid}));
  const altered=structuredClone(r);
  altered.Events[2].Pitch["Type of Swing"]="Charge";
  assert.throws(()=>session.verify(altered),/HUD and final/);
  r["Character Game Stats"]["Home Roster 2"]["Offensive Stats"].Hits=1;
  assert.throws(()=>session.verify(r),/credits/);
});
test("reject a wrong pitcher team in the live HUD even when the final is correct",()=>{
  const r=practice(),live=structuredClone(r);
  live.Events[0].Pitch["Pitcher Team Id"]=0;
  const session=replay(plan(),live);
  assert.throws(()=>session.verify(r),/HUD and final disagree at pitch 1/);
});
test("verify live field positions and both sides of each pitcher's totals",()=>{
  const r=practice(),s=new Session(compile(plan()));
  const [a]=frames(r);
  assert.throws(()=>s.observe({...a,"Away Roster 1":{...a["Away Roster 1"],"Fielding Position":"RF"}}),/lineup/);
  const played=replay(plan(),r);
  for(const row of Object.values(r["Character Game Stats"])) delete row["Fielding Position"];
  assert.equal(played.verify(r).status,"VERIFIED");
  const stats=r["Character Game Stats"];
  stats["Away Roster 1"]["Offensive Stats"].Strikeouts=0;
  stats["Away Roster 2"]["Offensive Stats"].Strikeouts=2;
  assert.throws(()=>played.verify(r),/strikeout credits/);
  stats["Away Roster 1"]["Offensive Stats"].Strikeouts=1;
  stats["Away Roster 2"]["Offensive Stats"].Strikeouts=1;
  stats["Home Roster 0"]["Defensive Stats"]["Batters Walked"]=1;
  assert.throws(()=>played.verify(r),/Walk or strikeout/);
});
test("the optional half gets no credit if the game ends after Top 3",()=>{
  const r=practice();
  r.Events.length=45;
  Object.assign(r.Events[11],{"Result of AB":"HR",RBI:1});
  // Model a homer followed by a full three-out half.
  const hr=structuredClone(r.Events[11]);
  hr["Num Outs During Play"]=0;
  hr["Runner Batter"]["Runner Result Base"]=4;
  hr["Runner Batter"]["Out Type"]="None";
  Object.assign(hr.Pitch,{"Type of Swing":"Charge",Contact:{"Contact Result - Primary":"Fair","Charge Power Up":1}});
  r.Events[11]["Result of AB"]="Strikeout";
  r.Events[11].RBI=0;
  r.Events.splice(9,0,{...hr,Strikes:0});
  for (const [i,e] of r.Events.entries()) {
    e["Event Num"]=i;
    if(i<=9) continue;
    e["Home Score"]=1;
    if(e["Half Inning"]===1){
      const n=++e["Batter Roster Loc"];
      e["Runner Batter"]["Runner Roster Loc"]=n;
      e["Runner Batter"]["Runner Char Id"]=players[1][n];
    }
  }
  r["Home Score"]=1;
  const roster=r["Character Game Stats"];
  Object.assign(roster["Home Roster 0"]["Offensive Stats"],{Hits:1,Homeruns:1,RBI:1,Strikeouts:0});
  for(const slot of [7,8]) Object.assign(roster["Home Roster "+slot]["Offensive Stats"],{Strikeouts:0,"At Bats":0});
  Object.assign(roster["Away Roster 0"]["Defensive Stats"],{"Pitches Thrown":19,Strikeouts:6,"Batters Faced":7,
    "Outs Pitched":6,"Runs Allowed":1,"Hits Allowed":1,"HRs Allowed":1});
  const receipt=replay(plan(["take",null,null,null,null,"take"]),r).verify(r);
  assert.equal(receipt.status,"INCOMPLETE");
  assert.equal(receipt.observations[1].status,"UNTESTED");
});
function loadedWalk() {
  const r=practice();
  const lineup=r["Character Game Stats"];
  const start=36;
  const setup=[];
  function runner(slot,base,move) {
    return {"Runner Roster Loc":slot,"Runner Char Id":players[0][slot],"Runner Initial Base":base,
      "Runner Result Base":base+Number(move),"Out Type":"None"};
  }
  for(let at=0;at<4;at++) {
    const slot=(6+at)%9;
    const offense=lineup["Away Roster "+slot]["Offensive Stats"];
    offense["Walks (4 Balls)"]=1;
    if(at===3) offense.RBI=1;
    for(let balls=0;balls<4;balls++) {
      const e=structuredClone(r.Events[start]);
      const walk=balls===3;
      Object.assign(e,{Balls:balls,"Batter Roster Loc":slot,"Runner Batter":runner(slot,0,walk),
        "Result of AB":walk?"Walk (BB)":"None",RBI:Number(walk && at===3)});
      e.Pitch["In Strikezone"]=0;
      for(let n=1;n<=at;n++) e["Runner "+n+"B"]=runner((slot+9-n)%9,n,walk);
      setup.push(e);
    }
  }
  const pitcher=lineup["Home Roster 0"]["Defensive Stats"];
  pitcher["Batters Walked"]=4;
  pitcher["Batters Faced"]+=4;
  pitcher["Runs Allowed"]=1;
  pitcher["Pitches Thrown"]+=16;
  for(let i=0;i<3;i++) {
    lineup["Away Roster "+(6+i)]["Offensive Stats"].Strikeouts--;
    lineup["Away Roster "+(1+i)]["Offensive Stats"].Strikeouts++;
    lineup["Away Roster "+(6+i)]["Offensive Stats"]["At Bats"]--;
    lineup["Away Roster "+(1+i)]["Offensive Stats"]["At Bats"]++;
    for(let n=0;n<3;n++){
      const e=r.Events[start+3*i+n];
      e["Batter Roster Loc"]=1+i;
      Object.assign(e["Runner Batter"],{"Runner Roster Loc":1+i,"Runner Char Id":players[0][1+i]});
      for(const [j,id] of [0,8,7].entries()) e["Runner "+(j+1)+"B"]=runner(id,j+1,false);
    }
  }
  for(const e of r.Events.slice(start)) e["Away Score"]=1;
  r["Away Score"]=1;
  r.Events.splice(start,0,...setup);
  r.Events.forEach((e,i)=>e["Event Num"]=i);
  return r;
}
test("four walks force in the runner from third with the RBI on a different slot",()=>{
  const r=loadedWalk(),p=plan([null,null,null,null,"forced-run",null]);
  const s=replay(p,r),result=s.verify(r);
  assert.equal(result.status,"VERIFIED");
  const play=result.observations[0];
  assert.deepEqual([play.scorer,play.batter,play.rbi],[6,0,1]);
  assert.deepEqual(play.basesAfter,[0,8,7]);
  const swapped=structuredClone(r);
  swapped.Events[52]["Runner 1B"]=structuredClone(swapped.Events[52]["Runner 2B"]);
  swapped.Events[52]["Runner 1B"]["Runner Initial Base"]=1;
  swapped.Events[52]["Runner 2B"]={...r.Events[52]["Runner 1B"],"Runner Initial Base":2};
  assert.throws(()=>s.verify(swapped),/HUD and final/);
  assert.equal(replay(p,swapped).verify(swapped).observations[0].status,"NOT_OBSERVED");
  r["Character Game Stats"]["Away Roster 0"]["Offensive Stats"].RBI=0;
  r["Character Game Stats"]["Away Roster 1"]["Offensive Stats"].RBI=1;
  assert.throws(()=>s.verify(r),/Final credits/);
});
test("a single walk requires four balls and the same batter throughout",()=>{
  const p=plan([null,null,null,null,"walk",null]);
  const r=loadedWalk();
  const {id,fromPitch,toPitch}=replay(p,r).verify(r).observations[0];
  const segment=r.Events.slice(fromPitch-1,toPitch),next=r.Events[toPitch];
  assert.equal(checkWalkSequence(id,segment,next),true);
  assert.equal(checkWalkSequence(id,segment,undefined),false);
  segment[1].Pitch["In Strikezone"]=1;
  assert.equal(replay(p,r).verify(r).status,"INCOMPLETE");
  segment[1].Pitch["In Strikezone"]=0;
  segment[2]["Batter Roster Loc"]=7;
  assert.equal(checkWalkSequence(id,segment,next),false);
});
test("four walks reject incorrect runner and RBI evidence even when HUD and final agree",()=>{
  const p=plan([null,null,null,null,"forced-run",null]);
  const changes={
    scorer:r=>Object.assign(r.Events[51]["Runner 3B"],{"Runner Roster Loc":1,"Runner Char Id":players[0][1]}),
    batter:r=>r.Events[51]["Runner Batter"]["Runner Result Base"]=0,
    runner:r=>r.Events[47]["Runner 2B"]["Runner Result Base"]=2,
    earlyAdvance:r=>r.Events[41]["Runner 1B"]["Runner Result Base"]=2,
    out:r=>r.Events[43]["Runner 1B"]["Out Type"]="Tag",
    extraRbi:r=>{
      r.Events[39].RBI=1;
      r["Character Game Stats"]["Away Roster 6"]["Offensive Stats"].RBI=1;
    }
  };
  for (const [name,change] of Object.entries(changes)) {
    const r=loadedWalk();
    change(r);
    const result=replay(p,r).verify(r);
    assert.equal(result.status,"INCOMPLETE",name);
    assert.equal(result.observations[0].status,"NOT_OBSERVED",name);
  }
});
test("foul and bunt use the observed contact, including an unsuccessful bunt",()=>{
  const r=practice();
  const tip=structuredClone(r.Events[2]);
  tip["Result of AB"]="None";
  tip["Num Outs During Play"]=0;
  tip["Runner Batter"]["Out Type"]="None";
  tip["Dead Ball Reason"]="Foul Ball";
  Object.assign(tip.Pitch,{"Type of Swing":"Slap",Contact:{"Contact Result - Primary":"Foul"}});
  r.Events.splice(2,0,tip);
  r.Events.forEach((e,i)=>e["Event Num"]=i);
  r["Character Game Stats"]["Home Roster 0"]["Defensive Stats"]["Pitches Thrown"]++;
  const p=ordered("foul");
  assert.equal(replay(p,r).verify(r).status,"VERIFIED");
  tip.Pitch.Contact["Contact Result - Primary"]="Fair";
  assert.equal(replay(p,r).verify(r).status,"INCOMPLETE");
  const bad=practice();
  assert.equal(replay(ordered("bunt"),bad).verify(bad).observations[0].status,"NOT_OBSERVED");
});
test("a script cannot substitute input for a separate test",()=>{
  const p=ordered("take");
  p.procedures=["take"];
  assert.throws(()=>compile(p),/procedure/);
  p.procedures=["quit"];
  const review=replay(p,practice()).verify(practice());
  assert.equal(review.status,"INCOMPLETE");
  assert.deepEqual(review.separateChecksNotRun,["quit"]);
  assert.doesNotMatch(JSON.stringify(review.observations),/quit/);
});
test("compare isolated runs separately for full pitch detail, play outcomes and slot credit",()=>{
  const {measure}=require("../suite/runner/measure.cjs");
  const r=practice(), baseline=measure(r);
  r.GameID="123abc";
  r["Away Player"]="Local test name";
  assert.deepEqual(measure(r),baseline);
  r.Events[2].Pitch["Pitch Type"]="Charge";
  const pitchChange=measure(r);
  assert.notEqual(pitchChange.events,baseline.events);
  assert.equal(pitchChange.outcomes,baseline.outcomes);
  assert.equal(pitchChange.playerStats,baseline.playerStats);
  r.Events[2]["Num Outs During Play"]=0;
  assert.notEqual(measure(r).outcomes,baseline.outcomes);
  r["Character Game Stats"]["Away Roster 0"]["Offensive Stats"].Strikeouts=0;
  assert.notEqual(measure(r).playerStats,baseline.playerStats);
  r["Quitter Team"]="Away";
  assert.throws(()=>measure(r),/completed offline/);
});

function specimen(id) {
  if (id==="walk" || id==="forced-run") return [plan([null,null,null,null,id,null]),loadedWalk()];
  const r=practice(), events=r.Events;
  const offense=r["Character Game Stats"]["Away Roster 0"]["Offensive Stats"];
  const defense=r["Character Game Stats"]["Home Roster 0"]["Defensive Stats"];
  if (id==="miss") events[0].Pitch["Type of Swing"]="Slap";
  if (id==="swing-k") events[2].Pitch["Type of Swing"]="Slap";
  if (id==="ball" || id==="foul") {
    const pitch=structuredClone(events[0]);
    if (id==="ball") {
      pitch.Pitch["In Strikezone"]=0;
      for(const e of events.slice(0,3)) e.Balls=1;
      events.unshift(pitch);
    } else {
      pitch.Strikes=2;
      pitch["Dead Ball Reason"]="Foul Ball";
      Object.assign(pitch.Pitch,{"Type of Swing":"Slap",Contact:{"Contact Result - Primary":"Foul","Charge Power Up":0}});
      events.splice(2,0,pitch);
    }
    defense["Pitches Thrown"]++;
  }
  if (["slap","charge","bunt"].includes(id)) {
    events.splice(0,2);
    const e=events[0];
    e.Strikes=0;
    e["Result of AB"]="Caught";
    Object.assign(e["Runner Batter"],{"Out Type":"Caught","Runner Result Base":255});
    Object.assign(e.Pitch,{"Type of Swing":{slap:"Slap",charge:"Charge",bunt:"Bunt"}[id],
      Contact:{"Contact Result - Primary":"Out","Charge Power Up":Number(id==="charge")}});
    offense.Strikeouts--;
    defense.Strikeouts--;
    defense["Pitches Thrown"]-=2;
  }
  events.forEach((e,i)=>e["Event Num"]=i);
  return [plan([id,null,null,null,null,null]),r];
}

test("each supported script accepts its own evidence and rejects a substituted swing",()=>{
  const alternatives={
    take:"Slap",looking:"Slap",miss:"Charge","swing-k":"Charge",scoreless:"Slap",slap:"Charge",
    charge:"Slap",bunt:"Slap",ball:"Slap",walk:"Slap","forced-run":"Slap",foul:"Bunt"
  };
  assert.deepEqual(new Set(Object.keys(alternatives)),require("../suite/runner/plan.cjs").supported);
  for (const [id,swing] of Object.entries(alternatives)) {
    const [p,r]=specimen(id);
    const review=replay(p,r).verify(r);
    assert.equal(review.status,"VERIFIED",id);
    r.Events[review.observations[0].toPitch-1].Pitch["Type of Swing"]=swing;
    const changed=replay(p,r).verify(r);
    assert.equal(changed.status,"INCOMPLETE",id);
    assert.equal(changed.observations[0].status,"NOT_OBSERVED",id);
  }
});

test("matching HUD and final cannot excuse incorrect counts, setup, runners or contact",()=>{
  const changes=[
    ["take",es=>es[1].Balls=1],
    ["ball",es=>es[1].Strikes=1],
    ["miss",es=>es[0].Pitch["In Strikezone"]=0],
    ["looking",es=>es[2].Pitch["In Strikezone"]=0],
    ["looking",es=>es[2]["Runner Batter"]["Out Type"]="Caught"],
    ["swing-k",es=>es[2].Pitch.Contact={"Contact Result - Primary":"Fair"}],
    ["swing-k",es=>es[1].Strikes=2],
    ["scoreless",es=>es[5]["Runner Batter"]["Out Type"]="None"],
    ["scoreless",es=>es[6].Balls=1],
    ["foul",es=>es[1].Pitch["Type of Swing"]="Slap"],
    ["foul",es=>es[3].Balls=1],
    ["slap",es=>es[0].Pitch.Contact["Charge Power Up"]=0.2],
    ["charge",es=>es[0].Pitch.Contact["Charge Power Up"]="1"],
    ["slap",es=>es[0]["Runner Batter"]["Out Type"]="Force"],
    ["bunt",es=>es[0]["Runner Batter"]["Out Type"]="None"],
    ["take",es=>es[25].Strikes=2],
    ["take",es=>es[25].Pitch["Type of Swing"]="Slap"],
    ["take",es=>es[1]["Runner 1B"]={...es[3]["Runner Batter"],"Runner Initial Base":1,"Runner Result Base":1}],
    ["walk",es=>es[38].Pitch["In Strikezone"]=1],
    ["forced-run",es=>es[42]["Runner 1B"]["Runner Result Base"]=3]
  ];
  for (const [id,change] of changes) {
    const [p,r]=specimen(id);
    change(r.Events);
    assert.equal(replay(p,r).verify(r).status,"INCOMPLETE",id+" "+change);
  }
});

test("the report must match both HUD phases and the pitch detail for this run",()=>{
  const [p,r]=specimen("slap"), session=replay(p,r);
  for (const mutate of [
    e=>e.Pitch["Pitch Speed"]=137,
    e=>e["Catcher Roster Loc"]=1,
    e=>e["Pitcher Stamina"]=100,
    e=>e["Dead Ball Reason"]="Foul Ball",
    e=>e["Runner Batter"]["Out Location"]=1,
    e=>e.Pitch.Contact.RNG1="4,200",
    e=>e.Pitch.Contact["Contact Result - Secondary"]="Out-force"
  ]) {
    const other=structuredClone(r);
    mutate(other.Events[0]);
    assert.throws(()=>session.verify(other),/HUD and final disagree at pitch 1/);
  }
  const [a,b]=frames(r), live=new Session(compile(p));
  live.observe(a);
  assert.throws(()=>live.observe({...a,Balls:1}),/Conflicting duplicate/);
  assert.throws(()=>live.observe({...b,"Runner Batter":r.Events[1]["Runner Batter"]}),/start and end differ/);
  live.observe(b);
  assert.throws(()=>live.observe({...frames(r)[2],"Previous Event":null}),/Stale previous/);
  const changed=structuredClone(r);
  changed["Character Game Stats"]["Away Roster 1"]["Defensive Stats"]["Big Plays"]=3;
  assert.throws(()=>session.verify(changed),/Last HUD and final credits/);
  const duplicate=structuredClone(r);
  duplicate.Events[2]["Event Num"]=1;
  assert.throws(()=>session.verify(duplicate),/duplicate/);
});

test("reject extra credits even when the listed plays and team scores agree",()=>{
  const [p,r]=specimen("forced-run"), session=replay(p,r);
  for (const [kind,fields] of [
    ["Offensive Stats",["Singles","Doubles","Triples","At Bats","Walks (Hit)","Successful Bunts","Bases Stolen","Star Hits"]],
    ["Defensive Stats",["Batters Faced","Hits Allowed","Runs Allowed","HRs Allowed","Batters Hit","Outs Pitched","Star Pitches Thrown"]]
  ]) for (const field of fields) {
    const other=structuredClone(r);
    other["Character Game Stats"]["Home Roster 8"][kind][field]++;
    assert.throws(()=>session.verify(other),/credits differ/,field);
  }
});

function plateGame(outcome) {
  const [result,base,credit]={
    single:["Single",1,"Singles"],double:["Double",2,"Doubles"],homer:["HR",4,null],hbp:["Walk (HBP)",1,"Walks (Hit)"]
  }[outcome];
  const r=practice(), rows=r["Character Game Stats"], homer=outcome==="homer", hbp=outcome==="hbp";
  const e=structuredClone(r.Events[0]);
  Object.assign(e,{"Result of AB":result,RBI:Number(homer)});
  Object.assign(e["Runner Batter"],{"Runner Result Base":base,"Out Type":"None"});
  Object.assign(e.Pitch,hbp ? {"In Strikezone":0} :
    {"Type of Swing":"Charge",Contact:{"Contact Result - Primary":"Fair","Charge Power Up":1}});
  for (const later of r.Events) {
    if (homer) later["Away Score"]=1;
    if (later["Half Inning"]) continue;
    const slot=(later["Batter Roster Loc"]+1)%9;
    later["Batter Roster Loc"]=slot;
    Object.assign(later["Runner Batter"],{"Runner Roster Loc":slot,"Runner Char Id":players[0][slot]});
    if (!homer && later.Inning===1) later["Runner "+base+"B"]={
      "Runner Roster Loc":0,"Runner Char Id":players[0][0],"Runner Initial Base":base,"Runner Result Base":base,"Out Type":"None"
    };
  }
  r.Events.unshift(e);
  r.Events.forEach((event,i)=>event["Event Num"]=i);
  const offense=rows["Away Roster 0"]["Offensive Stats"], defense=rows["Home Roster 0"]["Defensive Stats"];
  if (credit) offense[credit]++;
  if (homer) {
    r["Away Score"]=1;
    Object.assign(offense,{Homeruns:1,RBI:1});
    Object.assign(defense,{"HRs Allowed":1,"Runs Allowed":1});
  }
  if (hbp) defense["Batters Hit"]++;
  else {
    offense.Hits++;
    offense["At Bats"]++;
    defense["Hits Allowed"]++;
  }
  defense["Pitches Thrown"]++;
  defense["Batters Faced"]++;
  return r;
}
function trial(id,r,half=0) {
  const ids=Array(6).fill(null);
  ids[half]=id;
  const session=new Session(compile(plan(ids),{experimental:true}));
  for (const hud of frames(r)) session.observe(hud);
  return session;
}

test("experimental plays need an explicit opt-in and keep their own input",()=>{
  const {supported,experimental}=require("../suite/runner/plan.cjs");
  const {preflight}=require("../suite/runner/sequence.cjs");
  const {packet}=require("../suite/runner/dsu.cjs");
  assert.deepEqual([...experimental],["single","homer","hbp"]);
  for (const id of experimental) {
    assert.equal(supported.has(id),false);
    assert.throws(()=>compile(ordered(id)),/experimental/);
  }
  for (const id of ["steal","pickle-out","double"])
    assert.throws(()=>compile(ordered(id),{experimental:true}),/no controller script/);
  for (const ids of [["take","homer"],["single","hbp"],["hbp","looking"]])
    assert.throws(()=>preflight(compile(ordered(...ids),{experimental:true})),/Reorder/);
  preflight(compile(ordered("homer","single"),{experimental:true}));

  const state=(action,half=0)=>({half,phase:"0a",open:{action}});
  assert.deepEqual(drive(state("inside"),4,1),[["",1],["",0]]);
  assert.deepEqual(drive(state("inside",1),4,1),[["",0],["",1]]);
  assert.equal(drive(state("inside"),4.15,2.5)[1][1],0.5);
  assert.deepEqual([0,0.5,1].map(x=>packet(1,0,1,["",x])[40]),[0,128,255]);
});

test("the experiment plan passes preflight only with the flag",()=>{
  const {spawnSync}=require("node:child_process");
  const args=[require.resolve("../suite/runner/play.cjs"),"--check","--plan",
    require.resolve("../suite/plans/experimental-plate.json")];
  const closed=spawnSync(process.execPath,args,{encoding:"utf8"});
  assert.equal(closed.status,2);
  assert.match(closed.stderr,/--experimental/);
  const open=spawnSync(process.execPath,[...args,"--experimental"],{encoding:"utf8"});
  assert.equal(open.status,0,open.stderr);
  assert.match(open.stdout,/Live controller timing/);
  assert.match(open.stdout,/result not guaranteed: homer, single, hbp/);
});

test("single, solo homer and hit by pitch pass only on their own complete result",()=>{
  const expected={
    single:["charge",[0,null,null],[0,0]],homer:["charge",[null,null,null],[1,0]],hbp:["inside",[0,null,null],[0,0]]
  };
  for (const [id,[input,basesAfter,scoreAfter]] of Object.entries(expected)) {
    const r=plateGame(id), review=trial(id,r).verify(r), play=review.observations[0];
    assert.equal(review.status,"VERIFIED",id);
    assert.deepEqual([play.experimental,play.inputIntent,play.batter,play.outs],[true,input,0,0]);
    assert.deepEqual([play.basesAfter,play.scoreBefore,play.scoreAfter],[basesAfter,[0,0],scoreAfter]);
    const others={take:practice(),caught:specimen("charge")[1]};
    for (const other of ["single","double","homer","hbp"]) if (other!==id) others[other]=plateGame(other);
    for (const [name,report] of Object.entries(others)) {
      const miss=trial(id,report).verify(report);
      assert.equal(miss.status,"INCOMPLETE",id+" from "+name);
      assert.equal(miss.observations[0].status,"NOT_OBSERVED",id+" from "+name);
    }
  }
  const walk=loadedWalk(), review=trial("hbp",walk,4).verify(walk);
  assert.equal(review.observations[0].status,"NOT_OBSERVED");
});

test("a batter thrown out after a single does not pass",()=>{
  const r=specimen("charge")[1], e=r.Events[0], rows=r["Character Game Stats"];
  e["Result of AB"]="Single";
  e["Runner Batter"]["Out Type"]="Tag";
  e.Pitch.Contact["Contact Result - Primary"]="Fair";
  Object.assign(rows["Away Roster 0"]["Offensive Stats"],{Hits:1,Singles:1});
  rows["Home Roster 0"]["Defensive Stats"]["Hits Allowed"]=1;
  assert.equal(trial("single",r).verify(r).observations[0].status,"NOT_OBSERVED");
});

test("experimental proof rejects each wrong swing, slot, count, out, base, score or RBI",()=>{
  const {checkExperiment}=require("../suite/runner/plan.cjs");
  const common={
    "used count":e=>e.Strikes=1,
    "occupied base":e=>e["Runner 3B"]={"Runner Roster Loc":8},
    "extra out":e=>e["Num Outs During Play"]=1,
    "wrong runner":e=>e["Runner Batter"]["Runner Roster Loc"]=1,
    "runner out":e=>e["Runner Batter"]["Out Type"]="Tag",
    "wrong base":e=>e["Runner Batter"]["Runner Result Base"]=2,
    "wrong RBI":e=>e.RBI=2,
    "same batter":(e,n)=>n["Batter Roster Loc"]=0,
    "next count":(e,n)=>n.Balls=1,
    "next outs":(e,n)=>n.Outs=1,
    "next half":(e,n)=>n["Half Inning"]=1,
    "wrong base occupied":(e,n)=>n["Runner 2B"]={"Runner Roster Loc":8},
    "batting score":(e,n)=>n["Away Score"]++,
    "fielding score":(e,n)=>n["Home Score"]++,
    "walk credit":e=>e["Result of AB"]="Walk (BB)",
    "slap":e=>e.Pitch["Type of Swing"]="Slap"
  };
  const swing={"no charge":e=>e.Pitch.Contact["Charge Power Up"]=0,"no contact":e=>delete e.Pitch.Contact};
  const onFirst={"wrong slot on first":(e,n)=>n["Runner 1B"]["Runner Roster Loc"]=8,"empty first":(e,n)=>n["Runner 1B"]=null};
  const own={
    single:{...swing,...onFirst},
    homer:{...swing,"no run":(e,n)=>n["Away Score"]=0},
    hbp:{...onFirst,"strike zone":e=>e.Pitch["In Strikezone"]=1,contact:e=>e.Pitch.Contact={}}
  };
  for (const id of Object.keys(own)) {
    const pair=()=>structuredClone(plateGame(id).Events.slice(0,2));
    const [first,after]=pair();
    assert.equal(checkExperiment(id,[first],after),true,id);
    assert.equal(checkExperiment(id,[first],undefined),false,id+" without a next pitch");
    assert.equal(checkExperiment(id,[first,first],after),false,id+" over two pitches");
    for (const [name,change] of Object.entries({...common,...own[id]})) {
      const [e,next]=pair();
      change(e,next);
      assert.equal(checkExperiment(id,[e],next),false,id+" with "+name);
    }
  }
  const [e,next]=plateGame("homer").Events;
  for (const row of [e,next]) row["Half Inning"]=1;
  assert.equal(checkExperiment("homer",[e],next),false);
  Object.assign(next,{"Away Score":0,"Home Score":1});
  assert.equal(checkExperiment("homer",[e],next),true);
});

test("experimental plays still require matching final score and slot credit",()=>{
  const r=plateGame("homer"), session=trial("homer",r);
  const other=structuredClone(r), rows=other["Character Game Stats"];
  Object.assign(rows["Away Roster 0"]["Offensive Stats"],{Homeruns:0,RBI:0});
  Object.assign(rows["Away Roster 1"]["Offensive Stats"],{Homeruns:1,RBI:1});
  assert.throws(()=>session.verify(other),/Final credits/);
  assert.throws(()=>session.verify({...r,"Away Score":0}),/Final score/);
  const hit=plateGame("hbp"), hitSession=trial("hbp",hit);
  hit["Character Game Stats"]["Home Roster 0"]["Defensive Stats"]["Batters Hit"]=0;
  assert.throws(()=>hitSession.verify(hit),/Batters Hit credits/);
});

test("captured HUD replay accepts Rio's quoted final hang time and requires every phase",()=>{
  const {replay:captured}=require("./runner-replay.cjs");
  const [p,r]=specimen("slap");
  const rows=structuredClone(frames(r));
  rows[1]["Previous Event"].Pitch.Contact["Ball Hang Time"]=146;
  rows[2]["Previous Event"].Pitch.Contact["Ball Hang Time"]=146;
  r.Events[0].Pitch.Contact["Ball Hang Time"]="146";
  assert.equal(captured(p,rows,r).status,"VERIFIED");
  assert.throws(()=>captured(p,rows.slice(1),r),/Skipped/);
  assert.throws(()=>captured(p,rows.slice(0,-1),r),/Missing or mismatched/);
  r.Events[0].Pitch.Contact["Ball Hang Time"]="145";
  assert.throws(()=>captured(p,rows,r),/HUD and final disagree at pitch 1/);
});
