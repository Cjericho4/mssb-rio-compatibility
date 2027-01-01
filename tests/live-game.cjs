"use strict";

const assert=require("node:assert/strict");
const fs=require("node:fs");
const http=require("node:http");
const {once}=require("node:events");
const os=require("node:os");
const path=require("node:path");
const {test}=require("node:test");
const {practice,frames}=require("./practice.cjs");
const {feed}=require("./suite.cjs");
const watcher=require("../suite/watch.cjs");
const {sourceKit,gameData,projectBoard}=require("../tools/attach_pad.cjs");
const {finish,preflight}=require("../tools/live_game.cjs");
const {run,projectedFiles}=require("../tools/prsh_pair.cjs");
const {invalid,unreachable}=require("../tools/watch_prsh_finish.cjs");
const kit=sourceKit();
const plan=require.resolve("../suite/plans/nine-plays.json");
const json=data=>JSON.stringify(data)+"\n";
const project=data=>gameData(Buffer.from(json(data)));

function nine() {
  const game=practice(), rows=game["Character Game Stats"], pitches=game.Events;
  Object.assign(game,{GameID:"AABB01",Netplay:1,"First Batting Team":0,"Away Score":1,
    "Game Hash":"abc","Code Hash":"def","Gecko Code Versions":null,"Away Player":"private name",Events:[]});
  for (const [i,slot] of kit.slots.entries()) {
    const row=rows[slot], pos=row["Fielding Position"];
    Object.assign(row["Offensive Stats"],{"At Bats":0,Strikeouts:0});
    Object.assign(row["Defensive Stats"],{"Batter Outs Per Position":[{[pos]:9}],"Batters Per Position":[{[pos]:i<9?8:14}]});
  }
  Object.assign(rows["Home Roster 0"]["Defensive Stats"],{"Batters Faced":14,"Batters Walked":5,"Pitches Thrown":47,"Runs Allowed":1});
  rows["Away Roster 0"]["Defensive Stats"]["Pitches Thrown"]=28;
  const batter=[0,0];
  for (let half=0;half<6;half++) {
    const team=half%2, side=team?"Home":"Away";
    const runner=(base,move,out=false)=>{
      const slot=base?bases[base-1]:batter[team];
      return {"Runner Roster Loc":slot,"Runner Char Id":rows[side+" Roster "+slot].CharID,
        "Runner Initial Base":base,"Runner Result Base":base+Number(move),"Out Type":out?"Strike-out":"None"};
    };
    const bases=[];
    const pitch=(number,balls,ball)=>{
      const e=structuredClone(pitches[half*9+number]), slot=batter[team], index=game.Events.length;
      const walk=ball && balls===3, out=e.Strikes===2, rbi=Number(walk && bases.length===3);
      Object.assign(e,{"Event Num":index,"Away Score":Number(index>=57),Balls:balls,"Batter Roster Loc":slot,
        "Runner Batter":runner(0,walk,out),RBI:rbi});
      for(let b=1;b<=bases.length;b++) e["Runner "+b+"B"]=runner(b,walk);
      if (ball) e.Pitch["In Strikezone"]=0;
      if ([3,5].includes(index)) e.Pitch["Type of Swing"]="Slap";
      const offense=rows[side+" Roster "+slot]["Offensive Stats"];
      if (walk) {
        e["Result of AB"]="Walk (BB)";
        ++offense["Walks (4 Balls)"];
        offense.RBI+=rbi;
        bases.unshift(slot); if (bases.length>3) bases.pop();
      }
      if (out) {++offense["At Bats"]; ++offense.Strikeouts;}
      if (walk || out) batter[team]=(slot+1)%9;
      game.Events.push(e);
    };
    for (let n=0;n<(half===2?4:half===4?16:0);n++) pitch(0,n%4,true);
    if (half===3) pitch(0,0,true);
    for (let n=0;n<9;n++) pitch(n,Number(half===3 && n<3),false);
  }
  return game;
}

function gameFixture(t,side="away") {
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"Live synthetic ")));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const at=name=>path.join(root,name), put=(name,data)=>fs.writeFileSync(at(name),json(data));
  const stats=at("StatFiles/MarioSuperstarBaseball");
  fs.mkdirSync(path.dirname(stats));
  const pad=new kit.LocalPad(side,kit.planBytes);
  const game=nine(), original=project(game), hud=frames(original).map(project);
  const peerSide=side==="away"?"home":"away";
  put("ready.json",{side,planHash:kit.planHash,port:49123});
  fs.writeFileSync(at("armed"),"");
  pad.arm(0);
  for(const [i,row] of hud.entries()) {
    assert.ok(pad.observe(row,i));
    if (i===1) {
      const opening=pad.opening(), peer={...opening,side:peerSide};
      put("opening.json",opening);
      put("peer.json",peer);
      pad.confirm(peer,i);
    }
    row.GameID=pad.gameIDHash;
  }
  const review=pad.verify(original);
  assert.equal(review.status,"VERIFIED",review.reason || JSON.stringify(review.observations.filter(o=>o.status!=="VERIFIED")));
  const final={...original,GameID:pad.gameIDHash};
  const record=()=>fs.writeFileSync(at(projectedFiles.hud),hud.map(json).join(""));
  fs.writeFileSync(at(projectedFiles.hud),hud.slice(0,2).map(json).join(""));
  const complete=()=>{
    fs.mkdirSync(stats);
    fs.writeFileSync(path.join(stats,"decoded.test_aabb01.json"),json(game));
    put(projectedFiles.final,final);
    record();
    put("review.json",review);
  };
  const board=at("private.jsonl"), out=at(projectedFiles.board);
  const positions=kit.slots.map(slot=>hud[0][slot]["Fielding Position"]);
  const boards=feed(game,watcher.plans(plan));
  for(const [n,row] of boards.entries()) {
    Object.assign(row.board,{positions,home_team:2});
    for(const b of [1,2,3]) row.board["cbRioRunnerOn"+b]=Boolean(hud[n]["Runner "+b+"B"]);
  }
  fs.writeFileSync(board,boards.map(json).join(""));
  const opts={run:root,"stats-dir":stats,port:"49124"};
  return {at,put,complete,opts,game,review,final,hud,boards,board,out};
}

const gameId=BigInt("0xAABB01").toString();
const score={game_id:gameId,game_over:true,half_inning:"Final",home_team:2,score_left:1,score_right:0};
const active={...score,half_inning:"Bottom",game_over:false};
const post={gameId,present:true,capturedBy:"auto",meta:{wasQuit:false,homeSide:2},player:{1:{score:1},2:{score:0}}};
const previous={...post,gameId:"123"};

function observe(f,{advance=(_,tick)=>{if(tick===1) f.complete();},sample=tick=>tick?[score,post]:[active,previous],...controls}={}) {
  let tick=0, elapsed=0;
  const logs=[];
  const result=finish(f.opts,{now:()=>elapsed,log:message=>logs.push(message),pollMs:1000,
    pause:ms=>{elapsed+=ms; advance(f,++tick);},
    read:(_,key)=>sample(tick)[key==="score.1"?0:1],...controls});
  return result.then(summary=>({summary,elapsed,logs}));
}

test("two complete live replays wait through the last sample and pass the unmodified paired checks",async t=>{
  const folders=[];
  for (const side of ["away","home"]) {
    const f=gameFixture(t,side);
    const {summary,elapsed,logs}=await observe(f);
    assert.equal(summary.status,"VERIFIED",JSON.stringify({summary,logs}));
    assert.equal(elapsed,121000);
    const receipt=fs.readFileSync(f.at(projectedFiles.finish),"utf8");
    assert.doesNotMatch(JSON.stringify({receipt,summary,logs}),/private name|AABB01|Live synthetic/);
    assert.equal(projectBoard({run:f.opts.run,board:f.board,out:f.out},kit).phases,150);
    folders.push(f.opts.run);
    assert.equal((await observe(f)).summary.status,"STOP");
    assert.equal(fs.readFileSync(f.at(projectedFiles.finish),"utf8"),receipt);
  }
  const pair=run(["--projected",plan,...folders]);
  assert.equal(pair.status,"VERIFIED",JSON.stringify(pair.issues));
});

async function rejects(t,opts,status="STOP",prepare=()=>{}) {
  const f=gameFixture(t);
  prepare(f);
  const {summary,elapsed}=await observe(f,opts);
  assert.equal(summary.status,status,JSON.stringify(summary));
  assert.equal(fs.existsSync(f.at(projectedFiles.finish)),false);
  return {summary,elapsed};
}

test("a single Final to Bottom sample before, during or at the end of the window stops capture",async t=>{
  for (const tick of [2,105,121]) {
    const result=await rejects(t,{
      advance:(f,n)=>{if(n===(tick===2?3:1)) f.complete();},
      sample:n=>[!n?active:n===tick?{...score,half_inning:"Bottom"}:score,n?post:previous]
    });
    assert.match(result.summary.issues[0],/left Final/);
    assert.equal(result.elapsed,tick*1000);
  }
});

test("late board, postgame and transport failures cannot leave a receipt",async t=>{
  for (const [board,box,status] of [
    [{...score,game_id:"123"},post], [{...score,restored:true},post], [{...score,score_left:0},post],
    [active,post], [score,{...post,capturedBy:"manual"}], [score,{...post,gameId:"123"}],
    [score,null], [score,invalid], [score,unreachable,"INCOMPLETE"], [unreachable,post,"INCOMPLETE"]
  ]) await rejects(t,{sample:n=>n===120?[board,box]:[n?score:active,n?post:previous]},status);
});

test("stale, truncated and inconsistent monitor evidence fails the full replay",async t=>{
  for (const change of [
    f=>f.review.gameIDHash="0".repeat(64), f=>f.review.phases--, f=>f.review.rows--, f=>f.review.away++,
    f=>f.review.side="home", f=>f.review.planHash="0".repeat(64), f=>f.review.script[0].pop(),
    f=>f.review.actions.pop(), f=>f.review.observations[1].batter++, f=>f.review.status="INCOMPLETE",
    f=>f.hud.pop(), f=>f.hud[80].GameID="0".repeat(64), f=>f.hud[101]["Event Num"]="0a",
    f=>f.hud[87]["Previous Event"].Pitch["In Strikezone"]=1, f=>f.hud[1].secret="private",
    f=>f.final.GameID="0".repeat(64), f=>f.game.GameID="AABB02", f=>f.game["Away Score"]=9,
    f=>f.put("peer.json",{side:"away"}), f=>f.put("ready.json",{side:"home",planHash:kit.planHash})
  ]) await rejects(t,{advance:(f,n)=>{if (n===1) {change(f); f.complete();}}});
  await rejects(t,{},"STOP",f=>f.complete());
  await rejects(t,{advance:(f,n)=>{
    if (n===1) f.complete();
    if (n===110) fs.truncateSync(f.at(projectedFiles.hud),10);
  }});
});

test("require an active game and a complete settled result from each endpoint",async t=>{
  for (const sample of [
    ()=>[score,post], n=>[active,n?post:previous], n=>[n?score:active,null],
    n=>[n?score:active,{...post,gameId:"1"}], n=>[n?score:active,n<120?null:post]
  ]) await rejects(t,{sample},"INCOMPLETE");
});

test("the watchdog does not wait on a reused port or accept a stalled monitor",async t=>{
  const missing=await rejects(t,{advance:()=>{},sample:()=>[active,null]},"INCOMPLETE");
  assert.equal(missing.elapsed,65000);
  const malformed=await rejects(t,{advance:(f,n)=>{if(n===1) fs.writeFileSync(f.at("review.json"),"{");}});
  assert.equal(malformed.elapsed,3000);
  const f=gameFixture(t);
  const retry=await observe(f,{advance:(game,n)=>{
    if(n===1) fs.writeFileSync(game.at("review.json"),"{");
    if(n===2) game.complete();
  }});
  assert.equal(retry.summary.status,"VERIFIED");
});

test("cancellation and a receipt created by another writer prevent a second capture",async t=>{
  const stop=new AbortController();
  await rejects(t,{signal:stop.signal,advance:(f,n)=>{
    if (n===1) f.complete();
    if (n===121) stop.abort();
  }},"INCOMPLETE");
  const f=gameFixture(t), receipt=f.at(projectedFiles.finish);
  const result=await observe(f,{advance:(game,n)=>{
    if (n===1) game.complete();
    if (n===120) fs.writeFileSync(receipt,"keep");
  }});
  assert.equal(result.summary.status,"STOP");
  assert.equal(fs.readFileSync(receipt,"utf8"),"keep");
});

test("a current box score at admission and a replaced capture before review cannot pass",async t=>{
  await rejects(t,{sample:n=>[n?score:active,post]});
  await rejects(t,{advance:(f,n)=>{if (n===4) f.complete();},
    sample:n=>[n?score:active,!n || n===2?previous:post]});
});

test("loopback API separates missing data, errors and malformed responses and admits a later capture",async t=>{
  const f=gameFixture(t), paths=[];
  let tick=0;
  const server=http.createServer((req,res)=>{
    paths.push([req.method,req.url]);
    if (req.url==="/api/v1/state?key=score.1") return res.end(json(tick<3?active:score));
    if (tick===0) {res.statusCode=404; return res.end();}
    if (tick===1) {res.statusCode=503; return res.end();}
    if (tick===2) return res.end("private malformed object");
    return res.end(json(post));
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  f.opts.port=String(server.address().port);
  for (const status of ["PENDING","UNREACHABLE","INVALID"]) {
    const result=await preflight(f.opts);
    assert.equal(result.api["postgame.1"],status);
    assert.doesNotMatch(JSON.stringify(result),/private malformed|AABB01|Live synthetic/);
    ++tick;
  }
  tick=0;
  const result=await finish(f.opts,{now:()=>tick*1000,pause:()=>{
    tick+=3;
    if (tick===3) f.complete();
  }});
  assert.equal(result.status,"VERIFIED",JSON.stringify(result));
  assert.equal(tick,123);
  assert.ok(paths.every(([method,url])=>method==="GET" &&
    ["/api/v1/state?key=score.1","/api/v1/state?key=postgame.1"].includes(url)));
});

test("old monitor timestamps cannot extend the 65-second and 30-minute deadlines",async t=>{
  for (const [file,elapsed] of [[projectedFiles.hud,66000],["armed",1801000]]) {
    const result=await rejects(t,{},"INCOMPLETE",f=>{
      const past=new Date(Date.now()-elapsed);
      fs.utimesSync(f.at(file),past,past);
    });
    assert.equal(result.elapsed,0);
  }
});

test("a local receipt cannot establish paired coverage for missing phases or fields",async t=>{
  const folders=[];
  for (const side of ["away","home"]) {
    const f=gameFixture(t,side);
    assert.equal((await observe(f)).summary.status,"VERIFIED");
    const opts={run:f.opts.run,board:f.board,out:f.out};
    if (side==="away") {
      fs.writeFileSync(f.board,f.boards.slice(0,-1).map(json).join(""));
      assert.throws(()=>projectBoard(opts,kit),/every admitted HUD phase/);
      assert.equal(fs.existsSync(f.out),false);
      f.boards[45].board=null;
      fs.writeFileSync(f.board,f.boards.map(json).join(""));
    }
    projectBoard(opts,kit);
    folders.push(f.opts.run);
  }
  assert.equal(run(["--projected",plan,...folders]).status,"INCOMPLETE");
});

test("the CLI has no secondary evidence exporter",t=>{
  const f=gameFixture(t);
  const out=f.at("export");
  const result=require("node:child_process").spawnSync(process.execPath,
    [require.resolve("../tools/live_game.cjs"),"export","--run",f.opts.run,"--out",out],{encoding:"utf8"});
  assert.equal(result.status,1);
  assert.doesNotMatch(result.stderr,/Live synthetic/);
  assert.equal(fs.existsSync(out),false);
});
