"use strict";

const {halves} = require("../engine.js");

// Track only forced outcomes. Live fair contact can change outs, counts and base occupancy.
function preflight({script}) {
  for (const [half,steps] of script.entries()) {
    let outs=0, strikes=0, balls=0, occupied=false;
    for (const {id,step} of steps) {
      function invalid(reason) {
        throw Error(halves[half]+" · step "+step+" ("+id+"): "+reason+". Reorder the plays before starting Rio.");
      }
      if (outs>=3) invalid("three outs already end this half");
      if (["take","slap","ball","walk","forced-run","single","homer","hbp"].includes(id) && (strikes || balls))
        invalid("start a new batter first");
      if (id==="miss" && strikes) invalid("start with zero strikes");
      if (["walk","bunt","looking","forced-run","foul","single","homer","hbp"].includes(id) && occupied)
        invalid("this play requires empty bases");
      switch(id) {
        case "take": case "miss": strikes++; break;
        case "foul": strikes=2; break;
        case "ball": balls++; break;
        case "looking": case "swing-k": outs++; strikes=balls=0; break;
        case "scoreless": outs=3; break;
        case "walk": case "forced-run": case "single": case "hbp": occupied=true; strikes=balls=0; break;
        default: occupied=false; strikes=balls=0;
      }
    }
  }
}

module.exports={preflight};
