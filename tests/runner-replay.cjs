"use strict";

const fs = require("node:fs");
const {compile,Session} = require("../suite/runner/plan.cjs");

function replay(plan,rows,report) {
  const game = new Session(compile(plan));
  for (const row of rows) game.observe(row);
  return game.verify(report);
}

if (require.main === module && process.argv.length > 2) {
  const [plan,hud,final] = process.argv.slice(2);
  if (!plan || !hud || !final) throw Error("Expected a plan, HUD JSONL and decoded final");
  const read = path => fs.readFileSync(path,"utf8");
  const rows = read(hud).trim().split(/\r?\n/).map(line=>JSON.parse(line));
  const review = replay(JSON.parse(read(plan)),rows,JSON.parse(read(final)));
  const {status,reason,events,phases,rows:slots,away,home,observations} = review;
  console.log(JSON.stringify({status,reason,events,phases,slots,away,home,observations},null,2));
  if (status !== "VERIFIED") process.exitCode=1;
}

module.exports = {replay};
