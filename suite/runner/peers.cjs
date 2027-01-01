"use strict";

const fs = require("node:fs");
const {isDeepStrictEqual:equal} = require("node:util");
const {audit,compare,checkBoard} = require("../engine.js");
const {plans,awayFirst} = require("../watch.cjs");
const {slots,header,state,identity,runners,runnerFields} = require("./peer-hud.cjs");

const bases=runners.slice(1);
const positions=["P","C","1B","2B","3B","SS","LF","CF","RF"];
const endFields=["inning","half_inning","outs","balls","strikes","cbRioRunnerOn1","cbRioRunnerOn2","cbRioRunnerOn3",
  "score_left","score_right"];
const same=(a,b,keys)=>keys.every(k=>a?.[k]!==undefined && a[k]===b?.[k]);
const side=n=>n?"Home":"Away";
const validSlot=n=>Number.isInteger(n) && n>=0 && n<9;
const check=(ok,issue,status="STOP")=>{ if (!ok) throw {status,issue}; };
const need=(ok,issue)=>check(ok,issue,"INCOMPLETE");

function verifyFinal(report,single) {
  need(report?.Events?.length && report["Character Game Stats"],"Need a full decoded final.");
  const {errors,away,home,count}=audit(report);
  check(!errors.length,errors[0]);
  check(report.Netplay===(single?0:1),single?"Expected an offline game.":"Expected one shared NetPlay game.");
  need(Number.isInteger(report.TagSetID) && ["Game Hash","Code Hash"].every(k=>typeof report[k]==="string") &&
    (report["Gecko Code Versions"]===null || Array.isArray(report["Gecko Code Versions"])),"Missing Rio metadata.");
  const rows=slots.map(key=>report["Character Game Stats"][key]);
  const orders=[[],[]], plate=[0,0], pitching=[], changes=[], duplicates=[], runs=[];
  const credits=slots.map(()=>({batK:0,pitchK:0,walks:0,allowed:0}));
  for (const t of [0,1]) {
    const club=rows.slice(9*t,9*t+9);
    check(club.every(r=>r.Team===String(t) && r.CharID.trim() && [0,1].includes(r.Captain)) &&
      club.filter(r=>r.Captain).length===1,"Invalid team or captain for "+side(t));
    for (const group of Object.values(Object.groupBy(club,r=>r.CharID)))
      if (group.length>1) duplicates.push({team:side(t),slots:group.map(r=>r.RosterID)});
  }
  let occupied=[null,null,null];
  for (const [i,e] of report.Events.entries()) {
    const t=e["Half Inning"], batter=e["Batter Roster Loc"], pitcher=e["Pitcher Roster Loc"];
    const at=plate[t]%9, order=orders[t], play=e["Result of AB"];
    if (at===order.length && !order.includes(batter)) order.push(batter);
    check(order[at]===batter,"Batting rotation differs at pitch "+(i+1));
    if (play!=="None") plate[t]++;
    if (pitching[t]!==undefined && pitching[t]!==pitcher)
      changes.push({team:side(1-t),pitch:i+1,from:pitching[t],to:pitcher});
    pitching[t]=pitcher;
    const bat=credits[9*t+batter], defense=credits[9*(1-t)+pitcher];
    if (play==="Strikeout") { ++bat.batK; ++defense.pitchK; }
    if (play==="Walk (BB)") { ++bat.walks; ++defense.allowed; }
    check(bases.every((k,b)=>(e[k]?.["Runner Roster Loc"]??null)===occupied[b]),"Runner continuity differs at pitch "+(i+1));
    occupied=[null,null,null];
    const halfOver=e.Outs+e["Num Outs During Play"]===3;
    for (const key of runners) {
      const r=e[key];
      if (!r || r["Out Type"]!=="None") continue;
      const base=r["Runner Result Base"], slot=r["Runner Roster Loc"];
      if (base===4) runs.push({team:side(t),slot,pitch:i+1,batter,rbi:e.RBI});
      else if (!halfOver && base!==0) {
        check(Number.isInteger(base) && base>=1 && base<=3 && occupied[base-1]===null,"Invalid destination at pitch "+(i+1));
        occupied[base-1]=slot;
      }
    }
  }
  for (const [i,c] of credits.entries()) {
    const off=rows[i]["Offensive Stats"], def=rows[i]["Defensive Stats"];
    check(off.Strikeouts===c.batK && def.Strikeouts===c.pitchK &&
      off["Walks (4 Balls)"]===c.walks && def["Batters Walked"]===c.allowed,"Strikeout or walk credit differs for "+slots[i]);
  }
  return {score:[away,home],pitches:count,rosterRows:rows.length,duplicates,battingOrder:orders,
    pitcherChanges:changes,runs,hashesPresent:Boolean(report["Game Hash"] && report["Code Hash"])};
}

function verifyBoard(report,log,ids,maps) {
  need(log.length>=2*report.Events.length,"Missing board phases.");
  for (let i=0;i<report.Events.length;i++) need(log[2*i]?.board,"No PRSH sample at "+i+"a.");
  const {matched,differences}=checkBoard(report,log,ids);
  check(!differences.length,differences[0]);
  let ends=0, matchedMaps=0, missingEndField;
  for (const [n,row] of log.entries()) {
    const map=row.board?.positions;
    if (map==null) continue;
    const e=report.Events[Math.floor(n/2)], start=9*(1-e["Half Inning"]);
    const pitcher=start+e["Pitcher Roster Loc"], catcher=start+e["Catcher Roster Loc"];
    check(Array.isArray(map) && map.length===18 && [0,9].every(offset=>{
      const supplied=map.slice(offset,offset+9).filter(pos=>pos!=null);
      return supplied.every(pos=>positions.includes(pos)) && new Set(supplied).size===supplied.length;
    }) && validSlot(e["Catcher Roster Loc"]) &&
      (map[pitcher]==null || map[pitcher]==="P") && (map[catcher]==null || map[catcher]==="C"),
      "PRSH positions invalid at "+row.key);
    if (maps) {
      check(map.every((pos,i)=>pos==null || pos===maps[n][i]),"PRSH and HUD positions differ at "+row.key);
      if (map.every(pos=>pos!=null)) matchedMaps++;
    }
  }
  for (const [i,e] of report.Events.entries()) {
    const start=log[2*i].board, end=log[2*i+1].board;
    if (end==null) continue;
    const {batter_roster_index:batter,pitcher_roster_index:pitcher}=end;
    check(typeof end==="object" && !Array.isArray(end) &&
      (batter==null || batter===e["Batter Roster Loc"]) && (pitcher==null || pitcher===e["Pitcher Roster Loc"]),
      "PRSH batter or pitcher differs at "+i+"b.");
    if (batter!=null && pitcher!=null) ends++;
    // audit() checks the next score, including a walk-off final, against the runners who scored.
    const after=report.Events[i+1] ?? report;
    for (const key of endFields) {
      const field=end.home_team===1 && key.startsWith("score_") ? (key==="score_left"?"score_right":"score_left") : key;
      if (end[key]==null) {
        missingEndField ??= "Missing "+field+" at "+i+"b.";
        continue;
      }
      if (end[key]===start[key]) continue;
      const scored=key==="score_left" && end[key]===after["Away Score"] ||
        key==="score_right" && end[key]===after["Home Score"];
      check(scored,field+" differs at "+i+"b.");
    }
  }
  return {matchedStarts:matched,matchedEndSlots:ends,endSlots:ends===matched?"VERIFIED":"INCOMPLETE",
    ...(missingEndField ? {missingEndField} : {}),
    matchedMaps,positions:matchedMaps===log.length?"VERIFIED":"INCOMPLETE"};
}

function verifyMaps(report,hud) {
  need(hud.length>=2*report.Events.length,"Missing decoded HUD phases.");
  check(hud.length===2*report.Events.length,"Extra decoded HUD phases.");
  const maps=[], changes=[], outs=slots.map(()=>({})), batters=slots.map(()=>({}));
  for (const [n,row] of hud.entries()) {
    const i=Math.floor(n/2), end=n%2, phase=i+(end?"b":"a"), e=report.Events[i];
    check(row?.["Event Num"]===phase && same(row,report,header) && same(row,e,state),"HUD and final differ at "+phase);
    if (end) check(same(row["Previous Event"],e,["Result of AB","RBI"]) &&
      row["Num Outs During Play"]===e["Num Outs During Play"],"HUD result differs at "+phase);
    for (const key of runners) if (e[key] || row[key])
      check(same(row[key],e[key],runnerFields),"HUD runner differs at "+phase);
    const map=slots.map(key=>{
      check(same(row[key],report["Character Game Stats"][key],identity),"HUD identity differs for "+key+" at "+phase);
      return row[key]["Fielding Position"];
    });
    need(map.every(pos=>pos!=null),"Missing decoded HUD position at "+phase);
    const start=9*(1-e["Half Inning"]);
    for (const offset of [0,9]) {
      const team=map.slice(offset,offset+9);
      check(positions.every(p=>team.includes(p)),"Invalid field map at "+phase);
    }
    check(map[start+e["Pitcher Roster Loc"]]==="P" && validSlot(e["Catcher Roster Loc"]) &&
      map[start+e["Catcher Roster Loc"]]==="C","Pitcher or catcher map differs at "+phase);
    if (end) check(equal(map,maps.at(-1)),"Field map changed within pitch at "+phase);
    else {
      if (n) map.forEach((to,j)=>{
        const from=maps.at(-1)[j];
        if (from!==to) changes.push({pitch:i+1,team:side(j>=9),slot:j%9,from,to});
      });
      for (const key of ["First Fielder","Second Fielder"]) {
        const f=e.Pitch.Contact?.[key];
        if (!f) continue;
        const slot=f["Fielder Roster Location"];
        check(validSlot(slot) && map[start+slot]===f["Fielder Position"] &&
          row[slots[start+slot]].CharID===f["Fielder Character"],"Fielder differs at "+phase);
      }
      for(let j=start;j<start+9;j++) {
        if (e["Num Outs During Play"]) outs[j][map[j]]=(outs[j][map[j]]||0)+e["Num Outs During Play"];
        // Rio increments this counter on the transition to another batter.
        if (i+1<report.Events.length && e["Result of AB"]!=="None")
          batters[j][map[j]]=(batters[j][map[j]]||0)+1;
      }
    }
    maps.push(map);
  }
  for (const [j,key] of slots.entries()) {
    for (const [field,counts] of [["Batter Outs Per Position",outs[j]],["Batters Per Position",batters[j]]]) {
      const total=report["Character Game Stats"][key]["Defensive Stats"][field];
      need(Array.isArray(total),"Missing position totals for "+key);
      check(equal(total,Object.keys(counts).length?[counts]:[]),field+" differs for "+key);
    }
  }
  return {maps,summary:{phases:maps.length,changes}};
}

function readEvidence(file,lines,seen) {
  need(file,"Missing evidence path.");
  const s=fs.statSync(file,{bigint:true,throwIfNoEntry:false});
  need(s?.isFile() && s.size>0n,"Missing or empty evidence file.");
  const key=s.dev+"/"+s.ino;
  check(!seen.has(key),"Reused evidence file.");
  seen.add(key);
  const text=fs.readFileSync(file,"utf8").replace(/^\uFEFF/,"").trim();
  return lines?text.split(/\r?\n/).map(line=>JSON.parse(line)):JSON.parse(text);
}

function run(args) {
  const single=args[0]==="--single";
  const [plan,...files]=args.slice(Number(single));
  const count=single?1:2, withMaps=files.length>2*count, seen=new Set();
  const subject=single?"offline local PRSH":"paired NetPlay finals and PRSH";
  const result={scope:subject+(withMaps?" pitch starts, pitch-end state, end slots and field maps":" pitch starts"),
    status:"VERIFIED",machines:[],issues:[]};
  function issue(label,status,message) {
    if (result.status!=="STOP") result.status=status;
    result.issues.push(label+" · "+message);
  }
  function attempt(label,fn) {
    try {return fn();}
    catch (e) {
      const known=["STOP","INCOMPLETE"].includes(e?.status);
      const status=known?e.status:e?.code==="ENOENT"?"INCOMPLETE":"STOP";
      issue(label,status,known?e.issue:"Unreadable or malformed evidence.");
    }
  }
  const ids=attempt("Plan",()=>{
    need(plan,"Supply a v1 or v2 plan and the capture paths.");
    check(files.length<=3*count,"Unexpected arguments.");
    return plans(plan);
  });
  const reports=[], maps=[];
  for (let i=0;i<count;i++) {
    const m={final:"INCOMPLETE",prsh:"INCOMPLETE",positions:"INCOMPLETE"};
    result.machines.push(m);
    const label="Machine "+(i+1);
    const r=attempt(label+" final",()=>{
      const report=readEvidence(files[i*2],false,seen);
      m.final=verifyFinal(report,single);
      return report;
    });
    if (!r) continue;
    reports[i]=r;
    if (withMaps) attempt(label+" HUD",()=>{
      const fields=verifyMaps(r,readEvidence(files[count*2+i],true,seen));
      maps[i]=fields.maps;
      m.positions=fields.summary;
    });
    if (ids) {
      const prsh=attempt(label+" PRSH",()=>verifyBoard(r,awayFirst(readEvidence(files[i*2+1],true,seen)),ids,maps[i]));
      if (!prsh) continue;
      m.prsh=prsh;
      if (withMaps && prsh.endSlots!=="VERIFIED")
        issue(label+" PRSH","INCOMPLETE","Missing end slots. Matched "+prsh.matchedEndSlots+" of "+r.Events.length+".");
      if (withMaps && prsh.missingEndField)
        issue(label+" PRSH","INCOMPLETE",prsh.missingEndField);
      if (maps[i] && prsh.positions!=="VERIFIED")
        issue(label+" PRSH","INCOMPLETE","Missing phase maps. Matched "+prsh.matchedMaps+" of "+maps[i].length+".");
    }
  }
  if (!single && reports[0] && reports[1]) attempt("Peers",()=>{
    const [a,b]=reports, difference=compare(a,b);
    check(!difference,difference);
    for (const key of ["Gecko Code Versions","Away CPU Level","Home CPU Level","Away Logo","Home Logo"])
      check(equal(a[key],b[key]),key+" differs.");
    if (maps[0] && maps[1]) check(equal(maps[0],maps[1]),"Peer field maps differ.");
  });
  return result;
}

if (require.main===module) {
  const result=run(process.argv.slice(2));
  console.log(JSON.stringify(result,null,2));
  process.exitCode=result.status==="VERIFIED"?0:result.status==="INCOMPLETE"?2:1;
}
module.exports={run};
