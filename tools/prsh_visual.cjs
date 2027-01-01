"use strict";

const fs=require("node:fs");
const zlib=require("node:zlib");
const {parseArgs}=require("node:util");

const signature=Buffer.from("89504e470d0a1a0a","hex");
const pixelLimit=3840*2160;
const fileLimit=64*1024*1024;
const ignored=new Set(["tEXt","zTXt","iTXt","tIME","pHYs","sBIT","bKGD"]);
// These can change how equal pixel values look, so both files must carry the same ones.
const displayTypes=new Set(["gAMA","cHRM","sRGB","iCCP","cICP","eXIf"]);

function decode(bytes) {
  if (!bytes.subarray(0,8).equals(signature)) throw Error("Not a PNG.");
  let header, previous, at=8;
  const data=[], display=[];
  while (previous!=="IEND") {
    if (at+12>bytes.length) throw Error("Truncated PNG.");
    const end=at+8+bytes.readUInt32BE(at), type=bytes.toString("latin1",at+4,at+8);
    if (end+4>bytes.length) throw Error("Truncated PNG.");
    if (zlib.crc32(bytes.subarray(at+4,end))!==bytes.readUInt32BE(end)) throw Error("Corrupt PNG.");
    const body=bytes.subarray(at+8,end);
    if ((type==="IHDR")!==(at===8)) throw Error("Misordered PNG.");
    if (type==="IHDR") header=body;
    else if (type==="IDAT") {
      if (data.length && previous!=="IDAT") throw Error("Misordered PNG.");
      data.push(body);
    } else if (type==="IEND") {
      if (body.length || end+4!==bytes.length) throw Error("Invalid PNG end.");
    } else if (!ignored.has(type)) {
      if (!displayTypes.has(type)) throw Error("Unsupported PNG.");
      if (data.length) throw Error("Misordered PNG.");
      display.push(bytes.subarray(at,end));
    }
    previous=type;
    at=end+4;
  }
  if (header.length!==13) throw Error("Invalid PNG header.");
  const width=header.readUInt32BE(0), height=header.readUInt32BE(4);
  const channels={2:3,6:4}[header[9]];
  if (!width || !height || width*height>pixelLimit || header[8]!==8 || !channels ||
      header[10] || header[11] || header[12]) throw Error("Unsupported PNG.");
  const stride=width*channels, size=(stride+1)*height, packed=Buffer.concat(data);
  const {buffer:raw,engine}=zlib.inflateSync(packed,{maxOutputLength:size,info:true});
  if (raw.length!==size || engine.bytesWritten!==packed.length) throw Error("Invalid PNG data.");
  const rows=Buffer.alloc(stride*height);
  for (let y=0;y<height;y++) {
    const filter=raw[y*(stride+1)];
    if (filter>4) throw Error("Invalid PNG filter.");
    for (let x=0;x<stride;x++) {
      const out=y*stride+x;
      const left=x>=channels?rows[out-channels]:0, up=y?rows[out-stride]:0;
      const corner=x>=channels && y?rows[out-stride-channels]:0;
      let predicted=0;
      if (filter===1) predicted=left;
      else if (filter===2) predicted=up;
      else if (filter===3) predicted=(left+up)>>1;
      else if (filter===4) {
        const p=left+up-corner, a=Math.abs(p-left), b=Math.abs(p-up), c=Math.abs(p-corner);
        predicted=a<=b && a<=c?left:b<=c?up:corner;
      }
      rows[out]=raw[y*(stride+1)+1+x]+predicted;
    }
  }
  const pixel=i=>{
    const at=i*channels, alpha=channels===4?rows[at+3]:255;
    return alpha?rows.readUIntBE(at,3)*256+alpha:0;
  };
  return {width,height,pixel,display:Buffer.concat(display)};
}

function compare(baseline,current) {
  const scope="pixels in two saved PNG captures";
  let a,b;
  try {[a,b]=[decode(baseline),decode(current)];}
  catch {return {scope,status:"INCOMPLETE",reason:"Use two complete, static 8-bit RGB or RGBA PNG files without interlacing, a palette or a tRNS chunk."};}
  if (a.width!==b.width || a.height!==b.height)
    return {scope,status:"INCOMPLETE",reason:"Use captures with the same dimensions."};
  if (!a.display.equals(b.display))
    return {scope,status:"INCOMPLETE",reason:"Use captures with the same color and orientation data."};
  let changed=0, left=a.width, top=a.height, right=-1, bottom=-1;
  for (let i=0;i<a.width*a.height;i++) {
    if (a.pixel(i)===b.pixel(i)) continue;
    const x=i%a.width, y=Math.floor(i/a.width);
    changed++;
    left=Math.min(left,x); right=Math.max(right,x);
    top=Math.min(top,y); bottom=Math.max(bottom,y);
  }
  const result={scope,status:changed?"DIFFERENT":"MATCH",width:a.width,height:a.height,changedPixels:changed};
  if (changed) result.changedArea={left,top,width:right-left+1,height:bottom-top+1};
  return result;
}

function page(baseline,current,result) {
  const src=bytes=>"data:image/png;base64,"+bytes.toString("base64");
  const [a,b]=[src(baseline),src(current)];
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>PRSH board comparison</title>
<style>
body{font:16px sans-serif;margin:24px;background:#222;color:#eee}
main{display:grid;grid-template-columns:1fr 1fr;gap:16px}
figure{margin:0}img{display:block;width:100%}
.overlay{position:relative;isolation:isolate;background:#000}
.overlay img+img{position:absolute;inset:0;mix-blend-mode:difference}
</style>
<h1>PRSH board comparison</h1>
<p>${result.status}. ${result.changedPixels} changed pixels. Check the scores, sides, icons and runners in both images.</p>
<main>
<figure><figcaption>Baseline</figcaption><img alt="Baseline board" src="${a}"></figure>
<figure><figcaption>Current</figcaption><img alt="Current board" src="${b}"></figure>
<figure><figcaption>Difference. Black areas match.</figcaption><div class="overlay"><img alt="" src="${a}"><img alt="Difference" src="${b}"></div></figure>
</main></html>
`;
}

function main(args) {
  let values;
  try {
    ({values}=parseArgs({args,options:{baseline:{type:"string"},current:{type:"string"},out:{type:"string"}}}));
    if (!values.baseline || !values.current) throw Error();
  } catch {return {status:"INCOMPLETE",reason:"Use --baseline PNG --current PNG, with an optional --out HTML."};}
  let images;
  try {
    const stats=[values.baseline,values.current].map(file=>fs.statSync(file,{bigint:true}));
    if (stats.some(s=>!s.isFile() || s.size>BigInt(fileLimit))) throw Error();
    if (stats[0].dev===stats[1].dev && stats[0].ino===stats[1].ino)
      return {status:"INCOMPLETE",reason:"Use two separate capture files."};
    images=[values.baseline,values.current].map(file=>fs.readFileSync(file));
  } catch {return {status:"INCOMPLETE",reason:"Missing, unreadable or oversized capture."};}
  const result=compare(...images);
  if (values.out && result.status!=="INCOMPLETE") {
    try {fs.writeFileSync(values.out,page(...images,result),{flag:"wx",mode:0o600});}
    catch {return {...result,status:"INCOMPLETE",reason:"Could not create the review page. Use a new output path."};}
  }
  return result;
}

if (require.main===module) {
  const result=main(process.argv.slice(2));
  console.log(JSON.stringify(result,null,2));
  process.exitCode=result.status==="MATCH"?0:result.status==="DIFFERENT"?1:2;
}
module.exports={compare};
