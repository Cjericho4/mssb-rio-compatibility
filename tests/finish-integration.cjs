"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const http=require("node:http");
const os=require("node:os");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const {setImmediate:turn}=require("node:timers/promises");
const {finishTools,playToBoard,reportBoard}=require("../suite/runner/play.cjs");

const suite=path.join(__dirname,"../suite");
const tools=finishTools();
const result={status:"VERIFIED",away:3,home:1};
const final={GameID:"1A2B",Version:"2.3.2",Netplay:0,"Innings Selected":3,"Innings Played":3,
  "Loaded from HUD":0,"Quitter Team":"None","Away Score":3,"Home Score":1};

const cli=(root,...args)=>
  spawnSync(process.execPath,[path.join(root,"runner/play.cjs"),...args],{encoding:"utf8"});

function scratch(t) {
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"finish-test-")));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return root;
}

function fixture(t) {
  const root=scratch(t);
  const profile=path.join(root,"rio-plan-a");
  const out=path.join(root,"out");
  fs.mkdirSync(out);
  // --out may be relative. The real watcher accepts only an absolute path.
  const options={out:path.relative(process.cwd(),out),"profile-dir":profile,"prsh-port":"4321"};
  const game={runs:0,async play(o,plan,setup,owned) {
    game.runs++;
    assert.equal(owned.dir,profile);
    fs.writeFileSync(path.join(o.out,"decoded.private.json"),JSON.stringify(final));
    assert.equal(owned.cleanup,undefined);
    return {result,final};
  }};
  return {options,profile,game};
}

// A loopback stand-in for PRSH, showing this game with the given score.
async function fakePrsh(t,[left,right],onRead) {
  const state={
    "score.1":{game_id:"6699",game_over:true,half_inning:"Final",home_team:2,score_left:left,score_right:right},
    "postgame.1":{present:true,gameId:"6699",capturedBy:"auto",meta:{wasQuit:false,homeSide:2},
      player:{1:{score:left},2:{score:right}}}
  };
  const server=http.createServer((request,response)=>{
    onRead();
    response.end(JSON.stringify(state[new URL(request.url,"http://127.0.0.1").searchParams.get("key")]));
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>server.close());
  return String(server.address().port);
}

for (const [shown,expected] of [
  [[3,1],{status:"VERIFIED",score:[3,1],cancelled:false}],
  [[9,1],{status:"REJECTED",cancelled:false}]
]) test("the profile stays until the real watcher returns "+expected.status,async t=>{
  const {options,profile,game}=fixture(t);
  const present=[];
  options["prsh-port"]=await fakePrsh(t,shown,()=>present.push(fs.existsSync(profile)));
  const played=await playToBoard(options,null,null,tools,game.play);
  assert.deepEqual(played,{result,final,board:expected});
  assert.equal(game.runs,1);
  assert.ok(present.length && present.every(Boolean));
  assert.equal(fs.existsSync(profile),false);
});

for (const signal of ["SIGINT","SIGTERM"]) test(signal+" ends the wait, keeps the game result and removes the profile",async t=>{
  const {options,profile,game}=fixture(t);
  const before=process.listeners(signal);
  let waits=0;
  async function watch() {
    waits++;
    // Call only the run's own handler. The test runner may have one too.
    for (const listener of process.listeners(signal)) if (!before.includes(listener)) listener();
    await turn();
    return {status:"INCOMPLETE"};
  }
  const played=await playToBoard(options,null,null,{...tools,watch},game.play);
  assert.deepEqual(played,{result,final,board:{status:"INCOMPLETE",cancelled:true}});
  assert.equal(fs.existsSync(profile),false);
  assert.deepEqual(process.listeners(signal),before);
  await turn();
  await turn();
  assert.equal(waits,1);
});

test("a silent board gets ten seconds in total and reports no score",async t=>{
  const {options,profile,game}=fixture(t);
  let waited=0;
  async function watch(source,evaluate,{waitMs}) {
    waited+=waitMs;
    return {status:"INCOMPLETE",score:[3,1]};
  }
  const {board}=await playToBoard(options,null,null,{...tools,watch},game.play);
  assert.deepEqual(board,{status:"INCOMPLETE",cancelled:false});
  assert.equal(waited,10000);
  assert.equal(fs.existsSync(profile),false);
});

test("a stopped game skips the board and still removes the profile",async t=>{
  const {options,profile}=fixture(t);
  const stopped=Error("Cancelled");
  let watched=false;
  const watch=async ()=>{watched=true;};
  await assert.rejects(
    playToBoard(options,null,null,{...tools,watch},async ()=>{throw stopped;}),
    error=>error===stopped
  );
  assert.equal(watched,false);
  assert.equal(fs.existsSync(profile),false);
});

test("save separate board receipts and suppress scores for unverified boards",()=>{
  const before=process.exitCode;
  const saved=[];
  const save=(...entry)=>saved.push(entry);
  try {
    process.exitCode=0;
    reportBoard({status:"VERIFIED",score:[3,1],cancelled:false},save);
    assert.equal(process.exitCode,0);
    assert.deepEqual(saved.pop(),["board-review.json",
      {format:"mssb-board-review-v1",status:"VERIFIED",score:[3,1],cancelled:false}]);
    reportBoard({status:"REJECTED",score:[3,1],cancelled:false},save);
    assert.equal(process.exitCode,1);
    assert.deepEqual(saved,[["board-review.json",
      {format:"mssb-board-review-v1",status:"REJECTED",cancelled:false}]]);
  } finally {process.exitCode=before;}
});

test("the option needs --report, --profile-dir and --prsh-port, without --check",()=>{
  const flags=["--report","--profile-dir=/unused/rio-plan-a","--prsh-port=4321"];
  for (const args of [...flags.map(flag=>flags.filter(other=>other!==flag)),[...flags,"--check"]]) {
    const {status,stderr}=cli(suite,"--verify-prsh-finish",...args);
    assert.equal(status,2);
    assert.match(stderr,/STOP: Use --verify-prsh-finish with/);
  }
});

test("a bundle without the tools folder refuses the option and runs without it",t=>{
  const root=scratch(t);
  const bundle=path.join(root,"suite");
  const profile=path.join(root,"rio-plan-a");
  const args=["--report","--profile-dir="+profile,"--prsh-port=4321"];
  for (const file of ["runner/play.cjs","runner/plan.cjs","cases.js","engine.js"]) {
    fs.mkdirSync(path.dirname(path.join(bundle,file)),{recursive:true});
    fs.copyFileSync(path.join(suite,file),path.join(bundle,file));
  }
  const refused=cli(bundle,"--verify-prsh-finish",...args);
  assert.equal(refused.status,2);
  assert.match(refused.stderr,/needs the tools folder/);
  assert.equal(fs.existsSync(profile),false);
  // Without the option, the same command gets as far as asking for a plan.
  assert.match(cli(bundle,...args).stderr,/Use --plan/);
  fs.writeFileSync(path.join(bundle,"SHA256SUMS"),"");
  fs.mkdirSync(path.join(root,"tools"));
  const marker=path.join(root,"companion-loaded");
  fs.writeFileSync(path.join(root,"tools/finish_handoff.cjs"),
    'require("node:fs").writeFileSync('+JSON.stringify(marker)+',"loaded");');
  const sealed=cli(bundle,"--verify-prsh-finish",...args);
  assert.equal(sealed.status,2);
  assert.match(sealed.stderr,/requires a source checkout/);
  assert.equal(fs.existsSync(marker),false);
  assert.equal(fs.existsSync(profile),false);
});
