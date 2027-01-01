"use strict";

const assert=require("node:assert/strict");
const fs=require("node:fs");
const {LocalPad}=require("../suite/runner/netplay-pad.cjs");
const {verifyExecution}=require("../suite/runner/live-evidence.cjs");

function rehearse(rows,report) {
  assert.equal(report.Netplay,0,"Use an actual offline practice report for this rehearsal.");
  const bytes=fs.readFileSync(require.resolve("../suite/plans/nine-plays.json"));
  const pads=["away","home"].map(side=>new LocalPad(side,bytes));
  pads.forEach(p=>p.arm(0));
  const observations=[];
  for (const [i,row] of rows.entries()) {
    const now=50+i*4000;
    for(const p of pads)assert.ok(p.observe(row,now));
    if (i===1) {
      const [a,b]=pads.map(p=>p.opening());
      pads[0].confirm(b,now+500);
      pads[1].confirm(a,now+500);
    }
    if (i%2===0) {
      const side=row["Half Inning"];
      const action=pads[0].session.open.action;
      const inputs=pads.map(p=>p.input(now+1420));
      assert.equal(pads[1].session.open.action,action);
      assert.equal(inputs[side][0],action==="miss"?"A":"");
      assert.equal(inputs[1-side][1],action==="ball"?1:0.5);
      observations.push(action);
    }
  }
  for(const p of pads) {
    assert.equal(p.stage,"done");
    const review=p.session.verify(report);
    assert.equal(review.status,"VERIFIED");
    assert.equal(verifyExecution({...review,script:p.session.plan.script.map(row=>row.map(s=>s.id))}),true);
    assert.throws(()=>p.verify(report),/NetPlay final/);
  }
  return {scope:"Two role decisions from one offline recording",netplayVerified:false,phases:rows.length,
    decisions:observations.length,actions:Object.fromEntries([...new Set(observations)].map(a=>[a,observations.filter(x=>x===a).length]))};
}

if (require.main===module && !process.env.NODE_TEST_CONTEXT) {
  try {
    const [hud,report]=process.argv.slice(2);
    const rows=fs.readFileSync(hud,"utf8").trim().split(/\r?\n/).map(line=>JSON.parse(line));
    console.log(JSON.stringify(rehearse(rows,JSON.parse(fs.readFileSync(report,"utf8"))),null,2));
  } catch(e) {
    console.error("STOP: Check the nine-play offline report, complete HUD capture and peer inputs.");
    process.exitCode=1;
  }
}
module.exports={rehearse};
