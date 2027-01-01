"use strict";

const fs=require("node:fs");
const path=require("node:path");
const {createHash}=require("node:crypto");
const {isDeepStrictEqual:equal,parseArgs}=require("node:util");
const {setTimeout:sleep}=require("node:timers/promises");
const {load,saveFinish,projectedFiles}=require("./prsh_pair.cjs");
const {sourceKit,finalGame,gameData}=require("./attach_pad.cjs");
const {evaluate}=require("./prsh_finish.cjs");
const {readState,invalid,unreachable}=require("./watch_prsh_finish.cjs");

const sha=text=>createHash("sha256").update(text).digest("hex");
const check=(ok,message)=>{if(!ok) throw Error(message);};
const stat=file=>fs.lstatSync(file,{bigint:true,throwIfNoEntry:false});
const limits={gameMs:1800000,idleMs:65000,unreadableMs:2000,waitMs:120000,stableMs:2000,pollMs:200,requestMs:900};

function bounded(values) {
  check(Object.values(values).every(value=>Number.isSafeInteger(value) && value>0),"Use finite positive time limits.");
}

const player=field=>[1,2].map(team=>"player."+team+"."+field);
const contract={
  "score.1":{
    string:["game_id","half_inning",...player("character.0.name"),...player("character.0.position")],
    boolean:["game_over","cbRioRunnerOn1","cbRioRunnerOn2","cbRioRunnerOn3"],
    integer:["home_team","score_left","score_right","inning","outs","balls","strikes","batter_roster_index","pitcher_roster_index"]
  },
  "postgame.1":{
    string:["gameId","capturedBy"],
    boolean:["present","meta.wasQuit"],
    integer:["meta.homeSide",...player("score")]
  }
};

function existing(dir,message) {
  check(typeof dir==="string" && path.isAbsolute(dir) && fs.lstatSync(dir,{throwIfNoEntry:false})?.isDirectory(),message);
  return dir;
}

// Rio can create the results directory during the first game. The monitor needs only its parent at the start.
function statsPath(dir) {
  check(typeof dir==="string" && path.isAbsolute(dir) && path.basename(dir)==="MarioSuperstarBaseball" &&
    path.basename(path.dirname(dir))==="StatFiles","Select the exact MarioSuperstarBaseball results directory.");
  existing(path.dirname(dir),"The StatFiles directory does not exist.");
  return dir;
}

function localPort(port) {
  check(/^\d{4,5}$/.test(port ?? "") && +port>=1024 && +port<=65535,"Use a numeric local PRSH port from 1024 to 65535.");
  return +port;
}

const severity=["DIFFERENT","INVALID","UNREACHABLE","PENDING","MATCH"];
function overall(states) {
  check(states.length && states.every(state=>severity.includes(state)),"Unknown check result.");
  return severity.find(state=>states.includes(state));
}

async function preflight(o,{requestMs=2000}={}) {
  bounded({requestMs});
  const port=localPort(o.port), unset=[], different=[], api={};
  let seen=0;
  for (const [key,types] of Object.entries(contract)) {
    const state=await readState(port,key,requestMs);
    if (state===invalid || state===unreachable) {
      api[key]=state===invalid?"INVALID":"UNREACHABLE";
      continue;
    }
    const before=[unset.length,different.length];
    for (const [type,fields] of Object.entries(types)) for (const field of fields) {
      const value=field.split(".").reduce((row,part)=>row?.[part],state);
      // An idle board can leave a field empty. Only a value of another type shows a changed contract.
      if (value===undefined || value===null || value==="") unset.push(key+" "+field);
      else if (type==="integer"?Number.isSafeInteger(value):typeof value===type) seen++;
      else different.push(key+" "+field);
    }
    api[key]=different.length>before[1]?"DIFFERENT":unset.length>before[0]?"PENDING":"MATCH";
  }
  const prsh=overall(Object.values(api));
  return {scope:"Local PRSH field types only",status:prsh,api,
    matched:seen,unset,different};
}

const incomplete=issue=>({scope:"local finish receipt",status:"INCOMPLETE",issues:[issue]});
const stopped=issue=>({scope:"local finish receipt",status:"STOP",issues:[issue]});

function gameId(decimal,hash) {
  if (typeof decimal!=="string" || !/^[1-9]\d{0,15}$/.test(decimal)) return;
  const hex=BigInt(decimal).toString(16);
  return [hex,hex.toUpperCase()].find(id=>sha(id)===hash);
}

function local(file,lines=false) {
  check(stat(file)?.isFile(),"Expected a regular monitor file.");
  return load(file,undefined,lines).value;
}

function admission(at,kit) {
  const read=name=>local(at(name));
  const ready=read("ready.json"), opening=read("opening.json"), peer=read("peer.json");
  const armed=stat(at("armed"));
  check(armed?.isFile() && ["away","home"].includes(ready?.side) && ready.planHash===kit.planHash,
    "Start after both monitors confirm the first pitch.");
  const {side,planHash}=ready, gameIDHash=opening?.gameIDHash;
  check(typeof gameIDHash==="string" && /^[0-9a-f]{64}$/.test(gameIDHash) &&
    equal(opening,{side,planHash,gameIDHash}) &&
    equal(peer,{side:side==="away"?"home":"away",planHash,gameIDHash}),
    "Check both admissions, sides and plans.");
  return {since:armed.mtimeNs,opening,peer};
}

// Replay only the in-memory state machine. No DSU connection or controller input.
function replay(at,stats,kit,session,id) {
  const {since,opening,peer}=session;
  check(equal(admission(at,kit),session),"The monitor admission changed.");
  const original=finalGame(stats,id,since);
  const final=local(at(projectedFiles.final));
  const hud=local(at(projectedFiles.hud),true);
  const review=local(at("review.json"));
  check(original && equal(final,{...original,GameID:opening.gameIDHash}),"The final does not match this run.");
  check(review?.status==="VERIFIED" && hud?.length===2*original.Events.length,"Missing review or HUD phases.");
  const pad=new kit.LocalPad(opening.side,kit.planBytes);
  pad.arm(0);
  for (const [index,row] of hud.entries()) {
    check(row?.GameID===opening.gameIDHash && equal(row,gameData(Buffer.from(JSON.stringify(row)))) &&
      pad.observe({...row,GameID:id},index),"Invalid projected HUD phase.");
    if (index===1) pad.confirm(peer,index);
  }
  check(equal(review,JSON.parse(JSON.stringify(pad.verify(original)))),"The review does not match this game.");
  return {original,final};
}

async function observe(o,{signal,log=()=>{},now=()=>performance.now(),pause=sleep,read=readState,...times}={}) {
  const {gameMs,idleMs,unreadableMs,waitMs,stableMs,pollMs,requestMs}={...limits,...times};
  bounded({gameMs,idleMs,unreadableMs,waitMs,stableMs,pollMs,requestMs});
  const port=localPort(o.port), stats=statsPath(o["stats-dir"]), run=existing(o.run,"Supply the absolute monitor output directory.");
  const at=name=>path.join(run,name), kit=sourceKit(), session=admission(at,kit);
  const receipt=at(projectedFiles.finish), review=at("review.json"), hud=at(projectedFiles.hud);
  if (stat(receipt) || stat(review) || stat(at(projectedFiles.final)))
    return stopped("Use a live run before the final. Never reuse a receipt.");
  const start=now(), age=stamp=>Math.max(0,Date.now()-Number(stamp/1000000n));
  const gameEnd=start+gameMs-age(session.since);
  let lastSize=0n, idleEnd, unreadable, verifiedAt, id, evidence, finalBoard, capture, firstMatch, last;
  let pending="Waiting for the active scoreboard.";
  const note=message=>{
    if (message!==last) log(((now()-start)/1000).toFixed(1)+" s · "+(last=message));
  };
  note(pending);
  for (;;) {
    if (signal?.aborted) return incomplete("Stopped checking the local finish.");
    if (!evidence) {
      const logStat=stat(hud);
      if (!logStat?.isFile() || !logStat.size || logStat.size<lastSize) return stopped("Missing or truncated HUD log.");
      if (logStat.size>lastSize) {
        lastSize=logStat.size;
        idleEnd=now()+idleMs-age(logStat.mtimeNs);
      }
      if (now()>=Math.min(idleEnd,gameEnd)) return incomplete("No verified review before the HUD or game deadline.");
      if (stat(review)) {
        if (!local(review)) {
          unreadable??=now();
          if (now()-unreadable>=unreadableMs) return stopped("Unreadable monitor review.");
        } else {
          if (!id) return incomplete("No active scoreboard observed before the review.");
          evidence=replay(at,stats,kit,session,id);
          verifiedAt=now();
          note("Monitor replay verified. Watching both finish states for late changes.");
        }
      }
    }
    const sampleAt=now();
    const [score,postgame]=await Promise.all(["score.1","postgame.1"].map(key=>read(port,key,requestMs,signal)));
    if (signal?.aborted) return incomplete("Stopped checking the local finish.");
    if (score===invalid || postgame===invalid) return stopped("Invalid response from local PRSH.");
    if (score===unreachable || postgame===unreachable) {
      pending="Local PRSH did not answer.";
      if (finalBoard || evidence) return incomplete(pending);
    }
    const current=gameId(score?.game_id,session.opening.gameIDHash);
    if (!id && current && score.game_over===false && ["Top","Bottom"].includes(score.half_inning)) {
      if (postgame?.present===true && postgame.gameId===score.game_id)
        return stopped("The box score already existed when monitoring started.");
      id=current;
      note("Active scoreboard matches the admitted game.");
    }
    if (id && current!==id) return stopped("The active scoreboard disappeared or changed games.");
    if (id && score.restored===true) return stopped("Restored scoreboard.");
    if (id && postgame?.present===true && postgame.gameId===score.game_id) {
      const fields=[postgame.capturedBy,postgame.meta?.wasQuit,postgame.meta?.homeSide,
        postgame.player?.[1]?.score,postgame.player?.[2]?.score];
      if (capture && !equal(capture,fields)) return stopped("The captured box score changed.");
      capture=fields;
    } else if (capture) return stopped("The captured box score disappeared or changed games.");
    if (id && score.game_over===true && score.half_inning==="Final") {
      const values=[score.home_team,score.score_left,score.score_right];
      if (finalBoard && !equal(values,finalBoard)) return stopped("The Final scoreboard changed its side or scores.");
      if (!finalBoard) note("Observed Final.");
      finalBoard=values;
    } else if (finalBoard) {
      return stopped("The scoreboard left Final.");
    }
    if (evidence) {
      const result=evaluate(evidence.original,score,postgame);
      if (result.status==="REJECTED") return stopped("Finish · "+result.reason);
      if (result.status==="VERIFIED") {
        firstMatch??=now();
        note("Both finish states match. Keep PRSH open.");
      } else {
        pending="Finish · "+result.reason;
        if (firstMatch!==undefined) return stopped("A matching finish changed · "+result.reason);
        note(pending);
      }
      if (sampleAt-verifiedAt>=waitMs) {
        if (firstMatch===undefined) return incomplete(pending);
        if (verifiedAt+waitMs-firstMatch<stableMs) return incomplete("Not enough matching finish samples.");
        const checked=replay(at,stats,kit,session,id);
        if (!equal(evidence,checked)) return stopped("The admitted game changed during observation.");
        return saveFinish({...checked,score,postgame},run);
      }
    }
    await pause(pollMs,undefined,{signal});
  }
}

async function finish(options,controls) {
  try {return await observe(options,controls);}
  catch {
    return controls?.signal?.aborted ? incomplete("Stopped checking the local finish.") :
      stopped("Check the paths, source, admissions and full monitor replay.");
  }
}

const commands={check:["port"],finish:["run","stats-dir","port"]};
const exitCodes={VERIFIED:0,MATCH:0,INCOMPLETE:2,PENDING:2};
async function main([command,...args]) {
  check(Object.hasOwn(commands,command ?? ""),"Use check or finish.");
  const {values:o}=parseArgs({args,options:Object.fromEntries(commands[command].map(key=>[key,{type:"string"}]))});
  check(commands[command].every(key=>o[key]),"Missing arguments.");
  if (command==="check") return preflight(o);
  const stop=new AbortController(), cancel=()=>stop.abort(), signals=["SIGINT","SIGTERM","SIGHUP"];
  for (const name of signals) process.once(name,cancel);
  try {return await finish(o,{signal:stop.signal,log:message=>console.error(message)});}
  finally {for (const name of signals) process.off(name,cancel);}
}

if (require.main===module) main(process.argv.slice(2)).then(result=>{
  console.log(JSON.stringify(result,null,2));
  process.exitCode=exitCodes[result.status] ?? 1;
}).catch(()=>{
  console.error("STOP. Use check --port PORT or finish --port PORT --run RUN --stats-dir STATS.");
  process.exitCode=1;
});

module.exports={preflight,finish};
