"use strict";

const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {test}=require("node:test");
const {createHash}=require("node:crypto");
const {spawnSync}=require("node:child_process");
const {setTimeout:sleep}=require("node:timers/promises");
const attach=require("../tools/attach_pad.cjs");
const {setup:openingFixture}=require("./netplay-preflight.cjs");
const {fixture,feed}=require("./suite.cjs");
const watcher=require("../suite/watch.cjs");
const kit={
  ...require("../suite/runner/netplay-preflight.cjs"),
  ...require("../suite/runner/netplay-pad.cjs"),
  ...require("../suite/runner/dsu.cjs"),
  ...require("../suite/runner/play.cjs"),
  ...require("../suite/runner/plan.cjs"),
  ...require("../suite/runner/peer-hud.cjs"),
  ...require("../suite/engine.js")
};
const plan=require.resolve("../suite/plans/nine-plays.json");
const put=(file,data)=>fs.writeFileSync(file,JSON.stringify(data));
const signature=file=>{
  const s=fs.lstatSync(file,{bigint:true});
  return [s.dev,s.ino,s.mtimeNs,s.ctimeNs,s.size].join("/");
};

function dirs(t) {
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"Rio attach é ")));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const config=path.join(root,"split config","existing");
  const game=path.join(root,"split data","GameSettings");
  const rosters=path.join(root,"split data","Rosters");
  const statDir=path.join(root,"split data","StatFiles","MarioSuperstarBaseball");
  const hud=path.join(root,"split data","HudFiles","decoded.hud.json");
  for (const dir of [config,game,rosters,statDir,path.dirname(hud)]) fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(config,"GCPadNew.ini"),"Synthetic controller sentinel. Do not parse or change.");
  return {root,config,game,rosters,hud,statDir,options:{"config-dir":config,"game-settings-dir":game,"rosters-dir":rosters,
    out:path.join(root,"setup"),confirm:true}};
}

test("dry preflight leaves split roots untouched and setup installs only owned additions",t=>{
  const f=dirs(t), existing=path.join(f.rosters,"Practice Away.json");
  fs.writeFileSync(existing,"Synthetic existing roster");
  const before=signature(path.join(f.config,"GCPadNew.ini"));
  const metadata=attach.preflight(attach.controllerRoots(f.options));
  assert.equal(metadata.savedControllerFile,true);
  assert.equal(metadata.revisionOverlayFree,true);
  assert.deepEqual(metadata.rosters,{"Practice Away.json":"existing","Practice Home.json":"missing"});
  assert.equal(fs.existsSync(f.options.out),false);
  assert.equal(fs.existsSync(path.join(f.config,"Profiles")),false);
  const result=attach.install(f.options,kit);
  assert.equal(result.rosters["Practice Home.json"],"added");
  const overlay=fs.readFileSync(path.join(f.game,"GYQE01r0.ini"),"utf8");
  assert.match(overlay,/^\[Controls\]\nPadProfile1 = RioPractice-[0-9a-f-]+\n$/);
  const mapping=overlay.match(/RioPractice-[0-9a-f-]+/)[0]+".ini";
  assert.match(fs.readFileSync(path.join(f.config,"Profiles","GCPad",mapping),"utf8"),/^\[Profile\]\nDevice = DSUClient\/0\/RioPractice/);
  assert.equal(signature(path.join(f.config,"GCPadNew.ini")),before);
  assert.equal(fs.readFileSync(existing,"utf8"),"Synthetic existing roster");
  assert.throws(()=>attach.install({...f.options,out:path.join(f.root,"retry")},kit),/occupied/);
  assert.throws(()=>attach.cleanup({...f.options,confirm:false}),/confirm/);
  assert.equal(attach.cleanup(f.options).removed,5);
  assert.equal(attach.cleanup(f.options).removed,0);
  assert.equal(fs.readFileSync(existing,"utf8"),"Synthetic existing roster");
});

test("cleanup checks every addition before removing any and retains unrelated settings",t=>{
  const f=dirs(t);
  attach.install(f.options,kit);
  const overlay=path.join(f.game,"GYQE01r0.ini");
  fs.appendFileSync(overlay,"Changed by the user");
  assert.throws(()=>attach.cleanup(f.options),/changed/);
  assert.ok(fs.existsSync(path.join(f.rosters,"Practice Home.json")));
  assert.match(fs.readFileSync(overlay,"utf8"),/Changed by the user/);
});

test("interrupted journal writes leave unconfirmed additions for manual review",t=>{
  const f=dirs(t), overlay=path.join(f.game,"GYQE01r0.ini");
  const append=fs.appendFileSync;
  fs.appendFileSync=(file,data,options)=>{
    const entry=JSON.parse(data);
    if (entry.relative==="GYQE01r0.ini" && entry.id) {
      append(file,'{"relative"',options);
      throw Error("Synthetic journal write interruption");
    }
    return append(file,data,options);
  };
  try { assert.throws(()=>attach.install(f.options,kit),/journal write interruption/); }
  finally { fs.appendFileSync=append; }
  const before=signature(overlay);
  const result=attach.cleanup(f.options);
  assert.equal(result.removed,5);
  assert.equal(result.unconfirmed,1);
  assert.equal(result.incompleteJournal,true);
  assert.equal(signature(overlay),before);
  assert.equal(fs.existsSync(path.join(f.config,"GCPadNew.ini")),true);
});

test("setup can create an absent Rosters directory and cleanup only removes it if empty",t=>{
  const f=dirs(t);
  fs.rmdirSync(f.rosters);
  assert.equal(attach.preflight(attach.controllerRoots(f.options)).rostersDirectory,"missing");
  assert.equal(fs.existsSync(f.rosters),false);
  attach.install(f.options,kit);
  for (const name of ["Practice Away.json","Practice Home.json"]) assert.ok(fs.existsSync(path.join(f.rosters,name)));
  assert.equal(attach.cleanup(f.options).removed,7);
  assert.equal(fs.existsSync(f.rosters),false);

  f.options.out=path.join(f.root,"setup-retain");
  attach.install(f.options,kit);
  const other=path.join(f.rosters,"Synthetic extra roster.txt");
  fs.writeFileSync(other,"User addition");
  assert.equal(attach.cleanup(f.options).removed,6);
  assert.equal(fs.readFileSync(other,"utf8"),"User addition");
});

test("ignore historical files and project only current game data without names",t=>{
  const f=dirs(t);
  fs.writeFileSync(f.hud,"Historical data deliberately invalid");
  assert.equal(attach.newHud(f.hud,signature(f.hud)),undefined);
  const game={GameID:"fa123",Netplay:1,TagSetID:-1,Version:"2.3.2","Away Player":"sample-user",
    "Average Ping":16,"Date - Start":"sample-date","Home Player":"sample-peer",
    Events:[{RBI:0,Username:"nested-user","Rio Key":"never keep"}],"Other Field":"secret"};
  put(f.hud,game);
  assert.deepEqual(attach.newHud(f.hud).data,{GameID:"fa123",Netplay:1,TagSetID:-1,Version:"2.3.2",Events:[{RBI:0}]});
  fs.utimesSync(f.hud,new Date(0),new Date(0));
  assert.throws(()=>attach.newHud(f.hud,undefined,1n),/predates arming/);
  const expired=path.join(f.statDir,"decoded.old-names_fa123.json");
  fs.writeFileSync(expired,"Historical data deliberately invalid");
  fs.utimesSync(expired,new Date(0),new Date(0));
  fs.writeFileSync(path.join(f.statDir,"recent_fa123.json"),"Raw report deliberately invalid");
  fs.writeFileSync(path.join(f.statDir,"decoded.recent_bad13.json"),"Other game deliberately invalid");
  assert.equal(attach.finalGame(f.statDir,"fa123",1n),undefined);
  put(path.join(f.statDir,"decoded.recent_fa123.json"),game);
  assert.deepEqual(attach.finalGame(f.statDir,"fa123",1n),attach.gameData(Buffer.from(JSON.stringify(game))));
  assert.doesNotMatch(JSON.stringify(attach.finalGame(f.statDir,"fa123",1n)),/sample|secret|nested|never keep/);
  put(path.join(f.statDir,"decoded.ambiguous_fa123.json"),game);
  assert.throws(()=>attach.finalGame(f.statDir,"fa123",1n),/Multiple/);
});

test("game projection strips private keys at every gameplay object boundary",()=>{
  const identity={"Player Name":"private name","Display Name":"private display","Account ID":"private id"};
  const runner={"Runner Roster Loc":0,"Runner Char Id":"DK","Runner Initial Base":0};
  const field={"Fielder Roster Location":0,"Fielder Position":"P","Fielder Character":"DK"};
  const pitch={"Pitch Type":"Charge",Contact:{"Ball Power":"1,024","First Fielder":field}};
  const roster={RosterID:0,CharID:"DK","Offensive Stats":{Hits:1},"Defensive Stats":{"Batters Per Position":[{P:1}]}};
  const data={GameID:"abc1","Away Roster 0":roster,"Previous Event":{RBI:1,Pitch:pitch,"Runner Batter":runner},
    "Character Game Stats":{"Away Roster 0":roster},Events:[{RBI:1,Pitch:pitch,"Runner Batter":runner}]};
  const injected=JSON.stringify(data,(_key,value)=>value && typeof value==="object" && !Array.isArray(value) ?
    {...value,...identity}:value);
  assert.deepEqual(attach.gameData(Buffer.from(injected)),data);
  assert.throws(()=>attach.gameData(Buffer.from(JSON.stringify({Events:[{RBI:identity}]}))),/Invalid gameplay field type/);
});

async function waitFor(check,message) {
  const deadline=Date.now()+1000;
  while (!check() && Date.now()<deadline) await sleep(4);
  assert.ok(check(),message);
}

function until(file) {
  return waitFor(()=>fs.existsSync(file),"Expected local companion output.");
}

function monitor(t) {
  const f=dirs(t), out=path.join(f.root,"monitor");
  const local={closed:false,updates:[],ready:()=>true,config:kit.configuration(32600,1),
    update(value){this.updates.push(value);},
    close(){this.closed=true;}};
  const options={side:"away",plan,hud:f.hud,"stats-dir":f.statDir,out};
  return {...f,out,local,start:()=>attach.monitor(options,{...kit,open:async count=>{
    assert.equal(count,1);
    return local;
  }})};
}

test("monitor rejects a new HUD before arming without emitting pad input",async t=>{
  const f=monitor(t);
  fs.writeFileSync(f.hud,"Old unparsed HUD");
  const rejected=assert.rejects(f.start(),/changed before arming/);
  await until(path.join(f.out,"ready.json"));
  const ready=JSON.parse(fs.readFileSync(path.join(f.out,"ready.json"),"utf8"));
  assert.equal(ready.port,32600);
  assert.ok(ready.rioArgs.includes("DualShockUDPClient.Server.Entries=RioPractice:127.0.0.1:32600;"));
  fs.writeFileSync(f.hud,"New unparsed HUD");
  await rejected;
  assert.deepEqual(f.local.updates,[]);
  assert.equal(f.local.closed,true);
});

test("monitor strips player names, admits the opening, then rejects a different peer game",async t=>{
  const f=monitor(t), {hud}=openingFixture(t);
  const rejected=assert.rejects(f.start(),/Check the peer, plan and game ID/);
  await until(path.join(f.out,"ready.json"));
  put(path.join(f.out,"arm.json"),{side:"away",planHash:kit.planHash,unlisted:true,noGameMode:true,threeInnings:true,readyAtPlate:true});
  await waitFor(()=>f.local.updates.length,"Expected arming to publish neutral input.");
  put(f.hud,hud);
  const projected=path.join(f.out,"hud.projected.jsonl");
  await until(projected);
  put(f.hud,{...hud,"Event Num":"0b","Num Outs During Play":0,
    "Previous Event":{Pitch:{"In Strikezone":1,"Type of Swing":"None"},RBI:0,"Result of AB":"None"}});
  await until(path.join(f.out,"opening.json"));
  const opening=JSON.parse(fs.readFileSync(path.join(f.out,"opening.json"),"utf8"));
  put(path.join(f.out,"peer.json"),{...opening,side:"home",gameIDHash:"f".repeat(64)});
  await rejected;
  const written=fs.readFileSync(projected,"utf8");
  assert.doesNotMatch(written,/private-Away|private-Home|f8052abcde123/);
  assert.equal(written.trim().split("\n").length,2);
  assert.ok(f.local.updates.every(value=>value[0][0]===""));
  assert.equal(f.local.closed,true);
});

test("monitor rejects a current HUD when pitch start was missed",async t=>{
  const f=monitor(t), {hud}=openingFixture(t);
  const rejected=assert.rejects(f.start(),/Expected 0a/);
  await until(path.join(f.out,"ready.json"));
  put(path.join(f.out,"arm.json"),{side:"away",planHash:kit.planHash,unlisted:true,noGameMode:true,threeInnings:true,readyAtPlate:true});
  await waitFor(()=>f.local.updates.length,"Expected arming to publish neutral input.");
  put(f.hud,{...hud,"Event Num":"0b"});
  await rejected;
  assert.equal(fs.existsSync(path.join(f.out,"opening.json")),false);
  assert.ok(f.local.updates.every(value=>value[0][0]===""));
  assert.equal(f.local.closed,true);
});

// File times in whole hours tie with each other and trail Date.now, like a coarse kernel clock.
function coarseFileClock(t) {
  const tick=3600n*1000000000n;
  for (const name of ["lstatSync","fstatSync"]) {
    const read=fs[name];
    t.mock.method(fs,name,(...args)=>{
      const s=read(...args);
      if (typeof s?.mtimeNs==="bigint") for (const key of ["mtimeNs","ctimeNs"]) s[key]-=s[key]%tick;
      return s;
    });
  }
}

test("monitor admits a HUD in the same file clock tick as arming, then rejects a stale one",async t=>{
  coarseFileClock(t);
  const f=monitor(t), {hud}=openingFixture(t);
  const rejected=assert.rejects(f.start(),/predates arming/);
  await until(path.join(f.out,"ready.json"));
  put(path.join(f.out,"arm.json"),{side:"away",planHash:kit.planHash,unlisted:true,noGameMode:true,threeInnings:true,readyAtPlate:true});
  await waitFor(()=>f.local.updates.length,"Expected arming to publish neutral input.");
  put(f.hud,hud);
  const projected=path.join(f.out,"hud.projected.jsonl");
  await until(projected);
  const stale=path.join(f.root,"stale.json");
  put(stale,{...hud,"Event Num":"0b","Num Outs During Play":0,
    "Previous Event":{Pitch:{"In Strikezone":1,"Type of Swing":"None"},RBI:0,"Result of AB":"None"}});
  fs.utimesSync(stale,new Date(0),new Date(0));
  fs.renameSync(stale,f.hud);
  await rejected;
  assert.equal(fs.readFileSync(projected,"utf8").trim().split("\n").length,1);
  assert.equal(fs.existsSync(path.join(f.out,"opening.json")),false);
  assert.equal(f.local.closed,true);
});

test("monitor rejects a HUD change during arming even when file times tie",async t=>{
  coarseFileClock(t);
  const f=monitor(t);
  fs.writeFileSync(f.hud,"Old unparsed HUD");
  fs.utimesSync(f.hud,new Date(0),new Date(0));
  f.local.ready=()=>{
    fs.writeFileSync(f.hud,"New unparsed HUD");
    return true;
  };
  const rejected=assert.rejects(f.start(),/changed before arming/);
  await until(path.join(f.out,"ready.json"));
  put(path.join(f.out,"arm.json"),{side:"away",planHash:kit.planHash,unlisted:true,noGameMode:true,threeInnings:true,readyAtPlate:true});
  await rejected;
  assert.deepEqual(f.local.updates,[]);
  assert.equal(f.local.closed,true);
});

test("the HUD read is the one checked against arming",t=>{
  const f=dirs(t), stale=path.join(f.root,"stale.json");
  put(f.hud,{GameID:"fa123"});
  const since=fs.lstatSync(f.hud,{bigint:true}).mtimeNs;
  assert.equal(attach.newHud(f.hud,undefined,since).data.GameID,"fa123");
  assert.throws(()=>attach.newHud(f.hud,undefined,since+1n),/predates arming/);
  put(stale,{GameID:"bad13"});
  fs.utimesSync(stale,new Date(0),new Date(0));
  const read=fs.lstatSync;
  let swapped=false;
  t.mock.method(fs,"lstatSync",(...args)=>{
    const s=read(...args);
    if (!swapped) {
      swapped=true;
      fs.renameSync(stale,f.hud);
    }
    return s;
  });
  assert.throws(()=>attach.newHud(f.hud,undefined,since),/predates arming/);
});

function boardFixture(t,side,reversed=false) {
  const {root}=dirs(t);
  const report=fixture();
  Object.assign(report,{GameID:"aabb01",TagSetID:-1,"Game Hash":"a1","Code Hash":"b1",
    "Gecko Code Versions":null,"Away Score":1,"Away Player":"synthetic-name","Home Player":"synthetic-peer"});
  for (const event of report.Events) {
    event["Away Score"]=1;
    if (!event["Half Inning"]) {
      const next=(event["Batter Roster Loc"]+1)%9;
      event["Batter Roster Loc"]=next;
      event["Runner Batter"]["Runner Roster Loc"]=next;
    }
  }
  const hr=structuredClone(report.Events[0]);
  Object.assign(hr,{"Away Score":0,"Result of AB":"HR",RBI:1,"Batter Roster Loc":0});
  Object.assign(hr["Runner Batter"],{"Runner Roster Loc":0,"Runner Result Base":4});
  report.Events.unshift(hr);
  report.Events.forEach((event,i)=>Object.assign(event,{"Event Num":i,"Catcher Roster Loc":1}));
  const positions=["P","C","1B","2B","3B","SS","LF","CF","RF"];
  const stats=report["Character Game Stats"];
  for (const [i,key] of kit.slots.entries()) {
    const index=i%9, home=i>=9, position=positions[index];
    Object.assign(stats[key],{Team:String(Number(home)),Captain:Number(index===0),Superstar:0});
    Object.assign(stats[key]["Offensive Stats"],{Strikeouts:1,"Walks (4 Balls)":0});
    Object.assign(stats[key]["Defensive Stats"],{
      "Pitches Thrown":index===0?(home?28:27):0,Strikeouts:index===0?9:0,"Batters Walked":0,
      "Batter Outs Per Position":[{[position]:9}],"Batters Per Position":[{[position]:home?10:8}]
    });
  }
  Object.assign(stats["Away Roster 0"]["Offensive Stats"],{Hits:1,Homeruns:1,RBI:1});
  const gameIDHash=createHash("sha256").update(report.GameID).digest("hex");
  const planIds=watcher.plans(plan);
  const script=planIds.map(id=>id ? id.split(".") : []);
  const session=watcher.session(planIds), hud=[];
  const boards=feed(report,planIds).map(({key,board})=>{
    const event=report.Events[parseInt(key,10)];
    const row={...report,...event,"Event Num":key,"Previous Event":event};
    for (const [i,slot] of kit.slots.entries()) row[slot]={...stats[slot],"Fielding Position":positions[i%9]};
    session.observe(row);
    const character=positions.map(position=>({name:"filtered upstream",position}));
    const player={1:{character},2:{character}};
    session.sample({...board,
      score_left:reversed?board.score_right:board.score_left,score_right:reversed?board.score_left:board.score_right,
      game_id:BigInt("0x"+report.GameID).toString(),game_over:false,home_team:reversed?1:2,player});
    hud.push(kit.project({...row,GameID:gameIDHash}));
    return session.current;
  });
  const out=path.join(root,"board.projected.jsonl"), board=path.join(root,"local-board.jsonl");
  const admission={side,gameIDHash,planHash:kit.planHash};
  put(path.join(root,"opening.json"),admission);
  put(path.join(root,"peer.json"),{...admission,side:side==="away"?"home":"away"});
  put(path.join(root,"review.json"),{...admission,format:"mssb-controller-run-v1",status:"VERIFIED",script,rows:18,
    events:report.Events.length,phases:hud.length,away:1,home:0});
  const final=path.join(root,"final.projected.json"), hudFile=path.join(root,"hud.projected.jsonl");
  put(final,attach.gameData(Buffer.from(JSON.stringify({...report,GameID:gameIDHash}))));
  lines(hudFile,hud);
  lines(board,boards);
  return {opts:{run:root,plan,board,out},boards,hud,final,hudFile,gameIDHash};
}

function lines(file,rows) {
  fs.writeFileSync(file,rows.map(row=>JSON.stringify(row)+"\n").join(""));
}

function peers(a,b) {
  const cli=spawnSync(process.execPath,[require.resolve("../suite/runner/peers.cjs"),plan,
    a.final,a.opts.out,b.final,b.opts.out,a.hudFile,b.hudFile],{encoding:"utf8"});
  return {status:cli.status,result:JSON.parse(cli.stdout)};
}

test("frozen peer CLI verifies two projected boards and stops on a changed board value",t=>{
  const a=boardFixture(t,"away"), b=boardFixture(t,"home",true);
  const cli=spawnSync(process.execPath,[require.resolve("../tools/attach_pad.cjs"),"project-board","--run",a.opts.run,
    "--plan",plan,"--board",a.opts.board,"--out",a.opts.out],{cwd:path.dirname(path.dirname(plan)),encoding:"utf8"});
  assert.equal(cli.status,0,cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout),{scope:"Projected local board samples only",phases:110,missingSamples:0});
  assert.equal(attach.projectBoard(b.opts,kit).missingSamples,0);
  const checked=peers(a,b);
  assert.equal(checked.status,0,JSON.stringify(checked.result.issues));
  assert.equal(checked.result.status,"VERIFIED");
  assert.equal(checked.result.machines[1].prsh.matchedMaps,110);
  const output=fs.readFileSync(a.opts.out,"utf8");
  assert.match(output,new RegExp(a.gameIDHash));
  assert.doesNotMatch(output,/aabb01|synthetic|filtered/);
  assert.throws(()=>attach.projectBoard(a.opts,kit),{code:"EEXIST"});

  const changed=output.trimEnd().split("\n").map(line=>JSON.parse(line));
  changed[0].board.score_left=8;
  lines(a.opts.out,changed);
  assert.equal(peers(a,b).result.status,"STOP");
});

test("projected samples keep missing starts, end slots or maps missing",t=>{
  const a=boardFixture(t,"away"), b=boardFixture(t,"home");
  a.boards.at(-1).board=null;
  a.boards.at(-1).resultsScreenSeen=true;
  delete a.boards[2].board.positions;
  delete a.boards[3].board.pitcher_roster_index;
  lines(a.opts.board,a.boards);
  assert.equal(attach.projectBoard(a.opts,kit).missingSamples,1);
  assert.equal(JSON.parse(fs.readFileSync(a.opts.out,"utf8").trimEnd().split("\n").at(-1)).board,null);
  attach.projectBoard(b.opts,kit);
  const checked=peers(a,b);
  assert.equal(checked.status,2);
  assert.equal(checked.result.status,"INCOMPLETE");
  assert.equal(checked.result.machines[0].prsh.matchedStarts,55);
  assert.equal(checked.result.machines[0].prsh.matchedEndSlots,53);
  assert.equal(checked.result.machines[0].prsh.matchedMaps,108);
  const other=path.join(a.opts.run,"missing-start.jsonl");
  a.boards[0].board=null;
  lines(a.opts.board,a.boards);
  assert.equal(attach.projectBoard({...a.opts,out:other},kit).missingSamples,2);
  assert.equal(peers({...a,opts:{...a.opts,out:other}},b).result.status,"INCOMPLETE");
});

test("board projection rejects end-state conflicts without writing a partial result",t=>{
  const f=boardFixture(t,"away");
  for (const [field,value] of Object.entries({score_left:99,score_right:98,inning:1,half_inning:"Top",
    outs:0,balls:1,strikes:0,cbRioRunnerOn1:true,cbRioRunnerOn2:true,cbRioRunnerOn3:true})) {
    const rows=structuredClone(f.boards);
    rows.at(-1).board[field]=value;
    if (field==="score_left") rows.at(-1).board.score_right=98;
    lines(f.opts.board,rows);
    assert.throws(()=>attach.projectBoard(f.opts,kit),
      {message:"Board disagrees with the admitted game at 54b ("+field+")."});
    assert.equal(fs.existsSync(f.opts.out),false);
  }
});

test("projection preserves a valid scoring update and never fills absent end fields",t=>{
  const a=boardFixture(t,"away"), b=boardFixture(t,"home",true);
  b.boards[1].board.score_right=1;
  delete b.boards.at(-1).board.balls;
  lines(b.opts.board,b.boards);
  for (const f of [a,b]) attach.projectBoard(f.opts,kit);
  const rows=fs.readFileSync(b.opts.out,"utf8").trimEnd().split("\n").map(line=>JSON.parse(line));
  assert.equal(rows[1].board.score_right,1);
  assert.equal(Object.hasOwn(rows.at(-1).board,"balls"),false);
  const result=peers(a,b).result;
  assert.equal(result.status,"INCOMPLETE");
  assert.match(result.issues[0],/balls at 54b/);
});

test("projection rejects foreign, out-of-order, malformed or private board evidence before writing",t=>{
  const f=boardFixture(t,"away");
  for (const [edit,why] of [
    [rows=>{rows[7].game="aa123";},/game, phase/],
    [rows=>{rows[7].key=rows[6].key;},/game, phase/],
    [rows=>{rows[7].id="ball";},/game, phase/],
    [rows=>{rows.pop();},/every admitted HUD phase/],
    [rows=>{rows[7].board.player={name:"synthetic account name"};},/private board field/],
    [rows=>{rows[7].unexpected="private";},/private watch log field/],
    [rows=>{rows[7].board.position=["P"];},/private board field/],
    [rows=>{rows[7].board.positions[2]="P";},/positions disagree/],
    [rows=>{rows[0].board.score_left=9;},/disagrees with the admitted game/],
    [rows=>{rows[1].board.batter_roster_index=8;},/disagrees with the admitted game/],
    [rows=>{rows[7].resultsScreenSeen=true;},/results-screen marker/]
  ]) {
    const rows=structuredClone(f.boards);
    edit(rows);
    lines(f.opts.board,rows);
    assert.throws(()=>attach.projectBoard(f.opts,kit),why);
    assert.equal(fs.existsSync(f.opts.out),false);
  }
  lines(f.opts.board,f.boards);
  f.hud[1]["Previous Event"].RBI=99;
  lines(f.hudFile,f.hud);
  assert.throws(()=>attach.projectBoard(f.opts,kit),/HUD outcome disagrees/);
  assert.equal(fs.existsSync(f.opts.out),false);
});

const online=path.join(__dirname,"..");
const pinFile=path.join("tools","attach_pad.sha256");
const pinned=fs.readFileSync(path.join(online,pinFile),"utf8").trimEnd().split(/\r?\n/).map(line=>path.join("suite",line.slice(66)));
const sourceFiles=[path.join("tools","attach_pad.cjs"),pinFile,...pinned];

// Holds only the companion, its manifest and the pinned files, so a missing dependency fails.
function checkout(t,edit=text=>text) {
  const f=dirs(t), base=path.join(f.root,"checkout");
  for (const file of sourceFiles) {
    fs.mkdirSync(path.dirname(path.join(base,file)),{recursive:true});
    fs.writeFileSync(path.join(base,file),edit(fs.readFileSync(path.join(online,file),"utf8")));
  }
  return {...f,base,run:(command,options={})=>spawnSync(process.execPath,[path.join(base,"tools","attach_pad.cjs"),command,"--source",
    ...Object.entries(options).flatMap(([key,value])=>value===true ? ["--"+key] : ["--"+key,value])],{cwd:f.root,encoding:"utf8"})};
}

const setupOptions=f=>{
  const {confirm,...options}=f.options;
  return options;
};
const crlf=text=>text.replaceAll("\r\n","\n").replaceAll("\n","\r\n");

function receiptFor(f,side) {
  const out=path.join(f.root,side+"-receipt.json");
  const made=f.run("receipt",{side,"rosters-dir":f.rosters,out});
  assert.equal(made.status,0,made.stderr);
  assert.deepEqual(JSON.parse(made.stdout),JSON.parse(fs.readFileSync(out,"utf8")));
  return out;
}

test("the reviewed source manifest and its digest match the checkout",t=>{
  const pins=checkout(t).run("pins");
  assert.equal(pins.status,0,pins.stderr);
  assert.equal(pins.stdout,fs.readFileSync(path.join(online,pinFile),"utf8").replaceAll("\r\n","\n"));
  const constant=fs.readFileSync(path.join(online,"tools","attach_pad.cjs"),"utf8").match(/sourceDigest="([0-9a-f]{64})"/)[1];
  assert.equal(pins.stderr.trim(),"sourceDigest "+constant);
});

test("a clean source checkout sets up, pairs and cleans up without a kit, with either line ending",t=>{
  const receipts=[text=>text.replaceAll("\r\n","\n"),crlf].map(edit=>{
    const f=checkout(t,edit);
    const roots=Object.fromEntries(Object.entries(f.options).filter(([key])=>key.endsWith("-dir")));
    assert.equal(f.run("preflight",roots).status,0);
    const setup=f.run("setup",setupOptions(f));
    assert.equal(setup.status,0,setup.stderr);
    const away=receiptFor(f,"away"), home=receiptFor(f,"home");
    for (const [side,peer] of [["away",home],["home",away]]) {
      const pair=f.run("pair",{side,"rosters-dir":f.rosters,peer});
      assert.equal(pair.status,0,pair.stderr);
      assert.equal(JSON.parse(pair.stdout).side,side);
    }
    const cleanup=f.run("cleanup",f.options);
    assert.equal(cleanup.status,0,cleanup.stderr);
    assert.equal(JSON.parse(cleanup.stdout).removed,6);
    const text=fs.readFileSync(away,"utf8");
    assert.equal(text.includes(f.root),false);
    return JSON.parse(text);
  });
  assert.deepEqual(receipts[0],receipts[1]);
  assert.deepEqual(Object.keys(receipts[0]),["format","side","planHash","rosters","runtime"]);
  assert.deepEqual(Object.keys(receipts[0].rosters),["Practice Away.json","Practice Home.json"]);
});

test("changed code, a changed manifest and a missing file stop before any source code runs",t=>{
  const marker=f=>path.join(f.root,"ran");
  const tamper=(f,file)=>fs.appendFileSync(path.join(f.base,file),
    "\nrequire(\"node:fs\").writeFileSync("+JSON.stringify(marker(f))+",\"\");\n");
  const cases=[
    ...pinned.filter(file=>!file.endsWith(".json")).map(file=>[f=>tamper(f,file),/pinned source file has changed/]),
    [f=>fs.appendFileSync(path.join(f.base,"suite/plans/nine-plays.json")," "),/pinned source file has changed/],
    [f=>fs.appendFileSync(path.join(f.base,"suite/cases.js"),"\r"),/unexpected bytes/],
    [f=>fs.appendFileSync(path.join(f.base,"suite/cases.js"),Buffer.from([0xff])),/unexpected bytes/],
    [f=>fs.rmSync(path.join(f.base,"suite/cases.js")),/missing or is a link/],
    [f=>{
      tamper(f,"suite/cases.js");
      fs.writeFileSync(path.join(f.base,pinFile),f.run("pins").stdout);
    },/manifest does not match/]
  ];
  for (const [edit,why] of cases) {
    const f=checkout(t);
    edit(f);
    const run=f.run("setup",setupOptions(f));
    assert.equal(run.status,2);
    assert.match(run.stderr,why);
    assert.equal(fs.existsSync(marker(f)),false);
    assert.equal(fs.existsSync(f.options.out),false);
    assert.equal(fs.existsSync(path.join(f.config,"Profiles")),false);
  }
});

test("source links stop even when their contents match",{skip:process.platform==="win32"},t=>{
  for (const name of ["suite","suite/runner","suite/runner/dsu.cjs",pinFile]) {
    const f=checkout(t), file=path.join(f.base,name), moved=path.join(f.root,"moved");
    assert.doesNotThrow(()=>attach.verifySource(f.base));
    fs.renameSync(file,moved);
    fs.symlinkSync(moved,file);
    const run=f.run("setup",setupOptions(f));
    assert.equal(run.status,2);
    assert.match(run.stderr,/missing or is a link/);
    assert.equal(fs.existsSync(f.options.out),false);
  }
});

test("verified source runs from memory and refuses unpinned files",t=>{
  const f=checkout(t), source=attach.sourceKit(f.base);
  assert.equal(Object.keys(require.cache).some(file=>file.startsWith(f.base)),false);
  for (const file of pinned) fs.rmSync(path.join(f.base,file));
  assert.equal(source.compile(JSON.parse(source.planBytes)).script.length,6);
  assert.throws(()=>source.finishTools(),/needs the tools folder/);
});

test("source mode is explicit and a failed kit check never falls back to it",t=>{
  const f=checkout(t);
  const run=spawnSync(process.execPath,[path.join(f.base,"tools","attach_pad.cjs"),"setup",
    ...Object.entries(setupOptions(f)).flatMap(([key,value])=>["--"+key,value])],{cwd:path.join(f.base,"suite"),encoding:"utf8"});
  assert.equal(run.status,2);
  assert.match(run.stderr,/neutral controller shutdown/);
  assert.equal(fs.existsSync(f.options.out),false);
});

test("pairing rejects the wrong side, edited receipts, other revisions and other rosters",t=>{
  const f=checkout(t), other=checkout(t);
  for (const each of [f,other]) assert.equal(each.run("setup",setupOptions(each)).status,0);
  const pair=peer=>f.run("pair",{side:"away","rosters-dir":f.rosters,peer});
  const good=receiptFor(f,"home"), receipt=JSON.parse(fs.readFileSync(good,"utf8"));
  assert.equal(pair(good).status,0);
  assert.match(pair(receiptFor(f,"away")).stderr,/opposite sides/);
  const edited=path.join(f.root,"edited.json");
  for (const [change,why] of [
    [{username:"synthetic"},/unedited pair receipt/],
    [{format:"other"},/unedited pair receipt/],
    [{planHash:"0".repeat(64)},/different planHash/],
    [{rosters:{...receipt.rosters,"Practice Home.json":"0".repeat(64)}},/different rosters/],
    [{rosters:{...receipt.rosters,extra:"synthetic"}},/different rosters/],
    [{runtime:undefined},/different runtime/]
  ]) {
    put(edited,{...receipt,...change});
    const run=pair(edited);
    assert.equal(run.status,2);
    assert.match(run.stderr,why);
  }
  fs.appendFileSync(path.join(other.base,"tools","attach_pad.cjs"),"// Another revision\n");
  assert.match(pair(receiptFor(other,"home")).stderr,/different runtime/);
  const out=path.join(f.root,"monitor");
  const run=f.run("monitor",{side:"away","rosters-dir":f.rosters,peer:edited,hud:f.hud,"stats-dir":f.statDir,out});
  assert.equal(run.status,2);
  assert.match(run.stderr,/different runtime/);
  assert.equal(fs.existsSync(out),false);
  fs.appendFileSync(path.join(f.rosters,"Practice Home.json")," ");
  assert.match(pair(good).stderr,/Expected the original Practice Home/);
});

test("a paired source monitor with Windows line endings arms neutral and admits the opening",async t=>{
  const f=monitor(t), source=attach.sourceKit(checkout(t,crlf).base), {hud}=openingFixture(t);
  attach.install(f.options,source);
  const peer=path.join(f.root,"home-receipt.json");
  put(peer,attach.pairReceipt({side:"home","rosters-dir":f.rosters},source));
  const options={side:"away","rosters-dir":f.rosters,peer,hud:f.hud,"stats-dir":f.statDir,out:f.out};
  let opened=0;
  const mocked={...source,open:async()=>{
    opened++;
    return f.local;
  }};
  await assert.rejects(attach.monitor({...options,side:"home"},mocked),/opposite sides/);
  assert.equal(opened,0);
  const rejected=assert.rejects(attach.monitor(options,mocked),/Check the peer, plan and game ID/);
  await until(path.join(f.out,"ready.json"));
  put(path.join(f.out,"arm.json"),{side:"away",planHash:source.planHash,unlisted:true,noGameMode:true,threeInnings:true,readyAtPlate:true});
  await waitFor(()=>f.local.updates.length,"Expected arming to publish neutral input.");
  put(f.hud,hud);
  await until(path.join(f.out,"hud.projected.jsonl"));
  put(f.hud,{...hud,"Event Num":"0b","Num Outs During Play":0,
    "Previous Event":{Pitch:{"In Strikezone":1,"Type of Swing":"None"},RBI:0,"Result of AB":"None"}});
  await until(path.join(f.out,"opening.json"));
  const opening=JSON.parse(fs.readFileSync(path.join(f.out,"opening.json"),"utf8"));
  put(path.join(f.out,"peer.json"),{...opening,side:"home",gameIDHash:"f".repeat(64)});
  await rejected;
  assert.ok(f.local.updates.every(value=>value[0][0]===""));
  assert.equal(f.local.closed,true);
});

test("source board projection uses the pinned plan",t=>{
  const board=boardFixture(t,"away"), {plan:_,...options}=board.opts;
  const run=checkout(t).run("project-board",options);
  assert.equal(run.status,0,run.stderr);
  assert.equal(JSON.parse(run.stdout).phases,110);
});

test("a previous or self-authored kit cannot attach a pad or create controller files",t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"rio-old-pad-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  assert.throws(()=>attach.verifyKit(dir),/neutral controller shutdown/);
  fs.writeFileSync(path.join(dir,"SHA256SUMS"),"0".repeat(64)+"  runner/dsu.cjs\n");
  assert.throws(()=>attach.verifyKit(dir),/neutral controller shutdown/);
  const run=spawnSync(process.execPath,[require.resolve("../tools/attach_pad.cjs"),"setup",
    "--config-dir",dir,"--game-settings-dir",dir,"--rosters-dir",dir,"--out",path.join(dir,"journal")],
    {cwd:dir,encoding:"utf8"});
  assert.equal(run.status,2);
  assert.match(run.stderr,/neutral controller shutdown/);
  assert.deepEqual(fs.readdirSync(dir),["SHA256SUMS"]);
});
