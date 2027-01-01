"use strict";

const fs=require("node:fs");
const path=require("node:path");
const {execFileSync,spawn}=require("node:child_process");
const {createHash}=require("node:crypto");
const {parseArgs}=require("node:util");
const {setTimeout:sleep}=require("node:timers/promises");
const companion=require("../tools/attach_pad.cjs");

const planHash="a105f9161738465969b1c24153af826c3e3ddef998cbee88022dfd94afb1d8f5";
const setupHash="569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87";
// This test creates both profile folders first, so the companion adds only its
// roster folder, two rosters, one pad profile and one revision overlay.
const companionEntries=5;
const sha=data=>createHash("sha256").update(data).digest("hex");
const regular=file=>fs.lstatSync(file,{throwIfNoEntry:false})?.isFile();
const check=(ok,message)=>{if(!ok) throw Error(message);};

// Plain errors use our own wording. System, command and parser messages can quote paths or file contents.
function reason(error) {
  if (error?.constructor===Error && error.code===undefined && error.status===undefined) return error.message;
  return "Unexpected error ("+(error?.code ?? error?.name ?? "unknown")+
    "). Check the inputs, localhost UDP, sandbox access and the temporary profile permissions.";
}

function loadSource() {
  const kit=companion.sourceKit();
  const file=path.join(__dirname,"../suite/runner/practice.txt");
  check(regular(file),"Run node suite/runner/setup.cjs to generate the local offline fixture.");
  const setup=fs.readFileSync(file,"utf8").replaceAll("\r\n","\n");
  check(sha(kit.planBytes)===planHash && sha(setup)===setupHash,"Use the unchanged nine-play plan and practice setup.");
  const plan=kit.compile(JSON.parse(kit.planBytes));
  return {...kit,setup,game:new kit.Session(plan),script:plan.script.map(half=>half.map(step=>step.id))};
}

function loadKit(dir) {
  check(path.isAbsolute(dir),"Use an absolute path to the verified extracted Rio-practice kit.");
  const kit=fs.realpathSync(dir);
  const seen=companion.verifyKit(kit);
  check(seen.size===31,"Expected 31 manifest entries in the revised kit.");
  const verified=name=>{
    check(seen.has(name),"A required test file is missing from the kit manifest.");
    return path.join(kit,name);
  };
  const plan=fs.readFileSync(verified("plans/nine-plays.json"));
  const setup=fs.readFileSync(verified("runner/practice.txt"),"utf8").replaceAll("\r\n","\n");
  check(sha(plan)===planHash && sha(setup)===setupHash,"Use the unchanged nine-play plan and practice setup.");
  const load=name=>require(verified("runner/"+name+".cjs"));
  const {compile,Session}=load("plan");
  const compiled=compile(JSON.parse(plan));
  check(!load("contact").buildMovie(compiled,setupHash),"The DSU smoke test requires a live plan.");
  return {setup,game:new Session(compiled),script:compiled.script.map(half=>half.map(step=>step.id)),
    ...load("play"),...load("dsu"),...load("netplay-preflight"),...load("live-evidence")};
}

function sandboxPolicy(port) {
  check(Number.isInteger(port) && port>0 && port<65535,"Invalid local UDP pad port.");
  return "(version 1)(allow default)(deny network*)"+
    '(allow network-outbound (remote udp "localhost:'+port+'"))'+
    '(allow network-inbound (local udp "localhost:*"))';
}

function inputs(o) {
  check(path.isAbsolute(o.rio) && path.extname(o.rio)===".app","Select the official Rio 2.3.2 app bundle.");
  const exe=path.join(o.rio,"Contents","MacOS","ProjectRio");
  check(regular(exe),"The app bundle does not contain ProjectRio.");
  const version=execFileSync("/usr/bin/plutil",["-extract","CFBundleShortVersionString","raw",
    path.join(o.rio,"Contents","Info.plist")],{encoding:"utf8"}).trim();
  check(version==="2.3.2","Use official Project Rio 2.3.2.");
  const processes=execFileSync("/bin/ps",["-A","-o","comm="],{encoding:"utf8"});
  check(!processes.split("\n").some(line=>path.basename(line.trim())==="ProjectRio"),"Close Rio before this test.");
  check(path.isAbsolute(o.disc) && regular(o.disc),"Select your original US ISO by absolute path.");
  const fd=fs.openSync(o.disc,"r");
  const header=Buffer.alloc(8);
  try {fs.readSync(fd,header,0,header.length,0);} finally {fs.closeSync(fd);}
  check(header.equals(Buffer.from("GYQE01\0\0","ascii")),"Use the original US GYQE01 disc 0 revision 0.");
  return exe;
}

function checkDsuSwings(review,pressed) {
  return ["miss","swing-k"].map(id=>{
    const observed=review.observations.find(row=>row.id===id && row.half==="Top 1");
    check(observed?.status==="VERIFIED" && observed.swing==="Slap" && pressed.has(observed.toPitch),
      "An expected port-1 DSU swing was not verified at its scheduled pitch.");
    return observed.toPitch;
  });
}

// Rio clears the loaded GCPadNew.ini sections when it loads a game profile for controller 1.
// Controller 2 keeps its pipe mapping only through a profile of its own.
function addPipeProfile(pads,gameSettings,profile) {
  const mapping=fs.readFileSync(pads,"utf8").split("[GCPad2]")[1];
  check(mapping?.includes("Device = Pipe/0/player2\n"),"Expected the controller 2 pipe mapping.");
  fs.mkdirSync(path.dirname(profile),{recursive:true,mode:0o700});
  fs.writeFileSync(profile,"[Profile]"+mapping,{flag:"wx",mode:0o600});
  fs.appendFileSync(gameSettings,"[Controls]\nPadProfile2 = "+path.basename(profile,".ini")+"\n");
}

// Latin-1 maps each byte to one character, so equal text means identical files. Folders are null.
function snapshot(dirs) {
  const entries=new Map();
  for (const dir of dirs.filter(root=>fs.existsSync(root))) {
    for (const name of ["",...fs.readdirSync(dir,{recursive:true})]) {
      const file=path.join(dir,name);
      entries.set(file,regular(file) ? fs.readFileSync(file,"latin1") : null);
    }
  }
  return entries;
}

// List what only the larger snapshot has, after confirming that everything else is byte-identical.
function additions(smaller,larger) {
  check([...smaller].every(([file,data])=>larger.get(file)===data),"The companion changed files it does not own.");
  return [...larger.keys()].filter(file=>!smaller.has(file));
}

function settings(text="") {
  const values=new Map();
  let section="";
  for (const line of text.split("\n").map(row=>row.trim()).filter(Boolean)) {
    if (line.startsWith("[")) {
      section=line;
      continue;
    }
    const [key,...value]=line.split("=");
    values.set(section+key.trim(),value.join("=").trim());
  }
  return values;
}

// Rio may reformat a file and omit a zero dead zone, which is its default.
// It may not change any other original value or add a game-specific pad override.
function keepsSettings(before,after) {
  const old=settings(before), saved=settings(after);
  return [...old].every(([key,value])=>key.endsWith("/Dead Zone") ?
    Number(saved.get(key) ?? 0)===Number(value) : saved.get(key)===value) &&
    [...saved.keys()].every(key=>!key.startsWith("[Controls]") || old.has(key));
}

async function smoke(o,kit,exe) {
  const scratch=fs.mkdtempSync("/private/tmp/rio-mac-dsu-");
  const profile=path.join(scratch,"profile");
  const dirs=["Config","GameSettings","Rosters"].map(name=>path.join(profile,name));
  const [config,gameSettings,rosters]=dirs;
  const opts={"config-dir":config,"game-settings-dir":gameSettings,"rosters-dir":rosters,
    out:path.join(scratch,"companion"),confirm:true};
  const originals=[path.join(config,"GCPadNew.ini"),path.join(gameSettings,"GYQE01.ini"),
    path.join(config,"Profiles","GCPad","SmokePipe2.ini")];
  const relative=file=>path.relative(profile,file);
  const ports=[], pressed=new Set(), errors=[], {game}=kit;
  const summary={scope:"Offline macOS DSU on controller 1, pipe on controller 2",controller1PipeWrites:0};
  let before,installed,dsu,proc,exited,spawnError,stop=false;
  // Record each failure and continue, so cleanup never hides the first error.
  const attempt=async(step,run)=>{
    try {await run();}
    catch(error) {errors.push({step,reason:reason(error)});}
  };
  const cancel=()=>{stop=true;};
  process.once("SIGINT",cancel);
  process.once("SIGTERM",cancel);

  await attempt("run",async()=>{
    fs.mkdirSync(profile,{mode:0o700});
    kit.prepare(profile,kit.setup,ports,null);
    check(ports.length===2 && !fs.existsSync(path.join(profile,"inputs.dtm")),"Expected two pipes and no movie.");
    // The first FIFO stays present and unwritten. Even its close() would send a release frame.
    ports[0].set=ports[0].close=()=>{throw Error("Controller 1 tried to use its pipe.");};
    const home=path.join(scratch,"home"), temp=path.join(scratch,"tmp");
    fs.mkdirSync(home,{mode:0o700});
    fs.mkdirSync(temp,{mode:0o700});
    addPipeProfile(...originals);
    before=snapshot(dirs);
    companion.install(opts,kit);
    installed=snapshot(dirs);
    check(additions(before,installed).length===companionEntries,"Companion setup did not add exactly its own entries.");
    dsu=await kit.open(1);
    const port=Number(dsu.config["DSUClient.ini"].match(/RioPractice:127\.0\.0\.1:(\d+);/)?.[1]);
    check(!stop,"Cancelled.");
    const since=BigInt(Date.now())*1000000n;
    const launched=performance.now();
    const env={PATH:"/usr/bin:/bin:/usr/sbin:/sbin",HOME:home,CFFIXED_USER_HOME:home,TMPDIR:temp};
    proc=spawn("/usr/bin/sandbox-exec",["-p",sandboxPolicy(port),exe,
      ...companion.launchArgs(port),...kit.rioArgs({disc:o.disc,movie:null},profile)],
    {stdio:"ignore",cwd:scratch,env});
    exited=new Promise(resolve=>{
      proc.once("error",error=>{spawnError=error;resolve();});
      proc.once("exit",resolve);
    });
    const readHud=kit.hudReader(path.join(profile,"HudFiles","decoded.hud.json"));
    const stats=path.join(profile,"StatFiles","MarioSuperstarBaseball");
    const readFinal=kit.retryReader("Final",()=>companion.finalGame(stats,game.game,since));
    let started,changed,review;
    while (!stop) {
      const now=performance.now();
      if (spawnError) throw spawnError;
      check(proc.exitCode===null && proc.signalCode===null,"Rio exited before a verified DSU result.");
      if (started===undefined) {
        check(now-launched<20000,"Rio did not discover the loopback DSU pad.");
        if (!dsu.ready()) {await sleep(10);continue;}
        started=changed=now;
      }
      const hud=readHud(now);
      if (hud && game.observe(hud)) changed=now;
      if (game.phase && !game.open) {
        const final=readFinal(now);
        if (final) {
          review=game.verify(final);
          break;
        }
      }
      check(now-started<360000 && now-changed<(game.phase?18000:45000),
        "Offline DSU game timed out after "+(game.phase || "launch")+".");
      const [away,homePad]=kit.drive(game,3*(now-started)/1000,3*(now-changed)/1000);
      if (away[0]==="A" && game.open && game.half===0) pressed.add(game.events.length+1);
      dsu.update([away]);
      ports[1].set(homePad);
      await sleep(2);
    }
    check(review || !stop,"Cancelled.");
    check(review?.status==="VERIFIED","The nine-play game did not verify.");
    kit.verifyExecution({...review,script:kit.script});
    const controller1SwingPitches=checkDsuSwings(review,pressed);
    Object.assign(summary,{score:[review.away,review.home],pitches:review.events,phases:review.phases,
      controller1SwingPitches});
  });
  if (errors.length) summary.progress={lastPhase:game.phase || "launch",completedPitches:game.events.length};

  await attempt("stop Rio",async()=>{
    if (!proc?.pid || proc.exitCode!==null || proc.signalCode!==null) return;
    proc.kill("SIGTERM");
    const timer=setTimeout(()=>proc.kill("SIGKILL"),5000);
    try {await exited;} finally {clearTimeout(timer);}
  });
  await attempt("release controller 1",()=>dsu?.close());
  await attempt("release controller 2",()=>ports[1]?.close());
  if (installed) {
    await attempt("companion cleanup",()=>{
      const stopped=snapshot(dirs);
      summary.rioRewrites=originals.filter(file=>stopped.get(file)!==installed.get(file)).map(relative);
      const {removed}=companion.cleanup(opts);
      summary.companionEntriesRemoved=removed;
      const added=additions(before,installed), gone=additions(snapshot(dirs),stopped);
      check(removed===companionEntries && gone.length===removed && added.every(file=>gone.includes(file)),
        "Companion cleanup did not remove exactly its own entries.");
    });
    await attempt("original settings",()=>{
      const saved=snapshot(dirs);
      const lost=originals.filter(file=>!keepsSettings(before.get(file),saved.get(file))).map(relative);
      check(!lost.length,"Rio changed original settings in "+lost.join(", ")+".");
    });
  }
  await attempt("scratch removal",()=>fs.rmSync(scratch,{recursive:true,force:true}));
  process.off("SIGINT",cancel);
  process.off("SIGTERM",cancel);
  return {status:errors.length ? "STOPPED" : "VERIFIED",...summary,errors};
}

async function main() {
  const {values:o}=parseArgs({options:{source:{type:"boolean"},kit:{type:"string"},rio:{type:"string"},disc:{type:"string"}}});
  check(process.platform==="darwin" && Boolean(o.kit)!==Boolean(o.source) && o.rio && o.disc,
    "On macOS run with (--source or --kit ABSOLUTE_KIT) --rio ABSOLUTE_APP --disc ABSOLUTE_ISO.");
  const kit=o.source ? loadSource() : loadKit(o.kit), exe=inputs(o);
  return smoke(o,kit,exe);
}

if (require.main===module) main()
  .catch(error=>({status:"STOPPED",errors:[{step:"inputs",reason:reason(error)}]}))
  .then(summary=>{
    console.log(JSON.stringify(summary,null,2));
    if (summary.status==="VERIFIED") return;
    console.error("STOP:",summary.errors[0].reason);
    process.exitCode=2;
  });
module.exports={loadKit,sandboxPolicy,checkDsuSwings};
