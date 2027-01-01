"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {dockerArgs} = require("../suite/runner/linux.cjs");

function fixture(t) {
  const base=fs.mkdtempSync(path.join(os.tmpdir(),"rio-linux-"));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const rio=path.join(base,"Rio extracted"),disc=path.join(base,"US disc.iso");
  const dir=path.join(base,"profile with spaces");
  fs.mkdirSync(rio);
  fs.mkdirSync(dir);
  fs.writeFileSync(disc,"GYQE01");
  const options={rio,disc,"linux-image":"sha256:"+"a".repeat(64)};
  const movie=path.join(dir,"inputs.dtm");
  const args=extra=>dockerArgs({...options,...extra},dir,"rio-check","1000:1000");
  return {base,movie,dir,args};
}

test("Linux movie input adds only the in-container file to the offline command",t=>{
  const {base,movie,dir,args}=fixture(t);
  fs.writeFileSync(movie,"placeholder");
  const live=args();
  assert.deepEqual(live.slice(-7),["-b","-u","/profile","-v","Null","-e","/disc.iso"]);
  assert.ok(!live.includes("-m"));
  const replay=args({movie:path.join(base,"external.dtm")});
  assert.deepEqual(replay,[...live.slice(0,-2),"-m","/profile/inputs.dtm","-e","/disc.iso"]);
  for (const flag of ["--network=none","--read-only","--cap-drop=ALL","--pull=never","--shm-size=1g"])
    assert.ok(replay.includes(flag),flag);
  const mounts=replay.filter(a=>a.startsWith("type=bind,"));
  assert.equal(mounts.length,3);
  assert.deepEqual(mounts.filter(a=>!a.endsWith(",readonly")),
    ["type=bind,source="+fs.realpathSync(dir)+",target=/profile"]);
});

test("Linux rejects missing and non-file movies before launch",t=>{
  const {movie,args}=fixture(t);
  assert.throws(()=>args({movie:true}),/inputs\.dtm/);
  fs.mkdirSync(movie);
  assert.throws(()=>args({movie:true}),/inputs\.dtm/);
});

test("Linux does not follow a link to another profile's movie",{skip:process.platform==="win32"},t=>{
  const {base,movie,args}=fixture(t);
  const other=path.join(base,"another.dtm");
  fs.writeFileSync(other,"placeholder");
  fs.symlinkSync(other,movie);
  assert.throws(()=>args({movie:true}),/inputs\.dtm/);
});
