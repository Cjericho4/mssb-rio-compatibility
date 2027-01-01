"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {spawn,execFileSync,spawnSync} = require("node:child_process");
const {createHash} = require("node:crypto");

const release = {
  AppRun:"ace68ef081714ac07abbc7c57e959ef7fa7c31211afc67073313a6cd5e7e8d0a",
  "usr/bin/dolphin-emu":"59e444e6e0a526caf9a22231632c66ead33f65b96d0a71a0fe8df4f2ef3d5407"
};

function sensor() {
  const root = "/sys/class/hwmon";
  for (const dir of fs.readdirSync(root)) {
    const base = path.join(root,dir);
    const file = fs.readdirSync(base).find(name=>/^temp\d+_label$/.test(name) &&
      /^(Tctl|Package id 0)$/.test(fs.readFileSync(path.join(base,name),"utf8").trim()));
    if (file) return path.join(base,file.replace("_label","_input"));
  }
  throw Error("Missing a Tctl or Package id 0 temperature sensor.");
}

function temperature(file) {
  const value = Number(fs.readFileSync(file,"utf8")) / 1000;
  if (!(value>0 && value<92)) throw Error("CPU temperature limit reached or sensor unavailable.");
  return value;
}

function check(o) {
  if (!/^sha256:[a-f0-9]{64}$/.test(o["linux-image"]))
    throw Error("Use --linux-image with the full ID of the local Linux runtime image.");
  o.rio=fs.realpathSync(o.rio);
  o.disc=fs.realpathSync(o.disc);
  if (!fs.statSync(o.disc).isFile() || o.rio==="/") throw Error("Check the disc file and extracted Rio folder.");
  for (const [name,digest] of Object.entries(release)) {
    const file=path.join(o.rio,name);
    if (createHash("sha256").update(fs.readFileSync(file)).digest("hex")!==digest)
      throw Error("Use the official Linux 2.3.2 AppImage extraction.");
  }
  if (fs.realpathSync(path.join(o.rio,"AppRun.wrapped"))!==path.join(o.rio,"usr/bin/dolphin-emu"))
    throw Error("Unexpected AppRun target.");
  if (/^(ProjectRio|dolphin-emu|AppRun\.wrapped)$/mi.test(execFileSync("ps",["-A","-o","comm="],{encoding:"utf8"})))
    throw Error("Close Rio before starting a practice run.");
  o.sensor=sensor();
  console.log("Starting CPU temperature",temperature(o.sensor));
}

function mount(source,target,writable=false) {
  const file=fs.realpathSync(source);
  if (file==="/" || /[,\r\n]/.test(file)) throw Error("Invalid test mount path.");
  return ["--mount","type=bind,source="+file+",target="+target+(writable?"":",readonly")];
}

function dockerArgs(o,dir,name,user) {
  const extra=o["linux-extra"];
  const libs=extra ? [...mount(extra,"/extra"),"-e","LD_LIBRARY_PATH=/extra"] : [];
  if (o.movie && !fs.lstatSync(path.join(dir,"inputs.dtm"),{throwIfNoEntry:false})?.isFile())
    throw Error("Expected inputs.dtm in the temporary profile.");
  const movie=o.movie ? ["-m","/profile/inputs.dtm"] : [];
  return [
    "run","--rm","--pull=never","--name",name,"--init","--shm-size=1g","--network=none",
    "--cap-drop=ALL","--security-opt=no-new-privileges","--user",user,
    "--ulimit","core=0","--entrypoint","/usr/bin/xvfb-run","--tmpfs","/tmp:mode=1777,size=1g",
    "--read-only","-e","HOME=/tmp",...libs,...mount(o.rio,"/rio"),...mount(o.disc,"/disc.iso"),
    ...mount(dir,"/profile",true),o["linux-image"],"-a","/rio/AppRun",
    "-b","-u","/profile","-v","Null",...movie,"-e","/disc.iso"
  ];
}

function launch(o,dir) {
  const name="rio-"+path.basename(dir).toLowerCase();
  const args=dockerArgs(o,dir,name,process.getuid()+":"+process.getgid());
  let peak=temperature(o.sensor),next=0;
  const proc=spawn("docker",args,{stdio:["ignore","ignore","inherit"]});
  proc.checkThermals=()=>{
    const now=performance.now();
    if (now>=next) {
      peak=Math.max(peak,temperature(o.sensor));
      next=now+500;
    }
  };
  proc.terminate=()=>{
    const stop=spawnSync("docker",["stop","--timeout","2",name],{stdio:"ignore",timeout:5000});
    if (stop.status!==0) proc.kill("SIGTERM");
  };
  proc.once("exit",()=>console.log("Peak CPU temperature",peak));
  return proc;
}

module.exports={check,launch,dockerArgs};
