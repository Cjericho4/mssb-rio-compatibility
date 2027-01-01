"use strict";

const fs=require("node:fs");
const path=require("node:path");
const {fork}=require("node:child_process");
const {once}=require("node:events");
const {createHash,randomUUID}=require("node:crypto");
const {isDeepStrictEqual:equal,parseArgs}=require("node:util");
const {halves}=require("../engine.js");
const {compile}=require("./plan.cjs");
const {preflight}=require("./sequence.cjs");
const {digest}=require("./measure.cjs");
const {configHash}=require("./play.cjs");
const {supported:movie}=require("./contact.cjs");

const systems=["darwin","linux","win32"];
const size=5;
const check=(ok,message)=>{if(!ok)throw Error(message);};
const uuid=x=>typeof x==="string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const hash=x=>typeof x==="string" && /^[a-f0-9]{64}$/.test(x);
const read=file=>JSON.parse(fs.readFileSync(file,"utf8"));
const setup="569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87";
const save=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+"\n",{mode:0o600,flag:"wx"});

function target(file) {
  check(fs.statSync(file).size<=524288,"Plan exceeds 512 KB");
  const raw=fs.readFileSync(file);
  const plan=compile(JSON.parse(raw.toString("utf8")));
  preflight(plan);
  check(!plan.separate.length,"Run separate checks outside the three-inning series");
  check(!movie(plan),"Use check-contact.cjs for the recorded contact test");
  const script=plan.script.map(half=>half.map(s=>s.id));
  return {script,planHash:createHash("sha256").update(raw).digest("hex")};
}

function summary(plan,r) {
  const e=r.execution, c=r.comparison;
  check(r.format==="mssb-controller-run-v1" && r.status==="VERIFIED" && r.version==="2.3.2" &&
    r.setupHash===setup && r.speed===3 && r.innings===3 && r.rows===18 &&
    Number.isSafeInteger(r.events) && r.events>0 && r.phases===r.events*2 &&
    equal(r.separateChecksNotRun,[]) && equal(r.script,plan.script),"Incomplete or wrong practice run");
  check(systems.includes(e?.platform) && uuid(e.runId) && e.planHash===plan.planHash &&
    e.configHash===configHash && e.transport===(e.platform==="win32"?"dsu-loopback":"pipes"),"Wrong execution settings");
  check(c?.format==="mssb-run-comparison-v1" && c.pitches===r.events && equal(c.score,[r.away,r.home]) &&
    c.score.every(s=>Number.isInteger(s)&&s>=0) && [c.outcomes,c.events,c.playerStats].every(hash),"Invalid final comparison");
  const ids=plan.script.flatMap((row,i)=>row.map((id,j)=>[id,halves[i],j+1]));
  check(r.observations?.length===ids.length && r.actions?.length===r.events,"Wrong play count");
  let last=0;
  for(const [i,o] of r.observations.entries()) {
    check(o.status==="VERIFIED" && equal([o.id,o.half,o.step],ids[i]) &&
      Number.isInteger(o.fromPitch) && Number.isInteger(o.toPitch) && o.fromPitch>last &&
      o.fromPitch<=o.toPitch && o.toPitch<=r.events && Number.isInteger(o.batter) && o.batter>=0 &&
      o.batter<9 && o.pitcher===0,"Invalid play "+(i+1));
    last=o.toPitch;
  }
  require("./live-evidence.cjs").verifyExecution(r);
  const plays=digest({actions:r.actions,observations:r.observations});
  return {runId:e.runId,platform:e.platform,plays,score:c.score,pitches:c.pitches,
    outcomes:c.outcomes,playerStats:c.playerStats,events:c.events};
}

function compare(plan,groups,local=false) {
  const seen=new Set(),seriesIDs=new Set(),platforms=new Set(),events=new Set();
  let reference;
  check(groups.length===(local?1:systems.length),"Supply the complete set of systems");
  for (const g of groups) {
    check(g.format==="mssb-live-series-v1" && uuid(g.id) && !seriesIDs.has(g.id) && g.planHash===plan.planHash &&
      !platforms.has(g.platform) && systems.includes(g.platform) && g.status==="VERIFIED" &&
      g.runs?.length===size,"Missing, failed or duplicate series");
    platforms.add(g.platform);
    seriesIDs.add(g.id);
    for(const [i,r] of g.runs.entries()) {
      const current=summary(plan,r);
      check(current.platform===g.platform && !seen.has(current.runId) &&
        r.series?.id===g.id && r.series?.attempt===i+1,"Reused, out-of-order or mixed launches");
      seen.add(current.runId);
      events.add(current.events);
      const {score,pitches,plays,outcomes,playerStats}=current;
      const result={score,pitches,plays,outcomes,playerStats};
      reference??=result;
      check(equal(reference,result),"Different plays, outcomes or player records on "+g.platform+" run "+(i+1));
    }
  }
  return {status:"VERIFIED",scope:"Consistency of supplied receipts for live play outcomes and roster credits",platforms:[...platforms],
    launches:seen.size,planHash:plan.planHash,...reference,strictEventMatch:events.size===1,eventVariants:events.size};
}

async function series(plan,o) {
  const folder=path.resolve(o.out);
  fs.mkdirSync(folder,{mode:0o700});
  const result={format:"mssb-live-series-v1",id:randomUUID(),platform:process.platform,
    planHash:plan.planHash,status:"INCOMPLETE",runs:[]};
  let child,stop=false;
  function cancel() {
    stop=true;
    // SIGTERM kills a Windows child before its Rio shutdown handler can run.
    if (child?.connected) child.send("stop",()=>{});
  }
  process.once("SIGINT",cancel);
  process.once("SIGTERM",cancel);
  try {
    const args=Object.entries(o).filter(([k])=>!["out","first-prsh-port"].includes(k)).flatMap(([k,v])=>v===true?["--"+k]:["--"+k,v]);
    for(let attempt=1;attempt<=size;attempt++) {
      check(!stop && equal(target(o.plan),plan),"Cancelled or plan changed");
      const dir=path.join(folder,String(attempt));
      console.log("Launch",attempt,"of",size);
      const board=attempt===1 && o["first-prsh-port"] ? ["--prsh-port",o["first-prsh-port"]] : [];
      child=fork(require.resolve("./play.cjs"),[...args,...board,"--out",dir],{execArgv:[],stdio:["inherit","inherit","inherit","ipc"]});
      const [code]=await once(child,"exit");
      child=null;
      check(code===0 && !stop,"Launch "+attempt+" stopped. Keep this folder for diagnosis.");
      const receipt=read(path.join(dir,"review.json"));
      const proof=summary(plan,receipt);
      check(proof.platform===process.platform,"Wrong platform");
      result.runs.push({...receipt,series:{id:result.id,attempt}});
    }
    const verified=compare(plan,[{...result,status:"VERIFIED"}],true);
    result.status=verified.status;
    console.log(JSON.stringify(verified,null,2));
  } finally {
    process.off("SIGINT",cancel);
    process.off("SIGTERM",cancel);
    save(path.join(folder,"series.json"),result);
  }
}

async function main(args) {
  const command=args.shift();
  if(command==="compare") {
    const [plan,...groups]=args;
    console.log(JSON.stringify(compare(target(plan),groups.map(read)),null,2));
    return;
  }
  check(command==="run","Use run --plan FILE --rio RIO --disc ISO --out NEW or compare PLAN MAC LINUX WINDOWS");
  const options=Object.fromEntries(["plan","rio","disc","out","linux-image","linux-extra","setup","profile-dir"].map(k=>[k,{type:"string"}]));
  options.report={type:"boolean"};
  options["keep-hud"]={type:"boolean"};
  options["first-prsh-port"]={type:"string"};
  const {values:o}=parseArgs({args,options});
  for(const key of ["plan","rio","disc","out"]) check(o[key],"Missing --"+key);
  await series(target(o.plan),o);
}
if (require.main===module) main(process.argv.slice(2)).catch(e=>{
  const reason=e.code || e instanceof SyntaxError || e instanceof TypeError ?
    "Check arguments, output directory and JSON files." : e.message;
  console.error("STOP:",reason);
  process.exitCode=1;
});
module.exports={target,summary,compare};
