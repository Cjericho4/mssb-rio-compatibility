"use strict";

const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {crc32}=require("node:zlib");
const {configHash,newProfile}=require("../suite/runner/play.cjs");
const {summary,compare}=require("../suite/runner/streak.cjs");
const {preflight}=require("../suite/runner/sequence.cjs");
const {configuration,request,packet}=require("../suite/runner/dsu.cjs");

function setup(...ids) {
  const script=[ids.map((id,i)=>({id,step:i+1})),[],[],[],[],[]];
  return {script};
}
test("block impossible in-half sequences before boot and preserve compatible continuations",()=>{
  for (const ids of [["take","take"],["ball","walk"],["walk","bunt"],["forced-run","walk"],
    ["foul","miss"],["looking","swing-k","looking","take"]]) assert.throws(()=>preflight(setup(...ids)),/Top 1 · step/);
  preflight(setup("take","looking","miss","swing-k","forced-run"));
  preflight(setup("walk","swing-k","ball","miss","swing-k"));
});

test("temporary profiles cannot reuse existing data or remove a replacement",t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"profile guard "));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  assert.throws(()=>newProfile("rio-plan-old"));
  assert.throws(()=>newProfile(root));
  const target=path.join(root,"rio-plan-new");
  const first=newProfile(target);
  assert.throws(()=>newProfile(target),{code:"EEXIST"});
  first.cleanup();
  const second=newProfile(target);
  fs.renameSync(target,target+"-original");
  fs.mkdirSync(target);
  assert.throws(()=>second.cleanup(),/changed/);
  assert.ok(fs.existsSync(target));
});

function message(type,id=0) {
  const buf=Buffer.alloc(28);
  buf.write("DSUC");
  buf.writeUInt16LE(1001,4);buf.writeUInt16LE(12,6);
  buf.writeUInt32LE(123,12);buf.writeUInt32LE(type,16);
  if (type===0x100001) buf.set([4,0,0,0,0,1,2,3],20);
  else buf.set([1,id],20);
  buf.writeUInt32LE(crc32(buf),8);
  return buf;
}

test("DSU accepts valid Rio discovery and per-pad requests, discards corrupt, truncated or unrelated data",()=>{
  const get=message(0x100001);
  assert.deepEqual(request(get),{uid:123,type:0x100001});
  assert.deepEqual(request(message(0x100002,1)),{uid:123,type:0x100002,id:1});
  get[8]^=1;
  for(const bad of [get,get.subarray(0,25),message(0x100002,2),message(0x100004)])
    assert.equal(request(bad),null);
});

test("each DSU pad has its own identity, analog states, packet counter and CRC",()=>{
  const cfg=configuration(12345);
  assert.match(cfg["DSUClient.ini"],/127\.0\.0\.1:12345/);
  [0,1].forEach(id=>{
    assert.ok(cfg["GCPadNew.ini"].includes("DSUClient/"+id+"/RioPractice"));
    const info=packet(43,id);
    assert.equal(info.length,32);
    const data=packet(43,id,12,[id?"B":"A",id?1:0.5]);
    assert.equal(data.length,100);
    assert.equal(data.readUInt32LE(16),0x100002);
    assert.deepEqual(data.subarray(20,31),info.subarray(20,31));
    assert.equal(data[20],id);
    assert.equal(data[32],12);
    assert.equal(data[40],id?255:128);
    assert.equal(data[49+id],255);
    assert.equal(data[50-id],0);
    const expected=data.readUInt32LE(8);
    data.writeUInt32LE(0,8);
    assert.equal(crc32(data),expected);
  });
});

const hash="b".repeat(64);
const plan={script:[["forced-run"],[],[],[],[],[]],planHash:hash};
function group(platform) {
  const id=randomUUID();
  const runs=Array.from({length:5},(_,i)=>({
    format:"mssb-controller-run-v1",status:"VERIFIED",version:"2.3.2",
    setupHash:"569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87",
    speed:3,innings:3,rows:18,events:70,phases:140,away:1,home:0,
    actions:[...Array(16).fill("ball"),...Array(54).fill("take")],script:plan.script,separateChecksNotRun:[],
    execution:{platform,runId:randomUUID(),planHash:hash,configHash,transport:platform==="win32"?"dsu-loopback":"pipes"},
    series:{id,attempt:i+1},observations:[{id:"forced-run",half:"Top 1",step:1,status:"VERIFIED",fromPitch:1,toPitch:16,batter:3,pitcher:0,
      swing:"None",result:"Walk (BB)",contact:false,outs:0,rbi:1,countBefore:[3,0],basesBefore:[2,1,0],scorer:0,basesAfter:[3,2,1]}],
    comparison:{format:"mssb-run-comparison-v1",score:[1,0],pitches:70,outcomes:hash,events:String(i).repeat(64),playerStats:hash}
  }));
  return {id,platform,format:"mssb-live-series-v1",runs,status:"VERIFIED",planHash:hash};
}
test("compare all 15 launches, disclose pitch differences and reject interrupted, duplicate or inconsistent evidence",()=>{
  const good=["win32","darwin","linux"].map(group);
  const result=compare(plan,good);
  assert.equal(result.strictEventMatch,false);
  assert.equal(result.launches,15);
  assert.equal(result.status,"VERIFIED");
  assert.match(result.scope,/Consistency of supplied receipts/);
  for (const mutate of [
    a=>a.pop(),a=>a[2].id=a[1].id,a=>a[2].runs.pop(),a=>a[0].runs.reverse(),a=>a[1].status="INCOMPLETE",
    a=>a[2].runs[1].execution.runId=a[1].runs[0].execution.runId,
    a=>a[1].runs[3].comparison.playerStats="c".repeat(64),
    a=>a[1].runs[0].observations[0].batter=1,
    a=>a[0].runs[0].observations[0].status="UNTESTED",
    a=>a[0].runs[1].execution.transport="pipes",
    a=>a[1].runs[1].execution.planHash="a".repeat(64),
    a=>a[1].runs[1].comparison.pitches=0,
    a=>a[1].runs[1].script[0]=["walk"],
    a=>a[0].runs[1].actions[7]="take"
  ]) {
    const bad=structuredClone(good);
    mutate(bad);
    assert.throws(()=>compare(plan,bad));
  }
  assert.throws(()=>summary(plan,{status:"STOPPED"}));
});

test("reject impossible game totals even when every supplied receipt agrees",()=>{
  for (const change of [
    r=>{r.home=1;r.comparison.score=[1,1];},
    r=>{r.away=99;r.comparison.score=[99,0];},
    r=>{r.events=1000;r.phases=2000;r.comparison.pitches=1000;r.actions=r.actions.concat(Array(930).fill("take"));}
  ]) {
    const receipts=["win32","darwin","linux"].map(group);
    receipts.forEach(g=>g.runs.forEach(change));
    assert.throws(()=>compare(plan,receipts),/Tied final|Final score|Wrong pitch total/);
  }
});

test("real loopback discovery associates each pad with its own socket and releases the port",async t=>{
  const dgram=require("node:dgram");
  const {once}=require("node:events");
  const {open}=require("../suite/runner/dsu.cjs");
  const s=await open().catch(e=>{
    if(e.code==="EPERM")return null;
    throw e;
  });
  if(!s) return t.skip("Loopback UDP is unavailable");
  t.after(()=>s.close());
  const port=Number(s.config["DSUClient.ini"].match(/:(\d+);/)[1]);
  const receive=async sock=>(await once(sock,"message",{signal:AbortSignal.timeout(2000)}))[0];
  const pads=[0,1].map(()=>{
    const socket=dgram.createSocket("udp4");
    t.after(()=>socket.close());
    socket.bind(0,"127.0.0.1");
    return socket;
  });
  await Promise.all(pads.map(p=>once(p,"listening")));
  const info=receive(pads[0]);
  pads[0].send(message(0x100001),port,"127.0.0.1");
  assert.equal((await info)[20],0);
  s.update([["START",0.5],["B",1]]);
  for(const [i,sock] of pads.entries()) {
    sock.send(message(0x100002,i),port,"127.0.0.1");
    let data=await receive(sock);
    while(data.length===32)data=await receive(sock);
    assert.equal(data[20],i);
    assert.equal(data[i?50:36],i?255:8);
    assert.equal(data[40],i?255:128);
  }
  await s.close();
  const next=dgram.createSocket("udp4");
  next.bind(port,"127.0.0.1");
  await once(next,"listening");
  next.close();
});

test("series refuses a missing app before starting a game and keeps one incomplete attempt", {timeout:10000},t=>{
  const {spawnSync}=require("node:child_process");
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"series failure "));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const out=path.join(root,"attempt");
  const args=[require.resolve("../suite/runner/streak.cjs"),"run","--plan",require.resolve("../suite/plans/nine-plays.json"),
    "--out",out,"--disc",path.join(root,"absent.iso"),"--rio",path.join(root,"absent")];
  const child=spawnSync(process.execPath,args,{encoding:"utf8",timeout:8000});
  assert.equal(child.status,1);
  assert.match(child.stdout,/Launch 1 of 5/);
  assert.doesNotMatch(child.stdout,/Launch 2 of 5/);
  const file=path.join(out,"series.json");
  const previous=fs.readFileSync(file,"utf8");
  assert.equal(JSON.parse(previous).status,"INCOMPLETE");
  assert.deepEqual(JSON.parse(previous).runs,[]);
  const again=spawnSync(process.execPath,args,{encoding:"utf8",timeout:8000});
  assert.equal(again.status,1);
  assert.equal(fs.readFileSync(file,"utf8"),previous);
});
