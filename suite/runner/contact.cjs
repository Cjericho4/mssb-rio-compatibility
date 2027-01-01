"use strict";

const {createHash} = require("node:crypto");
const {isDeepStrictEqual} = require("node:util");

const script = ["slap","charge","forced-run","bunt","forced-run","take"].map(id=>[id]);
const setup = "569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87";
const expected = "deb879c32b304438fffe4d9c9b530f4fa86f18e16053e428c6802d087f76e04d";
const homerExpected = "db793a2fd3fcd71750cdb806cd062d5fb38ad48d4b5e6b6d269297eb1e3434de";
const packet = Buffer.from([0,0x40,0,0,128,128,128,128]);
const stride = packet.length * 2;
const padEnd = 3600;

function supported(plan) {
  return !plan.separate.length && isDeepStrictEqual(plan.script.map(h=>h.map(s=>s.id)),script);
}

function encode({polls,ports}) {
  if (!Number.isSafeInteger(polls) || polls<=0 || polls>150000 ||
      !Array.isArray(ports) || ports.length!==2) throw Error("Invalid controller timeline");
  const length = polls + padEnd;
  const file = Buffer.alloc(256 + length*stride);
  file.write("DTM\x1aGYQE01",0,"ascii");
  file[11] = 3;
  // Frame count is an estimate. Playback consumes individual eight-byte controller packets.
  file.writeBigUInt64LE(BigInt(Math.ceil(length/2)),13);
  file.writeBigUInt64LE(BigInt(length*2),21);
  file.writeBigUInt64LE(1735657200n,129);
  file.writeBigUInt64LE(486000000n * 1800n,237);
  file.fill(packet,256);
  for (const [port,intervals] of ports.entries()) {
    let next = 0;
    for (const [start,count,button,x] of intervals) {
      if (!Number.isSafeInteger(start) || start<next || !Number.isSafeInteger(count) ||
          count<=0 || start+count>polls || ![0,2,4].includes(button) ||
          ![128,255].includes(x))
        throw Error("Invalid poll range or controller state on port "+(port+1));
      next = start+count;
      for (let i=start;i<next;i++) {
        const offset = 256 + i*stride + port*packet.length;
        file[offset] = button;
        file[offset+4] = x;
      }
    }
  }
  return file;
}

function homerInputs() {
  const ports=require("./contact-inputs.json").ports.map(port=>port.filter(([start])=>start<=2021));
  ports[0].push([2164,142,2,128]);
  // Only the pitching side taps A after the opening swing. Boundaries count polls per pad.
  let start=2916;
  for (const [half,end] of [9366,15876,22386,28896,35406,41916].entries()) {
    for (let poll=start;poll<end;poll+=30) ports[1-half%2].push([poll,12,2,128]);
    start=end;
  }
  return {polls:45000,ports};
}

function buildMovie(plan,setupHash) {
  const homer=!plan.separate.length && isDeepStrictEqual(plan.script.map(h=>h.map(s=>s.id)),[["homer"],[],[],[],[],[]]);
  if (!homer && !supported(plan)) return null;
  if (setupHash!==setup) throw Error("Practice setup differs from the contact recording");
  const file = encode(homer ? homerInputs() : require("./contact-inputs.json"));
  if (createHash("sha256").update(file).digest("hex")!==(homer ? homerExpected : expected))
    throw Error("Controller input checksum mismatch");
  return file;
}

module.exports={buildMovie,encode,supported,expected,homerExpected};
