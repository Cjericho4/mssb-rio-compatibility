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
const {createHash} = require("node:crypto");
const {run:runPair,files:pairFiles,projectFinish,projectedFiles} = require("../tools/prsh_pair.cjs");
const {gameData} = require("../tools/attach_pad.cjs");
const plan = require.resolve("../suite/calibration.json");
const ids = plans(plan);
const positions = ["P","C","2B","1B","3B","SS","LF","CF","RF"];

function sample(single=false,walkoff=false) {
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
  if (walkoff) {
    const single=r.Events.at(-2), homer=r.Events.at(-1);
    single["Result of AB"]="Single";
    single["Runner Batter"]["Runner Result Base"]=1;
    Object.assign(homer,{"Batter Roster Loc":0,"Result of AB":"HR",RBI:2,Strikes:0,"Num Outs During Play":0,
      "Runner 1B":{...single["Runner Batter"],"Runner Initial Base":1,"Runner Result Base":4}});
    Object.assign(homer["Runner Batter"],{"Runner Roster Loc":0,"Runner Result Base":4,"Out Type":"None"});
    r["Home Score"]=2;
    Object.assign(stats["Home Roster 8"]["Offensive Stats"],{Hits:1,Strikeouts:0});
    Object.assign(stats["Home Roster 0"]["Offensive Stats"],{Hits:1,Homeruns:1,RBI:2});
    stats["Away Roster 0"]["Defensive Stats"].Strikeouts=8;
    for (const [slot,pos] of positions.entries()) Object.assign(stats["Away Roster "+slot]["Defensive Stats"],{
      "Batter Outs Per Position":[{[pos]:8}],"Batters Per Position":[{[pos]:9}]
    });
  }
  const hud=[], log=[], watcher=session(ids);
  for(const {key,board} of feed(r,ids)) {
    const i=parseInt(key,10), e=r.Events[i];
    const row={...r,...e,"Event Num":key,"Previous Event":e};
    for(const [j,name] of slots.entries()) row[name]={...stats[name],"Fielding Position":
      i>=2 && j===9?"2B":i>=2 && j===11?"P":positions[j%9]};
    watcher.observe(row);
    const player=Object.fromEntries([1,2].map(n=>[n,{rioName:"private text",character:
      slots.slice((n-1)*9,n*9).map(k=>({name:"private text",position:row[k]["Fielding Position"]}))}]));
    watcher.sample({...board,cbRioRunnerOn1:Boolean(e["Runner 1B"]),game_id:"188",game_over:false,player,home_team:2});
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

function reverseSides(machine) {
  for (const {board:b} of machine.log) {
    b.home_team=1;
    [b.score_left,b.score_right]=[b.score_right,b.score_left];
    b.positions=b.positions.slice(9).concat(b.positions.slice(0,9));
  }
}

test("swapped display sides retain home and away scores and position ownership",t=>{
  const two=sample();
  reverseSides(two);
  assert.equal(run(save(t,sample(),two)).status,"VERIFIED");
  two.log[2].board.home_team=2;
  assert.equal(run(save(t,sample(),two)).status,"STOP");
});

function finish(s,homeTeam=2) {
  const sides=homeTeam===1?[1,0]:[0,1], totals=[s.r["Away Score"],s.r["Home Score"]];
  const gameId=BigInt("0x"+s.r.GameID).toString();
  const player=Object.fromEntries(sides.map((team,i)=>[i+1,{character:slots.slice(team*9,team*9+9)
    .map(slot=>({name:"private "+s.r["Character Game Stats"][slot].CharID}))}]));
  return {...s,
    score:{game_id:gameId,home_team:homeTeam,game_over:true,half_inning:"Final",
      score_left:totals[sides[0]],score_right:totals[sides[1]],player},
    postgame:{present:true,gameId,capturedBy:"auto",meta:{wasQuit:false,homeSide:homeTeam},
      player:{1:{score:totals[sides[0]]},2:{score:totals[sides[1]]}}}};
}

function savePair(t,...machines) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"prsh-pair-test-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return [plan,...machines.map((m,i)=>{
    const folder=path.join(dir,String(i));
    fs.mkdirSync(folder);
    const lines=rows=>rows.map(row=>JSON.stringify(row)).join("\n");
    for (const [name,text] of [["final",JSON.stringify(m.r)],["board",lines(m.log)],["hud",lines(m.hud)],
      ["score",JSON.stringify(m.score)],["postgame",JSON.stringify(m.postgame)]])
      if (text!==undefined) fs.writeFileSync(path.join(folder,pairFiles[name]),text);
    return folder;
  })];
}

test("the paired check joins live phases to both final scores on opposite display sides",t=>{
  const args=savePair(t,finish(sample()),finish(sample(),1));
  const cli=spawnSync(process.execPath,[require.resolve("../tools/prsh_pair.cjs"),...args],{encoding:"utf8"});
  assert.equal(cli.status,0,cli.stdout+cli.stderr);
  const result=JSON.parse(cli.stdout);
  assert.equal(result.status,"VERIFIED");
  assert.deepEqual(result.score,[1,0]);
  for (const machine of result.machines) {
    assert.equal(machine.live.prsh.matchedMaps,110);
    assert.equal(machine.finish.status,"VERIFIED");
    assert.equal(machine.finalRoster,"MATCHED");
  }
  assert.match(result.notChecked.join(","),/identical characters.*OBS/);
  assert.doesNotMatch(cli.stdout,/private|"188"|"BC"/);
});

test("the paired check never verifies missing, stale or mixed evidence on either computer",t=>{
  const other=m=>{ m.r.GameID="DD"; for (const row of [...m.log,...m.hud]) row["GameID" in row?"GameID":"game"]="DD"; };
  for (const [edit,status,issue] of [
    [m=>delete m.score,"INCOMPLETE",/score\.json · Missing/],
    [m=>delete m.postgame,"INCOMPLETE",/postgame\.json · Missing/],
    [m=>m.score=null,"INCOMPLETE",/board-game-id/],
    [m=>m.log.pop(),"INCOMPLETE",/Missing board phases/],
    [m=>m.log.at(-1).board=null,"INCOMPLETE",/Missing end slots/],
    [m=>m.hud.pop(),"INCOMPLETE",/Missing decoded HUD phases/],
    [m=>{m.score.game_over=false;m.score.half_inning="Bottom";},"INCOMPLETE",/board-game-over/],
    [m=>m.postgame.gameId="189","INCOMPLETE",/postgame-game-id/],
    [m=>m.score.game_id="189","STOP",/board-game-id/],
    [m=>m.score.home_team=1,"STOP",/board-score/],
    [m=>m.score.score_left=0,"STOP",/board-score/],
    [m=>m.postgame.meta.homeSide=1,"STOP",/postgame-score/],
    [m=>m.postgame.capturedBy="manual","STOP",/postgame-source/],
    [m=>m.log[3].game="DD","STOP",/Wrong game/],
    [m=>{other(m);Object.assign(m,finish(m));},"STOP",/Game IDs differ/]
  ]) for (const index of [0,1]) {
    const machines=[finish(sample()),finish(sample())];
    edit(machines[index]);
    const result=runPair(savePair(t,...machines));
    assert.equal(result.status,status,String(edit)+JSON.stringify(result.issues));
    assert.match(result.issues.join(","),issue,String(edit));
    assert.equal(result.score,undefined);
  }
  assert.equal(runPair([]).status,"INCOMPLETE");
  const args=savePair(t,finish(sample()),finish(sample()));
  assert.equal(runPair([args[0],args[1],args[1]]).status,"STOP");
  fs.rmSync(path.join(args[2],pairFiles.score));
  fs.linkSync(path.join(args[1],pairFiles.score),path.join(args[2],pairFiles.score));
  assert.match(runPair(args).issues.join(","),/Machine 2 score\.json · Reused evidence file/);
});

test("the paired check finds duplicate runner slots and observable roster swaps",t=>{
  const recast=()=>{
    const s=JSON.parse(JSON.stringify(sample()));
    const roster=slots[0];
    s.r["Character Game Stats"][roster].CharID="Recast";
    for (const row of [...s.r.Events,...s.hud]) {
      if (row[roster]) row[roster].CharID="Recast";
      for (const key of ["Runner Batter","Runner 1B","Runner 2B","Runner 3B"])
        if (!row["Half Inning"] && row[key]?.["Runner Roster Loc"]===0) row[key]["Runner Char Id"]="Recast";
      if (row.Pitch && row["Half Inning"] && row["Pitcher Roster Loc"]===0) row.Pitch["Pitcher Char Id"]="Recast";
    }
    return finish(s);
  };
  const check=edit=>{
    const two=recast();
    edit(two);
    return runPair(savePair(t,recast(),two));
  };
  assert.equal(check(()=>{}).status,"VERIFIED");
  const runner=check(m=>{
    m.r.Events[1]["Runner 1B"]={...m.r.Events[1]["Runner Batter"],"Runner Initial Base":1};
  });
  assert.equal(runner.status,"STOP");
  assert.match(runner.issues.join(","),/Runner slots differ/);

  const swap=(a,b)=>m=>{
    const rows=m.score.player[1].character;
    [rows[a],rows[b]]=[rows[b],rows[a]];
  };
  const swapped=check(swap(0,1));
  assert.equal(swapped.status,"STOP");
  assert.match(swapped.issues.join(","),/rosters differ at Away Roster 0/);
  const both=[recast(),recast()];
  both.forEach(swap(0,1));
  assert.match(runPair(savePair(t,...both)).issues.join(","),/Identical characters have different names/);
  const identical=check(swap(1,2));
  assert.equal(identical.status,"VERIFIED");
  assert.match(identical.notChecked.join(","),/Swapped rows for identical characters/);

  const hidden=check(m=>delete m.score.player);
  assert.equal(hidden.status,"VERIFIED");
  assert.equal(hidden.machines[1].finalRoster,"NOT_OBSERVED");
  assert.notEqual(hidden.machines[0].finalRoster,"MATCHED");
});

const sha=text=>createHash("sha256").update(text).digest("hex");
const readJson=file=>JSON.parse(fs.readFileSync(file,"utf8"));
const writeJson=(file,value)=>fs.writeFileSync(file,JSON.stringify(value));

function saveProjected(t,...machines) {
  const local=savePair(t,...machines);
  const shared=local.slice(1).map((source,i)=>{
    const folder=path.join(path.dirname(source),"shared-"+i), {r,log,hud}=machines[i], id=sha(r.GameID);
    fs.mkdirSync(folder);
    const at=name=>path.join(folder,projectedFiles[name]);
    const lines=rows=>rows.map(row=>JSON.stringify(row)).join("\n");
    writeJson(at("final"),{...gameData(Buffer.from(JSON.stringify(r))),GameID:id});
    fs.writeFileSync(at("board"),lines(log.map(row=>({...row,game:id}))));
    fs.writeFileSync(at("hud"),lines(hud.map(row=>({...row,GameID:id}))));
    return folder;
  });
  const inputs=i=>[...["final","score","postgame"].map(name=>path.join(local[i+1],pairFiles[name])),shared[i]];
  return {shared,inputs,pair:["--projected",plan,...shared],
    receipt:i=>path.join(shared[i],projectedFiles.finish),final:i=>path.join(shared[i],projectedFiles.final)};
}

function projectedPair(t,...machines) {
  const saved=saveProjected(t,...machines);
  for (const i of [0,1]) assert.equal(projectFinish(saved.inputs(i)).status,"VERIFIED");
  return saved;
}

test("contradictions at the last pitch end stop the projected pair and identify the field",t=>{
  for (const [field,value] of Object.entries({score_left:99,score_right:98,inning:1,half_inning:"Top",
    outs:0,balls:1,strikes:0,cbRioRunnerOn1:true,cbRioRunnerOn2:true,cbRioRunnerOn3:true})) {
    const two=sample(), end=two.log.at(-1).board;
    end[field]=value;
    if (field==="score_left") end.score_right=98;
    const result=runPair(projectedPair(t,finish(sample()),finish(two)).pair);
    assert.equal(result.status,"STOP",field);
    assert.deepEqual(result.issues,["Machine 2 PRSH · "+field+" differs at 54b."]);
    assert.equal(result.score,undefined);
  }
});

test("missing end fields leave full evidence incomplete while contradictions still stop",t=>{
  for (const field of ["score_left","score_right","inning","half_inning","outs","balls","strikes",
    "cbRioRunnerOn1","cbRioRunnerOn2","cbRioRunnerOn3"]) {
    const two=sample();
    delete two.log.at(-1).board[field];
    const result=runPair(projectedPair(t,finish(sample()),finish(two)).pair);
    assert.equal(result.status,"INCOMPLETE",field);
    assert.deepEqual(result.issues,["Machine 2 PRSH · Missing "+field+" at 54b."]);
    assert.equal(result.score,undefined);
  }
  const two=sample();
  two.log[1].board.score_left=null;
  const args=save(t,sample(),two);
  assert.equal(run(args).status,"INCOMPLETE");
  assert.equal(run(args.slice(0,-2)).status,"VERIFIED");
  two.log.at(-1).board.outs=0;
  assert.equal(run(save(t,sample(),two)).status,"STOP");
});

test("scoring ends accept only the pre-play or full post-play totals, including a reversed walk-off",t=>{
  const one=sample(false,true), two=sample(false,true);
  two.log[1].board.score_left=1;
  two.log.at(-1).board.score_right=2;
  reverseSides(two);
  const check=()=>runPair(projectedPair(t,finish(one),finish(two,1)).pair);
  const ok=check();
  assert.equal(ok.status,"VERIFIED",JSON.stringify(ok.issues));
  assert.deepEqual(ok.score,[1,2]);
  two.log.at(-1).board.score_left=1;
  assert.deepEqual(check().issues,["Machine 2 PRSH · score_left differs at 54b."]);
  two.log.at(-1).board.score_left=2;
  two.log.at(-1).board.cbRioRunnerOn1=false;
  assert.deepEqual(check().issues,["Machine 2 PRSH · cbRioRunnerOn1 differs at 54b."]);
  two.log.at(-1).board.cbRioRunnerOn1=true;
  two.log[1].board.score_right=2;
  assert.deepEqual(check().issues,["Machine 2 PRSH · score_right differs at 0b."]);
});

test("projected pairs verify from sanitized files and local finish receipts only",t=>{
  const saved=saveProjected(t,finish(sample()),finish(sample(),1));
  const command=require.resolve("../tools/prsh_pair.cjs");
  for (const i of [0,1]) {
    const made=spawnSync(process.execPath,[command,"project-finish",...saved.inputs(i)],{encoding:"utf8"});
    assert.equal(made.status,0,made.stdout+made.stderr);
    assert.deepEqual(JSON.parse(made.stdout),{scope:"local finish receipt",status:"VERIFIED",score:[1,0],roster:"RECORDED"});
    const text=fs.readFileSync(saved.receipt(i),"utf8"), receipt=JSON.parse(text);
    assert.deepEqual(Object.keys(receipt),["format","gameIDHash","finalHash","score","board","postgame","roster"]);
    assert.equal(receipt.gameIDHash,sha("BC"));
    assert.deepEqual(receipt.board,i?{homeTeam:1,scores:[0,1]}:{homeTeam:2,scores:[1,0]});
    assert.equal(receipt.roster.length,18);
    assert.doesNotMatch(text,/private|"188"|"BC"|peer|tmp|rioName|CharID/);
    if (process.platform!=="win32") assert.equal(fs.statSync(saved.receipt(i)).mode&0o777,0o600);
  }
  const before=fs.readFileSync(saved.receipt(0),"utf8");
  assert.match(projectFinish(saved.inputs(0)).issues[0],/already exists/);
  assert.equal(fs.readFileSync(saved.receipt(0),"utf8"),before);

  for (const file of saved.inputs(0).slice(0,3)) fs.rmSync(file);
  const cli=spawnSync(process.execPath,[command,...saved.pair],{encoding:"utf8"});
  assert.equal(cli.status,0,cli.stdout+cli.stderr);
  const result=JSON.parse(cli.stdout);
  assert.deepEqual(result.score,[1,0]);
  for (const machine of result.machines) {
    assert.equal(machine.live.prsh.matchedMaps,110);
    assert.equal(machine.finish.status,"VERIFIED");
    assert.equal(machine.finalRoster,"MATCHED");
  }
  assert.match(result.notChecked.join(","),/not signed/);
  assert.doesNotMatch(cli.stdout,/private|"188"|"BC"|[a-f0-9]{64}|shared-/);
  assert.notEqual(runPair(saved.pair.slice(1)).status,"VERIFIED");
});

test("a finish receipt is never written from missing, stale or mismatched local evidence",t=>{
  for (const [edit,status,issue] of [
    [m=>delete m.score,"INCOMPLETE",/Score · Missing/],
    [m=>delete m.postgame,"INCOMPLETE",/Postgame · Missing/],
    [m=>m.postgame.gameId="189","INCOMPLETE",/postgame-game-id/],
    [m=>m.score.game_over=false,"INCOMPLETE",/board-game-over/],
    [m=>m.score.game_id="189","STOP",/board-game-id/],
    [m=>m.score.home_team=1,"STOP",/board-score/],
    [m=>m.postgame.meta.homeSide=1,"STOP",/postgame-score/],
    [(_,s)=>fs.rmSync(s.final(0)),"INCOMPLETE",/Projected final · Missing/],
    [(_,s)=>writeJson(s.final(0),{...readJson(s.final(0)),GameID:sha("DD")}),"STOP",/does not match the original/],
    [(_,s)=>writeJson(s.final(0),{...readJson(s.final(0)),"Away Score":2}),"STOP",/does not match the original/],
    [(_,s)=>fs.copyFileSync(s.inputs(0)[0],s.final(0)),"STOP",/does not match the original/]
  ]) {
    const machine=finish(sample());
    if (edit.length===1) edit(machine);
    const saved=saveProjected(t,machine,finish(sample()));
    if (edit.length===2) edit(machine,saved);
    const result=projectFinish(saved.inputs(0));
    assert.equal(result.status,status,String(edit));
    assert.match(result.issues.join(","),issue,String(edit));
    assert.equal(fs.existsSync(saved.receipt(0)),false);
    assert.doesNotMatch(JSON.stringify(result),/private|"BC"|188|189|peer|[a-f0-9]{64}/);
  }
  assert.equal(projectFinish([]).status,"INCOMPLETE");
});

test("projected pairs never verify missing, stale, substituted or raw evidence on either computer",t=>{
  const receipt=edit=>(s,i)=>{
    const value=readJson(s.receipt(i));
    edit(value);
    writeJson(s.receipt(i),value);
  };
  const other=finish(sample());
  other.r.GameID="DD";
  const stale=projectedPair(t,finish(other),finish(sample()));
  for (const [edit,status,issue] of [
    [(s,i)=>fs.rmSync(s.receipt(i)),"INCOMPLETE",/finish\.projected\.json · Missing/],
    [(s,i)=>fs.rmSync(s.final(i)),"INCOMPLETE",/Could not compare/],
    [(s,i)=>fs.rmSync(path.join(s.shared[i],projectedFiles.hud)),"INCOMPLETE",/HUD · Missing/],
    [(s,i)=>fs.rmSync(path.join(s.shared[i],projectedFiles.board)),"INCOMPLETE",/board\.projected\.jsonl · Missing/],
    [(s,i)=>fs.copyFileSync(stale.receipt(0),s.receipt(i)),"STOP",/receipt-game/],
    [(s,i)=>fs.copyFileSync(stale.final(0),s.final(i)),"STOP",/receipt-game/],
    [(s,i)=>writeJson(s.receipt(i),null),"STOP",/receipt-game/],
    [receipt(v=>v.score.reverse()),"STOP",/receipt-mismatch/],
    [receipt(v=>v.board.homeTeam=1),"STOP",/receipt-mismatch/],
    [receipt(v=>v.postgame.homeTeam=1),"STOP",/receipt-mismatch/],
    [receipt(v=>v.board.homeTeam=3),"STOP",/receipt-mismatch/],
    [receipt(v=>v.finalHash=sha("other")),"STOP",/receipt-mismatch/],
    [receipt(v=>v.player="private name"),"STOP",/receipt-mismatch/],
    [receipt(v=>v.roster[0]="private name"),"STOP",/receipt-mismatch/],
    [receipt(v=>v.roster[0]=sha("other")),"STOP",/rosters differ at Away Roster 0/],
    [(s,i)=>writeJson(s.final(i),{...readJson(s.final(i)),"Away Player":"private name"}),"STOP",/final-not-projected/],
    [(s,i)=>fs.copyFileSync(s.inputs(i)[0],s.final(i)),"STOP",/final-not-projected/],
    [(s,i)=>fs.copyFileSync(path.join(path.dirname(s.inputs(i)[0]),pairFiles.board),
      path.join(s.shared[i],projectedFiles.board)),"STOP",/Wrong game/],
    [(s,i)=>{ fs.rmSync(s.receipt(i)); fs.linkSync(s.receipt(1-i),s.receipt(i)); },"STOP",/Reused evidence file/]
  ]) for (const index of [0,1]) {
    const saved=projectedPair(t,finish(sample()),finish(sample()));
    edit(saved,index);
    const result=runPair(saved.pair);
    assert.equal(result.status,status,String(edit)+JSON.stringify(result.issues));
    assert.match(result.issues.join(","),issue,String(edit));
    assert.equal(result.score,undefined);
    assert.doesNotMatch(JSON.stringify(result),/private name|private text|[a-f0-9]{64}|shared-/);
  }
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
