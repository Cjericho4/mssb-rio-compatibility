"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {createHash} = require("node:crypto");
const {setTimeout:sleep} = require("node:timers/promises");
const {Session} = require("./plan.cjs");
const {hudReader} = require("./play.cjs");
const {readPlan} = require("../watch.cjs");

const sha = data=>createHash("sha256").update(data).digest("hex");
const clubs = [
  ["Away",[2,2,2,32,48,24,25,23,3],[0,5,4,2,7,6,8,3,1]],
  ["Home",[2,26,2,35,0,36,42,43,44],[0,5,3,4,8,2,6,1,7]]
];

function rosters(folder,create=false) {
  if (create) fs.mkdirSync(folder,{mode:0o700});
  const hashes={};
  for (const [side,ids,positions] of clubs) {
    const name="Practice "+side;
    const roster={"Roster Format":1,ID:sha("Rio 2.3.2 "+name).slice(0,32),Name:name,
      Players:ids.map((CharID,i)=>({CharID,"Fielding Position":positions[i],
        "Batting Hand":0,"Fielding Hand":0,Superstar:0,Captain:Number(i===0)}))};
    const data=JSON.stringify(roster,null,2)+"\n";
    const filename=name+".json";
    const file=path.join(folder,filename);
    if (create) fs.writeFileSync(file,data,{flag:"wx",mode:0o600});
    const stat=fs.lstatSync(file);
    if (!stat.isFile() || stat.size!==Buffer.byteLength(data) || fs.readFileSync(file,"utf8")!==data)
      throw Error("Expected the original "+filename);
    hashes[filename]=sha(data);
  }
  return hashes;
}

function checkOpening(hud) {
  if (!hud || typeof hud.GameID!=="string" || !/^[1-9a-f][0-9a-f]{0,12}$/i.test(hud.GameID))
    throw Error("Missing or invalid Rio 2.3.2 game ID.");
  if (hud?.["Event Num"]!=="0a" || hud.Inning!==1 || hud["Half Inning"]!==0 ||
      hud["First Batting Team"]!==0 || hud.Balls!==0 || hud.Strikes!==0 ||
      hud["Away Score"]!==0 || hud["Home Score"]!==0 ||
      ["Runner 1B","Runner 2B","Runner 3B"].some(k=>hud[k]!=null) ||
      hud["Runner Batter"]?.["Runner Roster Loc"]!==0 || hud["Runner Batter"]["Runner Char Id"]!=="DK")
    throw Error("Expected 0a with visiting DK leading off, empty bases and no score.");
  if (hud.TagSetID!==-1) throw Error("Expected No Game Mode. Check for possible game submission.");
  if (hud["Innings Selected"]!==3) throw Error("Expected three innings.");
  // The decoded HUD omits Netplay. Session.observe checks both rosters and the shared game settings.
  new Session({script:Array.from({length:6},()=>[])}).observe(hud);
  return sha(hud.GameID);
}

async function waitForOpening(file,timeout=180000,armed=()=>{}) {
  if (path.basename(file)!=="decoded.hud.json" || fs.lstatSync(file,{throwIfNoEntry:false}))
    throw Error("Use a fresh decoded.hud.json path before pitch one.");
  const next=hudReader(file);
  const deadline=performance.now()+timeout;
  armed();
  while (performance.now()<deadline) {
    const hud=next(performance.now());
    if (hud) return checkOpening(hud);
    await sleep(15);
  }
  throw Error("No opening HUD before timeout.");
}

async function main(args) {
  const [command,plan,folder,file]=args;
  if (command==="rosters" && args.length===2) {
    console.log(JSON.stringify({scope:"New roster files only",sha256:rosters(plan,true)},null,2));
    return;
  }
  if (command!=="check" || ![3,4].includes(args.length))
    throw Error("Use rosters NEW_DIRECTORY or check PLAN ROSTERS_DIRECTORY [decoded.hud.json].");
  const {ids}=readPlan(plan);
  console.log(JSON.stringify({scope:"Plan format and roster files only",ids,
    sha256:{plan:sha(fs.readFileSync(plan)),...rosters(folder)}},null,2));
  if (file) {
    const gameIDHash=await waitForOpening(file,180000,()=>{
      console.log("Waiting for the first pitch. Check both results before pitch two.");
    });
    console.log(JSON.stringify({scope:"Opening HUD only",gameIDHash}));
  }
}

if (require.main===module) main(process.argv.slice(2)).catch(error=>{
  const reason=error.code || error instanceof SyntaxError || error instanceof TypeError ?
    "Check file paths, permissions and JSON. Use a new directory when creating rosters." : error.message;
  console.error("STOP. "+reason);
  process.exitCode=1;
});
module.exports={rosters,checkOpening,waitForOpening};
