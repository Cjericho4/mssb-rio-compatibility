"use strict";

const assert = require("node:assert/strict");
const {test} = require("node:test");
const {execFileSync,spawnSync} = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {fixture,feed} = require("./suite.cjs");
const {plans,readPlan,session} = require("../suite/watch.cjs");
const {project,slots} = require("../suite/runner/peer-hud.cjs");
const {run} = require("../suite/runner/peers.cjs");
const plan = require.resolve("../suite/calibration.json");
const ids = plans(plan);
const positions = ["P","C","2B","1B","3B","SS","LF","CF","RF"];

function sample(single=false) {
  const r=fixture();
  Object.assign(r,{Netplay:Number(!single),TagSetID:-1,"Gecko Code Versions":null,
    "Game Hash":"ab","Code Hash":"cd","Away Player":"private text","Away Score":1});
  const order=[2,1,0,3,4,5,6,7,8];
  for (const [i,e] of r.Events.entries()) {
    e["Away Score"]=1;
    if (!e["Half Inning"]) {
      const batter=order[(1+e["Batter Roster Loc"])%9];
      e["Batter Roster Loc"]=e["Runner Batter"]["Runner Roster Loc"]=batter;
      if (i>=1) e["Pitcher Roster Loc"]=2;
    }
  }
  const hr=structuredClone(r.Events[0]);
  Object.assign(hr,{"Away Score":0,"Batter Roster Loc":2,"Result of AB":"HR",RBI:1});
  Object.assign(hr["Runner Batter"],{"Runner Roster Loc":2,"Runner Result Base":4});
  r.Events.unshift(hr);
  for (const [i,e] of r.Events.entries()) Object.assign(e,{"Event Num":i,"Catcher Roster Loc":1});
  const stats=r["Character Game Stats"];
  for (const [n,key] of slots.entries()) {
    const row=stats[key], slot=n%9;
    const pitcher=n===0 || n===11;
    const pos=n===9?"2B":n===11?"P":positions[slot];
    Object.assign(row,{Team:String(Number(n>=9)),Captain:Number(!slot),Superstar:0});
    Object.assign(row["Offensive Stats"],{Strikeouts:1,"Walks (4 Balls)":0});
    Object.assign(row["Defensive Stats"],{"Pitches Thrown":n===9?2:n===11?26:n===0?27:0,
      Strikeouts:pitcher?9:0,"Batters Walked":0,"Batter Outs Per Position":[{[pos]:9}],
      "Batters Per Position":[n===9||n===11?{[positions[slot]]:1,[pos]:9}:{[pos]:n<9?8:10}]});
  }
  Object.assign(stats["Away Roster 2"]["Offensive Stats"],{Hits:1,Homeruns:1,RBI:1});
  const hud=[], log=[], watcher=session(ids);
  for(const {key,board} of feed(r,ids)) {
    const i=parseInt(key,10), e=r.Events[i];
    const row={...r,...e,"Event Num":key,"Previous Event":e};
    for(const [j,name] of slots.entries()) row[name]={...stats[name],"Fielding Position":
      i>=2 && j===9?"2B":i>=2 && j===11?"P":positions[j%9]};
    watcher.observe(row);
    const player=Object.fromEntries([1,2].map(n=>[n,{rioName:"private text",character:
      slots.slice((n-1)*9,n*9).map(k=>({name:"private text",position:row[k]["Fielding Position"]}))}]));
    watcher.sample({...board,game_id:"188",game_over:false,player,home_team:2});
    log.push(watcher.current);
    hud.push(project(row));
  }
  return {r,hud,log};
}

function save(t,one,two) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"peer-test-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  function write(name,value) {
    const file=path.join(dir,name);
    const text=Array.isArray(value)?value.map(v=>JSON.stringify(v)).join("\r\n"):JSON.stringify(value);
    fs.writeFileSync(file,"\uFEFF"+text+"\r\n");
    return file;
  }
  const a=[plan,write("final1",one.r),write("board1",one.log)];
  if (!two) return ["--single",...a,write("hud1",one.hud)];
  return [...a,write("final2",two.r),write("board2",two.log),write("hud1",one.hud),write("hud2",two.hud)];
}

test("synthetic pair through watcher, private files and CLI retains duplicate slots and a reordered batting cycle",t=>{
  const one=sample(),two=sample();
  two.r["Away Player"]="another private name";
  two.r["Average Ping"]=45;
  const result=JSON.parse(execFileSync(process.execPath,[require.resolve("../suite/runner/peers.cjs"),...save(t,one,two)]));
  assert.equal(result.status,"VERIFIED",JSON.stringify(result.issues));
  for (const {final,prsh,positions} of result.machines) {
    assert.deepEqual(final.score,[1,0]);
    assert.deepEqual(final.runs,[{team:"Away",pitch:1,slot:2,batter:2,rbi:1}]);
    assert.deepEqual(final.battingOrder[0],[2,1,0,3,4,5,6,7,8]);
    assert.equal(final.duplicates.length,2);
    assert.deepEqual(final.pitcherChanges,[{team:"Home",pitch:3,from:0,to:2}]);
    assert.equal(prsh.matchedStarts,55);
    assert.equal(prsh.matchedEndSlots,55);
    assert.equal(prsh.matchedMaps,110);
    assert.equal(positions.phases,110);
    assert.deepEqual(positions.changes.map(c=>[c.slot,c.to]),[[0,"2B"],[2,"P"]]);
  }
  assert.doesNotMatch(JSON.stringify([one.hud,one.log,result]),/private text/);
  assert.doesNotMatch(JSON.stringify(result),/GameID|Player|Hash"|private name|Character Game Stats/);
});

test("single offline result has a narrow scope and cannot qualify a pair",t=>{
  const s=sample(true), args=save(t,s);
  const result=run(args.slice(0,-1));
  assert.equal(result.status,"VERIFIED");
  assert.match(result.scope,/offline/);
  assert.equal(result.machines.length,1);
  assert.equal(result.machines[0].positions,"INCOMPLETE");
  assert.equal(run(save(t,s,s)).status,"STOP");
  assert.equal(run(save(t,sample())).status,"STOP");
});

test("missing reports, captures, phases or requested map evidence are incomplete",t=>{
  const one=sample(),two=sample();
  const args=save(t,one,two);
  for(const n of [0,1,2,3,4,6]) assert.equal(run(args.slice(0,n)).status,"INCOMPLETE");
  const maps=run(args.slice(0,5));
  assert.equal(maps.status,"VERIFIED");
  assert.equal(maps.machines[1].positions,"INCOMPLETE");
  for(const edit of [a=>a.log.pop(),a=>a.hud.pop(),a=>a.log[0].board=null,a=>a.r={comparison:{},receipt:{}}]) {
    const changed=structuredClone(two);
    edit(changed);
    assert.equal(run(save(t,one,changed)).status,"INCOMPLETE");
  }
});

test("the CLI requires the final PRSH end slots when a HUD path is supplied",t=>{
  const one=sample(true);
  one.log.at(-1).board=null;
  const args=save(t,one);
  const command=require.resolve("../suite/runner/peers.cjs");
  const cli=spawnSync(process.execPath,[command,...args],{encoding:"utf8"});
  assert.equal(cli.status,2,cli.stderr);
  const result=JSON.parse(cli.stdout);
  assert.equal(result.status,"INCOMPLETE");
  assert.match(result.scope,/end slots and field maps/);
  assert.match(result.issues.join(","),/Missing end slots\. Matched 54 of 55/);
  assert.deepEqual(result.machines[0].prsh,{matchedStarts:55,matchedEndSlots:54,
    endSlots:"INCOMPLETE",matchedMaps:109,positions:"INCOMPLETE"});
  const narrow=run(args.slice(0,-1));
  assert.equal(narrow.status,"VERIFIED");
  assert.match(narrow.scope,/pitch starts$/);
  assert.equal(narrow.machines[0].prsh.matchedStarts,55);
});

test("explicit HUD paths require complete phase maps and both end roster slots",t=>{
  for (const edit of [
    a=>delete a.log[4].board.positions,
    a=>{a.log[4].board.positions[4]=null;}
  ]) {
    const one=sample(),two=sample();
    edit(two);
    const args=save(t,one,two);
    const result=run(args);
    assert.equal(result.status,"INCOMPLETE");
    assert.match(result.scope,/paired NetPlay.*field maps/);
    assert.match(result.issues.join(","),/Missing phase maps\. Matched 109 of 110/);
    assert.deepEqual(result.machines[1].prsh,{matchedStarts:55,matchedEndSlots:55,
      endSlots:"VERIFIED",matchedMaps:109,positions:"INCOMPLETE"});
    assert.equal(run(args.slice(0,-2)).status,"VERIFIED");
  }
  const one=sample(true), end=one.log.at(-1).board;
  delete end.pitcher_roster_index;
  let result=run(save(t,one));
  assert.equal(result.status,"INCOMPLETE");
  assert.equal(result.machines[0].prsh.matchedMaps,110);
  assert.equal(result.machines[0].prsh.matchedEndSlots,54);
  end.batter_roster_index=(end.batter_roster_index+1)%9;
  result=run(save(t,one));
  assert.equal(result.status,"STOP");
  assert.match(result.issues.join(","),/54b/);
});

test("a missing decoded HUD position is incomplete with the PRSH slot counts preserved",t=>{
  const one=sample(true);
  delete one.hud.at(-1)["Away Roster 0"]["Fielding Position"];
  const result=run(save(t,one));
  assert.equal(result.status,"INCOMPLETE");
  assert.match(result.issues.join(","),/Missing decoded HUD position at 54b/);
  assert.equal(result.machines[0].prsh.matchedStarts,55);
  assert.equal(result.machines[0].prsh.matchedEndSlots,55);
});

test("reject reused files, including a hard link",t=>{
  const args=save(t,sample(),sample());
  for (const [a,b] of [[1,3],[2,4],[5,6]]) {
    const copy=args.slice();
    copy[b]=args[a];
    assert.equal(run(copy).status,"STOP");
  }
  const link=args[2]+"-link";
  fs.linkSync(args[2],link);
  args[4]=link;
  assert.equal(run(args).status,"STOP");
});

test("one peer diverges, or both peers agree on stale or miscredited data",t=>{
  for (const [edit,issue,both] of [
    [a=>a.r["Code Hash"]="1234",/Code Hash/],
    [a=>a.r["Gecko Code Versions"]=[3],/Gecko Code Versions/],
    [a=>a.r.Events[3].Pitch["Pitch Type"]="Charge",/event difference/],
    [a=>a.r["Away Score"]=0,/Final score/,true],
    [a=>a.log[4].board.pitcher_roster_index=0,/pitcher_roster_index/,true],
    [a=>a.log[4].board.score_left=0,/score_left/,true],
    [a=>a.log[5].board.pitcher_roster_index=0,/2b/],
    [a=>a.log[3].game="AA",/Wrong game/],
    [a=>a.log[4].id=null,/script/],
    [a=>a.log[1].key="0a",/phase/],
    [a=>a.r.Events[2]["Batter Roster Loc"]=a.r.Events[2]["Runner Batter"]["Runner Roster Loc"]=2,/rotation/,true],
    [a=>a.r.Events[1]["Runner 1B"]={...a.r.Events[0]["Runner Batter"],"Runner Initial Base":1,"Runner Result Base":1},/continuity/,true],
    [a=>a.r["Character Game Stats"]["Away Roster 2"]["Offensive Stats"].RBI=0,/credits/,true],
    [a=>a.r["Character Game Stats"]["Home Roster 2"]["Defensive Stats"].Strikeouts=8,/Strikeout/,true],
    [a=>a.r["Character Game Stats"]["Home Roster 2"]["Defensive Stats"]["Batter Outs Per Position"]=[{"2B":9}],/Batter Outs Per Position/,true],
    [a=>a.r["Character Game Stats"]["Home Roster 0"]["Defensive Stats"]["Batters Per Position"]=[{"P":10}],/Batters Per Position/,true],
    [a=>a.log[4].board.positions=a.log[3].board.positions,/PRSH positions invalid/,true],
    [a=>a.log[5].board.positions.splice(3,2,"3B","1B"),/PRSH and HUD positions differ/],
    [a=>a.hud[4]=structuredClone({...a.hud[4],"Home Roster 0":a.hud[3]["Home Roster 0"],"Home Roster 2":a.hud[3]["Home Roster 2"]}),/map differs at 2a/,true],
    [a=>a.hud[7]["Home Roster 1"]["Fielding Position"]="P",/Invalid field/],
    [a=>a.hud[0]["Away Roster 0"].Captain=0,/HUD identity/],
    [a=>a.hud[1]["Previous Event"].RBI=0,/HUD result/],
    [a=>a.hud[0].GameID="DD",/HUD and final/]
  ]) {
    const changed=sample();
    edit(changed);
    const result=run(save(t,both?changed:sample(),changed));
    assert.equal(result.status,"STOP",String(edit));
    assert.match(result.issues.join(","),issue,String(edit));
  }
});

test("swapped display sides retain home and away scores and position ownership",t=>{
  const two=sample();
  for (const {board:b} of two.log) {
    b.home_team=1;
    [b.score_left,b.score_right]=[b.score_right,b.score_left];
    b.positions=b.positions.slice(9).concat(b.positions.slice(0,9));
  }
  assert.equal(run(save(t,sample(),two)).status,"VERIFIED");
  two.log[2].board.home_team=2;
  assert.equal(run(save(t,sample(),two)).status,"STOP");
});

test("v2 locks each ordered list and target when its half begins, with future edits only",t=>{
  const s=sample(true);
  const args=save(t,s);
  const file=path.join(path.dirname(args[2]),"plan.json");
  const p=structuredClone(require(plan));
  p.format="mssb-three-innings-v2";
  p.halves=p.halves.map(({id,target,script,...h})=>({...h,steps:[{id,target,script}]}));
  p.halves[0].steps.unshift({id:"take"});
  p.halves[5].steps=[];
  const parse=data=>{
    fs.writeFileSync(file,JSON.stringify(data));
    return readPlan(file);
  };
  const first=parse(p);
  assert.equal(first.ids[0],"take.looking");
  assert.equal(first.ids[5],null);
  const watcher=session(first);
  const lines=watcher.observe(s.hud[0]);
  assert.match(lines[0],/1\. .*\n[\s\S]+2\. Strikeout looking/);
  assert.equal(watcher.current.id,"take.looking");
  for (const edit of [a=>a.halves[0].steps.reverse(),a=>a.halves[0].steps[1].target="different",a=>a.fixture="other"]) {
    const modified=structuredClone(p);
    edit(modified);
    assert.throws(()=>watcher.update(parse(modified)),/Locked/);
  }
  p.halves[1].steps.push({id:"miss"});
  watcher.update(parse(p));
  for(const h of s.hud.slice(1,21)) watcher.observe(h);
  assert.equal(watcher.current.id,"charge.miss");
  assert.throws(()=>watcher.update(first),/Locked/);
  for (const edit of [
    a=>a.halves.splice(2,1),a=>a.halves[0].steps.push({id:"unknown"}),
    a=>a.halves[1].steps[0].script.id="miss",a=>a.halves[0].steps.push({id:"skip-bottom"}),
    a=>a.halves[1].steps=Array(25).fill({id:"take"}),a=>a.halves[0].steps=[{id:"take.looking"}],
    a=>a.halves[2].id="miss",a=>a.halves[0].bat="Home"
  ]) {
    const modified=structuredClone(p);
    edit(modified);
    assert.throws(()=>parse(modified));
  }
  const ids=parse(p).ids;
  for (const row of s.log) row.id=ids[row.half];
  const checked=save(t,s);
  checked[1]=file;
  assert.equal(run(checked).status,"VERIFIED");
  p.halves[0].steps.reverse();
  parse(p);
  assert.equal(run(checked).status,"STOP");
});

test("watcher waits for the profile and stops on removal, even on an incomplete last pitch", {timeout:12000},async t=>{
  const {spawn}=require("node:child_process");
  const {once}=require("node:events");
  const {setTimeout:sleep}=require("node:timers/promises");
  const {createServer}=require("node:http");
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"peer-watch-test-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const server=createServer((_req,res)=>{
    res.setHeader("Content-Type","application/json");
    res.end(JSON.stringify({game_id:"188",game_over:false,inning:1}));
  });
  server.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  try { await once(server,"listening"); }
  catch (e) {
    if (e.code==="EPERM") return t.skip("This sandbox blocks loopback listeners.");
    throw e;
  }
  for(const count of [1,12]) {
    const folder=path.join(dir,"HudFiles"), hud=path.join(folder,"decoded.hud.json");
    const output=path.join(dir,count+".jsonl");
    const proc=spawn(process.execPath,[require.resolve("../suite/watch.cjs"),plan,hud,output,String(server.address().port)],
      {timeout:5000,stdio:["ignore","pipe","pipe"]});
    t.after(()=>{ if (proc.exitCode===null) proc.kill(); });
    const closed=once(proc,"close");
    await once(proc.stdout,"data");
    await sleep(65);
    assert.equal(proc.exitCode,null);
    fs.mkdirSync(folder);
    for(let n=0;n<count;n++) {
      const half=Math.floor(n/2);
      const event={Version:"2.3.2",GameID:"BC","Innings Selected":3,"Loaded from HUD":0,
        "Event Num":half+(n%2?"b":"a"),Inning:1+Math.floor(half/2),"Half Inning":half%2,
        Outs:2,"Num Outs During Play":n%2};
      fs.writeFileSync(hud,JSON.stringify(event));
      for (let retry=0;retry<60 && fs.readFileSync(output,"utf8").split("\n").length<=n;retry++) await sleep(10);
      await sleep(n===0?250:25);
    }
    fs.rmSync(folder,{recursive:true});
    const [code]=await closed;
    assert.equal(code,count===1?1:0);
    const rows=fs.readFileSync(output,"utf8").trim().split("\n").map(line=>JSON.parse(line));
    assert.equal(rows.length,count);
    assert.equal(rows[0].board.inning,1);
  }
});
