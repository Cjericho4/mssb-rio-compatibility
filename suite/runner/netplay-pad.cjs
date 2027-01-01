"use strict";

const fs=require("node:fs");
const path=require("node:path");
const {parseArgs}=require("node:util");
const {setTimeout:sleep}=require("node:timers/promises");
const {createHash}=require("node:crypto");
const {compile,Session}=require("./plan.cjs");
const {drive,hudReader,retryReader}=require("./play.cjs");
const {checkOpening}=require("./netplay-preflight.cjs");
const {verifyExecution}=require("./live-evidence.cjs");
const {open}=require("./dsu.cjs");

const neutral=["",0.5];
const planHash="a105f9161738465969b1c24153af826c3e3ddef998cbee88022dfd94afb1d8f5";
const check=(ok,message)=>{if(!ok)throw Error(message);};
const fresh=(file,data)=>fs.writeFileSync(file,JSON.stringify(data,null,2)+"\n",{flag:"wx",mode:0o600});
const sha=data=>createHash("sha256").update(data).digest("hex");
const read=file=>JSON.parse(fs.readFileSync(file,"utf8"));
const roles=["away","home"];

class LocalPad {
  constructor(side,bytes) {
    check(roles.includes(side) && sha(bytes)===planHash,"Select away or home and the original nine-play plan");
    this.side=side;
    this.session=new Session(compile(JSON.parse(bytes)));
    this.stage="idle";
  }
  arm(now) {
    check(this.stage==="idle","Pad already armed");
    this.stage="opening";
    this.started=now;
  }
  observe(hud,now) {
    check(this.stage!=="idle" && this.stage!=="done","Unexpected game before arming or after finish");
    if (!this.gameIDHash) this.gameIDHash=checkOpening(hud);
    if (!this.session.observe(hud)) return false;
    this.changed=now;
    if (this.session.phase==="0b") {
      const e=hud["Previous Event"];
      check(e.Pitch["In Strikezone"]===1 && e.Pitch["Type of Swing"]==="None" && !e.Pitch.Contact &&
        e["Result of AB"]==="None" && e.RBI===0 && hud["Num Outs During Play"]===0,"Expected a called strike on pitch one");
      this.stage="compare";
    }
    else if (this.session.half===6) this.stage="done";
    else if (this.session.phase!=="0a") check(this.stage==="playing","Unexpected pitch before peer confirmation");
    return true;
  }
  confirm(peer,now) {
    check(this.stage==="compare" && peer?.gameIDHash===this.gameIDHash && peer?.planHash===planHash &&
      peer.side===roles[1-roles.indexOf(this.side)],"Check the peer, plan and game ID before pitch two");
    this.stage="playing";
    this.changed=now;
  }
  opening() {
    check(this.stage==="compare","Wait for the first completed pitch");
    return {side:this.side,gameIDHash:this.gameIDHash,planHash};
  }
  input(now) {
    if (this.stage==="idle" || this.stage==="done") return neutral;
    const age=(now-this.started)/1000,elapsed=(now-(this.changed??this.started))/1000;
    check(age<=1800 && elapsed<=(this.stage==="compare"?180:45),"Stopped waiting for the next pitch or the other computer");
    if (this.stage==="compare") return neutral;
    if (this.stage==="opening") {
      check(this.session.phase || age<(this.side==="home"?8:45),"Opening pitch did not start");
      return this.side==="home" && !this.session.phase && age<0.1 ? ["A",0.5] : neutral;
    }
    if (this.session.phase==="0b" && this.side==="away") return neutral;
    return drive(this.session,age,elapsed)[roles.indexOf(this.side)];
  }
  verify(final) {
    check(this.stage==="done","No completed three-inning game");
    const r=this.session.verify(final,"netplay");
    const review={...r,side:this.side,planHash,gameIDHash:this.gameIDHash,script:this.session.plan.script.map(h=>h.map(s=>s.id))};
    if (review.status==="VERIFIED") verifyExecution(review);
    return review;
  }
}

function command(args) {
  const {values:o}=parseArgs({args,options:Object.fromEntries(["side","plan","out","profile-dir"].map(k=>[k,{type:"string"}]))});
  const profile=o["profile-dir"];
  check(profile && path.isAbsolute(profile) && /^rio-plan-[a-z0-9-]+$/i.test(path.basename(profile)),
    "Use an absolute path to a new rio-plan-<name> profile");
  const dir=path.resolve(o.out);
  const pad=new LocalPad(o.side,fs.readFileSync(o.plan));
  fs.mkdirSync(dir,{mode:0o700});
  fs.mkdirSync(profile,{mode:0o700});
  for (const leaf of ["Config","HudFiles","StatFiles"]) fs.mkdirSync(path.join(profile,leaf),{mode:0o700});
  return {dir,profile,pad};
}

async function serve(args) {
  const {dir,profile,pad}=command(args);
  const dsu=await open(1);
  const hud=path.join(profile,"HudFiles/decoded.hud.json");
  const readHUD=hudReader(hud);
  const stats=path.join(profile,"StatFiles/MarioSuperstarBaseball");
  const getFinal=retryReader("Final report",()=>{
    if(!fs.existsSync(stats))return null;
    const names=fs.readdirSync(stats).filter(n=>/^decoded\..+\.json$/i.test(n));
    check(names.length<=1,"Multiple final reports");
    return names.length?read(path.join(stats,names[0])):null;
  });
  let stop=false;
  const cancel=()=>{stop=true;};
  process.once("SIGINT",cancel);
  process.once("SIGTERM",cancel);
  const since=performance.now(),file=name=>path.join(dir,name);
  try {
    for(const [name,contents] of Object.entries(dsu.config))
      fs.writeFileSync(path.join(profile,"Config",name),contents,{flag:"wx",mode:0o600});
    fs.writeFileSync(path.join(profile,"Config","Dolphin.ini"),
      "[General]\nUseDiscordPresence = False\n[NetPlay]\nTraversalChoice = direct\nUseIndex = False\nUseUPNP = False\nSyncSaves = False\nWriteSaveData = False\n[Input]\nBackgroundInput = True\n[Core]\nSIDevice0 = 6\nSIDevice1 = 0\nSIDevice2 = 0\nSIDevice3 = 0\n",
      {flag:"wx",mode:0o600});
    fresh(file("ready.json"),{side:pad.side,planHash});
    console.log("Pad neutral. Check the unlisted lobby, No Game Mode, Quick Match and the first batter before arming.");
    while (!stop) {
      const now=performance.now();
      if(pad.stage==="idle" || pad.stage==="opening")
        check(!fs.existsSync(file("peer.json")),"Unexpected peer confirmation before first pitch");
      if(pad.stage==="idle") {
        check(!fs.existsSync(hud),"Game already started before arming");
        check(now-since<900000,"Pad was never armed");
        if(fs.existsSync(file("arm.json"))) {
          const ack=read(file("arm.json"));
          check(ack.side===pad.side && ack.unlisted===true && ack.noGameMode===true && ack.threeInnings===true &&
            ack.readyAtPlate===true && ack.planHash===planHash && dsu.ready(),"Check the private lobby, plan and local pad");
          pad.arm(now);
          dsu.update([pad.input(now)]);
          console.log("ARMED",pad.side);
        }
        await sleep(20);
        continue;
      }
      const row=readHUD(now);
      if(row && pad.observe(row,now)) {
        fs.appendFileSync(file("hud.private.jsonl"),JSON.stringify(row)+"\n",{mode:0o600});
        if(pad.stage==="compare") {
          fresh(file("opening.json"),pad.opening());
          console.log("First pitch complete. Compare opening.json with the other machine.");
        }
      }
      if(pad.stage==="compare" && fs.existsSync(file("peer.json"))) {
        pad.confirm(read(file("peer.json")),now);
        console.log("CONFIRMED",pad.side);
      }
      dsu.update([pad.input(now)]);
      if(pad.stage==="done") {
        const final=getFinal(now);
        if(final) {
          const review=pad.verify(final);
          fresh(file("review.json"),review);
          console.log(review.status,"Local NetPlay result. Compare both final reports and boards.");
          if(review.status!=="VERIFIED")process.exitCode=1;
          return;
        }
        check(now-pad.changed<30000,"No final report");
      }
      await sleep(4);
    }
    throw Error("Cancelled");
  } finally {
    try { await dsu.close(); }
    finally {
      process.off("SIGINT",cancel);
      process.off("SIGTERM",cancel);
    }
  }
}
if(require.main===module)serve(process.argv.slice(2)).catch(e=>{
  console.error("STOP:",e.code || e instanceof SyntaxError || e instanceof TypeError ? "Check input files and use fresh directories." : e.message);
  process.exitCode=2;
});
module.exports={LocalPad,planHash};
