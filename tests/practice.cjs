"use strict";
const {fixture}=require("./suite.cjs");
const {players}=require("../suite/runner/plan.cjs");

function practice() {
  const r=fixture();
  Object.assign(r,{Netplay:0,TagSetID:-1,"Away Port":0,"Home Port":1,
    "Home CPU Level":null,"Away CPU Level":null,"Mercy On":0,"Star Skills On":0});
  for (const [i,team] of ["Away","Home"].entries()) for(let n=0;n<9;n++) {
    const row=r["Character Game Stats"][team+" Roster "+n];
    Object.assign(row,{CharID:players[i][n],Captain:Number(!n),Team:String(i),Superstar:0,
      "Batting Hand":"Right","Fielding Hand":"Right",
      "Fielding Position":[["P","SS","3B","1B","CF","LF","RF","2B","C"],["P","SS","2B","3B","RF","1B","LF","C","CF"]][i][n]});
    Object.assign(row["Offensive Stats"],{Strikeouts:1,"Walks (4 Balls)":0,"At Bats":1,Singles:0,Doubles:0,Triples:0,
      "Walks (Hit)":0,"Sac Flys":0,"Successful Bunts":0,"Star Hits":0,"Bases Stolen":0});
    Object.assign(row["Defensive Stats"],{Strikeouts:n?0:9,"Batters Walked":0,"Batters Faced":n?0:9,"Outs Pitched":n?0:9,
      "Hits Allowed":0,"HRs Allowed":0,"Runs Allowed":0,"Batters Hit":0,"Star Pitches Thrown":0});
  }
  for(const e of r.Events) {
    Object.assign(e.Pitch,{"In Strikezone":1,"Pitch Speed":138,"Ball Position - Strikezone":0,"Star Pitch":0});
    e["Dead Ball Reason"]="N/A";
    e["Catcher Roster Loc"]=e["Half Inning"] ? 8 : 7;
    e["Runner Batter"]["Runner Char Id"]=players[e["Half Inning"]][e["Batter Roster Loc"]];
  }
  return r;
}
function frames(r) {
  const {Events,"Character Game Stats":rows,...metadata}=r;
  const previous = e=>e ? {Pitch:e.Pitch,RBI:e.RBI,"Result of AB":e["Result of AB"],"Dead Ball Reason":e["Dead Ball Reason"]}:null;
  return Events.flatMap((e,i)=>["a","b"].map(phase=>({
    ...metadata,...rows,...e,"Event Num":e["Event Num"]+phase,"Previous Event":previous(phase==="b"?e:Events[i-1])
  })));
}

module.exports={practice,frames};
