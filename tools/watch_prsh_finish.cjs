"use strict";

const fs=require("node:fs");
const http=require("node:http");
const path=require("node:path");
const {parseArgs}=require("node:util");
const {setTimeout:sleep}=require("node:timers/promises");

const finalLimit=16*1024*1024;
const boardLimit=256*1024;
const invalid=Symbol("invalid response");
const unreachable=Symbol("no usable response");
const scores=final=>[final["Away Score"],final["Home Score"]];
const record=value=>value!==null && typeof value==="object" && !Array.isArray(value);
const result=(status,reason,score)=>score===undefined?{status,reason}:{status,reason,score};
const rejected=reason=>result("REJECTED",reason);
const incomplete=reason=>result("INCOMPLETE",reason);

function readFinal(file) {
  if (typeof file!=="string" || !path.isAbsolute(file) || path.basename(file)!=="decoded.private.json") return;
  const before=fs.lstatSync(file,{bigint:true});
  if (!before.isFile() || before.size===0n || before.size>BigInt(finalLimit)) return;
  const fd=fs.openSync(file,fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const unchanged=()=>{
      const current=fs.fstatSync(fd,{bigint:true});
      return current.isFile() && ["dev","ino","size","mtimeNs","ctimeNs"].every(key=>current[key]===before[key]);
    };
    if (!unchanged()) return;
    const bytes=Buffer.alloc(Number(before.size));
    for (let offset=0;offset<bytes.length;) {
      const count=fs.readSync(fd,bytes,offset,bytes.length-offset,null);
      if (!count) return;
      offset+=count;
    }
    if (!unchanged()) return;
    const final=JSON.parse(bytes.toString("utf8"));
    if (record(final) && final.Version==="2.3.2" && final.Netplay===0 &&
        final["Innings Selected"]===3 && final["Innings Played"]===3 &&
        final["Loaded from HUD"]===0 && final["Quitter Team"]==="None" &&
        scores(final).every(value=>Number.isSafeInteger(value) && value>=0)) return final;
  } finally {fs.closeSync(fd);}
}

// Null means that the API answered without data. A refusal, timeout, broken body or server error is unreachable.
function readState(port,key,timeout,signal) {
  return new Promise(resolve=>{
    const deadline=AbortSignal.timeout(timeout);
    const request=http.get({
      hostname:"127.0.0.1",family:4,port,path:"/api/v1/state?key="+key,agent:false,
      signal:signal ? AbortSignal.any([deadline,signal]) : deadline,maxHeaderSize:8192,headers:{Accept:"application/json"}
    },response=>{
      response.on("error",()=>resolve(unreachable));
      response.on("aborted",()=>resolve(unreachable));
      const finish=value=>{resolve(value);response.destroy();};
      const code=response.statusCode;
      if (code===204 || code===404) return finish(null);
      if (code>=500) return finish(unreachable);
      if (code!==200 || Number(response.headers["content-length"])>boardLimit) return finish(invalid);
      const chunks=[];
      let length=0;
      response.on("data",chunk=>{
        length+=chunk.length;
        if (length>boardLimit) finish(invalid);
        else chunks.push(chunk);
      });
      response.on("end",()=>{
        try {
          const data=JSON.parse(Buffer.concat(chunks).toString("utf8"));
          resolve(data===null || record(data)?data:invalid);
        } catch {resolve(invalid);}
      });
    });
    request.on("error",error=>resolve(error.code==="HPE_HEADER_OVERFLOW"?invalid:unreachable));
  });
}

async function getState(...args) {
  const state=await readState(...args);
  return state===unreachable?null:state;
}

async function watch({final:file,port},evaluate,{waitMs=10000,pollMs=200,requestMs=900,signal}={}) {
  if (typeof port!=="string" || !/^\d{4,5}$/.test(port) || +port<1024 || +port>65535)
    return rejected("Use a numeric local PRSH port from 1024 to 65535.");
  let final;
  try {final=readFinal(file);} catch {}
  if (!final) return rejected("Use a readable decoded.private.json from a completed offline Rio 2.3.2 three-inning game.");

  const deadline=performance.now()+waitMs;
  let pending=incomplete("The local PRSH scoreboard is unavailable.");
  while (!signal?.aborted && performance.now()<deadline) {
    const timeout=Math.max(1,Math.min(requestMs,Math.ceil(deadline-performance.now())));
    const [board,postgame]=await Promise.all([
      getState(+port,"score.1",timeout,signal),getState(+port,"postgame.1",timeout,signal)
    ]);
    if (signal?.aborted) break;
    if (board===invalid || postgame===invalid) return rejected("Invalid response from local PRSH.");
    if (board!==null) {
      let verdict;
      try {verdict=evaluate(final,board,postgame);} catch {return rejected("Could not verify the PRSH finish evidence.");}
      if (verdict?.status==="VERIFIED") {
        const score=scores(final);
        if (Array.isArray(verdict.score) && verdict.score.length===2 &&
            score.every((value,i)=>value===verdict.score[i]))
          return result("VERIFIED","PRSH finish matches the offline final.",score);
        return rejected("PRSH finish score differs from the offline final.");
      }
      if (verdict?.status!=="INCOMPLETE") return rejected("PRSH finish does not match the offline final.");
      pending=incomplete("Local PRSH did not supply enough finish evidence.");
    }
    const delay=Math.min(pollMs,deadline-performance.now());
    if (delay>0) {
      try {await sleep(delay,undefined,{signal});}
      catch (error) {if (!signal?.aborted) throw error;}
    }
  }
  return signal?.aborted ? incomplete("Stopped checking the local PRSH finish.") : pending;
}

async function main(args) {
  let values;
  try {({values}=parseArgs({args,options:{final:{type:"string"},port:{type:"string"}}}));}
  catch {return rejected("Use --final ABSOLUTE_DECODED_PRIVATE_JSON --port PORT.");}
  const {evaluate}=require("./prsh_finish.cjs");
  return watch(values,evaluate);
}

if (require.main===module) main(process.argv.slice(2)).catch(()=>
  rejected("Could not check the local PRSH finish.")).then(summary=>{
  console.log(JSON.stringify(summary));
  process.exitCode=summary.status==="VERIFIED"?0:summary.status==="INCOMPLETE"?2:1;
});

module.exports={watch,readState,invalid,unreachable};
