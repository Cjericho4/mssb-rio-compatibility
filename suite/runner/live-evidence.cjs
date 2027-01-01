"use strict";

const {isDeepStrictEqual:equal}=require("node:util");
const {halves}=require("../engine.js");
const {supported}=require("./plan.cjs");

const check=(ok,message)=>{if (!ok) throw Error(message);};
const integer=(v,max)=>Number.isSafeInteger(v) && v>=0 && v<=max;
const empty=()=>[null,null,null];
const contacts=["slap","charge","bunt","foul"];
const swings={miss:"Slap","swing-k":"Slap",slap:"Slap",charge:"Charge",bunt:"Bunt",foul:"Slap"};

function verifyExecution(r) {
  check(Array.isArray(r.script) && r.script.length===6 && r.script.every(Array.isArray) &&
    Array.isArray(r.observations) && r.observations.length>0 && r.observations.length===r.script.flat().length &&
    Array.isArray(r.actions) && r.actions.length===r.events &&
    integer(r.away,Number.MAX_SAFE_INTEGER) && integer(r.home,Number.MAX_SAFE_INTEGER),"Missing live execution evidence");
  check(r.away!==r.home,"Tied final is not a completed three-inning game");
  const actions=Array(r.events).fill("take");
  const batter=[0,0], runs=[0,0], runLimit=[0,0];
  let cursor=0, nextPitch=1;
  for (const [half,steps] of r.script.entries()) {
    const side=half%2;
    const homeWin=half===5 && r.home>r.away;
    if (homeWin && !steps.length) break;
    let balls=0,strikes=0,outs=0,bases=empty();
    for (const [j,id] of steps.entries()) {
      const o=r.observations[cursor++];
      const expect=(ok,why)=>check(ok,halves[half]+" step "+(j+1)+" "+id+" · "+why);
      expect(supported.has(id) && o?.id===id && o.half===halves[half] && o.step===j+1 &&
        o.status==="VERIFIED" && outs<3,"invalid play");
      if (homeWin) expect(runs[1]<=r.away,"home team already leads");
      const {fromPitch:from,toPitch:to}=o;
      const width=to-from+1;
      expect(from===nextPitch && integer(to,r.events) && width>0,"invalid pitch range");
      const forced=id==="forced-run", quiet=id==="scoreless", walk=forced || id==="walk";
      const k=id==="looking" || id==="swing-k";
      const advance=forced ? 3 : quiet ? 2 : 0;
      const slot=(batter[side]+advance)%9;
      expect(o.pitcher===0 && o.batter===slot,"wrong batter or pitcher");
      const occupied=o.basesBefore;
      expect(Array.isArray(occupied) && occupied.length===3 &&
        occupied.every(n=>n===null || (integer(n,8) && n!==slot)) &&
        new Set(occupied.filter(n=>n!==null)).size===occupied.filter(n=>n!==null).length,"invalid base slots");
      if (forced) {
        const before=[1,2,3].map(n=>(slot+9-n)%9);
        expect(equal(occupied,before) && o.scorer===before[2] && equal(o.basesAfter,[slot,before[0],before[1]]),
          "wrong forced runner or scoring credit");
      } else {
        expect(o.scorer===undefined && o.basesAfter===undefined && (!bases || equal(occupied,bases)),"wrong base evidence");
      }
      if (["take","ball","slap","walk","forced-run"].includes(id)) expect(!balls && !strikes,"expected a fresh count");
      if (id==="miss") expect(!strikes,"expected zero strikes");
      if (walk || quiet || ["looking","bunt","foul"].includes(id))
        expect((!bases || equal(bases,empty())) && (forced || equal(occupied,empty())),"expected empty bases");
      if (quiet) expect(steps.length===1,"scoreless requires its own half");

      const needed=forced ? 16 : walk ? 4 : quiet ? 9 : (k || id==="foul") ? 3-strikes : 1;
      expect(width===needed || (id==="bunt" && width===2 && !strikes),"wrong number of pitches");
      const count=walk ? [3,0] : quiet ? [0,2] : [balls,strikes+width-1];
      expect(equal(o.countBefore,count),"wrong pitch count");
      if (walk || id==="ball" || id==="bunt") actions.fill(walk?"ball":id,from-1,to);
      else if (["miss","slap","charge","foul","swing-k"].includes(id)) actions[to-1]=id==="swing-k"?"miss":id;
      const contact=contacts.includes(id);
      expect(o.swing===(swings[id] ?? "None") && o.contact===contact,"wrong swing or contact");
      expect(id==="charge" ? Number.isFinite(o.charge) && o.charge>0 :
        o.charge===(contact ? 0 : undefined),"wrong charge");
      const onBase=occupied.filter(n=>n!==null).length;
      expect(integer(o.outs,Math.min(3-outs,1+onBase)) && integer(o.rbi,1+onBase),"invalid outs or RBI");
      if (!contact || id==="foul") {
        const result=walk ? "Walk (BB)" : (k || quiet) ? "Strikeout" : "None";
        expect(o.result===result && o.outs===Number(k || quiet) && o.rbi===Number(forced),"wrong result or credit");
      } else {
        const hit=["Single","Double","Triple","HR"].includes(o.result);
        const out=["Out","Caught","Caught line-drive","Foul catch","SacFly","Ground ball double Play"].includes(o.result);
        expect(hit || out || ["None","Bunt","Error","Batter safe, throw elsewhere"].includes(o.result),"invalid contact result");
        if (out) expect(o.outs>0,"missing out");
        if (hit) expect(o.outs<=onBase,"hit retired the batter");
        if (o.result==="HR") expect(o.rbi===1+onBase && !o.outs,"wrong home run credit");
        else expect(o.rbi<=onBase,"wrong runner credit");
        if (o.result==="None") expect(!o.outs && !o.rbi,"credit on an unfinished at-bat");
        if (id==="bunt") expect(!["None","Foul catch","HR","Double","Triple"].includes(o.result),"wrong bunt result");
      }

      // A ball in play can score without an RBI. No more than the surviving runners can score.
      const possibleRuns=contact && !["None","HR"].includes(o.result) ? 1+onBase-o.outs : o.rbi;
      expect(o.rbi<=possibleRuns,"wrong runner credit");
      if (homeWin && j===steps.length-1)
        expect(outs+o.outs<3 && possibleRuns>0 && Math.min(runLimit[1],r.away)+possibleRuns>=r.home,
          "final play cannot account for a walkoff");
      runs[side]+=o.rbi;
      runLimit[side]+=possibleRuns;
      outs+=quiet ? 3 : o.outs;
      bases=occupied;
      if (o.result==="None") {
        if (id==="ball") ++balls;
        else strikes=Math.min(2,count[1]+1);
      } else {
        batter[side]=(slot+1)%9;
        balls=strikes=0;
        if (forced) bases=o.basesAfter;
        else if (walk || (id==="bunt" && !o.outs)) bases=[slot,null,null];
        else if (contact) bases=onBase ? null : empty();
        if (contact && !onBase && !o.outs) {
          const base=["Single","Double","Triple"].indexOf(o.result);
          if (base>=0) bases[base]=slot;
          else if (o.result!=="HR") bases=null;
        }
      }
      nextPitch=to+1;
    }
    // Unscripted pitches take strikes until the side retires.
    if (!homeWin) nextPitch+=(3-outs)*3-strikes;
    batter[side]=(batter[side]+3-outs)%9;
  }
  check(r.events===nextPitch-1,"Wrong pitch total for the completed halves");
  check([r.away,r.home].every((score,side)=>score>=runs[side] && score<=runLimit[side]),
    "Final score disagrees with the observed plays");
  check(equal(actions,r.actions),"Controller actions disagree with the observed plays");
  return true;
}

module.exports={verifyExecution};
