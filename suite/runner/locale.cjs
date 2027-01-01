"use strict";

const fs = require("node:fs");
const {isDeepStrictEqual:equal} = require("node:util");
const {digest,measure} = require("./measure.cjs");
const {players} = require("./plan.cjs");
const {createRun,repeat} = require("./repeat.cjs");

// Project Rio 2.3.2 MSB_StatTracker.h defines these contact fields as TrackerAdr<u16>.
const fields = ["Frame of Swing Upon Contact","Ball Power","Vert Angle","Horiz Angle","RNG1","RNG2","RNG3"];
const check = (ok,message) => { if (!ok) throw Error(message); };

function fixture(report) {
  const comparison = measure(report);
  check(report.TagSetID===-1 && report.StadiumID==="Mario Stadium" &&
    report["Away CPU Level"]===null && report["Home CPU Level"]===null,"Wrong offline practice fixture");
  for (const [i,team] of ["Away","Home"].entries()) {
    for (const [n,name] of players[i].entries()) {
      const row = report["Character Game Stats"][team+" Roster "+n];
      check(row?.Team===String(i) && row.RosterID===n && row.CharID===name && row.Captain===Number(n===0) &&
        row.Superstar===0 && row["Batting Hand"]==="Right" && row["Fielding Hand"]==="Right","Wrong practice roster");
    }
  }
  return comparison;
}

function render(values) {
  return {events:digest(values),eventHashes:values.map(digest)};
}

function buildProof(report) {
  const original = fixture(report);
  const plain = structuredClone(report.Events), grouped = structuredClone(report.Events);
  const differences = [];
  for (const [i,event] of report.Events.entries()) {
    check(event?.Pitch && event["Event Num"]===i,"Missing or disordered pitch "+(i+1));
    const contact = event.Pitch.Contact;
    if (contact==null) continue;
    const changed = [];
    for (const field of fields) {
      const text = contact[field];
      const match = typeof text==="string" && /^(?:(0|[1-9][0-9]{0,4})|([1-9][0-9]?),([0-9]{3}))$/.exec(text);
      check(match,"Invalid quoted contact integer at pitch "+(i+1)+" · "+field);
      const digits = match[1] ?? match[2]+match[3];
      check(Number(digits)<=65535,"Contact integer out of range at pitch "+(i+1)+" · "+field);
      if (digits.length<=3) continue;
      plain[i].Pitch.Contact[field]=digits;
      grouped[i].Pitch.Contact[field]=digits.slice(0,-3)+","+digits.slice(-3);
      changed.push(field);
    }
    if (changed.length) differences.push({pitch:i+1,fields:changed});
  }
  const renderings = {plain:render(plain),grouped:render(grouped)};
  const originalRendering = Object.keys(renderings).find(key=>renderings[key].events===original.events);
  check(originalRendering,"Mixed number formats in the reference");
  return {format:"mssb-contact-renderings-v1",originalRendering,renderings,differences};
}

function proveLocale(report,runs) {
  const original = fixture(report);
  const hashes = report.Events.map(digest);
  const source = runs.find(r=>equal(r?.comparison,original) && equal(r.eventHashes,hashes));
  check(source,"No untouched reference match for all event, outcome and player digests");
  const anchor = createRun(source,source.receipt,report);
  check(equal(source.playerHashes,anchor.playerHashes) && equal(source.contactControls,anchor.contactControls),
    "Reference player slots or contact controls differ");
  for (const play of source.receipt.observations)
    check(play.contact===Boolean(report.Events[play.toPitch-1]?.Pitch?.Contact),"Reference contact evidence differs");
  const {renderings,originalRendering,differences} = buildProof(report);
  const formats = new Map();
  const classifications = runs.map((run,i)=>{
    const label = "Run "+(i+1)+" · ";
    const key = Object.keys(renderings).find(name=>run?.comparison?.events===renderings[name].events);
    check(key,label+"unknown event digest");
    const expected = renderings[key];
    check(equal(run.comparison,{...original,events:expected.events}),label+"different score, count, outcomes or player stats");
    check(equal(run.playerHashes,anchor.playerHashes),label+"different player slot");
    check(equal(run.eventHashes,expected.eventHashes),label+"ordered pitch hashes differ");
    for (const id of ["slap","charge"]) {
      const control=anchor.contactControls[id];
      check(control && equal(run.contactControls?.[id],{...control,eventHash:expected.eventHashes[control.pitch-1]}),
        label+"invalid "+id+" control or event hash");
    }
    check(!formats.has(run.platform) || formats.get(run.platform)===key,label+"different formats on one platform");
    formats.set(run.platform,key);
    return key;
  });
  // Replace only the hashes proved above, on copies. Keep the strict comparison independent.
  const copies = structuredClone(runs);
  for (const copy of copies) {
    copy.comparison.events=original.events;
    copy.eventHashes=hashes;
    for (const id of ["slap","charge"]) copy.contactControls[id].eventHash=anchor.contactControls[id].eventHash;
  }
  const {counts} = repeat(copies);
  const strictOriginalEventMatch = classifications.every(key=>key===originalRendering);
  return {
    format:"mssb-contact-locale-v1",strictOriginalEventMatch,numericEquivalent:true,
    pitches:original.pitches,originalRendering,
    platforms:Object.fromEntries(Object.entries(counts).map(([os,runs])=>[os,{runs,rendering:formats.get(os)}])),
    differences:strictOriginalEventMatch?[]:differences
  };
}

function read(file,label) {
  try {return JSON.parse(fs.readFileSync(file,"utf8"));}
  catch {throw Error("Cannot read "+label+" JSON");}
}

if (require.main===module) {
  try {
    const [reference,...files] = process.argv.slice(2);
    check(reference && files.length,"Usage: node locale.cjs <decoded.private.json> <repeat.json> ...");
    const result=proveLocale(read(reference,"reference"),files.map((file,i)=>read(file,"run "+(i+1))));
    console.log(JSON.stringify(result,null,2));
  } catch (error) {
    console.error("STOP:",error.message);
    process.exitCode=1;
  }
}

module.exports={buildProof,proveLocale};
