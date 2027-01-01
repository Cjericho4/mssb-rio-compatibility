"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {execFileSync, spawn} = require("node:child_process");
const {createHash,randomUUID} = require("node:crypto");
const {parseArgs} = require("node:util");
const {setTimeout:sleep} = require("node:timers/promises");
const {compile, Session, experimental} = require("./plan.cjs");
const {halves} = require("../engine.js");

const speed = 3;
const setupHash = "569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87";
const defaultSetup = path.join(__dirname,"practice.txt");
const kitManifest = path.join(__dirname,"..","SHA256SUMS");
const maxPlanBytes = 512 * 1024;
const hash = data => createHash("sha256").update(data).digest("hex");
const neutral = ["",0.5];
const config = `[General]
ShowLag = False
ISOPaths = 0
[Analytics]
Enabled = False
PermissionAsked = True
[Interface]
ConfirmStop = False
UsePanicHandlers = False
OnScreenDisplayMessages = False
[Core]
EnableCheats = True
CPUThread = False
GFXBackend = Null
EmulationSpeed = ${speed}.0
SIDevice0 = 6
SIDevice1 = 6
SIDevice2 = 0
SIDevice3 = 0
[DSP]
Backend = No Audio Output
Volume = 0
[Movie]
PauseMovie = True
[Input]
BackgroundInput = True
`;

function controls(port) {
  return `[GCPad${port}]
Device = Pipe/0/player${port}
Buttons/A = \`Button A\`
Buttons/B = \`Button B\`
Buttons/Start = \`Button START\`
Main Stick/Left = \`Axis MAIN X -\`
Main Stick/Right = \`Axis MAIN X +\`
Main Stick/Down = \`Axis MAIN Y -\`
Main Stick/Up = \`Axis MAIN Y +\`
Main Stick/Dead Zone = 0
`;
}

function portFor(file) {
  execFileSync("mkfifo",["-m","600",file]);
  const fd = fs.openSync(file,fs.constants.O_RDWR | fs.constants.O_NONBLOCK);
  let last = "";
  function set([button,x]) {
    const command = "SET MAIN "+x+" 0.5\n"+["A","B","START"].map(b=>
      (b===button ? "PRESS " : "RELEASE ")+b+"\n").join("");
    if (command === last) return;
    fs.writeSync(fd,command);
    last = command;
  }
  return {set,close() { try {set(neutral);} finally {fs.closeSync(fd);} }};
}

function prepare(folder,setup,ports,movie,adapter) {
  for (const dir of ["Config","GameSettings"]) fs.mkdirSync(path.join(folder,dir));
  fs.writeFileSync(path.join(folder,"Config/Dolphin.ini"),config);
  fs.writeFileSync(path.join(folder,"GameSettings/GYQE01.ini"),"[Gecko]\n$Practice\n"+setup+"\n[Gecko_Enabled]\n$Practice\n");
  if (movie) {
    fs.writeFileSync(path.join(folder,"inputs.dtm"),movie,{flag:"wx",mode:0o600});
    return;
  }
  if (adapter) {
    for (const [name,data] of Object.entries(adapter.config))
      fs.writeFileSync(path.join(folder,"Config",name),data,{flag:"wx",mode:0o600});
    return;
  }
  fs.mkdirSync(path.join(folder,"Pipes"));
  fs.writeFileSync(path.join(folder,"Config/GCPadNew.ini"),controls(1)+controls(2));
  for (const n of [1,2]) ports.push(portFor(path.join(folder,"Pipes/player"+n)));
}

function rioArgs(options,dir) {
  const playback = options.movie ? ["-m",path.join(dir,"inputs.dtm")] : [];
  return ["-b","-u",dir,"-v","Null",...playback,"-e",path.resolve(options.disc)];
}

function launch(options,dir) {
  if (process.platform==="linux") return require("./linux.cjs").launch(options,dir);
  const args=rioArgs(options,dir);
  const exe=path.resolve(options.rio);
  if (process.platform==="win32")
    return spawn(exe,args,{stdio:"ignore",windowsHide:true,cwd:dir});
  const policy = '(version 1)(allow default)(deny network-outbound (remote ip "*:*"))(deny network-inbound (local ip "*:*"))';
  return spawn("/usr/bin/sandbox-exec",["-p",policy,exe,...args],{stdio:"ignore"});
}

// Times are emulated seconds since Rio's pitch-start HUD update, with DK pitching in this fixture.
function drive(game,age,elapsed) {
  const tapping = age%0.25 < 0.1;
  const tap = [tapping ? "A" : "",0.5];
  if (!game.phase) return [age >= 12 ? neutral : age%1 < 0.14 ? ["START",0.5] : tap,tap];
  if (game.half>=6) return [neutral,neutral];
  const side = game.half%2;
  const pads = [neutral,neutral];
  pads[1-side] = tap;
  if (!game.open) {
    if (elapsed<0.8) pads[side]=tap;
    return pads;
  }
  const {action} = game.open;
  // Give a live ball time to settle. Continuous throws can keep it in play indefinitely.
  if (elapsed>7) pads[1-side]=age%2<0.1 ? ["A",0.5] : neutral;
  if (action === "ball" && elapsed<2.45) pads[1-side]=["",1];
  if (action === "inside" && elapsed<2.45) {
    pads[1-side]=["",0];
    pads[side]=["",1];
  }
  if (action === "miss" && elapsed>=1.40 && elapsed<1.50) pads[side]=["A",0.5];
  if (action === "slap" && elapsed>=2.36 && elapsed<2.44) pads[side]=["A",0.5];
  if (action === "charge" && elapsed>=1.18 && elapsed<2.36) pads[side]=["A",0.5];
  if (action === "foul" && elapsed>=2.407 && elapsed<2.49) pads[side]=["A",0.5];
  if (action === "bunt" && elapsed<3.2) pads[side]=["B",0.5];
  return pads;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file,"utf8"));
}

// Rio can briefly lock, truncate or replace its JSON files between polls.
function retryReader(label,read) {
  let blockedAt;
  return now => {
    try {
      const value=read();
      blockedAt=undefined;
      return value;
    } catch(e) {
      if (!(e instanceof SyntaxError) && !["EBUSY","EPERM","EACCES","ENOENT"].includes(e.code)) throw e;
      blockedAt ??= now;
      if (now-blockedAt>=1000) throw Error(label+" remained unreadable ("+(e.code || "partial JSON")+")");
      return null;
    }
  };
}

function hudReader(file) {
  let last;
  function stamp() {
    const stat=fs.statSync(file,{throwIfNoEntry:false,bigint:true});
    return stat && [stat.ino,stat.mtimeNs,stat.ctimeNs,stat.size].join("/");
  }
  return retryReader("HUD",()=>{
    const before=stamp();
    if (!before || before===last) return null;
    const value=readJson(file);
    if (stamp()!==before) return null;
    last=before;
    return value;
  });
}

function finalReport(dir) {
  if (!fs.statSync(dir,{throwIfNoEntry:false})) return null;
  const files = fs.readdirSync(dir).filter(f=>/^decoded\..+\.json$/i.test(f));
  if (files.length>1) throw Error("More than one final report");
  return files.length ? readJson(path.join(dir,files[0])) : null;
}
function newProfile(target) {
  let dir;
  if (target===undefined) dir=fs.mkdtempSync(path.join(os.tmpdir(),"rio-plan-"));
  else {
    if (!path.isAbsolute(target) || !/^rio-plan-[a-z0-9-]+$/i.test(path.basename(target)))
      throw Error("Use an absolute path to a new temporary rio-plan-<name> directory.");
    dir=path.join(fs.realpathSync(path.dirname(target)),path.basename(target));
    fs.mkdirSync(dir,{mode:0o700});
  }
  const id=fs.lstatSync(dir,{bigint:true});
  function cleanup() {
    const current=fs.lstatSync(dir,{bigint:true});
    if (!current.isDirectory() || current.dev!==id.dev || current.ino!==id.ino)
      throw Error("Temporary profile changed. Cleanup stopped.");
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
  return {dir,cleanup};
}

async function waitForBoard(port,cancelled) {
  if (!/^\d+$/.test(port) || Number(port)<1024 || Number(port)>65535) throw Error("Expected a local PRSH port.");
  const deadline=performance.now()+60000;
  while (performance.now()<deadline) {
    if (cancelled()) throw Error("Cancelled");
    try {
      const res=await fetch("http://127.0.0.1:"+port+"/api/v1/state?key=score.1",{
        redirect:"error",signal:AbortSignal.timeout(750)
      });
      if (res.ok && typeof (await res.json())==="object") return;
    } catch {}
    await sleep(250);
  }
  throw Error("Local PRSH scoreboard was unavailable. No game started.");
}

async function play(options,plan,setup,borrowedProfile) {
  const {dir,cleanup}=borrowedProfile ?? newProfile(options["profile-dir"]);
  const hud = path.join(dir,"HudFiles/decoded.hud.json");
  const stats = path.join(dir,"StatFiles/MarioSuperstarBaseball");
  const readHud = hudReader(hud);
  const readFinal = retryReader("Final report",()=>finalReport(stats));
  const game = new Session(plan);
  const ports = [];
  let proc, stop, launchError, adapter;
  const cancel = () => { stop = true; };
  process.once("SIGINT",cancel);
  process.once("SIGTERM",cancel);
  if (process.send) {
    process.once("message",cancel);
    process.once("disconnect",cancel);
    process.channel?.unref();
  }
  try {
    if (options["profile-dir"]) {
      fs.mkdirSync(path.dirname(hud));
      fs.mkdirSync(stats,{recursive:true});
      console.log("Ready for a local HUD watcher.");
    }
    if (options["prsh-port"]) await waitForBoard(options["prsh-port"],()=>stop);
    if (!options.movie && process.platform==="win32") adapter=await require("./dsu.cjs").open();
    prepare(dir,setup,ports,options.movie,adapter);
    proc=launch(options,dir);
    proc.once("error",err=>{launchError=err;});
    const start = performance.now();
    let changed = start, tied=false;
    await sleep(800);
    for (;;) {
      if (launchError) throw launchError;
      proc.checkThermals?.();
      if (stop) throw Error("Cancelled");
      const now = performance.now();
      const age = (now-start)/1000;
      const row=readHud(now);
      if (row && game.observe(row)) {
        if (options["keep-hud"]) fs.appendFileSync(path.join(options.out,"hud.private.jsonl"),JSON.stringify(row)+"\n",{mode:0o600});
        changed = now;
        tied = game.half === 6 && row["Home Score"] === row["Away Score"] && !row["Previous Event"]?.RBI;
        if (game.open && game.open.step?.start === game.events.length)
          console.log(halves[game.half],game.open.step.id,"at pitch",game.events.length+1);
      }
      if (game.phase && !game.open) {
        const final = readFinal(now);
        if (final) {
          if (options.report) fs.writeFileSync(path.join(options.out,"decoded.private.json"), JSON.stringify(final)+"\n",{mode:0o600,flag:"wx"});
          return {result:game.verify(final),final};
        }
      }
      if (proc.exitCode !== null || proc.signalCode) throw Error("Rio exited before a verified finish");
      if (tied && now-changed > 6500) throw Error("Tied after three innings without a final report. Add a scoring play to the plan.");
      if (age>360 || (now-changed)>(game.phase?18000:45000)) throw Error("Stopped waiting after "+(game.phase || "launch"));
      if (!options.movie) {
        const state = drive(game,age*speed,(now-changed)*speed/1000);
        if (adapter) adapter.update(state);
        else ports.forEach((port,i)=>port.set(state[i]));
      }
      await sleep(2);
    }
  } catch (error) {
    error.progress = {
      lastPhase:game.phase || null,completedPitches:game.events.length,
      completedHalves:game.half,pendingAction:game.open?.action ?? null
    };
    throw error;
  } finally {
    try { await adapter?.close(); }
    finally {
      for (const port of ports) {
        try {port.close();} catch {}
      }
      if (proc?.pid && proc.exitCode===null && !proc.signalCode) {
        const done = new Promise(resolve=>proc.once("exit",resolve));
        if (proc.terminate) proc.terminate();
        else proc.kill("SIGTERM");
        const timer = setTimeout(()=>proc.kill("SIGKILL"),5000);
        await done;
        clearTimeout(timer);
      }
      process.off("SIGINT",cancel);
      process.off("SIGTERM",cancel);
      process.off("message",cancel);
      process.off("disconnect",cancel);
      cleanup?.();
    }
  }
}

// Repository only. A frozen bundle has no tools folder, and no other option needs one.
function finishTools() {
  if (fs.existsSync(kitManifest)) throw Error("--verify-prsh-finish requires a source checkout.");
  try {
    const {handoff}=require("../../tools/finish_handoff.cjs");
    const {watch}=require("../../tools/watch_prsh_finish.cjs");
    const {evaluate}=require("../../tools/prsh_finish.cjs");
    return {handoff,watch,evaluate};
  } catch {
    throw Error("--verify-prsh-finish needs the tools folder from the source repository.");
  }
}

// PRSH reads the profile until its board shows the final, so the handoff removes it instead of play().
async function playToBoard(options,plan,setup,{handoff,watch,evaluate},run=play) {
  const source={final:path.resolve(options.out,"decoded.private.json"),port:options["prsh-port"]};
  const {dir,cleanup}=newProfile(options["profile-dir"]);
  const waiting=new AbortController();
  const cancel=()=>waiting.abort();
  const events=["SIGINT","SIGTERM",...(process.send ? ["message","disconnect"] : [])];
  // These outlast play()'s own handlers, and a second Ctrl-C must not skip cleanup.
  for (const event of events) process.on(event,cancel);
  let final;
  try {
    const {game,board}=await handoff({
      async play() {
        const played=await run(options,plan,setup,{dir});
        final=played.final;
        return played.result;
      },
      readBoard:signal=>watch(source,evaluate,{waitMs:10000,signal}),
      cleanup,
      signal:waiting.signal
    });
    return {result:game,final,board:{...board,cancelled:waiting.signal.aborted}};
  } finally {
    for (const event of events) process.off(event,cancel);
  }
}

// The gameplay receipt stands on its own. An unverified board has no score to report.
function reportBoard({status,score,cancelled},save) {
  console.log("PRSH finish",status);
  const receipt={format:"mssb-board-review-v1",status,cancelled};
  if (status==="VERIFIED") receipt.score=score;
  else process.exitCode=1;
  save("board-review.json",receipt);
}

// The official Windows binary has no file or product version resource.
const windowsHash="b2a5927950c714f61725ef5f31f78e2c68b776c93f18ccdd764fcc86f449b7b1";
function windowsRelease(file,digest,tasks) {
  const rio=/^Project ?Rio\.exe$/i;
  if (!rio.test(path.win32.basename(file)) || digest!==windowsHash)
    throw Error("Use the official Windows 2.3.2 Project Rio.exe.");
  if (/^"Project ?Rio\.exe"/im.test(tasks))
    throw Error("Close Rio before starting a practice run.");
}

function movieMetadata(movie,planBytes) {
  return {
    runId:randomUUID(),protocol:"rio-dtm-2p-v1",
    inputHash:hash(movie),configHash:hash(config),planHash:hash(planBytes)
  };
}

function readPlan(file,options) {
  if (!file) throw Error("Use --plan with a saved plan JSON file.");
  let bytes;
  try {
    const stat=fs.statSync(file);
    if (stat.isFile() && stat.size<=maxPlanBytes) bytes=fs.readFileSync(file);
  } catch {
    throw Error("Cannot read the plan file. Check the path and access.");
  }
  if (!bytes || bytes.length>maxPlanBytes) throw Error("Choose a plan JSON file up to 512 KB.");
  let input;
  try { input=JSON.parse(bytes.toString("utf8")); }
  catch { throw Error("Cannot parse the plan JSON. Save the plan again."); }
  return {bytes,plan:compile(input,options)};
}

function readSetup(file,optional=false) {
  let setup;
  try { setup=fs.readFileSync(file,"utf8"); }
  catch (error) {
    if (optional && error.code==="ENOENT") return;
    throw Error("Cannot read the practice setup. Check runner/practice.txt or the file given with --setup.");
  }
  setup=setup.replaceAll("\r\n","\n");
  if (hash(setup)!==setupHash) throw Error("Practice setup does not match this controller fixture.");
  return setup;
}

async function main() {
  let o;
  try {
    ({values:o}=parseArgs({options:{
      plan:{type:"string"},disc:{type:"string"},rio:{type:"string"},out:{type:"string"},
      "linux-image":{type:"string"},"linux-extra":{type:"string"},
      setup:{type:"string"},check:{type:"boolean"},report:{type:"boolean"},
      "keep-hud":{type:"boolean"},"profile-dir":{type:"string"},"prsh-port":{type:"string"},
      "verify-prsh-finish":{type:"boolean"},experimental:{type:"boolean"}
    }}));
  } catch {
    throw Error("Invalid command options. Use --check --plan FILE, or see runner/README.md for launch options.");
  }
  if (o["verify-prsh-finish"] && (o.check || !o.report || !o["profile-dir"] || !o["prsh-port"]))
    throw Error("Use --verify-prsh-finish with --report, --profile-dir and --prsh-port, and without --check.");
  if (o["prsh-port"] && !o["profile-dir"]) throw Error("Use --profile-dir with --prsh-port.");
  const finish=o["verify-prsh-finish"] ? finishTools() : null;
  const {bytes:planBytes,plan}=readPlan(o.plan,{experimental:o.experimental});
  require("./sequence.cjs").preflight(plan);
  if (o.check) {
    const bundled=fs.existsSync(kitManifest);
    const checked=readSetup(o.setup ?? defaultSetup,!bundled && o.setup===undefined);
    if (bundled && o.setup!==undefined) readSetup(defaultSetup);
    console.log(checked===undefined ?
      "Practice setup absent. Plan check only." : "Practice setup checksum matches.");
  }
  const {buildMovie,homerExpected}=require("./contact.cjs");
  o.movie=buildMovie(plan,setupHash);
  const playback=o.movie ? movieMetadata(o.movie,planBytes) : null;
  const homer=playback?.inputHash===homerExpected ? require("./check-homer.cjs") : null;
  if (homer && playback.planHash!==homer.planHash)
    throw Error("Use the unchanged plans/experimental-homer.json for the solo home run replay.");
  const script = plan.script.map(row=>row.map(item=>item.id));
  console.log("Three innings · offline controller practice ·",script.flat().length,script.flat().length===1?"play":"plays");
  console.log(playback ? "Deterministic controller movie · SHA-256 "+playback.inputHash : "Live controller timing · no movie");
  script.forEach((row,i)=>console.log(halves[i],row.join(" → ") || "finish half"));
  const trials=script.flat().filter(id=>experimental.has(id));
  if (trials.length) console.log("Experimental input, result not guaranteed:",trials.join(", "));
  if (plan.separate.length) console.log("Separate checks excluded:",plan.separate.join(", "));
  if (!script.flat().includes("forced-run"))
    console.log("No guaranteed run. A tied game may need extra innings. The runner stops after three.");
  if (playback && o.check) {
    console.log("Saved plan · SHA-256",playback.planHash);
    console.log("Emulation settings · SHA-256",playback.configHash);
    if (homer) console.log("Experimental solo home run replay.");
    else console.log(playback.planHash===require("./repeat.cjs").planHash ?
      "Plan matches the contact reference." :
      "Practice only. Use the unchanged plans/contact.json for the contact reference.");
  }
  if (o.check) return;
  if (!o.rio || !o.disc || !o.out) throw Error("Use --rio <app, exe or extracted folder> --disc <US ISO> --out <new directory>.");
  if (process.platform==="linux") {
    require("./linux.cjs").check(o);
  } else if (process.platform==="darwin") {
    if (path.extname(o.rio)===".app") o.rio=path.join(o.rio,"Contents/MacOS/ProjectRio");
    if (path.basename(o.rio)!=="ProjectRio" || !fs.statSync(o.rio).isFile()) throw Error("Select ProjectRio.app");
    if (execFileSync("/usr/bin/plutil",["-extract","CFBundleShortVersionString","raw",path.resolve(o.rio,"../../Info.plist")],{encoding:"utf8"}).trim()!=="2.3.2")
      throw Error("Use Project Rio 2.3.2.");
    if (execFileSync("ps",["-A","-o","comm="],{encoding:"utf8"}).split("\n").some(line=>path.basename(line.trim())==="ProjectRio"))
      throw Error("Close Rio before starting a practice run.");
  } else if (process.platform==="win32") {
    const exe=fs.realpathSync(o.rio);
    const tasks=execFileSync(path.join(process.env.SystemRoot,"System32","tasklist.exe"),["/FI","IMAGENAME eq Project*","/FO","CSV","/NH"],
      {encoding:"utf8",windowsHide:true,timeout:10000});
    windowsRelease(exe,hash(fs.readFileSync(exe)),tasks);
    o.rio=exe;
  } else {
    throw Error("Use macOS, Linux or Windows.");
  }
  const fd = fs.openSync(o.disc,"r");
  const code = Buffer.alloc(6);
  try {fs.readSync(fd,code,0,6,0);} finally {fs.closeSync(fd);}
  if (code.toString()!=="GYQE01") throw Error("Choose the US GYQE01 ISO.");
  const setup=readSetup(o.setup ?? defaultSetup);
  fs.mkdirSync(o.out,{mode:0o700});
  const save = (name,data) => fs.writeFileSync(path.join(o.out,name),JSON.stringify(data,null,2)+"\n",{flag:"wx",mode:0o600});
  let receipt, board;
  const execution={platform:process.platform,runId:playback?.runId ?? randomUUID(),planHash:hash(planBytes),
    configHash:hash(config),transport:playback?"movie":process.platform==="win32"?"dsu-loopback":"pipes"};
  try {
    const played=await (finish ? playToBoard(o,plan,setup,finish) : play(o,plan,setup));
    const {result,final}=played;
    board=played.board;
    receipt={...result,script,setupHash,speed,execution,comparison:require("./measure.cjs").measure(final)};
    if (execution.transport==="dsu-loopback") receipt.source="offline Rio · two local DSU controllers";
    if (playback) {
      receipt.source="offline Rio · two-controller movie";
      receipt.playback=playback;
      if (homer) homer.verifyReplay(receipt);
      else save("repeat.json",require("./repeat.cjs").createRun(playback,receipt,final));
    }
  } catch(e) {
    save("review.json",{format:"mssb-controller-run-v1",status:"STOPPED",script,setupHash,speed,execution,
      ...(playback ? {playback} : {}),
      progress:e.progress,reason:e.code ? "Controller or filesystem error" : e.message});
    throw e;
  }
  save("review.json",receipt);
  console.log(receipt.status,receipt.away+"–"+receipt.home,receipt.events+" pitches",receipt.phases+" HUD updates");
  if (homer && receipt.reason) console.log(receipt.reason);
  for(const row of receipt.observations) console.log(row.half,row.id,row.status,row.result || row.reason);
  if(receipt.status!=="VERIFIED") process.exitCode=1;
  if (board) reportBoard(board,save);
}
if (require.main===module) main().catch(e=>{
  console.error("STOP:",e.code ? "Controller or filesystem error. Check the paths and access." : e.message);
  process.exitCode=2;
});
module.exports={drive,prepare,rioArgs,retryReader,hudReader,movieMetadata,windowsRelease,newProfile,
  finishTools,playToBoard,reportBoard,configHash:hash(config)};
