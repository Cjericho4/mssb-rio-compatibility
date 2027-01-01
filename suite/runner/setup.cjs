"use strict";

const {createHash}=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");

const revision="d9ef8a4808b529c9a022634f98b6d472c1b6e4d3";
const url="https://raw.githubusercontent.com/ProjectRio/client/"+revision+
  "/Source/Core/Core/MSB_GenerateQuickMatchSetupGeckoCode.cpp";
const sourceHash="0b8137c45647b724d10242a4b28161b326b84313defb2c27d50e30f648c56f5b";
const setupHash="569fd9ec6ad4157ce2850ec2df73d90b76663be1602b139e600fb81fdb602b87";
const sha=data=>createHash("sha256").update(data).digest("hex");
const output=path.join(__dirname,"practice.txt");
const players=[2,2,2,32,48,24,25,23,3, 2,26,2,35,0,36,42,43,44];
const positions=[0,5,4,2,7,6,8,3,1, 0,5,3,4,8,2,6,1,7];

async function source(file) {
  const size=50401;
  let stream;
  if (file) {
    if (!fs.statSync(file).isFile()) throw Error("Choose a regular source file.");
    stream=fs.createReadStream(file,{end:size});
  } else {
    try {
      const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(20000)});
      if (response.status!==200 || !response.body) throw Error();
      stream=response.body;
    } catch {
      throw Error("Cannot download the Project Rio source. Check the connection or use --source FILE.");
    }
  }
  const bytes=Buffer.alloc(size);
  let length=0;
  for await (const chunk of stream) {
    if (length+chunk.length>size) throw Error("Project Rio source exceeds the expected size.");
    bytes.set(chunk,length);
    length+=chunk.length;
  }
  if (length!==size || sha(bytes)!==sourceHash)
    throw Error("Project Rio source checksum mismatch. Use the pinned file without edits.");
  return bytes.toString("utf8");
}

function render(text) {
  const block=/BOOT_TO_MATCH_TEMPLATE\[\] = \{([^}]+)\};/.exec(text);
  const words=block?.[1].match(/0x[0-9A-F]{8}/g);
  if (!words) throw Error("Missing Boot To Match template.");
  const template=Buffer.from(words.map(word=>word.slice(2)).join(""),"hex");
  const start=template.indexOf("RIOB");
  if (start!==32 || template.lastIndexOf("RIOB")!==start || start+340>template.length)
    throw Error("Unexpected match data layout.");

  // Rio's 340-byte RIOB block uses offsets from the four-byte marker.
  const data=template.subarray(start,start+340);
  data.fill(0,4);
  data.set([players[0],players[9],...players],4);
  data.set([255,255],80);
  data[85]=3;
  data[88]=2;
  data.set([1,1],90);
  data.set([255,255],101);
  data.set([1,...players,...positions,1,1],104);
  data.set(positions,206);
  data.fill(255,224,260);
  data.set([255,255],337);

  // The separate batting-order hook precedes the template. Its two variable
  // rows each expand to nine slots with the player and slot in the low bytes.
  const rows=[];
  let player=0;
  for (const [,args] of text.matchAll(/codes\.push_back\(MakeLine\((.*)\)\);/g)) {
    const pair=args.match(/0x[0-9A-F]{8}/g);
    if (pair?.length!==2) throw Error("Unexpected batting-order row.");
    const row=Buffer.from(pair.map(word=>word.slice(2)).join(""),"hex");
    if (!args.includes("charID")) rows.push(row);
    else for (let slot=0;slot<9;slot++) {
      const entry=Buffer.from(row);
      entry[3]=players[player++];
      entry[7]=slot;
      rows.push(entry);
    }
  }
  if (rows.length!==27 || player!==players.length) throw Error("Unexpected batting-order layout.");
  return Buffer.concat([...rows,template]).toString("hex").toUpperCase().replace(/(.{8})(.{8})/g,"$1 $2\n");
}

async function setup(args) {
  if (args.length && (args.length!==2 || args[0]!=="--source" || !args[1]))
    throw Error("Use node runner/setup.cjs [--source FILE].");
  const existing=fs.lstatSync(output,{throwIfNoEntry:false});
  if (existing) {
    if (!existing.isFile() || existing.size!==9774 || sha(fs.readFileSync(output))!==setupHash)
      throw Error("Existing runner/practice.txt does not match. Move it aside before retrying.");
    return;
  }
  const practice=render(await source(args[1]));
  if (sha(practice)!==setupHash) throw Error("Generated practice setup checksum mismatch.");
  fs.writeFileSync(output,practice,{flag:"wx",mode:0o600});
}

if (require.main===module) setup(process.argv.slice(2)).then(()=>{
  console.log("Ready. Verified runner/practice.txt.");
}).catch(error=>{
  const reason=error.code ? "Check source and destination files and permissions." : error.message;
  console.error("STOP. "+reason);
  process.exitCode=1;
});

module.exports={render,setup};
