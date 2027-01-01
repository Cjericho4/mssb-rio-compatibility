"use strict";

const assert=require("node:assert/strict");
const {spawnSync}=require("node:child_process");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {test}=require("node:test");

const source=path.join(__dirname,"..","suite");
const files=[
  "cases.js","engine.js","plans/contact.json","plans/nine-plays.json",
  "runner/play.cjs","runner/plan.cjs","runner/sequence.cjs","runner/contact.cjs",
  "runner/contact-inputs.json","runner/repeat.cjs","runner/measure.cjs",
  "plans/experimental-homer.json","runner/check-homer.cjs"
];

function extractFixture(t) {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),"Rio private é "));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  for (const file of files) {
    const target=path.join(folder,file);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.copyFileSync(path.join(source,file),target);
  }
  return folder;
}

function run(folder,file,args,status) {
  const result=spawnSync(process.execPath,[file,...args],{cwd:folder,encoding:"utf8"});
  assert.ifError(result.error);
  assert.equal(result.status,status,result.stdout+result.stderr);
  return result;
}

test("source-only preflight works without reading launch inputs",t=>{
  const folder=extractFixture(t);
  const out=path.join(folder,"would be output");
  const args=["--check","--plan","plans/contact.json","--rio","absent","--disc","absent","--out",out];
  const {stdout}=run(folder,"runner/play.cjs",args,0);
  assert.match(stdout,/Practice setup absent\. Plan check only/);
  assert.match(stdout,/6 plays/);
  assert.match(stdout,/Plan matches the contact reference/);
  assert.equal(fs.existsSync(out),false);
});

test("solo homer requires opt-in and rejects changes to the saved plan or boot inputs",t=>{
  const folder=extractFixture(t);
  const args=["--check","--plan","plans/experimental-homer.json"];
  assert.match(run(folder,"runner/play.cjs",args,2).stderr,/--experimental/);
  args.push("--experimental");
  const {stdout}=run(folder,"runner/play.cjs",args,0);
  assert.match(stdout,/Deterministic controller movie/);
  assert.match(stdout,/Experimental solo home run replay/);
  assert.doesNotMatch(stdout,/contact reference/);
  const plan=path.join(folder,args[2]);
  fs.appendFileSync(plan," ");
  assert.match(run(folder,"runner/play.cjs",args,2).stderr,/unchanged/);
  fs.copyFileSync(path.join(source,args[2]),plan);
  const inputs=path.join(folder,"runner/contact-inputs.json");
  const timeline=JSON.parse(fs.readFileSync(inputs));
  timeline.ports[0][0][1]--;
  fs.writeFileSync(inputs,JSON.stringify(timeline));
  assert.match(run(folder,"runner/play.cjs",args,2).stderr,/checksum mismatch/);
});

test("kit preflight rejects missing or changed setup before reporting a pass",t=>{
  const folder=extractFixture(t);
  fs.writeFileSync(path.join(folder,"SHA256SUMS"),"");
  const args=["--check","--plan","plans/nine-plays.json"];
  const missing=run(folder,"runner/play.cjs",args,2);
  assert.equal(missing.stdout,"");
  assert.match(missing.stderr,/Cannot read the practice setup/);
  fs.writeFileSync(path.join(folder,"runner/practice.txt"),"changed setup");
  const modified=run(folder,"runner/play.cjs",args,2);
  assert.equal(modified.stdout,"");
  assert.match(modified.stderr,/Practice setup does not match/);
});

test("preflight checks explicit setup paths and keeps malformed input private",t=>{
  const folder=extractFixture(t);
  const plan=path.join(folder,"private plan.json");
  const setup=path.join(folder,"private setup.txt");
  const malformed="private-plan-content";
  const args=["--check","--plan",plan];
  const missingPlan=run(folder,"runner/play.cjs",args,2);
  assert.match(missingPlan.stderr,/Cannot read the plan file/);
  fs.writeFileSync(plan,malformed);
  const syntax=run(folder,"runner/play.cjs",args,2);
  assert.match(syntax.stderr,/Cannot parse the plan JSON/);
  assert.ok(!syntax.stderr.includes(malformed));
  fs.copyFileSync(path.join(folder,"plans/nine-plays.json"),plan);
  const missingSetup=run(folder,"runner/play.cjs",[...args,"--setup",setup],2);
  assert.match(missingSetup.stderr,/Cannot read the practice setup/);
  fs.writeFileSync(setup,"changed setup");
  const wrongSetup=run(folder,"runner/play.cjs",[...args,"--setup",setup],2);
  assert.match(wrongSetup.stderr,/Practice setup does not match/);
  const options=run(folder,"runner/play.cjs",[...args,"private-positional-argument"],2);
  assert.match(options.stderr,/Invalid command options/);
  for (const result of [missingPlan,syntax,missingSetup,wrongSetup,options]) {
    assert.doesNotMatch(result.stderr,/private|\n\s+at /i);
  }
});

test("measure reports malformed or missing input without printing paths or report data",t=>{
  const folder=extractFixture(t);
  const report=path.join(folder,"private report.json");
  const missing=run(folder,"runner/measure.cjs",[report],1);
  fs.writeFileSync(report,"private-report-content");
  const malformed=run(folder,"runner/measure.cjs",[report],1);
  fs.writeFileSync(report,"null");
  const invalid=run(folder,"runner/measure.cjs",[report],1);
  for (const result of [missing,malformed,invalid]) {
    assert.equal(result.stdout,"");
    assert.match(result.stderr,/^STOP: Choose one readable JSON report/);
    assert.doesNotMatch(result.stderr,/private|\n\s+at /i);
  }
});
