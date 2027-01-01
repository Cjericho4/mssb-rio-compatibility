"use strict";

const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {test}=require("node:test");
const {spawn}=require("node:child_process");
const {once}=require("node:events");
const {PassThrough,Transform}=require("node:stream");
const {setTimeout:sleep}=require("node:timers/promises");
const {sync}=require("../tools/pad_sync.cjs");
const {LocalPad,planHash}=require("../suite/runner/netplay-pad.cjs");

const tool=require.resolve("../tools/pad_sync.cjs");
const game="a".repeat(64), other="b".repeat(64);
const put=(file,data)=>fs.writeFileSync(file,typeof data==="string" ? data : JSON.stringify(data));
const read=file=>JSON.parse(fs.readFileSync(file,"utf8"));
const posix={skip:process.platform==="win32" && "needs POSIX signals and named pipes"};
const quick={hello:300,agree:600,publish:800,acknowledge:300,settle:5};

function root(t) {
  const dir=fs.mkdtempSync(path.join(__dirname,"pad sync é "));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

function run(dir,side,name=side) {
  const out=path.join(dir,name), file=leaf=>path.join(out,leaf);
  fs.mkdirSync(out);
  put(file("ready.json"),{side,planHash,port:54321,rioArgs:["private-launch-argument"]});
  return {out,side,file,
    pitch:(changes={})=>put(file("opening.json"),{side,gameIDHash:game,planHash,...changes}),
    paired:()=>fs.existsSync(file("peer.json")),
    leftovers:()=>fs.readdirSync(out).filter(leaf=>/staged|tmp|link/.test(leaf))};
}

const age=(file,seconds)=>{
  const then=new Date(Date.now()-seconds*1000);
  fs.utimesSync(file,then,then);
};

async function until(ok) {
  const end=Date.now()+5000;
  while (!ok()) {
    assert.ok(Date.now()<end,"condition not reached");
    await sleep(5);
  }
}

function pair(away,home,options={}) {
  const wire=[], link=()=>new Transform({transform(data,_,done) {
    wire.push(String(data));
    done(null,data);
  }});
  const toHome=link(), toAway=link();
  const start=(f,input,output,extra)=>sync({side:f.side,run:f.out,...extra},{input,output,limits:{settle:5,...options.limits}});
  return {wire,done:Promise.allSettled([start(away,toAway,toHome,options.away),start(home,toHome,toAway,options.home)])};
}

function scripted(f,options={}) {
  const input=new PassThrough(), output=new PassThrough(), sent=[];
  output.setEncoding("utf8");
  output.on("data",data=>sent.push(...data.trim().split("\n").map(line=>JSON.parse(line))));
  const result=sync({side:f.side,run:f.out},{input,output,limits:quick,...options});
  result.catch(()=>{});
  const side=f.side==="away" ? "home" : "away";
  return {input,sent,result,
    say:(type,row={})=>input.write(JSON.stringify({type,...row})+"\n"),
    hello:{side,planHash},opening:{side,planHash,gameIDHash:game},
    saw:type=>until(()=>sent.some(row=>row.type===type))};
}

function launch(f) {
  const child=spawn(process.execPath,[tool,"--side",f.side,"--run",f.out]);
  child.log="";
  child.wire="";
  child.stderr.on("data",data=>{child.log+=data;});
  child.stdout.on("data",data=>{child.wire+=data;});
  child.stdin.on("error",()=>{});
  return child;
}

test("two processes wait for both pitches, then pair away first",async t=>{
  const dir=root(t), away=run(dir,"away"), home=run(dir,"home");
  const a=launch(away), h=launch(home), exits=Promise.all([once(a,"close"),once(h,"close")]);
  a.stdout.pipe(h.stdin);
  h.stdout.pipe(a.stdin);
  await until(()=>/Waiting for the first pitch/.test(a.log) && /Waiting for the first pitch/.test(h.log));
  away.pitch();
  await until(()=>/"opening"/.test(a.wire));
  await sleep(100);
  assert.equal(away.paired() || home.paired(),false);
  home.pitch();
  await until(()=>away.paired() || home.paired());
  assert.equal(away.paired(),true);
  const [[awayCode],[homeCode]]=await exits;
  assert.deepEqual([awayCode,homeCode],[0,0],a.log+h.log);
  assert.match(a.log,/PAIRED away/);
  assert.match(h.log,/PAIRED home/);
  assert.deepEqual(read(away.file("peer.json")),read(home.file("opening.json")));
  assert.deepEqual(read(home.file("peer.json")),read(away.file("opening.json")));
  assert.equal(fs.existsSync(away.file("arm.json")) || fs.existsSync(home.file("arm.json")),false);
  for (const wire of [a.wire,h.wire]) {
    const rows=wire.trim().split("\n").map(line=>JSON.parse(line));
    assert.deepEqual(rows.map(row=>row.type),["hello","opening","agree","paired"]);
    assert.deepEqual([...new Set(rows.flatMap(Object.keys))].sort(),["gameIDHash","planHash","side","type"]);
  }
  for (const f of [away,home]) {
    const pad=new LocalPad(f.side,fs.readFileSync(require.resolve("../suite/plans/nine-plays.json")));
    Object.assign(pad,{stage:"compare",gameIDHash:game});
    pad.confirm(read(f.file("peer.json")),0);
    assert.equal(pad.stage,"playing");
  }
});

test("the documented named pipe connects both processes",posix,async t=>{
  const dir=root(t), away=run(dir,"away"), home=run(dir,"home");
  away.pitch();
  home.pitch();
  const shell=spawn("sh",["-c",`mkfifo "$PIPE" && "$NODE" "$SYNC" --side away --run "$AWAY" < "$PIPE" |
    sh -c '"$NODE" "$SYNC" --side home --run "$HOME_RUN"' > "$PIPE"`],
  {env:{...process.env,PIPE:path.join(dir,"pipe"),NODE:process.execPath,SYNC:tool,AWAY:away.out,HOME_RUN:home.out}});
  let log="";
  shell.stderr.on("data",data=>{log+=data;});
  const [code]=await once(shell,"close");
  assert.equal(code,0,log);
  assert.match(log,/PAIRED away/);
  assert.match(log,/PAIRED home/);
  assert.equal(away.paired() && home.paired(),true);
});

test("Ctrl+C before agreement stops both processes without pairing",posix,async t=>{
  const dir=root(t), away=run(dir,"away"), home=run(dir,"home");
  const a=launch(away), h=launch(home), exits=Promise.all([once(a,"close"),once(h,"close")]);
  a.stdout.pipe(h.stdin);
  h.stdout.pipe(a.stdin);
  await until(()=>/Waiting/.test(a.log) && /Waiting/.test(h.log));
  a.kill("SIGINT");
  const [[awayCode],[homeCode]]=await exits;
  assert.deepEqual([awayCode,homeCode],[2,2]);
  assert.match(a.log,/STOP: Cancelled/);
  assert.match(h.log,/STOP: The other computer stopped/);
  assert.equal(away.paired() || home.paired(),false);
});

test("matching receipts add only the runtime to the exchange",async t=>{
  const dir=root(t), away=run(dir,"away"), home=run(dir,"home"), runtime="c".repeat(64);
  away.pitch();
  home.pitch();
  const receipt=side=>{
    const file=path.join(dir,side+"-receipt.json");
    put(file,{format:"rio-pad-pair-v1",side,planHash,rosters:"private-roster",runtime});
    return {receipt:file};
  };
  const {wire,done}=pair(away,home,{away:receipt("away"),home:receipt("home")});
  for (const result of await done) assert.equal(result.status,"fulfilled",result.reason?.message);
  const text=wire.join("");
  assert.match(text,new RegExp(runtime));
  assert.doesNotMatch(text,/private|54321/);
  assert.deepEqual(Object.keys(read(away.file("peer.json"))).sort(),["gameIDHash","planHash","side"]);
});

test("disagreements leave both runs unpaired",async t=>{
  const receiptFor=(dir,side,runtime)=>{
    const file=path.join(dir,side+"-receipt.json");
    put(file,{format:"rio-pad-pair-v1",side,planHash,runtime});
    return {receipt:file};
  };
  const cases={
    "same side":{homeSide:"away",message:/opposite sides/},
    "different game":{pitch:{gameIDHash:other},message:/different game/},
    "different plan":{plan:other,message:/different plan/},
    "different runtime":{runtimes:[game,other],message:/controller source differs/},
    "one receipt":{runtimes:[game],message:/only one computer used --receipt/}
  };
  for (const [name,c] of Object.entries(cases)) await t.test(name,async t=>{
    const dir=root(t), away=run(dir,"away"), home=run(dir,c.homeSide ?? "home","second");
    if (c.plan) put(home.file("ready.json"),{side:"home",planHash:c.plan});
    away.pitch();
    home.pitch({...c.pitch,...(c.plan && {planHash:c.plan})});
    const [a,h]=c.runtimes ?? [];
    const results=await pair(away,home,{away:a && receiptFor(dir,"away",a),home:h && receiptFor(dir,"home",h)}).done;
    assert.deepEqual(results.map(result=>result.status),["rejected","rejected"]);
    assert.ok(results.some(result=>c.message.test(result.reason.message)),results.map(result=>result.reason.message).join("\n"));
    assert.equal(away.paired() || home.paired(),false);
    assert.deepEqual([...away.leftovers(),...home.leftovers()],[]);
  });
});

test("unusable local folders stop before hello",async t=>{
  const cases={
    "no ready.json":[f=>fs.rmSync(f.file("ready.json")),/wait for ready\.json/],
    "wrong monitor side":[f=>put(f.file("ready.json"),{side:"home",planHash}),/different side/],
    "already paired":[f=>put(f.file("peer.json"),{}),/already has peer\.json/],
    "staged by another sync":[f=>put(f.file("peer.staged.json"),{}),/already has peer\.staged\.json/],
    "finished run":[f=>put(f.file("review.json"),{}),/already has review\.json/],
    "stale ready.json":[f=>age(f.file("ready.json"),1100),/stale/],
    "stale opening.json":[f=>{f.pitch();age(f.file("opening.json"),160);},/stale/],
    "invalid ready.json":[f=>{put(f.file("ready.json"),"{");age(f.file("ready.json"),10);},/ready\.json is not valid JSON/],
    "invalid opening.json":[f=>{put(f.file("opening.json"),"{");age(f.file("opening.json"),10);},/opening\.json is not valid JSON/]
  };
  for (const [name,[change,message]] of Object.entries(cases)) await t.test(name,async t=>{
    const f=run(root(t),"away");
    change(f);
    const before=fs.readdirSync(f.out), peer=scripted(f,{limits:{}});
    await assert.rejects(peer.result,message);
    assert.deepEqual(peer.sent.map(row=>row.type),["stop"]);
    assert.deepEqual(fs.readdirSync(f.out),before);
  });
  const f=run(root(t),"away");
  await assert.rejects(scripted({...f,out:path.relative(process.cwd(),f.out)}).result,/absolute/);
  await assert.rejects(scripted({...f,side:"both"}).result,/Select away or home/);
});

test("an opening with other fields or another side is never sent",async t=>{
  for (const change of [{account:"private"},{side:"home"},{gameIDHash:"native"},{planHash:other}]) {
    const f=run(root(t),"away"), peer=scripted(f);
    f.pitch(change);
    peer.say("hello",peer.hello);
    await assert.rejects(peer.result,/does not match this monitor/);
    assert.deepEqual(peer.sent.map(row=>row.type),["hello","stop"]);
  }
});

test("a partly written opening is read again",async t=>{
  const f=run(root(t),"away"), peer=scripted(f);
  put(f.file("opening.json"),"{\"side\":");
  peer.say("hello",peer.hello);
  await sleep(50);
  f.pitch();
  await peer.saw("opening");
  peer.input.end();
  await assert.rejects(peer.result,/channel closed/);
});

test("bad or missing peer messages stop without pairing",async t=>{
  const cases={
    "invalid JSON":[p=>p.input.write("Welcome\n"),/not a pad sync message/],
    "long line":[p=>p.input.write("x".repeat(2000)),/too long/],
    "flood":[p=>p.input.write("{}\n".repeat(10)),/too many messages/],
    "not an object":[p=>p.input.write("null\n"),/unexpected message/],
    "wrong order":[p=>p.say("paired"),/unexpected message/],
    "extra path":[p=>p.say("hello",{...p.hello,path:"../arm.json"}),/unexpected message/],
    "missing field":[p=>p.say("hello",{side:"home"}),/unexpected message/],
    "early stop":[p=>{p.say("hello",p.hello);p.say("stop");},/other computer stopped/],
    "closed channel":[p=>{p.say("hello",p.hello);p.input.end();},/channel closed/],
    "silent at hello":[()=>{},/did not respond/],
    "silent after hello":[p=>p.say("hello",p.hello),/did not respond/],
    "silent after opening":[p=>{p.say("hello",p.hello);p.say("opening",p.opening);},/did not respond/]
  };
  for (const [name,[act,message]] of Object.entries(cases)) await t.test(name,async t=>{
    const f=run(root(t),"away");
    f.pitch();
    const peer=scripted(f);
    act(peer);
    await assert.rejects(peer.result,message);
    assert.equal(peer.sent.at(-1).type,"stop");
    assert.equal(f.paired(),false);
    assert.deepEqual(f.leftovers(),[]);
  });
});

test("the monitor must finish the first pitch in time",async t=>{
  const f=run(root(t),"away"), peer=scripted(f,{limits:{...quick,firstPitch:200}});
  peer.say("hello",peer.hello);
  await assert.rejects(peer.result,/did not finish the first pitch/);
});

test("home waits for away's acknowledgment",async t=>{
  const f=run(root(t),"home"), peer=scripted(f,{limits:{...quick,agree:3000,publish:3000}});
  f.pitch();
  peer.say("hello",peer.hello);
  peer.say("opening",peer.opening);
  peer.say("agree");
  await peer.saw("agree");
  await sleep(100);
  assert.equal(f.paired(),false);
  peer.say("paired");
  await peer.result;
  assert.equal(f.paired(),true);
  assert.equal(peer.sent.at(-1).type,"paired");
});

test("away reports a possible partial pairing when home does not acknowledge",async t=>{
  const f=run(root(t),"away"), peer=scripted(f);
  f.pitch();
  peer.say("hello",peer.hello);
  peer.say("opening",peer.opening);
  peer.say("agree");
  await assert.rejects(peer.result,/did not respond in time\. One monitor may already have continued\. Stop both monitors/);
  assert.equal(f.paired(),true);
  assert.equal(peer.sent.at(-1).type,"stop");
});

test("an existing peer.json is never replaced",async t=>{
  const f=run(root(t),"home"), peer=scripted(f,{limits:{...quick,agree:3000,publish:3000}});
  f.pitch();
  peer.say("hello",peer.hello);
  peer.say("opening",peer.opening);
  peer.say("agree");
  await peer.saw("agree");
  put(f.file("peer.json"),"manual");
  peer.say("paired");
  await assert.rejects(peer.result,/already has peer\.json/);
  assert.equal(fs.readFileSync(f.file("peer.json"),"utf8"),"manual");
  assert.deepEqual(f.leftovers(),[]);
});
