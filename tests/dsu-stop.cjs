"use strict";

const assert=require("node:assert/strict");
const {createSocket}=require("node:dgram");
const {once}=require("node:events");
const {test}=require("node:test");
const {crc32}=require("node:zlib");
const {open}=require("../suite/runner/dsu.cjs");

const local="127.0.0.1";
const list=0x100001, pad=0x100002;

function query(type) {
  const data=Buffer.alloc(28);
  data.write("DSUC");
  data.writeUInt16LE(1001,4);
  data.writeUInt16LE(12,6);
  data.writeUInt32LE(43,12);
  data.writeUInt32LE(type,16);
  if (type===list) {
    data.writeUInt32LE(4,20);
    data.set([0,1,2,3],24);
  } else data[20]=1;
  data.writeUInt32LE(crc32(data),8);
  return data;
}

async function receive(socket,description,condition) {
  const signal=AbortSignal.timeout(2000);
  try {
    for (;;) {
      const [data]=await once(socket,"message",{signal});
      if (condition(data)) return data;
    }
  } catch (error) { throw Error("Did not receive " + description,{cause:error}); }
}

function send(socket,data,port) {
  return new Promise((resolve,reject)=>socket.send(data,port,local,error=>error ? reject(error) : resolve()));
}

test("closing a single DSU pad delivers neutral after a non-neutral packet",async t=>{
  const socket=createSocket("udp4");
  socket.bind(0,local);
  await once(socket,"listening");
  t.after(()=>new Promise(resolve=>socket.close(resolve)));
  const controller=await open(1);
  t.after(()=>controller.close());
  const port=Number(controller.config["DSUClient.ini"].match(/:(\d+);/)[1]);

  const detail=receive(socket,"the pad discovery response",data=>data.length===32 && data.readUInt32LE(16)===list);
  await send(socket,query(list),port);
  assert.equal((await detail)[20],0);

  const registered=receive(socket,"the registered pad state",data=>data.length===100 && data.readUInt32LE(16)===pad);
  await send(socket,query(pad),port);
  await registered;
  assert.equal(controller.ready(),true);

  const pressed=receive(socket,"the pressed button and deflected stick",data=>data.length===100 && data[37]===32 && data[40]===255);
  controller.update([["A",1]]);
  const counter=(await pressed).readUInt32LE(32);
  const released=receive(socket,"a newer neutral state after close",data=>data.length===100 && data.readUInt32LE(32)>counter &&
    data[36]===0 && data[37]===0 && data[40]===128);
  const closing=controller.close();
  assert.equal(controller.close(),closing);
  const [neutral]=await Promise.all([released,closing]);
  assert.deepEqual([...neutral.subarray(40,44)],[128,128,128,128]);
  assert.equal(neutral[49],0);
});
