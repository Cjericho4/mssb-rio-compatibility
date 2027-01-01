"use strict";

const fs=require("node:fs");
const path=require("node:path");
const {createHash}=require("node:crypto");
const {isDeepStrictEqual:equal}=require("node:util");
const {run:checkPeers}=require("../suite/runner/peers.cjs");
const {slots}=require("../suite/runner/peer-hud.cjs");
const {evaluate}=require("./prsh_finish.cjs");
const {gameData}=require("./attach_pad.cjs");

const sizeLimit=16*1024*1024;
const files={final:"decoded.private.json",board:"board.jsonl",hud:"hud.private.jsonl",
  score:"score.json",postgame:"postgame.json"};
const projectedFiles={final:"final.projected.json",board:"board.projected.jsonl",hud:"hud.projected.jsonl",
  finish:"finish.projected.json"};
const receiptFormat="mssb-prsh-finish-v1";
const isHash=value=>typeof value==="string" && /^[a-f0-9]{64}$/.test(value);
const sha=text=>createHash("sha256").update(text).digest("hex");
const unsigned="Who wrote each finish receipt. Receipts are not signed, so a handmade receipt can pass.";
const notChecked=[
  "Runner identity on the live board. The PRSH log records occupied bases only.",
  "Character names and icons during live pitches. The PRSH log omits them.",
  "Swapped rows for identical characters when their positions also match.",
  "Rendered OBS scenes, icons and animations.",
  "Whether the two folders came from different computers."
];

function load(file,seen,lines) {
  let fd;
  try {
    fd=fs.openSync(file,"r");
    const s=fs.fstatSync(fd,{bigint:true});
    if (!s.isFile() || s.size===0n) return {status:"INCOMPLETE",issue:"Missing or empty file."};
    if (s.size>BigInt(sizeLimit)) return {status:"STOP",issue:"File is too large."};
    const key=s.dev+"/"+s.ino;
    if (seen?.has(key)) return {status:"STOP",issue:"Reused evidence file."};
    seen?.add(key);
    const text=fs.readFileSync(fd,"utf8").replace(/^\uFEFF/,"");
    return {value:lines?text.trim().split(/\r?\n/).map(line=>JSON.parse(line)):JSON.parse(text)};
  } catch (e) {
    return e?.code==="ENOENT"?{status:"INCOMPLETE",issue:"Missing or empty file."}:
      {status:"STOP",issue:"Unreadable or malformed file."};
  } finally {
    if (fd!==undefined) fs.closeSync(fd);
  }
}

function rosterNames(board) {
  const order=board.home_team===1?[2,1]:[1,2];
  const names=order.flatMap(team=>Array.from({length:9},(_,i)=>board.player?.[team]?.character?.[i]?.name));
  return names.every(name=>typeof name==="string" && name.trim())?names:null;
}

function duplicatesAgree(report,names) {
  const known=new Map();
  return slots.every((slot,i)=>{
    const id=report["Character Game Stats"]?.[slot]?.CharID;
    if (!known.has(id)) known.set(id,names[i]);
    return known.get(id)===names[i];
  });
}

function gameplayOnly(final) {
  try { return gameData(Buffer.from(JSON.stringify(final))); }
  catch { return null; }
}

function finishReceipt(final,boardHome,postgameHome,roster) {
  const away=final["Away Score"], home=final["Home Score"];
  const display=homeTeam=>({homeTeam,scores:homeTeam===1?[home,away]:[away,home]});
  return {format:receiptFormat,gameIDHash:final.GameID,finalHash:sha(JSON.stringify(final)),
    score:[away,home],board:display(boardHome),postgame:display(postgameHome),roster};
}

function checkReceipt(final,receipt) {
  const rejected=reason=>({status:"REJECTED",reason});
  if (!isHash(final?.GameID) || !equal(final,gameplayOnly(final))) return rejected("final-not-projected");
  if (receipt?.gameIDHash!==final.GameID) return rejected("receipt-game");
  const sides=[receipt.board?.homeTeam,receipt.postgame?.homeTeam], roster=receipt.roster;
  const validRoster=roster===null || (Array.isArray(roster) && roster.length===slots.length && roster.every(isHash));
  if (!sides.every(side=>side===1 || side===2) || !validRoster ||
    !equal(receipt,finishReceipt(final,...sides,roster))) return rejected("receipt-mismatch");
  return {status:"VERIFIED",reason:"match",score:receipt.score};
}

const finishResult={scope:"local finish receipt",status:"VERIFIED"};
const stop=(status,issue)=>({...finishResult,status,issues:[issue]});

// The original values stay in memory. Only the hashed receipt is written, and only if every check passes.
function saveFinish({original,score,postgame,final},folder) {
  const finish=evaluate(original,score,postgame);
  if (finish.status!=="VERIFIED")
    return stop(finish.status==="INCOMPLETE"?"INCOMPLETE":"STOP","Finish · "+finish.reason);
  const safe=gameplayOnly(original);
  if (!safe || !equal(final,{...safe,GameID:sha(original.GameID)}))
    return stop("STOP","The projected final does not match the original final.");
  const names=rosterNames(score);
  const roster=names && names.map(name=>sha(final.GameID+"\n"+name));
  const receipt=finishReceipt(final,score.home_team,postgame.meta.homeSide,roster);
  try {
    fs.writeFileSync(path.join(folder,projectedFiles.finish),JSON.stringify(receipt,null,2)+"\n",{flag:"wx",mode:0o600});
  } catch (e) {
    return stop("STOP",e?.code==="EEXIST"?"A finish receipt already exists.":"Could not write the finish receipt.");
  }
  return {...finishResult,score:finish.score,roster:roster?"RECORDED":"NOT_OBSERVED"};
}

function projectFinish(args) {
  if (args.length!==4 || args.some(arg=>!arg))
    return stop("INCOMPLETE","Supply the original final, score and postgame files, then the monitor folder.");
  const folder=args[3], seen=new Set(), values=[];
  for (const [label,file] of [["Original final",args[0]],["Score",args[1]],["Postgame",args[2]],
    ["Projected final",path.join(folder,projectedFiles.final)]]) {
    const state=load(file,seen);
    if (state.status) return stop(state.status,label+" · "+state.issue);
    values.push(state.value);
  }
  const [original,score,postgame,final]=values;
  return saveFinish({original,score,postgame,final},folder);
}

function run(input) {
  const projected=input[0]==="--projected", args=input.slice(Number(projected));
  const names=projected?projectedFiles:files;
  const result={scope:"paired PRSH live phases, field maps and final scores",status:"VERIFIED",
    machines:[],issues:[],notChecked:projected?[...notChecked,unsigned]:notChecked};
  function issue(label,status,message) {
    if (result.status!=="STOP") result.status=status;
    result.issues.push(label+" · "+message);
  }
  if (args.length!==3 || args.some(arg=>!arg)) {
    issue("Input","INCOMPLETE","Supply the plan, then one evidence folder for each computer.");
    return result;
  }
  const [plan,...folders]=args;
  const at=(folder,name)=>path.join(folder,names[name]);
  const live=checkPeers([plan,...folders.flatMap(f=>[at(f,"final"),at(f,"board")]),...folders.map(f=>at(f,"hud"))]);
  if (live.status!=="VERIFIED") {
    result.status=live.status;
    result.issues.push(...live.issues);
  }

  const seen=new Set(), rosters=[];
  for (const [i,folder] of folders.entries()) {
    const label="Machine "+(i+1);
    const machine={live:live.machines[i],finish:{status:"INCOMPLETE"},finalRoster:"NOT_OBSERVED"};
    result.machines.push(machine);
    const prsh=machine.live?.prsh;
    if (live.status==="VERIFIED" && (prsh?.endSlots!=="VERIFIED" || prsh.positions!=="VERIFIED"))
      issue(label+" PRSH","INCOMPLETE","Missing live phase results.");
    // Without a home side, the live check assumes the away team is on the left.
    const board=load(at(folder,"board"),undefined,true);
    if (board.status) issue(label+" "+names.board,board.status,board.issue);
    else if (board.value.some(row=>row?.board && ![1,2].includes(row.board.home_team)))
      issue(label+" PRSH","INCOMPLETE","Missing home side in the live board log.");
    const final=load(at(folder,"final"));
    const saved=(projected?["finish"]:["score","postgame"]).map(name=>{
      const state=load(at(folder,name),seen);
      if (state.status) issue(label+" "+names[name],state.status,state.issue);
      return state;
    });
    if (final.status || saved.some(state=>state.status)) {
      issue(label+" finish","INCOMPLETE","Could not compare the final score.");
      continue;
    }
    machine.finish=(projected?checkReceipt:evaluate)(final.value,...saved.map(state=>state.value));
    if (machine.finish.status!=="VERIFIED") {
      issue(label+" finish",machine.finish.status==="INCOMPLETE"?"INCOMPLETE":"STOP",machine.finish.reason);
      continue;
    }
    const roster=projected?saved[0].value.roster:rosterNames(saved[0].value);
    if (!roster) continue;
    rosters[i]=roster;
    machine.finalRoster="NOT_COMPARED";
    if (!duplicatesAgree(final.value,roster)) {
      machine.finalRoster="DIFFERS";
      issue(label+" roster","STOP","Identical characters have different names on the final board.");
    }
  }
  if (rosters[0] && rosters[1]) {
    const slot=rosters[0].findIndex((name,i)=>name!==rosters[1][i]);
    if (slot!==-1) issue("Peers","STOP","Final board rosters differ at "+slots[slot]+".");
    for (const machine of result.machines)
      if (slot!==-1) machine.finalRoster="DIFFERS";
      else if (machine.finalRoster==="NOT_COMPARED") machine.finalRoster="MATCHED";
  }
  if (result.status==="VERIFIED") result.score=result.machines[0].finish.score;
  return result;
}

if (require.main===module) {
  const args=process.argv.slice(2);
  const result=args[0]==="project-finish"?projectFinish(args.slice(1)):run(args);
  console.log(JSON.stringify(result,null,2));
  process.exitCode=result.status==="VERIFIED"?0:result.status==="INCOMPLETE"?2:1;
}
module.exports={run,files,load,saveFinish,projectFinish,projectedFiles};
