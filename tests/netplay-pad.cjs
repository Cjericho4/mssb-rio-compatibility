"use strict";

const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {setup}=require("./netplay-preflight.cjs");
const {LocalPad}=require("../suite/runner/netplay-pad.cjs");
const plan=fs.readFileSync(require.resolve("../suite/plans/nine-plays.json"));
const pad=side=>new LocalPad(side,plan);
const neutral=["",0.5];
function first(hud) {
  return {...hud,"Event Num":"0b","Num Outs During Play":0,
    "Previous Event":{Pitch:{"In Strikezone":1,"Type of Swing":"None"},RBI:0,"Result of AB":"None"}};
}

test("paired controls keep each local pad neutral until armed and require a matching opposite peer",t=>{
  const {hud}=setup(t);
  const a=pad("away"),b=pad("home");
  assert.throws(()=>pad("auto"));
  assert.throws(()=>new LocalPad("home",Buffer.concat([plan,Buffer.from("\n")])));
  assert.throws(()=>a.observe(hud,0),/before arming/);
  for(const p of [a,b]) {
    assert.deepEqual(p.input(0),neutral);
    p.arm(0);
    assert.throws(()=>p.arm(1));
    assert.deepEqual(p.input(8),p===a?neutral:["A",0.5]);
    assert.deepEqual(p.input(300),neutral);
    p.observe(hud,350);
    assert.deepEqual(p.input(500),neutral);
    p.observe(first(hud),3000);
    assert.deepEqual(p.input(3100),neutral);
    assert.throws(()=>p.input(186000),/waiting/);
    assert.throws(()=>p.confirm(p.opening(),3200));
    assert.throws(()=>p.confirm({...p.opening(),gameIDHash:"bad"},3200));
  }
  const ao=a.opening(),bo=b.opening();
  assert.throws(()=>a.confirm({...bo,gameIDHash:"bad"},3400));
  assert.throws(()=>a.confirm({...bo,planHash:"bad"},3400));
  a.confirm(bo,3500);
  b.confirm(ao,3500);
  assert.deepEqual(a.input(3520),neutral);
  assert.deepEqual(a.input(4500),neutral);
  assert.deepEqual(b.input(4500),["A",0.5]);
  assert.throws(()=>a.verify({Netplay:1}));
});

test("reject wrong settings, contact and a pitch before peer matching",t=>{
  const {hud}=setup(t);
  const a=pad("away"),b=pad("home");
  a.arm(0);b.arm(0);
  assert.throws(()=>a.observe({...hud,TagSetID:1},1));
  assert.throws(()=>a.observe({...hud,"Innings Selected":9},1));
  a.observe(hud,1);
  const row=first(hud);
  row["Previous Event"].Pitch["Type of Swing"]="Slap";
  assert.throws(()=>a.observe(row,20),/called strike/);
  b.observe(hud,1);
  b.observe(first(hud),20);
  assert.throws(()=>b.observe({...first(hud),"Event Num":"1a",Strikes:1},50),/before peer/);
});
