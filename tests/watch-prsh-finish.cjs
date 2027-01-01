"use strict";

const assert=require("node:assert/strict");
const fs=require("node:fs");
const http=require("node:http");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const {spawnSync}=require("node:child_process");
const {test}=require("node:test");
const {watch}=require("../tools/watch_prsh_finish.cjs");

const scorePath="/api/v1/state?key=score.1";
const postgamePath="/api/v1/state?key=postgame.1";
const timing={waitMs:500,requestMs:100,pollMs:5};
const verified={status:"VERIFIED",score:[1,0],reason:"private identity and path"};

function fixture(t,change={}) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"prsh-finish-test-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const final=path.join(dir,"decoded.private.json");
  const report={Version:"2.3.2",Netplay:0,"Innings Selected":3,"Innings Played":3,"Loaded from HUD":0,
    "Quitter Team":"None","Away Score":1,"Home Score":0,GameID:"private-game-id",...change};
  fs.writeFileSync(final,JSON.stringify(report));
  return {dir,final,report};
}

async function local(t,handle) {
  const server=http.createServer(handle);
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  return String(server.address().port);
}

function send(res,value) {
  res.setHeader("Content-Type","application/json");
  res.end(JSON.stringify(value));
}

test("only a regular decoded private offline final and numeric high port are admitted",async t=>{
  const {dir,final,report}=fixture(t);
  const never=()=>assert.fail("invalid input must not reach the evaluator");
  for(const port of ["0","1023","65536","http://localhost:8080",5260,"12ab"]) {
    const checked=await watch({port,final},never);
    assert.equal(checked.status,"REJECTED");
    assert.match(checked.reason,/local PRSH port/);
  }
  for(const incorrect of ["decoded.private.json",dir,path.join(dir,"other.json")]) {
    assert.equal((await watch({port:"5260",final:incorrect},never)).status,"REJECTED");
  }
  const symlink=path.join(dir,"link");
  fs.mkdirSync(symlink);
  fs.symlinkSync(final,path.join(symlink,"decoded.private.json"));
  assert.equal((await watch({port:"5260",final:path.join(symlink,"decoded.private.json")},never)).status,"REJECTED");
  for (const changes of [
    {Version:"wrong private version"},{Netplay:1},{"Innings Selected":9},{"Innings Played":2},
    {"Loaded from HUD":1},{"Quitter Team":"Away"},{"Away Score":-1}
  ]) {
    fs.writeFileSync(final,JSON.stringify({...report,...changes}));
    const checked=await watch({port:"5260",final},never);
    assert.equal(checked.status,"REJECTED");
    assert.doesNotMatch(JSON.stringify(checked),/wrong private version|decoded\.private\.json\/|private-game-id/);
  }
});

test("bad CLI flags print one sanitized JSON record and do not load the evaluator",()=>{
  const cli=spawnSync(process.execPath,[require.resolve("../tools/watch_prsh_finish.cjs"),"--private-flag=player-name"],
    {encoding:"utf8"});
  assert.equal(cli.status,1);
  assert.equal(cli.stderr,"");
  assert.equal(cli.stdout.trim().split("\n").length,1);
  assert.deepEqual(JSON.parse(cli.stdout),{status:"REJECTED",reason:"Use --final ABSOLUTE_DECODED_PRIVATE_JSON --port PORT."});
});

test("the loopback GET polls missing postgame and emits only the evaluated score",async t=>{
  const {final,report}=fixture(t);
  const seen=[];
  let postgameCalls=0;
  const port=await local(t,(req,res)=>{
    seen.push([req.method,req.url]);
    if (req.url===scorePath) return send(res,{board:1});
    if (req.url===postgamePath && ++postgameCalls===1) {res.statusCode=404;return res.end();}
    send(res,{postgame:1});
  });
  const checked=await watch({port,final},(actual,board,postgame)=>{
    assert.deepEqual(actual,report);
    assert.deepEqual(board,{board:1});
    if (postgame===null) return {status:"INCOMPLETE",reason:"private missing evidence"};
    assert.deepEqual(postgame,{postgame:1});
    return verified;
  },timing);
  assert.deepEqual(checked,{status:"VERIFIED",reason:"PRSH finish matches the offline final.",score:[1,0]});
  assert.equal(postgameCalls,2);
  assert.deepEqual(seen.map(JSON.stringify).sort(),
    [["GET",scorePath],["GET",postgamePath],["GET",scorePath],["GET",postgamePath]].map(JSON.stringify).sort());
});

test("an absent or silent scoreboard remains incomplete within a bounded wait",async t=>{
  const {final}=fixture(t);
  for (const silent of [false,true]) {
    let requests=0;
    const port=await local(t,(_req,res)=>{
      requests++;
      if (!silent) {res.statusCode=404; res.end();}
    });
    const start=performance.now();
    const checked=await watch({port,final},()=>assert.fail("missing board"),{waitMs:100,requestMs:25,pollMs:5});
    assert.deepEqual(checked,{status:"INCOMPLETE",reason:"The local PRSH scoreboard is unavailable."});
    assert.ok(performance.now()-start<1000);
    assert.ok(requests>=2);
  }
});

test("cancellation closes a silent loopback request without waiting for capture",async t=>{
  const {final}=fixture(t);
  const controller=new AbortController();
  const port=await local(t,()=>controller.abort());
  const start=performance.now();
  const checked=await watch({port,final},()=>assert.fail("cancelled"),{
    waitMs:8000,requestMs:5000,signal:controller.signal
  });
  assert.equal(controller.signal.aborted,true);
  assert.equal(checked.status,"INCOMPLETE");
  assert.equal(checked.score,undefined);
  assert.ok(performance.now()-start<2500);
});

test("the loopback client rejects redirects, malformed JSON and oversized bodies without following a redirect",async t=>{
  const {final}=fixture(t);
  for (const sendBad of [
    (res)=>{res.writeHead(302,{Location:"http://127.0.0.1:65534/never-follow"});res.end();},
    (res)=>res.end("{private-body"),
    (res)=>res.end(JSON.stringify(["not an object"])),
    (res)=>{res.write(" ".repeat(256*1024));res.end("{}");},
    (res)=>{res.writeHead(200,{"Content-Length":1_000_000});res.end();}
  ]) {
    const seen=[];
    const port=await local(t,(req,res)=>{
      seen.push(req.url);
      if (req.url===scorePath) return sendBad(res);
      send(res,{});
    });
    const checked=await watch({port,final},()=>assert.fail("invalid HTTP input"),timing);
    assert.deepEqual(checked,{status:"REJECTED",reason:"Invalid response from local PRSH."});
    assert.deepEqual(seen.sort(),[scorePath,postgamePath].sort());
  }
});

test("a rejected, throwing or wrong-score evaluator never leaks its input or reasons",async t=>{
  const {final}=fixture(t);
  const port=await local(t,(_req,res)=>send(res,{name:"private player"}));
  for (const evaluate of [
    ()=>({status:"REJECTED",reason:"player, private-game-id and local path",score:[1,0]}),
    ()=>{throw Error("private player");},
    ()=>({...verified,score:[0,1]}),
    ()=>({...verified,score:[1,0,0]})
  ]) {
    const checked=await watch({port,final},evaluate,timing);
    assert.equal(checked.status,"REJECTED");
    assert.equal(checked.score,undefined);
    assert.doesNotMatch(JSON.stringify(checked),/private|player|game-id|path/);
  }
});

test("the CLI verifies a captured final and refuses a stale left score without printing identifiers",async t=>{
  const {final}=fixture(t,{GameID:"ff"});
  const board={game_id:"255",home_team:2,half_inning:"Final",game_over:true,
    score_left:1,score_right:0,restored:false};
  const capture={present:true,gameId:"255",capturedBy:"auto",meta:{wasQuit:false,homeSide:2},
    player:{1:{score:1,rioName:"private"},2:{score:0}}};
  const port=await local(t,(req,res)=>send(res,req.url===scorePath?board:capture));
  const run=async()=>{
    const proc=require("node:child_process").spawn(process.execPath,[
      require.resolve("../tools/watch_prsh_finish.cjs"),"--final",final,"--port",port
    ],{stdio:["ignore","pipe","pipe"],timeout:3000});
    let output="",errors="";
    proc.stdout.on("data",data=>output+=data);
    proc.stderr.on("data",data=>errors+=data);
    const [code]=await once(proc,"close");
    assert.equal(errors,"");
    assert.doesNotMatch(output,/255|private|rioName|GameID/);
    return {code,...JSON.parse(output)};
  };
  const ok=await run();
  assert.equal(ok.code,0);
  assert.equal(ok.status,"VERIFIED");
  assert.deepEqual(ok.score,[1,0]);
  board.score_left=0;
  const bad=await run();
  assert.equal(bad.code,1);
  assert.equal(bad.status,"REJECTED");
  assert.ok(!Object.hasOwn(bad,"score"));
});
