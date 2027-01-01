"use strict";

const dgram = require("node:dgram");
const {once} = require("node:events");
const {randomBytes} = require("node:crypto");
const {crc32} = require("node:zlib");

const local = "127.0.0.1";
const list = 0x100001, pad = 0x100002;
const name = "RioPractice";

function configuration(port,count=2) {
  const maps = [0,1].slice(0,count).map(i => `[GCPad${i+1}]
Device = DSUClient/${i}/${name}
Buttons/A = \`Cross\`
Buttons/B = \`Circle\`
Buttons/Start = \`Options\`
Main Stick/Left = \`Left X-\`
Main Stick/Right = \`Left X+\`
Main Stick/Down = \`Left Y-\`
Main Stick/Up = \`Left Y+\`
Main Stick/Dead Zone = 0
`).join("");
  return {"DSUClient.ini":`[Server]\nEnabled = True\nEntries = ${name}:${local}:${port};\n`,"GCPadNew.ini":maps};
}

// Rio 2.3.2 uses the packed, little-endian CemuHook messages in DualShockUDPProto.h.
function request(data) {
  if (data.length!==28 || data.readUInt32LE(0)!==0x43555344 ||
      data.readUInt16LE(4)!==1001 || data.readUInt16LE(6)!==12) return null;
  const copy=Buffer.from(data);
  copy.writeUInt32LE(0,8);
  if (crc32(copy)!==data.readUInt32LE(8)) return null;
  const type=data.readUInt32LE(16), uid=data.readUInt32LE(12);
  if (type===list && data.readUInt32LE(20)===4 && data.readUInt32LE(24)===0x03020100) return {type,uid};
  if (type===pad && data[20]===1 && data[21]<2) return {type,uid,id:data[21]};
  return null;
}

function packet(uid,id,counter,state) {
  const data=Buffer.alloc(state ? 100 : 32);
  data.write("DSUS");
  data.writeUInt16LE(1001,4);
  data.writeUInt16LE(data.length-16,6);
  data.writeUInt32LE(uid,12);
  data.writeUInt32LE(state ? pad : list,16);
  data.set([id,2,2,1,2,0,0,0,0,id+1,5,Number(Boolean(state))],20);
  if (state) {
    const [button,x]=state;
    data.writeUInt32LE(counter>>>0,32);
    data[36]=button==="START" ? 8 : 0;
    data[37]=button==="A" ? 32 : button==="B" ? 64 : 0;
    data.set([x===1?255:x===0?0:128,128,128,128],40);
    data[49]=button==="A" ? 255 : 0;
    data[50]=button==="B" ? 255 : 0;
  }
  data.writeUInt32LE(crc32(data),8);
  return data;
}

async function open(count=2) {
  if (![1,2].includes(count)) throw Error('Choose one or two local pads.');
  const socket=dgram.createSocket("udp4");
  const server=randomBytes(4).readUInt32LE();
  const pads=[0,1].slice(0,count).map(id=>({id,counter:0,last:0,state:["",0.5]}));
  let client,error,closing,closed=false;
  const fail=e=>{error=e;};
  socket.on("error",fail);
  socket.bind({address:local,port:0,exclusive:true});
  try {await once(socket,"listening");} catch(e) {socket.close(); throw e;}
  const emit=p=>{
    if (p.port && !closed && performance.now()-p.last<3000)
      socket.send(packet(server,p.id,++p.counter,p.state),p.port,local);
  };
  socket.on("message",(data,remote)=>{
    if (closed || remote.address!==local) return;
    const msg=request(data);
    if (!msg || (client!==undefined && msg.uid!==client)) return;
    if (msg.type===list) {
      client=msg.uid;
      for (const p of pads) socket.send(packet(server,p.id),remote.port,local);
    } else if (client===msg.uid && msg.id<count) {
      const p=pads[msg.id];
      p.port=remote.port;
      p.last=performance.now();
      emit(p);
    }
  });
  const tick=setInterval(()=>pads.forEach(emit),4);
  const start=performance.now();
  return {
    config:configuration(socket.address().port,count),
    ready() {return pads.every(p=>p.port && performance.now()-p.last<3000);},
    update(states) {
      if (error) throw error;
      const now=performance.now();
      for (const p of pads) {
        if ((!p.port && now-start>15000) || (p.port && now-p.last>=3000))
          throw Error("Rio did not maintain local controller "+(p.id+1));
        const state=states[p.id];
        if (state[0]!==p.state[0] || state[1]!==p.state[1]) {
          p.state=state;
          emit(p);
        }
      }
    },
    close() {
      if (closing) return closing;
      closed=true;
      clearInterval(tick);
      closing=(async()=>{
        // Node defers datagram sends even to numeric addresses before handing them to the socket.
        const releases=await Promise.allSettled(pads.filter(p=>p.port).map(p=>new Promise((resolve,reject)=>{
          socket.send(packet(server,p.id,++p.counter,["",0.5]),p.port,local,error=>error ? reject(error) : resolve());
        })));
        await new Promise(resolve=>socket.close(resolve));
        const failed=releases.find(result=>result.status==="rejected");
        if (failed) throw failed.reason;
      })();
      return closing;
    }
  };
}
module.exports={open,packet,request,configuration};
