"use strict";

const {test}=require("node:test");
const assert=require("node:assert/strict");
const {verifyExecution}=require("../suite/runner/live-evidence.cjs");

function play(id,half,step,fromPitch,toPitch,batter,details={}) {
  return {id,half,step,status:"VERIFIED",fromPitch,toPitch,batter,pitcher:0,
    result:"None",swing:"None",contact:false,outs:0,rbi:0,
    countBefore:[0,0],basesBefore:[null,null,null],...details};
}

function nine() {
  const strikeout={result:"Strikeout",outs:1,countBefore:[0,2]};
  const walked={result:"Walk (BB)",countBefore:[3,0]};
  const actions=Array(75).fill("take");
  actions[3]=actions[5]="miss";
  actions.fill("ball",18,22).fill("ball",31,32).fill("ball",41,57);
  return {events:75,away:1,home:0,actions,script:[["take","looking","miss","swing-k"],
    ["scoreless"],["walk"],["ball"],["forced-run"],["take"]],observations:[
    play("take","Top 1",1,1,1,0),
    play("looking","Top 1",2,2,3,0,strikeout),
    play("miss","Top 1",3,4,4,1,{swing:"Slap"}),
    play("swing-k","Top 1",4,5,6,1,{...strikeout,swing:"Slap"}),
    play("scoreless","Bottom 1",1,10,18,2,strikeout),
    play("walk","Top 2",1,19,22,3,walked),
    play("ball","Bottom 2",1,32,32,3),
    play("forced-run","Top 3",1,42,57,1,{...walked,rbi:1,basesBefore:[0,8,7],scorer:7,basesAfter:[1,0,8]}),
    play("take","Bottom 3",1,67,67,6)
  ]};
}

function contact(id) {
  const details={
    slap:{swing:"Slap",result:"Caught",outs:1,charge:0},
    charge:{swing:"Charge",result:"Single",charge:1},
    bunt:{swing:"Bunt",result:"Single",charge:0,countBefore:[0,1]},
    foul:{swing:"Slap",charge:0,countBefore:[0,2]}
  }[id];
  const width=id==="bunt"?2:id==="foul"?3:1;
  const topOne=width+3*(3-(details.outs ?? 0))-(id==="foul"?2:0);
  const r=homeWin(5,topOne+37,6);
  r.script[0]=[id];
  r.observations.unshift(play(id,"Top 1",1,1,width,0,{...details,contact:true}));
  r.actions.fill(id,id==="foul"?2:0,width);
  return r;
}

function homeWin(half,events,batter) {
  const script=[[],[],[],[],[],[]];
  const pitch=half===5?events:half*9+1;
  script[half]=["charge"];
  const actions=Array(events).fill("take");
  actions[pitch-1]="charge";
  return {events,away:0,home:1,actions,script,observations:[
    play("charge","Bottom "+((half+1)/2),1,pitch,pitch,batter,
      {swing:"Charge",result:"HR",rbi:1,charge:1,contact:true})
  ]};
}

test("the nine-play live plan verifies credits and exact controller actions",()=>{
  assert.equal(verifyExecution(nine()),true);
  const r=nine();
  for (const o of r.observations) Object.assign(o,{charge:undefined});
  assert.equal(verifyExecution(r),true);
  assert.equal(verifyExecution(JSON.parse(JSON.stringify(r))),true);
  for (let i=0;i<r.events;i++) {
    const altered=nine();
    altered.actions[i]=altered.actions[i]==="take"?"ball":"take";
    assert.throws(()=>verifyExecution(altered),/actions/);
  }
});

test("reject incomplete or contradictory live details even when all launches agree",()=>{
  for (const change of [
    r=>{r.events=74;r.actions.pop();},
    r=>r.actions="a".repeat(75),r=>r.actions.pop(),r=>r.observations.pop(),
    r=>r.observations[0].fromPitch=2,r=>r.observations[1].fromPitch=3,
    r=>r.observations[1].result="None",r=>r.observations[1].outs=0,
    r=>r.observations[2].contact=true,r=>r.observations[3].swing="Charge",
    r=>r.observations[4].batter=1,r=>r.observations[4].toPitch=17,
    r=>r.observations[5].countBefore=[2,0],r=>r.observations[5].rbi=1,
    r=>r.observations[6].outs=1,r=>r.observations[7].scorer=0,r=>r.away=0,
    r=>r.observations[7].basesAfter=[1,8,0],r=>r.observations[7].basesBefore=[8,0,7],
    r=>r.observations[8].charge=null,r=>r.observations[8].scorer=0,
    r=>r.observations[8].basesAfter=[],r=>r.observations[8].pitcher=3
  ]) {
    const r=nine();
    change(r);
    assert.throws(()=>verifyExecution(r),String(change));
  }
  for (const key of ["swing","result","contact","outs","rbi","countBefore","basesBefore"]) {
    const r=nine();
    delete r.observations[0][key];
    assert.throws(()=>verifyExecution(r),key);
  }
});

test("slap, charge, second-attempt bunt and two-strike foul require matching live evidence",()=>{
  for (const id of ["slap","charge","bunt","foul"]) {
    assert.equal(verifyExecution(contact(id)),true);
    for (const bad of [{contact:false},{swing:"None"},{charge:undefined},{charge:"1"},{result:"Walk (BB)"},{rbi:2}]) {
      const r=contact(id);
      Object.assign(r.observations[0],bad);
      assert.throws(()=>verifyExecution(r),id);
    }
  }
});

test("require exact pitch ranges and scores for a reordered twelve-play non-contact plan",()=>{
  const strikeout={result:"Strikeout",outs:1,countBefore:[0,2]};
  const swingK={...strikeout,swing:"Slap"};
  const walked={result:"Walk (BB)",countBefore:[3,0]};
  const actions=Array(75).fill("take");
  actions[2]=actions[44]=actions[46]="miss";
  actions.fill("ball",3,19).fill("ball",56,60);
  actions[25]="ball";
  const r={events:75,away:1,home:0,actions,
    script:[["take","swing-k","forced-run"],["ball","looking"],["scoreless"],["miss","swing-k"],["take","looking","walk"],["looking"]],
    observations:[
      play("take","Top 1",1,1,1,0),
      play("swing-k","Top 1",2,2,3,0,swingK),
      play("forced-run","Top 1",3,4,19,4,{...walked,rbi:1,basesBefore:[3,2,1],scorer:1,basesAfter:[4,3,2]}),
      play("ball","Bottom 1",1,26,26,0),
      play("looking","Bottom 1",2,27,29,0,{...strikeout,countBefore:[1,2]}),
      play("scoreless","Top 2",1,36,44,0,strikeout),
      play("miss","Bottom 2",1,45,45,3,{swing:"Slap"}),
      play("swing-k","Bottom 2",2,46,47,3,swingK),
      play("take","Top 3",1,54,54,1),
      play("looking","Top 3",2,55,56,1,strikeout),
      play("walk","Top 3",3,57,60,2,walked),
      play("looking","Bottom 3",1,67,69,6,strikeout)
    ]
  };
  assert.equal(verifyExecution(r),true);
  for (const change of [
    r=>{r.observations.at(-1).fromPitch++;r.observations.at(-1).toPitch++;},
    r=>{r.events++;r.actions.push("take");},
    r=>{r.away=99;},
    r=>{r.home=1;}
  ]) {
    const bad=structuredClone(r);
    change(bad);
    assert.throws(()=>verifyExecution(bad));
  }
});

test("accept a home walkoff or a home lead after five halves and enforce their exact ending",()=>{
  const walkoff=homeWin(5,46,6);
  const skipped=homeWin(3,46,3);
  for (const r of [walkoff,skipped]) {
    assert.equal(verifyExecution(r),true);
    const extra=structuredClone(r);
    extra.events++;
    extra.actions.push("take");
    assert.throws(()=>verifyExecution(extra),/pitch total|pitch range/);
    const impossibleScore={...r,home:2};
    assert.throws(()=>verifyExecution(impossibleScore),/score|walkoff/);
  }
  const error=structuredClone(walkoff);
  Object.assign(error.observations[0],{result:"Error",rbi:0});
  assert.equal(verifyExecution(error),true);
  Object.assign(error.observations[0],{outs:1,result:"Caught"});
  assert.throws(()=>verifyExecution(error),/walkoff/);
});
