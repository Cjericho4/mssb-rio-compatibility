"use strict";

const fs=require("node:fs");
const {isDeepStrictEqual:equal}=require("node:util");
const {homerExpected}=require("./contact.cjs");

const planHash="9fc65e7f33fbff92625f9196393cc40fa7edb09cb880a469159b24fa434e353e";
const configHash="ede1f77b8af3df399ddd2c81504dd83c9fea4ba270261d0d28309475e755bb67";
const setupHash="569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87";
const outcomes="5cfd1ff5055d786425ba75c622ab00a88552b73eeece1a1349a8398e49e3e068";
const playerStats="de45ef3efface29cdfdc6c55d7eb4e7e924ae914f984ee6330c6a2b362cd2a7f";
// locale.cjs builds both renderings from the same verified Mac report.
const events={
  plain:"9c0c3069829709986423eb90bcc722aa17920fc1718b7b4479bcd6dc06d0087b",
  grouped:"7207933fa40199351a17dcbf62648ea61975261bef2626091f319524e848e6b4"
};
const empty=[null,null,null];
const first={
  id:"homer",half:"Top 1",step:1,experimental:true,inputIntent:"charge",
  fromPitch:1,toPitch:1,batter:0,pitcher:0,swing:"Charge",result:"HR",contact:true,charge:1,
  outs:0,rbi:1,countBefore:[0,0],basesBefore:empty,basesAfter:empty,
  scoreBefore:[0,0],scoreAfter:[1,0],status:"VERIFIED"
};

function checkHomer(runs) {
  if (!runs.length) throw Error("Supply one or more review.json files.");
  const ids=new Set(),counts={},formats={};
  for (const [i,r] of runs.entries()) {
    const check=(ok,message)=>{if (!ok) throw Error("Run "+(i+1)+" · "+message);};
    const e=r?.execution, m=r?.playback, c=r?.comparison;
    check(r?.format==="mssb-controller-run-v1" && r.version==="2.3.2" && r.status==="VERIFIED" &&
      r.speed===3 && r.setupHash===setupHash && r.innings===3 && r.rows===18 && r.away===1 && r.home===0 &&
      r.events===55 && r.phases===110 && equal(r.separateChecksNotRun,[]),"Incomplete or incorrect game");
    check(["darwin","linux","win32"].includes(e?.platform) && e.transport==="movie" &&
      typeof e.runId==="string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(e.runId) &&
      e.planHash===planHash && e.configHash===configHash && m?.protocol==="rio-dtm-2p-v1" &&
      m.inputHash===homerExpected && m.configHash===configHash && m.planHash===planHash &&
      m.runId===e.runId,"Wrong movie, plan or settings");
    check(!ids.has(e.runId),"Duplicate launch");
    ids.add(e.runId);
    check(equal(r.script,[["homer"],[],[],[],[],[]]) && equal(r.actions,["charge",...Array(54).fill("take")]) &&
      Array.isArray(r.observations) && r.observations.length===1 &&
      Object.entries(first).every(([k,v])=>equal(r.observations[0]?.[k],v)),"Wrong play or pitch sequence");
    const key=Object.keys(events).find(name=>events[name]===c?.events);
    check(key && c.format==="mssb-run-comparison-v1" && c.pitches===55 && equal(c.score,[1,0]) &&
      c.outcomes===outcomes && c.playerStats===playerStats,"Events, results or player records differ");
    check(!formats[e.platform] || formats[e.platform]===key,"Event format changed on one system");
    formats[e.platform]=key;
    counts[e.platform]=(counts[e.platform]??0)+1;
  }
  return {status:"VERIFIED",scope:ids.size===1?"Single solo home run reference check":"Solo home run comparison of supplied receipts",
    launches:ids.size,counts,formats,strictEventMatch:ids.size===1?null:new Set(Object.values(formats)).size===1,
    score:[1,0],pitches:55,phases:110,rows:18,outcomes,playerStats};
}

function verifyReplay(receipt) {
  if (receipt.status!=="VERIFIED") return;
  try {checkHomer([receipt]);}
  catch (error) {
    receipt.status="INCOMPLETE";
    receipt.reason=error.message;
  }
}

if (require.main===module) {
  try {
    const reviews=process.argv.slice(2).map((file,i)=>{
      try {return JSON.parse(fs.readFileSync(file,"utf8"));}
      catch {throw Error("Cannot read receipt "+(i+1));}
    });
    console.log(JSON.stringify(checkHomer(reviews),null,2));
  } catch (error) {
    console.error("STOP:",error.message);
    process.exitCode=1;
  }
}

module.exports={checkHomer,verifyReplay,planHash};
