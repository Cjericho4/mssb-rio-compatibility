"use strict";

const assert=require("node:assert/strict");
const {spawnSync}=require("node:child_process");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {test}=require("node:test");

const script=require.resolve("../suite/runner/setup.cjs");
const {render}=require(script);

function copyRunner(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"Rio setup é "));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const copy=path.join(dir,"setup.cjs");
  fs.copyFileSync(script,copy);
  return {dir,copy,output:path.join(dir,"practice.txt")};
}

function synthetic(template) {
  const word=hex=>"0x"+hex;
  const pair=word("ab".repeat(4).toUpperCase())+", "+word("cd".repeat(4).toUpperCase());
  const rows=Array.from({length:11},(_,i)=>{
    const args=i===6 || i===8 ? pair+" | charID" : pair;
    return "codes.push_back(MakeLine("+args+"));";
  });
  const words=template.toString("hex").toUpperCase().match(/.{8}/g).map(word);
  return "BOOT_TO_MATCH_TEMPLATE[] = {"+words.join(", ")+"};\n"+rows.join("\n");
}

test("only the RIOB settings and player slots vary in a synthetic template",()=>{
  const template=Buffer.alloc(384,77);
  template.write("RIOB",32);
  const result=render(synthetic(template));
  assert.match(result,/^(?:[A-F0-9]{8} [A-F0-9]{8}\n)+$/);
  const bytes=Buffer.from(result.replace(/\s/g,""),"hex");
  const match=bytes.subarray(27*8);
  assert.deepEqual(match.subarray(0,36),template.subarray(0,36));
  assert.deepEqual(match.subarray(372),template.subarray(372));
  const data=match.subarray(32,372);
  assert.equal(data[85],3);
  assert.deepEqual(data.subarray(6,24),data.subarray(105,123));
  assert.deepEqual(data.subarray(123,141),data.subarray(206,224));
  const players=[2,2,2,32,48,24,25,23,3, 2,26,2,35,0,36,42,43,44];
  assert.deepEqual([...data.subarray(6,24)],players);
  for (const [i,id] of players.entries()) {
    const pos=(6+i+Number(i>=9))*8;
    assert.deepEqual([...bytes.subarray(pos,pos+8)],[171,171,171,id,205,205,205,i%9]);
  }
  template.write("RIOB",100);
  assert.throws(()=>render(synthetic(template)),/layout/);
});

test("offline setup rejects changed source bytes before parsing and preserves existing files",t=>{
  const {dir,copy,output}=copyRunner(t);
  const file=path.join(dir,"private source.cpp");
  fs.writeFileSync(file,Buffer.alloc(50401));
  function reject(args,message) {
    const result=spawnSync(process.execPath,[copy,...args],{encoding:"utf8",timeout:5000});
    assert.ifError(result.error);
    assert.equal(result.status,1);
    assert.match(result.stderr,message);
    assert.doesNotMatch(result.stderr,/private|\n\s+at /);
    assert.equal(result.stdout,"");
  }
  reject(["--source",file],/source checksum mismatch/);
  reject(["--source"],/Use node/);
  reject(["--url","other"],/Use node/);
  assert.equal(fs.existsSync(output),false);
  fs.writeFileSync(output,Buffer.alloc(9774,1));
  reject(["--source",file],/Existing runner\/practice.txt/);
  assert.deepEqual(fs.readFileSync(output),Buffer.alloc(9774,1));
});

test("online setup pins one URL, refuses redirects and bounds the streamed response",async t=>{
  const {copy,output}=copyRunner(t);
  const {setup}=require(copy);
  let response=new Response(null,{status:302});
  const request=t.mock.method(globalThis,"fetch",async ()=>response);
  await assert.rejects(setup([]),/Cannot download/);
  const [url,options]=request.mock.calls[0].arguments;
  assert.equal(url,"https://raw.githubusercontent.com/ProjectRio/client/"+
    "d9ef8a4808b529c9a022634f98b6d472c1b6e4d3/Source/Core/Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp");
  assert.equal(options.redirect,"error");
  assert.ok(options.signal instanceof AbortSignal);
  response=new Response(Buffer.alloc(50401));
  await assert.rejects(setup([]),/source checksum mismatch/);
  response=new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(Buffer.alloc(50400));
      controller.enqueue(Buffer.alloc(2));
      controller.close();
    }
  }));
  await assert.rejects(setup([]),/exceeds the expected size/);
  assert.equal(request.mock.callCount(),3);
  assert.equal(fs.existsSync(output),false);
});
