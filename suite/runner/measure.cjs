"use strict";
const {createHash} = require("node:crypto");
const fs = require("node:fs");

function digest(value) {
  const canonical = JSON.stringify(value,(_,entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
    return Object.fromEntries(Object.keys(entry).sort().map(key => [key,entry[key]]));
  });
  return createHash("sha256").update(canonical).digest("hex");
}
function measure(r) {
  const rows = r?.["Character Game Stats"];
  if (r?.Version !== "2.3.2" || r.Netplay !== 0 || r["Loaded from HUD"] !== 0 ||
      r["Quitter Team"] !== "None" || r["Innings Selected"] !== 3 || r["Innings Played"] !== 3 ||
      !Array.isArray(r.Events) || !r.Events.length || !rows || typeof rows!=="object" ||
      Array.isArray(rows) || Object.keys(rows).length !== 18) throw Error("Expected a completed offline three-inning report.");
  return {
    format:"mssb-run-comparison-v1",
    score:[r["Away Score"],r["Home Score"]],pitches:r.Events.length,
    events:digest(r.Events),
    outcomes:digest(r.Events.map(({Pitch,...play})=>play)),
    playerStats:digest(rows)
  };
}
if (require.main === module) {
  try {
    const [file]=process.argv.slice(2);
    if (!file || process.argv.length!==3) throw Error("Select one report file.");
    console.log(JSON.stringify(measure(JSON.parse(fs.readFileSync(file,"utf8")))));
  } catch {
    console.error("STOP: Choose one readable JSON report from a completed offline three-inning run.");
    process.exitCode=1;
  }
}
module.exports={measure,digest};
