"use strict";

const {createHash} = require("node:crypto");
const {isDeepStrictEqual} = require("node:util");

const script = ["slap","charge","forced-run","bunt","forced-run","take"].map(id=>[id]);
const setup = "569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87";
const expected = "deb879c32b304438fffe4d9c9b530f4fa86f18e16053e428c6802d087f76e04d";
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

function buildMovie(plan,setupHash) {
  if (!supported(plan)) return null;
  if (setupHash!==setup) throw Error("Practice setup differs from the contact recording");
  const file = encode(require("./contact-inputs.json"));
  if (createHash("sha256").update(file).digest("hex")!==expected)
    throw Error("Contact input checksum mismatch");
  return file;
}

module.exports={buildMovie,encode,supported,expected};
