"use strict";

const fs=require("node:fs");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {parseArgs}=require("node:util");
const {setTimeout:sleep}=require("node:timers/promises");

const check=(ok,message)=>{if(!ok) throw Error(message);};
const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false});
const fresh=(file,data)=>fs.writeFileSync(file,data,{flag:"wx",mode:0o600,flush:true});
const record=row=>Boolean(row) && typeof row==="object" && !Array.isArray(row);
const isHash=value=>typeof value==="string" && /^[a-f0-9]{64}$/.test(value);
const age=at=>Date.now()-at;

const roles=["away","home"];
const openingKeys=["side","gameIDHash","planHash"];
const messages={hello:["side","planHash"],opening:openingKeys,agree:[],paired:[]};
const stagedName="peer.staged.json";
const maximumFile=16384;
const maximumLine=1024;

// The monitor allows 900 seconds to arm, 45 for the pitch to start and 45 for it to finish.
// It then waits 180 seconds for peer.json. Agree and publish inside that window.
const defaults={hello:30000,firstPitch:1000000,agree:150000,publish:170000,acknowledge:10000,settle:250,partial:2000};

function readJson(file,partial) {
  const entry=stat(file);
  if (!entry) return;
  check(entry.isFile() && entry.size<=maximumFile,path.basename(file)+" is not a small regular file.");
  try { return {data:JSON.parse(fs.readFileSync(file,"utf8")),at:entry.mtimeMs}; }
  catch {
    // The monitor can still be writing a new file. Only an older one is invalid.
    check(age(entry.mtimeMs)<partial,path.basename(file)+" is not valid JSON.");
  }
}

function checkFolder(dir) {
  const first=path.join(dir,"pad-sync-"+randomUUID()+".tmp"), second=first+".link";
  try {
    fresh(first,"");
    fs.linkSync(first,second);
  } catch {
    throw Error("The monitor output folder must be writable and support hard links.");
  } finally {
    for (const file of [second,first]) fs.rmSync(file,{force:true});
  }
}

function loadRun(o,limits) {
  check(roles.includes(o.side),"Select away or home.");
  check(typeof o.run==="string" && path.isAbsolute(o.run) && stat(o.run)?.isDirectory(),
    "Supply the absolute output directory of the running monitor.");
  const file=name=>path.join(o.run,name);
  for (const name of ["peer.json",stagedName,"review.json"])
    check(!stat(file(name)),"This run already has "+name+". Use a new monitor run.");
  const ready=readJson(file("ready.json"),limits.partial);
  check(ready,"Start the monitor and wait for ready.json first.");
  check(ready.data?.side===o.side && isHash(ready.data.planHash),"The monitor in this folder has a different side or no plan hash.");
  const local={side:o.side,planHash:ready.data.planHash};
  if (o.receipt!==undefined) {
    check(path.isAbsolute(o.receipt),"Supply the absolute path of this computer's own receipt.");
    const receipt=readJson(o.receipt,0)?.data;
    check(receipt?.format==="rio-pad-pair-v1" && receipt.side===local.side && receipt.planHash===local.planHash &&
      isHash(receipt.runtime),"Use this computer's own receipt for the same side and plan.");
    local.runtime=receipt.runtime;
  }
  const opening=readJson(file("opening.json"),limits.partial);
  check(opening ? age(opening.at)<limits.agree : age(ready.at)<limits.firstPitch,
    "This monitor output folder is stale. Start a new monitor run.");
  checkFolder(o.run);
  return {file,local,readyAt:ready.at};
}

function connect(input,output,signal) {
  const queue=[];
  let text="", failure, closed=false;
  const fail=message=>{failure??=Error(message);};
  const receive=line=>{
    let row;
    try { row=JSON.parse(line); }
    catch { return fail("The channel carried text that is not a pad sync message."); }
    if (record(row) && row.type==="stop") return fail("The other computer stopped.");
    if (queue.length===Object.keys(messages).length) return fail("The other computer sent too many messages.");
    queue.push(row);
  };
  const close=()=>{closed=true;};
  const cancel=()=>fail("Cancelled.");
  input.setEncoding("utf8");
  input.on("data",chunk=>{
    if (failure) return;
    const lines=(text+chunk).split("\n");
    text=lines.pop();
    if ([text,...lines].some(line=>line.length>maximumLine)) return fail("The channel carried a line that is too long.");
    lines.forEach(receive);
  });
  for (const event of ["end","close","error"]) input.on(event,close);
  output.on("error",close);
  if (signal?.aborted) cancel();
  signal?.addEventListener("abort",cancel,{once:true});
  const alive=()=>{
    if (failure) throw failure;
    check(!closed,"The channel closed before both computers were paired.");
  };
  return {
    alive,
    take() {
      if (failure) throw failure;
      if (queue.length) return queue.shift();
      alive();
    },
    send(type,row) {
      if (output.writable) output.write(JSON.stringify({type,...row})+"\n");
    },
    release() {
      signal?.removeEventListener("abort",cancel);
      input.destroy();
    }
  };
}

function accept(row,type,local) {
  const required=messages[type], allowed=["type",...required,...(required.length ? ["runtime"] : [])];
  check(record(row) && row.type===type && required.every(key=>Object.hasOwn(row,key)) &&
    Object.keys(row).every(key=>allowed.includes(key)),"The other computer sent an unexpected message.");
  if (!required.length) return;
  check(row.side===roles[1-roles.indexOf(local.side)],"Both computers need opposite sides.");
  check(row.planHash===local.planHash,"The other computer has a different plan.");
  check(row.runtime===local.runtime,"The controller source differs, or only one computer used --receipt.");
  check(row.gameIDHash===local.gameIDHash,"The other computer has a different game.");
}

async function poll(get,expired,message) {
  for (;;) {
    const value=get();
    if (value!==undefined) return value;
    check(!expired(),message);
    await sleep(10);
  }
}

async function sync(o,{input,output,signal,log=()=>{},limits:changed}={}) {
  const limits={...defaults,...changed};
  const channel=connect(input,output,signal);
  let staged, agreed=false, published=false;
  const receive=async (type,local,expired)=>
    accept(await poll(channel.take,expired,"The other computer did not respond in time."),type,local);
  const within=milliseconds=>{
    const start=performance.now();
    return ()=>performance.now()-start>milliseconds;
  };
  try {
    const {file,local,readyAt}=loadRun(o,limits);
    channel.send("hello",local);
    await receive("hello",local,within(limits.hello));
    log("Connected. Waiting for the first pitch. Arm each pad separately.");

    const opening=await poll(()=>{
      channel.alive();
      check(!stat(file("peer.json")),"peer.json appeared before both computers agreed.");
      return readJson(file("opening.json"),limits.partial);
    },()=>age(readyAt)>limits.firstPitch,"The monitor did not finish the first pitch in time.");
    const {data}=opening;
    check(record(data) && Object.keys(data).length===openingKeys.length && data.side===local.side &&
      data.planHash===local.planHash && isHash(data.gameIDHash),"opening.json does not match this monitor.");
    local.gameIDHash=data.gameIDHash;
    channel.send("opening",local);
    log("First pitch complete. Comparing with the other computer.");
    await receive("opening",local,()=>age(opening.at)>limits.agree);

    const peer={side:roles[1-roles.indexOf(local.side)],gameIDHash:local.gameIDHash,planHash:local.planHash};
    fresh(file(stagedName),JSON.stringify(peer,null,2)+"\n");
    staged=file(stagedName);
    check(age(opening.at)<limits.agree,"Too little time is left to pair this run.");
    agreed=true;
    channel.send("agree");
    await receive("agree",local,()=>age(opening.at)>limits.agree);

    const publish=()=>{
      channel.alive();
      check(age(opening.at)<limits.publish,"Too little time is left to pair this run.");
      // A hard link appears complete and never replaces a file. Keep the staged name:
      // removing it changes the file's metadata, which can stop a monitor that is reading it.
      try { fs.linkSync(staged,file("peer.json")); }
      catch (error) {
        throw Error(error.code==="EEXIST" ? "This run already has peer.json." : "Could not place peer.json.");
      }
      published=true;
    };
    if (local.side==="away") {
      publish();
      await sleep(limits.settle);
      channel.send("paired");
      await receive("paired",local,within(limits.acknowledge));
    } else {
      await receive("paired",local,()=>age(opening.at)>limits.publish);
      publish();
      channel.send("paired");
    }
    log("PAIRED "+local.side+". Require CONFIRMED from both monitors.");
    return peer;
  } catch (error) {
    channel.send("stop");
    if (staged && !published) fs.rmSync(staged,{force:true});
    if (agreed) error.message+=" One monitor may already have continued. Stop both monitors with Ctrl+C.";
    throw error;
  } finally {
    channel.release();
  }
}

async function main(args) {
  const {values:o}=parseArgs({args,options:Object.fromEntries(["side","run","receipt"].map(key=>[key,{type:"string"}]))});
  const stop=new AbortController();
  const cancel=()=>stop.abort();
  process.once("SIGINT",cancel);
  process.once("SIGTERM",cancel);
  try {
    await sync(o,{input:process.stdin,output:process.stdout,signal:stop.signal,log:message=>console.error(message)});
  } finally {
    process.off("SIGINT",cancel);
    process.off("SIGTERM",cancel);
  }
}

if (require.main===module) main(process.argv.slice(2)).catch(error=>{
  console.error("STOP:",error.code ? "Check the arguments, folder and permissions." : error.message);
  process.exitCode=2;
});

module.exports={sync};
