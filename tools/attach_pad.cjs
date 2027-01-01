"use strict";

const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const {createHash,randomUUID}=require("node:crypto");
const {isDeepStrictEqual:equal,parseArgs}=require("node:util");
const {setTimeout:sleep}=require("node:timers/promises");

const sha=data=>createHash("sha256").update(data).digest("hex");
const check=(ok,message)=>{if(!ok) throw Error(message);};
const stat=file=>fs.lstatSync(file,{bigint:true,throwIfNoEntry:false});
const fresh=(file,data)=>fs.writeFileSync(file,data,{flag:"wx",mode:0o600});
const json=data=>JSON.stringify(data,null,2)+"\n";
const roots=["config-dir","game-settings-dir","rosters-dir"];
const roles=["away","home"];
const rosterNames=["Practice Away.json","Practice Home.json"];
const revision="GYQE01r0.ini";
const sourceDigest="2077e291fa01f5ba423cf958f9db27e563f1f9c4faf5aa74fef1d82a8baa79c3";
const limit=16*1024*1024;
const stamp=s=>s && [s.dev,s.ino,s.mtimeNs,s.ctimeNs,s.size].join("/");
const identity=s=>[s.dev,s.ino].join("/");
const pathUnder=(dir,file)=>file===dir || file.startsWith(dir+path.sep);

function directory(dir) {
  check(typeof dir==="string" && path.isAbsolute(dir) && stat(dir)?.isDirectory(),"Supply an existing absolute directory.");
  return fs.realpathSync(dir);
}

function output(dir,protectedDirs) {
  check(typeof dir==="string" && path.isAbsolute(dir),"Supply an absolute new output directory.");
  const file=path.join(directory(path.dirname(dir)),path.basename(dir));
  check(!protectedDirs.some(root=>pathUnder(root,file)),"Keep output outside the Rio directories.");
  fs.mkdirSync(file,{mode:0o700});
  return file;
}

function readStable(file,maximum=limit) {
  const before=stat(file);
  if (!before) return;
  check(before.isFile() && before.size<=BigInt(maximum),"Expected a regular game evidence or companion file within the size limit.");
  const fd=fs.openSync(file,fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    if (stamp(fs.fstatSync(fd,{bigint:true}))!==stamp(before)) return;
    const bytes=Buffer.alloc(Number(before.size));
    let read=0;
    while (read<bytes.length) {
      const count=fs.readSync(fd,bytes,read,bytes.length-read,null);
      if (!count) return;
      read+=count;
    }
    if (stamp(stat(file))===stamp(before)) return {bytes,stamp:stamp(before),mtimeNs:before.mtimeNs};
  } finally { fs.closeSync(fd); }
}

function companion(file) {
  const data=readStable(file,16384);
  check(data,"Missing or unstable companion file.");
  return JSON.parse(data.bytes.toString("utf8"));
}

function controllerRoots(o) {
  const roster=o["rosters-dir"];
  check(typeof roster==="string" && path.isAbsolute(roster) && path.basename(roster)==="Rosters",
    "Select the exact absolute Rio Rosters directory.");
  const dirs={
    "config-dir":directory(o["config-dir"]),
    "game-settings-dir":directory(o["game-settings-dir"]),
    "rosters-dir":stat(roster) ? directory(roster) : path.join(directory(path.dirname(roster)),"Rosters")
  };
  check(path.basename(dirs["game-settings-dir"])==="GameSettings" &&
    path.basename(dirs["rosters-dir"])==="Rosters","Select the exact Rio GameSettings and Rosters directories.");
  return dirs;
}

function preflight(dirs) {
  const config=dirs["config-dir"];
  const entries=[
    [path.join(config,"Profiles"),true],
    [path.join(config,"Profiles","GCPad"),true],
    ...rosterNames.map(name=>[path.join(dirs["rosters-dir"],name),false])
  ];
  for (const [file,isDirectory] of entries) {
    const entry=stat(file);
    check(!entry || (isDirectory ? entry.isDirectory() : entry.isFile()),"A controller or roster path is not a regular file or directory.");
  }
  const base=stat(path.join(config,"GCPadNew.ini"));
  return {
    scope:"Controller and roster path metadata only",
    savedControllerFile:Boolean(base?.isFile() && base.size>0n),
    revisionOverlayFree:!stat(path.join(dirs["game-settings-dir"],revision)),
    rostersDirectory:stat(dirs["rosters-dir"])?"existing":"missing",
    rosters:Object.fromEntries(rosterNames.map(name=>[name,stat(path.join(dirs["rosters-dir"],name))?"existing":"missing"]))
  };
}

function install(o,kit) {
  const dirs=controllerRoots(o), status=preflight(dirs);
  check(status.savedControllerFile,"Rio needs an existing nonempty GCPadNew.ini for its temporary game override.");
  check(status.revisionOverlayFree,"The revision-specific game settings file is occupied. Use an existing mapped pad or stop.");
  const out=output(o.out,Object.values(dirs));
  const name="RioPractice-"+randomUUID();
  const journal=path.join(out,"additions.jsonl");
  fresh(journal,JSON.stringify({dirs,name})+"\n");
  const append=entry=>fs.appendFileSync(journal,JSON.stringify(entry)+"\n",{flush:true});
  const create=(key,relative,make,data)=>{
    const file=path.join(dirs[key],relative);
    append({key,relative,pending:true});
    make(file);
    append({key,relative,id:identity(stat(file)),...(data!==undefined && {hash:sha(data)})});
  };
  const mkdir=(key,relative)=>create(key,relative,folder=>fs.mkdirSync(folder,{mode:0o700}));
  const add=(key,relative,data)=>create(key,relative,file=>fresh(file,data),data);
  if (status.rostersDirectory==="missing") mkdir("rosters-dir",".");
  for (const relative of ["Profiles",path.join("Profiles","GCPad")]) {
    const folder=path.join(dirs["config-dir"],relative);
    if (!stat(folder)) mkdir("config-dir",relative);
    check(stat(folder)?.isDirectory(),"Expected a normal controller profiles directory.");
  }
  const generated=path.join(out,"generated-rosters");
  kit.rosters(generated,true);
  for (const roster of rosterNames) {
    if (status.rosters[roster]==="missing") add("rosters-dir",roster,fs.readFileSync(path.join(generated,roster)));
  }
  const map=kit.configuration(1,1)["GCPadNew.ini"].replace(/^\[GCPad1\]/,"[Profile]");
  add("config-dir",path.join("Profiles","GCPad",name+".ini"),map);
  add("game-settings-dir",revision,"[Controls]\nPadProfile1 = "+name+"\n");
  return {scope:"Temporary controller additions",rosters:Object.fromEntries(
    Object.entries(status.rosters).map(([key,value])=>[key,value==="missing"?"added":"existing"])),
    next:"Use monitor to obtain the local pad port. Launch Rio yourself."};
}

function cleanup(o) {
  check(o.confirm===true,"Close Rio and explicitly confirm cleanup.");
  const dirs=controllerRoots(o), out=directory(o.out);
  const log=readStable(path.join(out,"additions.jsonl"),16384);
  check(log,"Missing or unstable setup journal.");
  const lines=log.bytes.toString("utf8").split("\n");
  const incompleteJournal=Boolean(lines.pop());
  const [header,...entries]=lines.map(line=>JSON.parse(line));
  check(roots.every(key=>header?.dirs?.[key]===dirs[key]) &&
    /^RioPractice-[0-9a-f-]{36}$/.test(header.name),"Setup journal does not identify these directories.");
  const profile=path.join("Profiles","GCPad",header.name+".ini");
  const eligible={
    "config-dir":new Map([["Profiles",false],[path.join("Profiles","GCPad"),false],[profile,true]]),
    "game-settings-dir":new Map([[revision,true]]),
    "rosters-dir":new Map([[".",false],...rosterNames.map(name=>[name,true])])
  };
  const unconfirmed=new Set();
  const verified=entries.map(({key,relative,id,hash,pending})=>{
    const isFile=eligible[key]?.get(relative);
    check(typeof isFile==="boolean","Unexpected setup journal entry.");
    const file=path.join(dirs[key],relative);
    if (pending===true) {
      check(id===undefined && hash===undefined,"Unexpected setup journal entry.");
      unconfirmed.add(file);
      return null;
    }
    check(pending===undefined && typeof id==="string" && isFile===Boolean(hash),"Unexpected setup journal entry.");
    unconfirmed.delete(file);
    const entry=stat(file);
    if (!entry) return null;
    check(identity(entry)===id && (isFile ? entry.isFile() : entry.isDirectory()) &&
      fs.realpathSync(file)===file,"An addition has changed. Cleanup stopped before removal.");
    if (isFile) {
      const original=readStable(file,16384);
      check(original && sha(original.bytes)===hash,"An addition has changed. Cleanup stopped before removal.");
    }
    return {file,isFile,id};
  }).filter(Boolean).filter(entry=>!unconfirmed.has(entry.file));
  let removed=0;
  for (const {file,isFile,id} of verified.reverse()) {
    check(stat(file) && identity(stat(file))===id,"An addition changed during cleanup.");
    if (isFile) fs.unlinkSync(file);
    else {
      try { fs.rmdirSync(file); }
      catch (error) {
        if (error.code==="ENOTEMPTY" || error.code==="EEXIST") continue;
        throw error;
      }
    }
    removed++;
  }
  return {scope:"Verified setup additions only",removed,...(unconfirmed.size>0 && {unconfirmed:unconfirmed.size}),
    ...(incompleteJournal && {incompleteJournal})};
}

function launchArgs(port) {
  return [
    "DualShockUDPClient.Server.Enabled=True","DualShockUDPClient.Server.Entries=RioPractice:127.0.0.1:"+port+";",
    "DualShockUDPClient.Server.IPAddress=","DualShockUDPClient.Server.Port=0",
    "Dolphin.Input.BackgroundInput=True","Dolphin.Core.SIDevice0=6","Dolphin.General.UseDiscordPresence=False",
    "Dolphin.NetPlay.TraversalChoice=direct","Dolphin.NetPlay.UseIndex=False","Dolphin.NetPlay.UseUPNP=False",
    "Dolphin.NetPlay.SyncSaves=False","Dolphin.NetPlay.WriteSaveData=False"
  ].flatMap(setting=>["-C",setting]);
}

const positionNames=["P","C","1B","2B","3B","SS","LF","CF","RF"];
const rosterKeys=["Home","Away"].flatMap(side=>Array.from({length:9},(_,i)=>side+" Roster "+i));
const runnerKeys=["Runner Batter","Runner 1B","Runner 2B","Runner 3B"];
const eventKeys=["Event Num","Inning","Half Inning","Balls","Strikes","Outs","Num Outs During Play",
  "Star Chance","Pitcher Stamina","Chemistry Links on Base","Pitcher Roster Loc","Batter Roster Loc","Catcher Roster Loc",
  "Away Score","Home Score","Away Stars","Home Stars","RBI","Dead Ball Reason","Result of AB"];
const gameplayKeys=[
  "Version","GameID","TagSetID","Loaded from HUD","StadiumID","Game Hash","Code Hash","Netplay",
  "Innings Selected","Innings Played","Quitter Team","First Batting Team","Star Skills On","Mercy On", ...eventKeys,
  ...["Home","Away"].flatMap(side=>["Logo","CPU Level","Batter Roster Loc","Port"].map(field=>side+" "+field))
];
const runnerFields=["Runner Roster Loc","Runner Char Id","Runner Initial Base","Runner Result Base","Out Type","Out Location","Steal"];
const fielderFields=["Fielder Roster Location","Fielder Position","Fielder Character","Fielder Action","Fielder Jump",
  "Fielder Swap","Fielder Manual Selected","Fielder Position - X","Fielder Position - Y","Fielder Position - Z","Fielder Bobble"];
const contactFields=["Type of Contact","Charge Power Up","Charge Power Down","Star Swing Five-Star","Input Direction - Stick",
  "Input Direction - Push/Pull","Frame of Swing Upon Contact","Ball Power","Vert Angle","Horiz Angle","Contact Absolute",
  "Contact Quality","RNG1","RNG2","RNG3","Ball Velocity - X","Ball Velocity - Y","Ball Velocity - Z","Ball Contact Pos - X",
  "Ball Contact Pos - Z","Ball Landing Position - X","Ball Landing Position - Y","Ball Landing Position - Z","Ball Hang Time",
  "Ball Max Height","Contact Result - Primary","Contact Result - Secondary"];
const pitchFields=["Pitcher Team Id","Pitcher Char Id","Pitch Type","Charge Type","Star Pitch","Pitch Speed",
  "Ball Position - Strikezone","In Strikezone","Bat Contact Pos - X","Bat Contact Pos - Z","DB","Type of Swing"];
const batterStats=["At Bats","Hits","Singles","Doubles","Triples","Homeruns","Successful Bunts","Sac Flys","Strikeouts",
  "Walks (4 Balls)","Walks (Hit)","RBI","Bases Stolen","Star Hits"];
const defenseStats=["Batters Faced","Runs Allowed","Earned Runs","Batters Walked","Batters Hit","Hits Allowed","HRs Allowed",
  "Pitches Thrown","Stamina","Was Pitcher","Strikeouts","Star Pitches Thrown","Big Plays","Outs Pitched"];

function shape(value,fields,nested={}) {
  if (value===null) return null;
  check(record(value),"Invalid gameplay object.");
  const safe={};
  for (const key of fields) {
    if (!Object.hasOwn(value,key)) continue;
    const field=value[key];
    check(field===null || ["boolean","number","string"].includes(typeof field),"Invalid gameplay field type.");
    safe[key]=field;
  }
  for (const [key,project] of Object.entries(nested))
    if (Object.hasOwn(value,key)) safe[key]=project(value[key]);
  return safe;
}

function arrayOf(value,project) {
  check(Array.isArray(value),"Invalid gameplay array.");
  return value.map(project);
}

const rosterShape=row=>shape(row,["Team","RosterID","CharID","Superstar","Captain","Fielding Hand","Batting Hand","Fielding Position"],
  {"Offensive Stats":stats=>shape(stats,batterStats),
    "Defensive Stats":stats=>shape(stats,defenseStats,Object.fromEntries(
      ["Batters Per Position","Batter Outs Per Position","Outs Per Position"].map(key=>
        [key,counts=>arrayOf(counts,count=>shape(count,positionNames))])))});
const rostersShape=Object.fromEntries(rosterKeys.map(key=>[key,rosterShape]));
const runnersShape=Object.fromEntries(runnerKeys.map(key=>[key,runner=>shape(runner,runnerFields)]));
const fieldersShape=Object.fromEntries(["First Fielder","Second Fielder"].map(key=>[key,row=>shape(row,fielderFields)]));
const eventShape=row=>shape(row,eventKeys,{...runnersShape,
  Pitch:pitch=>shape(pitch,pitchFields,{Contact:contact=>shape(contact,contactFields,fieldersShape)})});

function gameData(bytes) {
  const data=JSON.parse(bytes.toString("utf8"));
  check(record(data),"Expected a Rio game JSON object.");
  return shape(data,gameplayKeys,{
    ...runnersShape,...rostersShape,
    "Previous Event":eventShape,
    Events:events=>arrayOf(events,eventShape),
    "Character Game Stats":rows=>shape(rows,[],rostersShape),
    "Gecko Code Versions":versions=>versions===null ? null : arrayOf(versions,version=>{
      check(Number.isSafeInteger(version),"Invalid gameplay code version.");
      return version;
    })
  });
}

function newHud(file,baseline,since=0n) {
  const current=stat(file);
  if (!current || stamp(current)===baseline) return;
  const stable=readStable(file);
  if (!stable || stable.stamp===baseline) return;
  check(stable.mtimeNs>=since,"HUD write predates arming.");
  return {stamp:stable.stamp,data:gameData(stable.bytes)};
}

function finalGame(dir,id,since) {
  check(/^[1-9a-f][0-9a-f]{0,12}$/i.test(id),"Expected the admitted Rio game ID.");
  if (!stat(dir)) return;
  check(stat(dir).isDirectory(),"Expected the Rio game results directory.");
  const ending="_"+id.toLowerCase()+".json";
  const files=fs.readdirSync(dir).filter(name=>name.startsWith("decoded.") && name.toLowerCase().endsWith(ending))
    .map(name=>path.join(dir,name)).filter(file=>{
      const s=stat(file);
      return s?.isFile() && s.mtimeNs>=since;
    });
  check(files.length<=1,"Multiple new finals match this game.");
  const result=files.length && readStable(files[0]);
  if (result) {
    const data=gameData(result.bytes);
    check(data.GameID===id,"Final game ID disagrees with the admitted game.");
    return data;
  }
}

const planFor=(o,kit)=>kit.planBytes ?? readStable(path.resolve(o.plan ?? ""),512*1024)?.bytes;

function pairReceipt(o,kit) {
  const dir=o["rosters-dir"];
  check(roles.includes(o.side),"Select away or home.");
  check(typeof dir==="string" && path.basename(dir)==="Rosters","Select the exact absolute Rio Rosters directory.");
  return {format:"rio-pad-pair-v1",side:o.side,planHash:kit.planHash,rosters:kit.rosters(directory(dir)),runtime:kit.runtime};
}

function checkPair(o,kit) {
  const local=pairReceipt(o,kit), peer=companion(path.resolve(o.peer ?? "")), keys=Object.keys(local);
  check(only(peer,keys) && peer.format===local.format,"Expected an unedited pair receipt from the other computer.");
  check(peer.side===roles[1-roles.indexOf(local.side)],"Both computers need opposite sides. Use the other computer's receipt.");
  const different=keys.filter(key=>key!=="side" && !equal(peer[key],local[key]));
  check(!different.length,"The other computer has a different "+different.join(", ")+". Use the same source revision and original rosters.");
  return {scope:"Matching source, plan, rosters and opposite sides only",side:local.side,runtime:local.runtime};
}

async function monitor(o,kit) {
  if (kit.runtime) checkPair(o,kit);
  check(path.isAbsolute(o.hud ?? "") && path.basename(o.hud)==="decoded.hud.json" &&
    path.basename(path.dirname(o.hud))==="HudFiles","Select the exact Rio decoded HUD path.");
  check(path.isAbsolute(o["stats-dir"] ?? "") && path.basename(o["stats-dir"])==="MarioSuperstarBaseball" &&
    path.basename(path.dirname(o["stats-dir"]))==="StatFiles","Select the exact MarioSuperstarBaseball results directory.");
  const hud=path.join(directory(path.dirname(o.hud)),"decoded.hud.json");
  const stats=path.join(directory(path.dirname(o["stats-dir"])),"MarioSuperstarBaseball");
  const baseline=stat(hud);
  check(!baseline || baseline.isFile(),"Expected a regular Rio HUD file.");
  const out=output(o.out,[path.dirname(hud),path.dirname(stats)]);
  const bytes=planFor(o,kit);
  check(bytes,"Choose the original nine-play plan.");
  const pad=new kit.LocalPad(o.side,bytes);
  const dsu=await kit.open(1);
  const file=name=>path.join(out,name);
  const since=BigInt(Date.now())*1000000n;
  const started=performance.now();
  let last=stamp(baseline), armedSince=0n, stop=false;
  const cancel=()=>{stop=true;};
  process.once("SIGINT",cancel);
  process.once("SIGTERM",cancel);
  const checkIdleHud=()=>{
    const current=stamp(stat(hud));
    check(current===last || current===undefined,"HUD changed before arming.");
  };
  const getHud=kit.retryReader("HUD",()=>newHud(hud,last,armedSince));
  const getFinal=kit.retryReader("Final",()=>finalGame(stats,pad.session.game,since));
  try {
    const port=Number(dsu.config["DSUClient.ini"].match(/RioPractice:127\.0\.0\.1:(\d+);/)[1]);
    check(Number.isInteger(port) && port>0 && port<65535,"Invalid local DSU port.");
    fresh(file("ready.json"),json({side:pad.side,planHash:kit.planHash,port,rioArgs:launchArgs(port)}));
    console.log("Pad is neutral. Use the private launch arguments and verify the lobby and both screens before arming.");
    while (!stop) {
      const now=performance.now();
      if (pad.stage==="idle" || pad.stage==="opening")
        check(!stat(file("peer.json")),"Unexpected peer confirmation before the opening pitch.");
      if (pad.stage==="idle") {
        checkIdleHud();
        check(now-started<900000,"Pad was never armed.");
        if (stat(file("arm.json"))) {
          const ack=companion(file("arm.json"));
          check(ack.side===pad.side && ack.planHash===kit.planHash && ack.unlisted===true &&
            ack.noGameMode===true && ack.threeInnings===true && ack.readyAtPlate===true && dsu.ready(),
          "Check the private lobby, plan and connected pad before arming.");
          // File times can trail Date.now, so take the boundary from a new file.
          // Checking the HUD after it catches earlier writes that share its timestamp.
          fresh(file("armed"),"");
          armedSince=stat(file("armed")).mtimeNs;
          checkIdleHud();
          pad.arm(now);
          dsu.update([pad.input(now)]);
          console.log("ARMED",pad.side);
        }
        await sleep(20);
        continue;
      }
      const row=getHud(now);
      if (row) {
        last=row.stamp;
        if (pad.observe(row.data,now)) {
          fs.appendFileSync(file("hud.projected.jsonl"),
            JSON.stringify({...row.data,GameID:pad.gameIDHash})+"\n",{mode:0o600});
          if (pad.stage==="compare") {
            fresh(file("opening.json"),json(pad.opening()));
            console.log("First pitch complete. Compare the opening files.");
          }
        }
      }
      if (pad.stage==="compare" && stat(file("peer.json"))) {
        pad.confirm(companion(file("peer.json")),now);
        console.log("CONFIRMED",pad.side);
      }
      dsu.update([pad.input(now)]);
      if (pad.stage==="done") {
        const final=getFinal(now);
        if (final) {
          const review=pad.verify(final);
          fresh(file("final.projected.json"),json({...final,GameID:pad.gameIDHash}));
          fresh(file("review.json"),json(review));
          return review.status;
        }
        check(now-pad.changed<30000,"No new final report for the admitted game.");
      }
      await sleep(4);
    }
    throw Error("Cancelled.");
  } finally {
    await dsu.close();
    process.off("SIGINT",cancel);
    process.off("SIGTERM",cancel);
  }
}

function evidence(file,lines=false) {
  const data=readStable(file);
  check(data?.bytes.length,"Missing or unstable game evidence.");
  const text=data.bytes.toString("utf8").replace(/^\uFEFF/,"").trimEnd();
  return lines?text.split(/\r?\n/).map(line=>JSON.parse(line)):JSON.parse(text);
}

const record=row=>row && typeof row==="object" && !Array.isArray(row);
const only=(row,keys)=>record(row) && Object.keys(row).every(key=>keys.includes(key));
const same=(a,b,keys)=>keys.every(key=>a?.[key]!==undefined && a[key]===b?.[key]);
const boardRowKeys=["key","game","id","half","board","resultsScreenSeen"];
const boardNumbers={inning:[1,3],outs:[0,3],balls:[0,4],strikes:[0,3],
  batter_roster_index:[0,8],pitcher_roster_index:[0,8],score_left:[0,Infinity],score_right:[0,Infinity],
  home_team:[1,2]};
const boardBases=["cbRioRunnerOn1","cbRioRunnerOn2","cbRioRunnerOn3"];
const boardKeys=[...Object.keys(boardNumbers),...boardBases,"half_inning","positions"];

function boardSample(board,event,field,phase,after) {
  if (board===null) return;
  check(only(board,boardKeys),"Unknown or private board field at "+phase+".");
  const reversed=board.home_team===1;
  const expected={
    inning:event.Inning,half_inning:event["Half Inning"]?"Bottom":"Top",outs:event.Outs,balls:event.Balls,strikes:event.Strikes,
    batter_roster_index:event["Batter Roster Loc"],pitcher_roster_index:event["Pitcher Roster Loc"],
    score_left:event[reversed?"Home Score":"Away Score"],score_right:event[reversed?"Away Score":"Home Score"],
    cbRioRunnerOn1:Boolean(event["Runner 1B"]),cbRioRunnerOn2:Boolean(event["Runner 2B"]),cbRioRunnerOn3:Boolean(event["Runner 3B"])
  };
  for (const [key,value] of Object.entries(board)) {
    if (key==="positions") {
      const sideOrder=reversed?field.slice(9).concat(field.slice(0,9)):field;
      check(Array.isArray(value) && value.length===18 && value.every((pos,i)=>pos===null || pos===sideOrder[i]),
        "Board positions disagree with the admitted HUD at "+phase+".");
      continue;
    }
    const range=boardNumbers[key];
    const valid=range ? Number.isSafeInteger(value) && value>=range[0] && value<=range[1] :
      boardBases.includes(key) ? typeof value==="boolean" : ["Top","Bottom"].includes(value);
    if (value===null && key!=="home_team") continue;
    check(valid,"Invalid board value at "+phase+".");
    if (!Object.hasOwn(expected,key) || value===expected[key]) continue;
    const scored=after && (key==="score_left" && value===after[reversed?"Home Score":"Away Score"] ||
      key==="score_right" && value===after[reversed?"Away Score":"Home Score"]);
    check(scored,"Board disagrees with the admitted game at "+phase+" ("+key+").");
  }
}

function projectBoard(o,kit) {
  const dir=directory(o.run);
  const plan=planFor(o,kit);
  check(plan && sha(plan)===kit.planHash,"Use the original nine-play plan.");
  const script=kit.compile(JSON.parse(plan.toString("utf8"))).script.map(half=>half.map(step=>step.id));
  const opening=companion(path.join(dir,"opening.json"));
  const peer=companion(path.join(dir,"peer.json"));
  const review=evidence(path.join(dir,"review.json"));
  const final=evidence(path.join(dir,"final.projected.json"));
  const hud=evidence(path.join(dir,"hud.projected.jsonl"),true);
  const id=opening.gameIDHash;
  const openingFields=["side","gameIDHash","planHash"];
  check(only(opening,openingFields) && only(peer,openingFields) &&
    typeof id==="string" && /^[a-f0-9]{64}$/.test(id) && roles.includes(opening.side) &&
    peer.side===roles[1-roles.indexOf(opening.side)] && peer.gameIDHash===id &&
    [opening,peer,review].every(row=>row.planHash===kit.planHash) &&
    review.format==="mssb-controller-run-v1" && review.rows===18 &&
    review.status==="VERIFIED" && review.side===opening.side && review.gameIDHash===id &&
    equal(review.script,script),"Expected matching admissions and a verified companion review.");
  check(final.GameID===id && final.Netplay===1 && final.TagSetID===-1 &&
    final.Version==="2.3.2" && final["Innings Selected"]===3 && final["Innings Played"]===3 &&
    final["Loaded from HUD"]===0 && final["Quitter Team"]==="None",
    "Expected the admitted three-inning NetPlay final.");
  check(Array.isArray(final.Events) && final.Events.length>0 && review.events===final.Events.length &&
    review.phases===hud.length && hud.length===2*final.Events.length &&
    final["Away Score"]===review.away && final["Home Score"]===review.home,
    "Final, HUD and review coverage disagree.");
  check(!kit.audit(final).errors.length,"The admitted final is inconsistent.");
  const clean=data=>equal(data,gameData(Buffer.from(JSON.stringify(data))));
  check(clean(final),"The companion final contains unexpected or private fields.");
  const rows=evidence(path.resolve(o.board),true);
  check(rows.length===hud.length,"Watch log does not have every admitted HUD phase.");
  let startField;
  const projected=rows.map((row,n)=>{
    const i=Math.floor(n/2), isStart=n%2===0, phase=i+(isStart?"a":"b"), event=final.Events[i], state=hud[n];
    const half=2*(event.Inning-1)+event["Half Inning"];
    check(clean(state) && state["Event Num"]===phase && same(state,final,kit.header) && same(state,event,kit.state),
      "Projected HUD disagrees with the admitted final at "+phase+".");
    check(isStart || (same(state["Previous Event"],event,["Result of AB","RBI"]) &&
      state["Num Outs During Play"]===event["Num Outs During Play"]),"HUD outcome disagrees at "+phase+".");
    check(kit.runners.every(key=>state[key] || event[key] ? same(state[key],event[key],kit.runnerFields) : true),
      "HUD runner evidence disagrees at "+phase+".");
    const field=kit.slots.map(key=>{
      check(same(state[key],final["Character Game Stats"]?.[key],kit.identity),"HUD roster disagrees at "+phase+".");
      return state[key]["Fielding Position"];
    });
    const defense=9*(1-event["Half Inning"]);
    check([0,9].every(offset=>positionNames.every(pos=>field.slice(offset,offset+9).includes(pos))) &&
      field[defense+event["Pitcher Roster Loc"]]==="P" && field[defense+event["Catcher Roster Loc"]]==="C",
      "Invalid HUD field map at "+phase+".");
    if (isStart) startField=field;
    else check(equal(field,startField),"HUD field map changed within "+phase+".");
    check(only(row,boardRowKeys),"Unknown or private watch log field at "+phase+".");
    check(row.key===phase && row.half===half && row.id===(script[half].join(".") || null) &&
      typeof row.game==="string" && /^[1-9a-f][0-9a-f]{0,12}$/i.test(row.game) && sha(row.game)===id,
      "Watch log game, phase or plan disagrees at "+phase+".");
    check(!Object.hasOwn(row,"resultsScreenSeen") || (row.resultsScreenSeen===true && n===rows.length-1),
      "Unexpected results-screen marker at "+phase+".");
    boardSample(row.board,event,field,phase,isStart ? null : final.Events[i+1] ?? final);
    return {...row,game:id};
  });
  check(path.isAbsolute(o.out),"Supply an absolute new board output file.");
  fresh(path.join(directory(path.dirname(o.out)),path.basename(o.out)),
    projected.map(row=>JSON.stringify(row)+"\n").join(""));
  return {scope:"Projected local board samples only",phases:projected.length,
    missingSamples:projected.filter(row=>row.board===null).length};
}

function verifyKit(root) {
  const dir=directory(root);
  const bytes=readStable(path.join(dir,"SHA256SUMS"),16384)?.bytes;
  check(bytes && sha(bytes)==="2976be3e30026ce149f706f0346fbc94ce4e70aaf128908f83bebd59189af1c7",
    "Use the revised practice ZIP with neutral controller shutdown.");
  const files=new Set();
  for (const line of bytes.toString("utf8").trimEnd().split("\n")) {
    const file=line.slice(66), target=path.join(dir,file);
    const data=readStable(target);
    check(data && fs.realpathSync(target)===target && sha(data.bytes)===line.slice(0,64),
      "A practice kit file is missing or has changed. Extract a new copy.");
    files.add(file);
  }
  return files;
}

function kitFrom(load) {
  const runner=name=>load("runner/"+name+".cjs");
  return {...runner("netplay-pad"),...runner("dsu"),...runner("netplay-preflight"),...runner("play"),
    ...runner("plan"),...runner("peer-hud"),...load("engine.js")};
}

const kitAt=dir=>kitFrom(name=>require(path.join(dir,name)));

// Git can check out text with Windows line endings. Hash and run the same LF text on every computer.
function sourceText(file) {
  check(stat(file)?.isFile() && fs.realpathSync(file)===file,"A source file is missing or is a link. Use a clean checkout.");
  const data=readStable(file);
  check(data,"A source file changed while it was read. Try again.");
  const raw=data.bytes.toString("utf8"), text=raw.replaceAll("\r\n","\n");
  check(Buffer.from(raw).equals(data.bytes) && !text.includes("\r"),"A source file has unexpected bytes. Use a clean checkout.");
  return text;
}

function sourcePins(base) {
  const root=directory(path.resolve(base));
  const text=sourceText(path.join(root,"tools","attach_pad.sha256"));
  return {text,suite:path.join(root,"suite"),pins:text.trimEnd().split("\n").map(line=>[line.slice(66),line.slice(0,64)])};
}

function verifySource(base=path.join(__dirname,"..")) {
  const {text,suite,pins}=sourcePins(base);
  check(sha(text)===sourceDigest,"The source manifest does not match this companion. Use a clean checkout.");
  const files=new Map();
  for (const [name,hash] of pins) {
    const source=sourceText(path.join(suite,name));
    check(sha(source)===hash,"A pinned source file has changed: "+name+". Use a clean checkout.");
    files.set(name,source);
  }
  return {files,suite};
}

// Run the verified text itself. Reading the files again could run code that changed after the check.
function sourceKit(base) {
  const {files,suite}=verifySource(base);
  const loaded=new Map();
  const load=name=>{
    if (loaded.has(name)) return loaded.get(name).exports;
    check(files.has(name),"Source code asked for an unpinned file: "+name+".");
    const module={exports:{}}, filename=path.join(suite,name);
    loaded.set(name,module);
    const need=id=>id.startsWith("node:") ? require(id) : load(path.posix.join(path.posix.dirname(name),id));
    vm.compileFunction(files.get(name),["exports","require","module","__filename","__dirname"],{filename})
      .call(module.exports,module.exports,need,module,filename,path.dirname(filename));
    return module.exports;
  };
  return {...kitFrom(load),...load("runner/live-evidence.cjs"),planBytes:Buffer.from(files.get("plans/nine-plays.json")),
    runtime:sha(sourceDigest+"\n"+sha(sourceText(fs.realpathSync(__filename))))};
}

function printPins() {
  const {suite,pins}=sourcePins(path.join(__dirname,".."));
  const text=pins.map(([name])=>sha(sourceText(path.join(suite,name)))+"  "+name+"\n").join("");
  process.stdout.write(text);
  console.error("sourceDigest",sha(text));
}

async function main(args) {
  const [command,...rest]=args;
  const source=rest.includes("--source");
  const usage={
    preflight:roots,setup:[...roots,"out"],cleanup:[...roots,"out","confirm"],
    ...(source ? {
      receipt:["side","rosters-dir","out"],pair:["side","rosters-dir","peer"],pins:[],
      monitor:["side","rosters-dir","peer","hud","stats-dir","out"],"project-board":["run","board","out"]
    } : {monitor:["side","plan","hud","stats-dir","out"],"project-board":["run","plan","board","out"]})
  };
  check(Object.hasOwn(usage,command),source ?
    "Use preflight, setup, receipt, pair, monitor, project-board, cleanup or pins with --source." :
    "Use preflight, setup, monitor, project-board or cleanup from the kit root. Add --source for a repository checkout.");
  const {values:o}=parseArgs({args:rest.filter(arg=>arg!=="--source"),
    options:Object.fromEntries(usage[command].map(key=>[key,{type:key==="confirm"?"boolean":"string"}]))});
  check(usage[command].every(key=>o[key]),"Supply every option documented for the selected command.");
  if (command==="pins") return printPins();
  if (command==="preflight") {
    if (source) verifySource();
    return console.log(json(preflight(controllerRoots(o))).trimEnd());
  }
  if (command==="cleanup") return console.log(json(cleanup(o)).trimEnd());
  if (!source && (command==="monitor" || command==="setup")) verifyKit(process.cwd());
  const kit=source ? sourceKit() : kitAt(process.cwd());
  if (command==="receipt") {
    const receipt=pairReceipt(o,kit);
    check(path.isAbsolute(o.out),"Supply an absolute new receipt file.");
    const file=path.join(directory(path.dirname(o.out)),path.basename(o.out));
    check(!pathUnder(directory(o["rosters-dir"]),file),"Keep the receipt outside the Rosters directory.");
    fresh(file,json(receipt));
    return console.log(json(receipt).trimEnd());
  }
  if (command==="pair") return console.log(json(checkPair(o,kit)).trimEnd());
  if (command==="setup") return console.log(json(install(o,kit)).trimEnd());
  if (command==="project-board") return console.log(json(projectBoard(o,kit)).trimEnd());
  const status=await monitor(o,kit);
  console.log(status,"Local NetPlay result.");
  if (status!=="VERIFIED") process.exitCode=1;
}

if (require.main===module) main(process.argv.slice(2)).catch(error=>{
  console.error("STOP:",error.code || error instanceof SyntaxError || error instanceof TypeError ?
    "Check the arguments, file paths, permissions and JSON. Keep the setup journal if additions were made." : error.message);
  process.exitCode=2;
});

module.exports={verifyKit,verifySource,sourceKit,pairReceipt,checkPair,controllerRoots,preflight,install,cleanup,gameData,newHud,finalGame,launchArgs,monitor,projectBoard};
