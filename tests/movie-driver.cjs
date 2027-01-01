"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {createHash} = require("node:crypto");
const {makePlan} = require("../suite/engine.js");
const {Session,compile} = require("../suite/runner/plan.cjs");
const {prepare,rioArgs,retryReader,hudReader,movieMetadata,windowsRelease} = require("../suite/runner/play.cjs");

const plays=["slap","charge","forced-run","bunt","forced-run","take"];
const sha=data=>createHash("sha256").update(data).digest("hex");
function scratch(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"rio movie test "));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test("movie mode writes both pads and the exact movie in a fresh profile without pipes",t=>{
  const dir=scratch(t);
  const movie=Buffer.from("DTM\x1aGYQE01");
  const out=path.join(dir,"inputs.dtm");
  const ports=[];
  prepare(dir,"test fixture",ports,movie);
  assert.deepEqual(ports,[]);
  assert.equal(fs.existsSync(path.join(dir,"Pipes")),false);
  assert.equal(fs.existsSync(path.join(dir,"Config/GCPadNew.ini")),false);
  assert.deepEqual(fs.readFileSync(out),movie);
  const config=fs.readFileSync(path.join(dir,"Config/Dolphin.ini"));
  assert.match(config.toString(),/CPUThread = False/);
  assert.match(config.toString(),/\[Movie\]\nPauseMovie = True/);
  assert.match(config.toString(),/SIDevice0 = 6\nSIDevice1 = 6\nSIDevice2 = 0\nSIDevice3 = 0/);
  assert.equal(movieMetadata(movie,Buffer.alloc(0)).configHash,sha(config));
  const disc=path.join(dir,"Béisbol 2.iso");
  const args=rioArgs({movie,disc},dir);
  assert.deepEqual(args,["-b","-u",dir,"-v","Null","-m",out,"-e",disc]);
  assert.deepEqual(rioArgs({disc},dir),["-b","-u",dir,"-v","Null","-e",disc]);
  assert.throws(()=>prepare(dir,"test fixture",ports,movie),{code:"EEXIST"});
});

test("movie and raw plan fingerprints repeat but launch IDs never carry over",()=>{
  const bytes=Buffer.from('{"plan":1}\r\n');
  const movie=Buffer.from([1,2,3]);
  const a=movieMetadata(movie,bytes);
  const b=movieMetadata(movie,bytes);
  assert.equal(a.protocol,"rio-dtm-2p-v1");
  assert.notEqual(a.runId,b.runId);
  assert.deepEqual({...a,runId:b.runId},b);
  assert.equal(a.planHash,sha(bytes));
  assert.equal(a.inputHash,sha(movie));
  assert.notEqual(a.planHash,movieMetadata(movie,bytes.subarray(0,-2)).planHash);
  assert.notEqual(a.inputHash,movieMetadata(Buffer.alloc(3),bytes).inputHash);
});

test("Windows selects only the pinned Rio executable and rejects an existing instance",()=>{
  const hash="b2a5927950c714f61725ef5f31f78e2c68b776c93f18ccdd764fcc86f449b7b1";
  const exe="D:\\official build\\Project Rio.exe";
  windowsRelease(exe,hash,'"ProjectTool.exe","12"');
  assert.throws(()=>windowsRelease(exe,"0".repeat(64),""),/official/);
  assert.throws(()=>windowsRelease(exe+".cmd",hash,""),/official/);
  for (const file of ["Project Rio.exe","projectrio.EXE"])
    assert.throws(()=>windowsRelease(exe,hash,'"Program.exe","1"\r\n"'+file+'","42"'),/Close Rio/);
});

test("a brief file lock or rename recovers but repeated errors time out",()=>{
  for (const code of ["EBUSY","EPERM","EACCES","ENOENT"]) {
    let locked=true;
    const read=retryReader("HUD",()=>{
      if (locked) throw Object.assign(Error("busy"),{code});
      return 123;
    });
    assert.equal(read(0),null);
    assert.equal(read(900),null);
    locked=false;
    assert.equal(read(910),123);
    locked=true;
    assert.equal(read(990),null);
    assert.equal(read(1100),null);
    assert.throws(()=>read(1990),/HUD remained unreadable/);
  }
  const fatal=retryReader("Final",()=>{throw Object.assign(Error("storage error"),{code:"EIO"});});
  assert.throws(()=>fatal(0),/storage error/);
});

test("partial HUD JSON never advances the cursor and skipped input phases still stop",t=>{
  const file=path.join(scratch(t),"decoded.hud.json");
  const read=hudReader(file);
  assert.equal(read(0),null);
  fs.writeFileSync(file,'{"Event Num":');
  assert.equal(read(1),null);
  fs.appendFileSync(file,'"0b"}');
  const row=read(2);
  assert.deepEqual(row,{"Event Num":"0b"});
  assert.equal(read(3),null);
  const game=new Session(compile(makePlan(plays,[],"single","")));
  assert.throws(()=>game.observe(row),/Skipped or out-of-order/);
  fs.writeFileSync(file,"{");
  assert.equal(read(5),null);
  assert.throws(()=>read(1010),/partial JSON/);
});

test("offline preflight selects the exact contact plan automatically",t=>{
  const plan=path.join(scratch(t),"three innings.json");
  const cli=require.resolve("../suite/runner/play.cjs");
  function preflight(ids,fromBuilder=false) {
    const {halves,...rest}=makePlan(ids,[],fromBuilder?"broadcast":"single","");
    fs.writeFileSync(plan,fromBuilder
      ? JSON.stringify({...rest,feature:"",comparison:"baseline",procedures:[],halves},null,2)+"\n"
      : JSON.stringify({...rest,halves}));
    return execFileSync(process.execPath,[cli,"--check","--plan",plan],{encoding:"utf8"});
  }
  const result=preflight(plays);
  assert.match(result,/6 plays/);
  assert.match(result,/Deterministic controller movie · SHA-256 [0-9a-f]{64}/);
  assert.equal(preflight(plays),result);
  assert.match(result,/Practice only/);
  const exported=preflight(plays,true);
  assert.match(exported,/Plan matches the contact reference/);
  assert.ok(exported.includes(require("../suite/runner/repeat.cjs").planHash));
  assert.match(preflight([...plays.slice(0,-1),"ball"]),/Live controller timing/);
});
