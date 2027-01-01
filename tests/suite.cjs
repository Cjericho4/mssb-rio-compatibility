"use strict";
const assert = require("node:assert/strict");
const {test} = require("node:test");
const {index, audit, find, compare, signals, checkBoard, allow, verifyPlan} = require("../suite/engine.js");
const {cases, presets, abilities} = require("../suite/cases.js");
const roster = require("../suite/characters.js");
const {session, boardFields} = require("../suite/watch.cjs");

function runner(id, initial = 0, to = 0, out = "None") {
  return {"Runner Roster Loc":id, "Runner Initial Base":initial,"Runner Char Id":"DK",
    "Runner Result Base":to,"Out Type":out,"Steal":"None"};
}
function fixture() {
  const events = [], players = {};
  for (const team of ["Away","Home"]) for (let i=0; i<9; i++) {
    players[team+" Roster "+i] = {RosterID:i,CharID:"DK","Offensive Stats":{Hits:0,Homeruns:0,RBI:0},
      "Defensive Stats":{"Pitches Thrown":i===0 ? 27 : 0}};
  }
  for (let half=0; half<6; half++) for (let out=0; out<3; out++) for (let s=0; s<3; s++) {
    const slot = Math.floor(half/2)*3+out;
    events.push({"Event Num":events.length,Inning:1+Math.floor(half/2),"Half Inning":half%2,Outs:out,
      "Away Score":0,"Home Score":0,Balls:0,Strikes:s,"Num Outs During Play":Number(s===2),
      "Result of AB":s===2 ? "Strikeout" : "None",RBI:0,"Batter Roster Loc":slot,"Pitcher Roster Loc":0,
      "Runner Batter":runner(slot,0,0,s===2?"Strike-out":"None"),
      Pitch:{"Pitcher Team Id":1-half%2,"Pitcher Char Id":"DK","Type of Swing":"None","Pitch Type":"Curve"}});
  }
  return {Version:"2.3.2",GameID:"BC","Innings Selected":3,"Innings Played":3,"Quitter Team":"None",
    "Loaded from HUD":0,"Away Score":0,"Home Score":0,Netplay:1,StadiumID:"Mario Stadium",
    "Character Game Stats":players,Events:events};
}
function feed(report,ids) {
  return report.Events.flatMap(e => ["a","b"].map(k => {
    const h = e["Half Inning"], half = 2*(e.Inning-1)+h;
    return {key:e["Event Num"]+k,game:report.GameID,half,id:ids[half],board:{
      inning:e.Inning,half_inning:h?"Bottom":"Top",outs:e.Outs,balls:e.Balls,strikes:e.Strikes,
      batter_roster_index:e["Batter Roster Loc"],pitcher_roster_index:e["Pitcher Roster Loc"],
      score_left:e["Away Score"],score_right:e["Home Score"],
      cbRioRunnerOn1:false,cbRioRunnerOn2:false,cbRioRunnerOn3:false}};
  }));
}
module.exports = {fixture,feed};
if (require.main === module) {
  test("all tests have unique, stable IDs and both operators have instructions", () => {
    assert.equal(cases.length,index.size);
    for (const c of cases) {
      assert.match(c.id,/^[a-z][a-z-]*$/);
      assert.ok(c.setup && c.expect && c.offense && c.defense);
      if (c.signal) assert.equal(typeof signals[c.signal],"function",c.id);
      for (let i=0;i<6;i++) find(fixture(),c.id,i);
    }
  });
  test("presets and the optional sixth half", () => {
    for (const plan of Object.values(presets)) verifyPlan(plan);
    assert.throws(() => verifyPlan(["unknown","steal","hr","hbp","wall","climb"]));
    assert.throws(() => verifyPlan([null]));
    assert.ok(allow(null,5) && allow("skip-bottom",4) && allow("walkoff",5));
    assert.ok(!allow("quit",0) && !allow("skip-bottom",5) && !allow("walkoff",4));
  });
  test("all stock IDs and 14 fielding flags including variants", () => {
    assert.deepEqual(roster.map(p=>p.id),Array.from({length:54},(_,i)=>i));
    assert.equal(roster.filter(p=>p.captain).length,12);
    assert.equal(roster.filter(p=>p.abilities.includes(1)).length,6);
    assert.deepEqual(roster.filter(p=>p.abilities.includes(2)).map(p=>p.id),[2,3,6,39]);
    for (const [n,id] of abilities.entries()) assert.ok(index.has(id) && roster.some(p => p.abilities.includes(n)));
    for (const p of roster) for (const n of p.abilities) assert.ok(abilities[n]);
  });
  test("complete synthetic regulation draw with identical character IDs", () => {
    const r=fixture();
    assert.deepEqual(audit(r).errors,[]);
    assert.deepEqual(find(r,"looking",0),[2,5,8]);
    assert.deepEqual(find(r,"take",0),[0,3,6]);
    assert.deepEqual(find(r,"scoreless",0),[8]);
    assert.deepEqual(find(r,"tie",5),[53]);
    assert.deepEqual(find(r,"swing-k",4),[]);
  });
  test("no fictitious bottom third when the home team leads", () => {
    const r=fixture();
    r.Events.length=45;
    Object.assign(r.Events[9],{"Runner Batter":runner(0,0,4),"Result of AB":"HR",RBI:1});
    for (const e of r.Events.slice(10)) e["Home Score"]=1;
    r["Home Score"]=1;
    r["Character Game Stats"]["Away Roster 0"]["Defensive Stats"]["Pitches Thrown"]=18;
    Object.assign(r["Character Game Stats"]["Home Roster 0"]["Offensive Stats"],{Hits:1,RBI:1,Homeruns:1});
    assert.deepEqual(audit(r).errors,[]);
    assert.deepEqual(find(r,"skip-bottom",4),[44]);
    assert.deepEqual(find(r,"take",5),[]);
    assert.deepEqual(find(r,"homer",1),[9]);
  });
  test("home-run credit stays on one duplicate", () => {
    const r=fixture(), e=r.Events[0];
    Object.assign(e,{"Result of AB":"HR","Runner Batter":runner(0,0,4),"Runner 1B":runner(1,1,4),
      "Runner 2B":runner(2,2,4),"Runner 3B":runner(3,3,4),RBI:4});
    r.Events[1]["Away Score"]=4;
    assert.deepEqual(find(r,"slam",0),[0]);
    assert.deepEqual(find(r,"homer",0),[]);
    e.RBI=3;
    assert.deepEqual(find(r,"slam",0),[]);
  });
  test("hit by pitch, charged hit and star hit are separate", () => {
    const r=fixture(), e=r.Events[0];
    e["Result of AB"]="Walk (HBP)";
    e["Runner Batter"]=runner(0,0,1);
    assert.deepEqual(find(r,"hbp",0),[0]);
    assert.deepEqual(find(r,"walk",0),[]);
    e["Result of AB"]="Single";
    Object.assign(e.Pitch,{"Type of Swing":"Charge",Contact:{"Charge Power Up":1}});
    assert.deepEqual(find(r,"charge",0),[0]);
    assert.deepEqual(find(r,"star-hit",0),[]);
    e.Pitch["Type of Swing"]="Star";
    assert.deepEqual(find(r,"star-hit",0),[0]);
    e["Result of AB"]="Caught";
    assert.deepEqual(find(r,"star-hit",0),[]);
  });
  test("wall action is evidence for a jump only", () => {
    const r=fixture();
    r.Events[0].Pitch.Contact={"First Fielder":{"Fielder Action":"Walljump"}};
    assert.deepEqual(find(r,"wall-jump",0),[0]);
    for (const id of ["roll","climb","pickle-safe"]) assert.equal(index.get(id).signal,"");
  });
  test("two forces required for this double play", () => {
    const r=fixture(), e=r.Events[0];
    Object.assign(e,{"Result of AB":"Ground ball double Play","Num Outs During Play":2,
      "Runner Batter":runner(0,0,255,"Force"),"Runner 1B":runner(1,1,255,"Force")});
    assert.deepEqual(find(r,"double-play",0),[0]);
    e["Runner 1B"]["Runner Roster Loc"]=0;
    assert.deepEqual(find(r,"double-play",0),[]);
    assert.ok(audit(r).errors.length);
  });
  test("no credit for malformed, stale, partial or misattributed games", () => {
    assert.throws(()=>audit({}));
    for (const edit of [
      r=>r.Events.splice(2,1),r=>r.Events[2]["Event Num"]=1,r=>r.Events[1].Outs=4,
      r=>r["Quitter Team"]="Crash",r=>r["Loaded from HUD"]=1,r=>r.Events.pop(),
      r=>r["Innings Selected"]=9,r=>delete r.GameID,r=>r["Home Score"]=4,
      r=>delete r["Character Game Stats"]["Home Roster 0"],r=>r.Events[4]["Pitcher Roster Loc"]=1,
      r=>r["Character Game Stats"]["Away Roster 0"]["Offensive Stats"].Hits=1
    ]) {
      const r=fixture(); edit(r);
      assert.throws(()=>{ if (audit(r).errors.length) throw Error("invalid"); },undefined,String(edit));
    }
  });
  test("compare both reports without masking gameplay differences", () => {
    const a=fixture(), b=fixture();
    a.Events[2].Pitch.Contact={RNG1:"1,234"};
    b.Events[2].Pitch.Contact={RNG1:"1234"};
    assert.equal(compare(a,b),"");
    b.Events[2].Pitch.Contact.RNG1="12,34";
    assert.equal(compare(a,b),"First event difference at 2.");
    b.GameID="AA";
    assert.match(compare(a,b),/Game IDs/);
    delete b.GameID;
    assert.ok(compare(a,b));
  });
  test("a one-phase PRSH delay fails despite a corrected end", () => {
    const r=fixture(), ids=presets["Two copies"], log=feed(r,ids);
    assert.equal(checkBoard(r,log,ids).matched,54);
    log[4].board.pitcher_roster_index=2;
    assert.deepEqual(checkBoard(r,log,ids).differences,["2a · pitcher_roster_index"]);
    log[4].game="other";
    assert.equal(checkBoard(r,log,ids).differences.length,1);
    log.pop();
    assert.ok(checkBoard(r,log,ids).differences.length);
  });
  test("board captures drop names and reject stale boards", () => {
    const b={game_id:"188",game_over:false,inning:2,player:"private",home_team:"private"};
    assert.equal(boardFields(b,"FF"),null);
    assert.deepEqual(JSON.parse(JSON.stringify(boardFields(b,"BC"))),{inning:2});
    b.game_over=true;
    assert.equal(boardFields(b,"BC"),null);
  });
  test("a results screen preserves only a live board sampled in the same final phase", () => {
    const report=fixture(), ids=presets["Two copies"];
    const rows=feed(report,ids);
    const terminal={game_id:"188",game_over:true,player:"private"};
    for (const includeFinal of [true,false]) {
      const s=session(ids);
      for(const {key,board} of rows) {
        const e=report.Events[parseInt(key,10)];
        s.observe({...e,Version:report.Version,GameID:report.GameID,"Loaded from HUD":0,
          "Innings Selected":3,"Event Num":key});
        assert.equal(s.possibleFinish,key===rows.at(-1).key);
        if (!s.possibleFinish || includeFinal) s.sample({...board,game_id:"188",game_over:false});
        if(key==="0b") {
          s.sample(terminal);
          assert.equal(s.current.board,null);
        }
      }
      s.sample(terminal);
      assert.equal(s.current.resultsScreenSeen,true);
      assert.deepEqual(s.current.board,includeFinal ? rows.at(-1).board : null);
      assert.ok(!JSON.stringify(s.current).includes("private"));
      s.sample({...terminal,game_id:"189"});
      assert.equal(s.current.board,null);
    }
  });
  test("watcher changes only future scripts, fails closed on dropped phases", () => {
    const s=session(presets["Two copies"]);
    const hud={GameID:"AA",Version:"2.3.2","Loaded from HUD":0,"Innings Selected":3,
      Inning:1,"Half Inning":0,"Event Num":"0a"};
    assert.match(s.observe(hud)[0],/Pitcher and second/);
    assert.equal(s.observe(hud),null);
    const changed=[...presets["Two copies"]];
    changed[1]="roll";
    s.update(changed);
    assert.throws(()=>s.update(presets["Quick control"]),/Locked/);
    s.observe({...hud,"Event Num":"0b",Outs:2,"Num Outs During Play":1});
    assert.match(s.observe({...hud,"Event Num":"1a","Half Inning":1})[0],/Fielder roll/);
    assert.throws(()=>s.observe({...hud,"Event Num":"2a","Half Inning":1}),/Missed/);
    assert.throws(()=>s.observe({...hud,GameID:"AB"}),/Game changed/);
  });
}

if (require.main === module) {
  test("same six halves on both controllers with separate approval for unsupported moves", () => {
    const {controls,makePlan,budget}=require("../suite/engine.js");
    const plan=makePlan(presets["Runner calibration"],[],"broadcast","synthetic-a");
    const roles=side=>plan.halves.map(h=>controls(h.id)[h.bat===side?"bat":"field"]);
    assert.deepEqual(roles("Home"),["center","swing","outside","take","center","take"]);
    assert.deepEqual(roles("Away"),["take","center","take","center","swing","center"]);
    assert.equal(controls("walk").until,"walk");
    assert.equal(controls("ball").until,"ball");
    for (const id of ["slap","wall-jump","pickle-out","swap","hbp","arbitrary"]) assert.equal(controls(id),null);
    assert.equal(plan.halves[5].optional,true);
    assert.ok(budget("forced-run")>=16);
    assert.ok(budget("slam")>=13);
  });
  test("a reset, a skipped start or an incompatible version cannot enter the live record", () => {
    const start={GameID:"01",Version:"2.3.2","Innings Selected":3,"Loaded from HUD":0,"Event Num":"0a",
      Inning:1,"Half Inning":0};
    for (const patch of [{"Innings Selected":9},{"Loaded from HUD":1},{"Event Num":"1a"},{Version:"2.3.0"}]) {
      const s=session(presets["Runner calibration"]);
      assert.throws(()=>s.observe({...start,...patch}));
    }
  });
  test("projected samples match the decoded fixture without account fields", () => {
    const ids=presets["Runner calibration"], report=fixture();
    const s=session(ids), saved=[];
    for (const {key,board} of feed(report,ids)) {
      const e=report.Events[parseInt(key,10)];
      s.observe({...e,Version:report.Version,GameID:report.GameID,"Loaded from HUD":0,
        "Innings Selected":3,"Event Num":key});
      s.sample({...board,game_id:"188",game_over:false,player:"do not store"});
      saved.push(s.current);
    }
    assert.ok(!JSON.stringify(saved).includes("do not store"));
    assert.deepEqual(checkBoard(report,saved,ids).differences,[]);
    assert.ok(checkBoard(report,saved,presets["Two copies"]).differences.length>0);
  });
}

if (require.main === module) {
  test("calibration file stays identical to the operator plan", () => {
    const {makePlan}=require("../suite/engine.js");
    const {plans}=require("../suite/watch.cjs");
    const ids=presets["Runner calibration"];
    const name=require.resolve("../suite/calibration.json");
    assert.deepEqual(plans(name),ids);
    assert.deepEqual(require(name),makePlan(ids,[],"broadcast","synthetic-a"));
  });
  test("agreeing boards can both be stale even if they match each other", () => {
    const r=fixture(), ids=presets["Two copies"];
    const one=feed(r,ids);
    one[4].board.pitcher_roster_index=2;
    const two=structuredClone(one);
    assert.deepEqual(one,two);
    for (const rows of [one,two]) {
      const check=checkBoard(r,rows,ids);
      assert.equal(check.matched,53);
      assert.deepEqual(check.differences,["2a · pitcher_roster_index"]);
    }
  });
}
