"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const {checkOpening,rosters,waitForOpening}=require("../suite/runner/netplay-preflight.cjs");
const characters=require("../suite/characters.js");

const expected={
  "Practice Away.json":"f4043571de2cdecfad3785d304f8db72479678a5357082ec9aa34a46cb0eed9e",
  "Practice Home.json":"44d5b698698824c624e813999770dca073685d84f011f1b3221e2faa8470629a"
};
function setup(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"rio-preflight-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const folder=path.join(dir,"Rosters");
  assert.deepEqual(rosters(folder,true),expected);
  const hud={Version:"2.3.2",GameID:"f8052abcde123",TagSetID:-1,"Loaded from HUD":0,
    "Innings Selected":3,"Star Skills On":0,"Mercy On":0,StadiumID:"Mario Stadium",
    "Event Num":"0a",Inning:1,"Half Inning":0,"First Batting Team":0,
    Outs:0,Balls:0,Strikes:0,"Pitcher Roster Loc":0,"Batter Roster Loc":0,
    "Runner Batter":{"Runner Roster Loc":0,"Runner Char Id":"DK"}};
  for (const [i,side] of ["Away","Home"].entries()) {
    hud[side+" Score"]=0;
    hud[side+" Player"]="private-"+side;
    hud[side+" Port"]=i;
    hud[side+" CPU Level"]=null;
    const team=JSON.parse(fs.readFileSync(path.join(folder,"Practice "+side+".json")));
    assert.equal(team["Roster Format"],1);
    assert.equal(team.Players.length,9);
    team.Players.forEach((row,j)=>{
      hud[side+" Roster "+j]={...row,Team:String(i),RosterID:j,CharID:characters[row.CharID].name,
        "Fielding Position":["P","C","1B","2B","3B","SS","LF","CF","RF"][row["Fielding Position"]],
        "Batting Hand":["Right","Left"][row["Batting Hand"]],
        "Fielding Hand":["Right","Left"][row["Fielding Hand"]]};
    });
  }
  return {folder,hud,file:path.join(dir,"decoded.hud.json")};
}
if (require.main===module) {
test("produce the two Quick Match rosters, refuse overwrite or changed inputs",t=>{
  const {folder}=setup(t);
  assert.throws(()=>rosters(folder,true),{code:"EEXIST"});
  assert.deepEqual(rosters(folder),expected);
  const away=path.join(folder,"Practice Away.json");
  const edited=fs.readFileSync(away,"utf8").replace('"CharID": 2','"CharID": 0');
  fs.writeFileSync(away,edited);
  assert.throws(()=>rosters(folder),/Practice Away/);
  assert.equal(fs.readFileSync(away,"utf8"),edited);
});
test("check both supplied plans offline and reject stale HUD before arming",t=>{
  const {folder,file,hud}=setup(t);
  const run=(plan,...extra)=>spawnSync(process.execPath,[require.resolve("../suite/runner/netplay-preflight.cjs"),
    "check",require.resolve("../suite/plans/"+plan+".json"),folder,...extra],{encoding:"utf8",timeout:5000});
  for (const plan of ["contact","nine-plays"]) {
    const res=run(plan);
    assert.equal(res.status,0);
    assert.equal(JSON.parse(res.stdout).ids.length,6);
  }
  fs.writeFileSync(file,JSON.stringify(hud));
  const res=run("contact",file);
  assert.equal(res.status,1);
  assert.doesNotMatch(res.stdout+res.stderr,/Waiting|private-Away|f8052abcde123/);
});
test("check first pitch settings, both clubs and all slots without disclosing names",t=>{
  const {hud}=setup(t);
  assert.equal(checkOpening(hud),createHash("sha256").update(hud.GameID).digest("hex"));
  for(const [field,value] of Object.entries({TagSetID:1,"Innings Selected":9,"Star Skills On":1,
    "Mercy On":1,StadiumID:"Other","Loaded from HUD":1,"Away Port":1,"Home Port":2,
    "Away CPU Level":"Normal",Version:"2.3.1",GameID:"0","Event Num":"0b",
    "First Batting Team":1,Outs:1,Strikes:1,"Runner 2B":{},"Runner Batter":null,
    "Away Score":1,"Pitcher Roster Loc":1,"Previous Event":{}}))
    assert.throws(()=>checkOpening({...hud,[field]:value}),undefined,field);
  for(const side of ["Away","Home"]) for(let i=0;i<9;i++) {
    const key=side+" Roster "+i;
    for(const field of ["CharID","Captain","Fielding Position","Batting Hand","Fielding Hand"])
      assert.throws(()=>checkOpening({...hud,[key]:{...hud[key],[field]:null}}),/Wrong practice lineup/);
  }
});
test("wait through a partial write, consume 0a once, reject an absent HUD",async t=>{
  const {file,hud}=setup(t);
  await assert.rejects(waitForOpening(file,20),/timeout/);
  const capture=waitForOpening(file,1500,()=>fs.writeFileSync(file,"{"));
  fs.writeFileSync(file,JSON.stringify(hud));
  assert.equal(await capture,checkOpening(hud));
  await assert.rejects(waitForOpening(file),/fresh/);
});
}
module.exports={setup};
