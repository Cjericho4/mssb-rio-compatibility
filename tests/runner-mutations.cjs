"use strict";

const fs = require("node:fs");
const {compile} = require("../suite/runner/plan.cjs");
const {supported} = require("../suite/runner/contact.cjs");
const {replay} = require("./runner-replay.cjs");

function check(ok,message) {
  if (!ok) throw Error(message);
}

function exercise(plan,rows,final) {
  check(supported(compile(plan)),"Expected the six-play contact plan");
  const baseline=replay(plan,rows,final);
  check(baseline.status==="VERIFIED","Unmodified recording did not verify");
  check(rows.length===baseline.phases && rows.every((row,i)=>
    row["Event Num"]===Math.floor(i/2)+(i%2 ? "b" : "a")),"Expected one recorded HUD row per phase");
  const rejected=[];

  function replace(target,key,before,after,name) {
    check(target && Object.hasOwn(target,key) && target[key]===before && before!==after,
      name+" could not change "+key);
    target[key]=after;
    check(target[key]===after,name+" did not change "+key);
  }

  function reject(name,hud,report,expectedError,step) {
    let review;
    try { review=replay(plan,hud,report); }
    catch (error) {
      check(expectedError?.test(error.message),name+" failed for an unexpected reason");
      rejected.push(name);
      return;
    }
    check(review.status!=="VERIFIED","False pass for "+name);
    check(!expectedError && review.status==="INCOMPLETE" &&
      (step===undefined || review.observations[step]?.status==="NOT_OBSERVED"),
      name+" did not reject the expected evidence");
    rejected.push(name);
  }

  for (const [step,play] of baseline.observations.entries()) {
    const hud=structuredClone(rows), report=structuredClone(final);
    const i=play.toPitch-1, name="wrong swing at pitch "+play.toPitch;
    const swing=play.swing==="Slap" ? "Charge" : "Slap";
    for (const event of [report.Events[i],hud[2*i+1]?.["Previous Event"],hud[2*i+2]?.["Previous Event"]])
      replace(event?.Pitch,"Type of Swing",play.swing,swing,name);
    reject(name,hud,report,null,step);
  }

  for (const slot of Object.keys(final["Character Game Stats"])) {
    const hud=structuredClone(rows), report=structuredClone(final);
    const name="extra batter faced by "+slot;
    const before=final["Character Game Stats"][slot]["Defensive Stats"]["Batters Faced"];
    check(Number.isSafeInteger(before),name+" has no starting credit");
    for (const roster of [hud.at(-1),report["Character Game Stats"]])
      replace(roster[slot]?.["Defensive Stats"],"Batters Faced",before,before+1,name);
    reject(name,hud,report,/^Batters Faced credits differ/);
  }

  const stale=structuredClone(final);
  const speed=final.Events[7].Pitch["Pitch Speed"];
  replace(stale.Events[7].Pitch,"Pitch Speed",speed,speed+1,"stale final");
  reject("stale final",rows,stale,/^HUD and final disagree at pitch 8$/);

  const missing=rows.slice();
  check(missing.splice(8,1)[0]?.["Event Num"]==="4a","Could not remove phase 4a");
  reject("skipped phase",missing,final,/^Skipped or out-of-order HUD update at pitch 5$/);

  const hud=structuredClone(rows), report=structuredClone(final);
  const balls=final.Events[1].Balls;
  for (const row of [hud[2],hud[3],report.Events[1]])
    replace(row,"Balls",balls,(balls+1)%4,"inconsistent count");
  reject("inconsistent count",hud,report);

  check(rejected.length===27 && new Set(rejected).size===27,"Expected 27 distinct rejected mutations");
  return {baseline:baseline.status,events:baseline.events,phases:baseline.phases,
    slots:baseline.rows,rejected:rejected.length,checks:rejected};
}

function read(file,label,jsonl=false) {
  try {
    const raw=fs.readFileSync(file,"utf8");
    return jsonl ? raw.trim().split(/\r?\n/).map(line=>JSON.parse(line)) : JSON.parse(raw);
  } catch {
    throw Error("Cannot read or decode "+label);
  }
}

if (require.main===module && !process.env.NODE_TEST_CONTEXT) {
  try {
    const args=process.argv.slice(2);
    check(args.length===3,"Use node tests/runner-mutations.cjs PLAN.json HUD.jsonl FINAL.json");
    const result=exercise(read(args[0],"plan"),read(args[1],"HUD rows",true),read(args[2],"final"));
    console.log(JSON.stringify(result,null,2));
  } catch (error) {
    console.error("STOP",error.message);
    process.exitCode=1;
  }
}

module.exports={exercise};
