"use strict";

const fs = require("node:fs");
const {digest} = require("./measure.cjs");
const {validate} = require("./repeat.cjs");
const {buildProof,proveLocale} = require("./locale.cjs");

const check=(ok,message)=>{if (!ok) throw Error(message);};
const format="mssb-contact-baseline-v1";

function fingerprint({platform,runId,...evidence}) {
  return digest(evidence);
}

function buildBaseline(report,runs) {
  const {numericEquivalent,differences}=proveLocale(report,runs);
  const {renderings}=buildProof(report);
  const variants={};
  for(const [name,rendering] of Object.entries(renderings)) {
    const sample=runs.find(run=>run.comparison.events===rendering.events);
    check(sample,"No verified "+name+" sample");
    variants[name]={events:rendering.events,fingerprint:fingerprint(sample)};
  }
  check(numericEquivalent && differences.length>0,"Expected both observed number formats");
  return {format,variants,differences};
}

function qualify(runs,single=false,baseline=require("./contact-baseline.json")) {
  check(baseline.format===format,"Unknown contact baseline");
  check(single ? runs.length===1 : runs.length>=6,"Supply one file with --single or two launches per system");
  const counts={darwin:0,linux:0,win32:0},formats={},ids=new Set();
  for (const [index,run] of runs.entries()) {
    const label="Run "+(index+1)+" · ";
    validate(run);
    check(!ids.has(run.runId),label+"duplicate launch");
    ids.add(run.runId);
    const rendering=Object.keys(baseline.variants).find(k=>baseline.variants[k].events===run.comparison.events);
    check(rendering,label+"unrecognized event data. Run repeat.cjs to locate the first difference.");
    check(fingerprint(run)===baseline.variants[rendering].fingerprint,label+"result differs from the verified contact baseline");
    check(!formats[run.platform] || formats[run.platform]===rendering,label+"number format changed on one system");
    formats[run.platform]=rendering;
    counts[run.platform]++;
  }
  if(!single) for(const [os,n] of Object.entries(counts)) check(n>=2,"Need two independent runs on "+os);
  const strictOriginalEventMatch=single?null:new Set(Object.values(formats)).size===1;
  const {contactControls,comparison}=runs[0];
  return {status:"VERIFIED",scope:single?"single baseline check":"cross-platform contact replay",
    counts,formats,strictOriginalEventMatch,numericEquivalent:true,
    differences:strictOriginalEventMatch===false ? baseline.differences : [],
    eventDigests:Object.fromEntries(Object.entries(formats).map(([os,key])=>[os,baseline.variants[key].events])),
    comparison:{score:comparison.score,pitches:comparison.pitches,outcomes:comparison.outcomes,playerStats:comparison.playerStats},
    contactControls:Object.fromEntries(Object.entries(contactControls).map(([key,value])=>{
      if (key!=="slap" && key!=="charge") return [key,value];
      const {eventHash,...data}=value;
      return [key,data];
    }))};
}

function qualifyFifteen(runs,baseline) {
  check(runs.length===15,"Supply exactly five receipts per system (15 total)");
  const comparison=qualify(runs,false,baseline);
  for (const [platform,count] of Object.entries(comparison.counts))
    check(count===5,"Need exactly five launches on "+platform);
  return {...comparison,scope:"Contact qualification · five supplied receipts per system"};
}

if(require.main===module) {
  try {
    const args=process.argv.slice(2);
    const single=args[0]==="--single";
    const full=args[0]==="--qualification";
    const runs=args.slice(single||full?1:0).map((file,i)=>{
      try {return JSON.parse(fs.readFileSync(file,"utf8"));}
      catch {throw Error("Cannot read run "+(i+1));}
    });
    console.log(JSON.stringify(full?qualifyFifteen(runs):qualify(runs,single),null,2));
  } catch(error) {
    console.error("STOP:",error.message);
    process.exitCode=1;
  }
}

module.exports={buildBaseline,qualify,qualifyFifteen};
