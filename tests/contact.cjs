"use strict";

const assert = require("node:assert/strict");
const {test} = require("node:test");
const {createHash} = require("node:crypto");
const {buildMovie,encode,supported} = require("../suite/runner/contact.cjs");
const {makePlan} = require("../suite/engine.js");
const {compile} = require("../suite/runner/plan.cjs");

const setup = "569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87";
const ids = ["slap","charge","forced-run","bunt","forced-run","take"];
const plan = compile(makePlan(ids,[],"single",""));
const pad = (file,poll,port) => [...file.subarray(256+16*poll+8*port,264+16*poll+8*port)];
const neutral = [0,64,0,0,128,128,128,128];

test("boot recording preserves the controller order and returns both sticks to neutral",()=>{
  const file=encode({polls:5,ports:[[[1,2,2,128]],[[0,1,0,255],[3,1,4,128]]]});
  assert.equal(file.subarray(0,10).toString("ascii"),"DTM\x1aGYQE01");
  assert.deepEqual([...file.subarray(10,13)],[0,3,0]);
  assert.equal(file[137],0);
  assert.equal(Number(file.readBigUInt64LE(21)),(file.length-256)/8);
  assert.equal(file.readBigUInt64LE(129),1735657200n);
  assert.equal(file.readBigUInt64LE(237),874800000000n);
  assert.deepEqual(pad(file,0,0),neutral);
  assert.deepEqual(pad(file,0,1),[0,64,0,0,255,128,128,128]);
  for(const i of [1,2]) assert.deepEqual(pad(file,i,0),[2,64,0,0,128,128,128,128]);
  assert.deepEqual(pad(file,3,0),neutral);
  assert.deepEqual(pad(file,3,1),[4,64,0,0,128,128,128,128]);
  for(const port of [0,1]) assert.deepEqual(pad(file,3604,port),neutral);
});

test("a changed plan or a separate procedure cannot silently replay the reference",()=>{
  assert.ok(supported(plan));
  assert.throws(()=>buildMovie(plan,"other"),/setup/);
  assert.equal(buildMovie({...plan,separate:["unverified"]},setup),null);
  const extra=structuredClone(plan);
  extra.script[0].push({id:"take"});
  assert.equal(buildMovie(extra,setup),null);
  for(const i of ids.keys()){
    const copy=structuredClone(plan);
    copy.script[i][0].id="ball";
    assert.equal(buildMovie(copy,setup),null);
  }
});

test("reject overlapping, truncated or non-controller data",()=>{
  for(const first of [[[0,10,2,128],[1,1,2,128]],[[9,2,0,255]],[[1,1,8,128]],[[0,1,0,256]],[[1,-1,2,128]]])
    assert.throws(()=>encode({polls:10,ports:[first,[]]}));
  assert.throws(()=>encode({polls:1e9,ports:[[],[]]}));
  assert.throws(()=>encode({polls:3,ports:[[]]}));
});

test("the two DK contact controls use neutral pitching sticks",()=>{
  const file=buildMovie(plan,setup);
  assert.equal(createHash("sha256").update(file).digest("hex"),"deb879c32b304438fffe4d9c9b530f4fa86f18e16053e428c6802d087f76e04d");
  for(const [port,start,width,button] of [[0,2306,10,2],[1,7528,142,2],[1,30224,384,4]]) {
    assert.equal(pad(file,start-1,port)[0],0);
    for(let i=0;i<width;i++) assert.equal(pad(file,start+i,port)[0],button);
    assert.equal(pad(file,start+width,port)[0],0);
  }
  for (const [port,from,to] of [[1,1900,2370],[0,7200,7800]])
    for(let poll=from;poll<to;poll++)
      assert.deepEqual(pad(file,poll,port).slice(4,6),[128,128]);
});
