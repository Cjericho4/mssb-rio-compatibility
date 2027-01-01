"use strict";

const fs = require("node:fs");
const {setTimeout:sleep} = require("node:timers/promises");
const {session} = require("../watch.cjs");
const {hudReader} = require("./play.cjs");

const slots = Array.from({length:18},(_,i)=>(i<9?"Away":"Home")+" Roster "+(i%9));
const header = ["GameID","Version","Innings Selected","Loaded from HUD","TagSetID","StadiumID"];
const state = ["Inning","Half Inning","Outs","Balls","Strikes","Batter Roster Loc","Pitcher Roster Loc","Away Score","Home Score"];
const identity = ["Team","RosterID","CharID","Captain","Superstar"];
const runners = ["Runner Batter","Runner 1B","Runner 2B","Runner 3B"];
const runnerFields = ["Runner Roster Loc","Runner Char Id","Runner Initial Base"];
const pick = (row,fields)=>Object.fromEntries(fields.map(k=>[k,row?.[k]]));

function project(hud) {
  const row = pick(hud,[...header,...state,"Event Num","Num Outs During Play"]);
  for (const key of slots) row[key]=pick(hud[key],[...identity,"Fielding Position"]);
  for (const key of runners) if (hud[key]) row[key]=pick(hud[key],runnerFields);
  if (row["Event Num"].endsWith("b")) row["Previous Event"]=pick(hud["Previous Event"],["Result of AB","RBI"]);
  return row;
}

async function capture(input, output) {
  if (!input || !output || fs.existsSync(input)) throw Error("Use a fresh HUD path.");
  const next=hudReader(input);
  const stream=session(Array(6).fill(null));
  const fd=fs.openSync(output,"wx",0o600);
  let stopped=false, count=0;
  const stop=()=>{ stopped=true; };
  const started=performance.now();
  let last=started;
  process.once("SIGINT",stop);
  try {
    console.log("Armed for decoded HUD phases. Stop with Ctrl+C after the last play.");
    while (!stopped && performance.now()-started<1800000) {
      const row=next(performance.now());
      if (row && stream.observe(row)) {
        fs.writeSync(fd,JSON.stringify(project(row))+"\n");
        ++count;
        last=performance.now();
      }
      if (count && performance.now()-last>65000) break;
      await sleep(15);
    }
  } finally {
    stream.finish();
    process.off("SIGINT",stop);
    fs.closeSync(fd);
  }
  console.log(count,"HUD phases saved. Verify against the final report.");
  if (!count || count%2) process.exitCode=1;
}

if (require.main===module) capture(...process.argv.slice(2)).catch(()=>{
  console.error("STOP. Check for a new HUD path, a new output file and consecutive Rio 2.3.2 phases.");
  process.exitCode=1;
});
module.exports={project,slots,header,state,identity,runners,runnerFields};
