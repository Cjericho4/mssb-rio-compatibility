"use strict";

const $ = id => document.getElementById(id);
const {index, halves, allow} = Engine;
const firstPreset = Object.keys(library.presets)[0];
const empty = () => Array(6).fill(null);
let ids = [...library.presets[firstPreset]], selected = 0, begun = -1, reviews = empty();
let reports = [], issues = [], auditDone = false, revisions = [], feeds = [];
const targets = Array(6).fill("");

function el(tag, value, cls) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (cls) node.className = cls;
  return node;
}
function action(label, fn, cls) {
  const b = el("button", label, cls);
  b.onclick = fn;
  return b;
}
function choice(control, value, title) {
  control.add(new Option(title, value));
}
function message(value = "") {
  $("message").hidden = !value;
  $("message").textContent = value;
}
function view(name) {
  message();
  document.querySelectorAll("main>section").forEach(s => s.hidden = s.id !== name);
  document.querySelectorAll("nav button").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === name));
  if (name === "catalog") {
    $("assign").value = selected;
    catalog();
  }
  if (name === "audit") auditView();
  if (name === "roster") roster();
  if (name === "plan") render();
  window.scrollTo(0, 0);
}
function save(name, data) {
  const blob = new Blob([typeof data === "string" ? data : JSON.stringify(data, null, 2)],
    {type:typeof data === "string" ? "text/csv" : "application/json"});
  const a = el("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function instructions(c, i) {
  const [bat, field] = typeof i === "number" ? (i%2 ? ["Home","Away"] : ["Away","Home"]) : ["Offense", "Defense"];
  const list = el("dl");
  const side = c.area === "Separate checks";
  const lines = [["Set up",c.setup], [side ? "Operator 1" : bat + " · bat",c.offense],
    [side ? "Operator 2" : field + " · field",c.defense], ["Verify",c.expect]];
  for (const [name,value] of lines) list.append(el("dt",name),el("dd",value));
  return list;
}
function evidence(c) {
  return c.signal ? "Rio can locate a candidate. Check the whole play before passing it." :
    "Operator check. Use the visible action and outcome. A score alone is insufficient.";
}
function allocate(i, id) {
  if (auditDone || i <= begun || !allow(id, i)) return;
  if (ids[i] !== id) {
    if (begun >= 0) revisions.push({after:halves[begun], half:halves[i], from:ids[i], to:id});
    ids[i] = id;
    targets[i] = "";
    $("preset").value = "";
    resetAudit();
  }
  selected = i;
  render();
}
function render() {
  const rail = $("halves");
  rail.replaceChildren();
  ids.forEach((id,i) => {
    const b = action(id ? index.get(id).title : "Close the half", () => { selected = i; render(); });
    b.prepend(el("span", halves[i] + (i === 5 ? " · Optional" : "") + (i <= begun ? " · Locked" : "")));
    b.setAttribute("aria-pressed", selected === i);
    rail.append(b);
  });
  for (const id of ["fixture","mode","preset","import","clear"]) $(id).disabled = begun >= 0 || auditDone;
  const i = selected, c = index.get(ids[i]), card = $("card");
  const title = el("div", undefined, "row");
  title.append(el("span", halves[i] + (i === 5 ? " · Optional" : ""), "chip"),
    action("Browse tests", () => view("catalog")));
  const label = el("label","Test for this half");
  const options = el("select");
  options.id = "pick";
  choice(options, "", "Close the half without a test");
  for (const item of library.cases) {
    if (allow(item.id,i)) choice(options, item.id, item.area + " · " + item.title);
  }
  options.value = ids[i] || "";
  options.disabled = i <= begun || auditDone;
  options.onchange = () => allocate(i, options.value || null);
  label.append(options);
  const target = el("label","Target and control settings");
  const input = el("input");
  input.id = "target";
  input.placeholder = "e.g. Home slot 2 · DK · second base → pitcher";
  input.maxLength = 140;
  input.disabled = i <= begun || auditDone;
  input.value = targets[i];
  input.oninput = () => { targets[i] = input.value; };
  target.append(input);
  card.replaceChildren(title, label);
  if (c) {
    card.append(target, instructions(c,i), el("p",evidence(c),"fine"));
    const pair = Engine.controls(c.id);
    const detail = pair ? "Offline runner mapping · " + pair.bat + " / " + pair.field +
      (pair.until === "half-end" ? ". Verify the result separately." :
        ". Stop outside pitches after the first " + pair.until + ".") :
      "Operator required · Do not substitute a generic swing or pitch.";
    card.append(el("p",detail,"fine"));
    card.append(el("p","Stop setup at " + Engine.budget(c.id) + " pitches or three outs. Mark an unmet setup as not reached. Finish with called strikes.","fine"));
  } else {
    card.append(el("p","Take strikes to finish the half. If the game ends first, leave this slot unplayed."));
  }
  if (i === 5) card.append(el("p","Skip if the home team already leads after the top of the third.","warn"));
  if (auditDone) {
    card.append(action("Return to review", () => view("audit")));
  } else if (i === begun + 1) {
    const start = action("Start " + halves[i].toLowerCase() + " · Lock script", () => {
      if (!$("fixture").value.trim()) { $("fixture").focus(); message("Enter the park, build and roster reference before starting."); return; }
      message();
      begun = i;
      render();
    }, "primary");
    start.id = "lock";
    card.append(start);
  } else if (i <= begun) {
    card.append(el("p","Script locked. Run the actions above, then finish the half. Record the event number.","good"),
      action(i === 5 ? "Review results" : "Next half", () => {
        if (i === 5) view("audit");
        else { selected++; render(); }
      }, "primary"));
  } else {
    card.append(el("p","Edit freely until you start this half. Lock halves in order.","fine"));
  }
}
function catalog() {
  const q = $("search").value.toLowerCase().trim(), area = $("area").value, dest = Number($("assign").value);
  const list = $("cases");
  list.replaceChildren();
  for (const item of library.cases) {
    if ((area && area !== item.area) || !Object.values(item).join(" ").toLowerCase().includes(q)) continue;
    const d = el("details");
    d.append(el("summary", item.title + " · " + item.area), instructions(item), el("p",evidence(item),"fine"));
    if (item.area === "Separate checks") d.append(el("p","Run separately. Record the case ID and outcome in the checklist.","fine"));
    else if (!allow(item.id,dest)) d.append(el("p","Choose a compatible half-inning.","warn"));
    else if (!auditDone && dest > begun) d.append(action("Use in " + halves[dest], () => {
      allocate(dest, item.id);
      view("plan");
    }, "primary"));
    else d.append(el("p","That half has already started. Choose a future half.","fine"));
    d.append(el("small","  ID · " + item.id));
    list.append(d);
  }
  $("count").textContent = list.childElementCount + " of " + library.cases.length + " tests";
}
function roster() {
  const ability = $("ability").value, query = $("name").value.toLowerCase().trim();
  const grid = $("people");
  grid.replaceChildren();
  for (const p of characters) {
    if (ability && !p.abilities.includes(Number(ability))) continue;
    if (query && !p.name.toLowerCase().includes(query) && String(p.id) !== query) continue;
    const item = el("article");
    item.append(el("p", "ID " + p.id + (p.captain ? " · Captain" : ""), "label"), el("h3", p.name),
      el("p","Star swing · " + p.swing), el("p","Star pitch · " + p.pitch));
    for (const bit of p.abilities) {
      const c = index.get(library.abilities[bit]);
      item.append(action(c.title, () => {
        $("area").value = c.area;
        $("search").value = c.title;
        view("catalog");
      }));
    }
    grid.append(item);
  }
  $("eligible").textContent = grid.childElementCount + " of " + characters.length + " stock characters · expectations only";
}
function csv() {
  const rows = [["character_id","character","case","expected","fixture","half","side","slot","event","status","proof"]];
  for (const p of characters) {
    const list = ["slap","charge","bunt","single","advance","ground","fly","curve","uniform","star-hit","star-pitch",
      ...(p.captain ? ["captain-bat","captain-arm"] : []), ...p.abilities.map(n => library.abilities[n])];
    for (const id of list) {
      const expected = id === "star-hit" ? p.swing : id === "star-pitch" ? p.pitch : index.get(id).expect;
      rows.push([p.id,p.name,id,expected,"","","","","","Not run",""]);
    }
  }
  for (const c of library.cases.filter(c => c.area === "Separate checks"))
    rows.push(["","",c.id,c.expect,"","","","","","Not run",""]);
  save("coverage.csv",rows.map(row => row.map(x => '"' + String(x).replaceAll('"','""') + '"').join(",")).join("\r\n"));
}

function planData() {
  return Engine.makePlan(ids,targets,$("mode").value,$("fixture").value);
}
function openPlan(data) {
  if (begun >= 0 || data?.format !== "mssb-three-innings-v1" || data.innings !== 3 ||
      !["solo","pair","broadcast"].includes(data.mode) || typeof data.fixture !== "string" ||
      data.fixture.length > 120 || !Array.isArray(data.halves)) throw Error("Choose a saved three-inning plan.");
  const choices = data.halves.map((h,i) => {
    if (h.half !== halves[i] || typeof h.target !== "string" || h.target.length > 140) throw Error("Invalid half or target.");
    return h.id;
  });
  Engine.verifyPlan(choices);
  ids = choices;
  data.halves.forEach((h,i) => targets[i] = h.target);
  $("fixture").value = data.fixture;
  $("mode").value = data.mode;
  $("preset").value = "";
  selected = 0;
  resetAudit();
  view("plan");
}
function printPlan() {
  $("paper")?.remove();
  const paper = el("div");
  paper.id = "paper";
  paper.append(el("h2","MSSB · Three-inning game plan"), el("p",$("fixture").value + " · " + $("mode").selectedOptions[0].text));
  for (const h of planData().halves) {
    const item = el("article");
    item.append(el("h3", h.half + (h.optional ? " (optional)" : "") + " · " + (h.script?.title || "Close the half")));
    if (h.target) item.append(el("p",h.target));
    if (h.script) item.append(instructions(h.script, halves.indexOf(h.half)));
    item.append(el("small","Event ______    Slot ______    Outcome ____________    Proof ___________________"));
    paper.append(item);
  }
  document.body.append(paper);
  window.print();
}


function resetAudit() {
  reports = [];
  feeds = [];
  issues = [];
  auditDone = false;
  reviews = empty();
  $("results").replaceChildren();
  $("verdicts").replaceChildren();
}
function auditView() {
  $("peer").hidden = $("mode").value === "solo";
  $("boardfiles").hidden = $("mode").value !== "broadcast";
  if (!auditDone) {
    $("results").replaceChildren(el("p","Lock each script before its half. Files loaded without a locked plan can show examples only.","fine"));
    $("export").disabled = true;
    return;
  }
  $("export").disabled = false;
  const list = $("verdicts");
  list.replaceChildren();
  ids.forEach((id,i) => {
    if (!id) return;
    const item = el("article"), c = index.get(id);
    const subset = reports[0].Events.filter(e => Engine.group(e) === i);
    const candidates = Engine.find(reports[0],id,i);
    item.append(el("p",halves[i] + (i === 5 ? " · Optional" : ""),"label"), el("h2",c.title));
    if (targets[i]) item.append(el("p",targets[i]));
    if (subset.length === 0) {
      item.append(el("p","Half not played. No coverage.","warn"));
    } else {
      item.append(el("p",c.expect));
      const note = c.signal ? (candidates.length ? "Candidate events · " + candidates.join(", ") :
        "No matching event. Check the setup or report a mismatch.") : "Manual observation required.";
      item.append(el("p",note,"fine"));
      if (reviews[i]) {
        const v = reviews[i];
        item.append(el("p",v.outcome + " · " + v.note, v.outcome === "Pass" ? "good" : "warn"),
          action("Reopen review", () => { reviews[i] = null; auditView(); }));
      } else if (i > begun || issues.length) {
        item.append(el("p",i > begun ? "No locked script. Observation only." : "Run did not meet the evidence requirements.","warn"));
      } else {
        const field = el("label","Event from this half"), event = el("select");
        choice(event,"","Select a witnessed event");
        for (const e of subset) {
          const n = e["Event Num"];
          choice(event,String(n),"#" + n + " · Batter " + e["Batter Roster Loc"] + " · Pitcher " +
            e["Pitcher Roster Loc"] + " · " + e["Result of AB"]);
        }
        field.append(event);
        const noteLabel = el("label","Observed result or reason · No names or account data");
        const proof = el("input");
        proof.maxLength = 200;
        proof.placeholder = "Example · Slot 2 on mound, slot 0 at 2B, both feeds";
        noteLabel.append(proof);
        item.append(field,noteLabel);
        const checks = ["I verified the setup, controls, target slots and expected outcome."];
        if ($("mode").value !== "solo") checks.push("I used independent reports and checked both clients.");
        if ($("mode").value === "broadcast") checks.push("I checked both PRSH feeds and both rendered OBS scenes at this play.");
        const boxes = checks.map(text => {
          const input = el("input"), label = el("label",text);
          input.type = "checkbox";
          label.prepend(input);
          item.append(label);
          return input;
        });
        const hint = el("p","","warn");
        hint.hidden = true;
        function mark(outcome) {
          let error = "";
          if (!proof.value.trim()) error = "Describe the observation or the missing setup.";
          else if (outcome === "Pass" && (event.value === "" || !candidates.includes(Number(event.value))))
            error = "Select a matching event. An unmet setup cannot pass.";
          else if (outcome === "Pass" && !boxes.every(b => b.checked)) error = "Complete each evidence check first.";
          if (error) { hint.textContent = error; hint.hidden = false; return; }
          reviews[i] = {outcome, note:proof.value.trim(), event:event.value === "" ? null : Number(event.value),
            witnessed:checks.filter((_,j) => boxes[j].checked)};
          auditView();
        }
        item.append(hint);
        for (const status of ["Pass","Fail","Blocked","Not reached"])
          item.append(action(status, () => mark(status),status === "Pass" ? "primary" : ""));
      }
    }
    list.append(item);
  });
}
async function loadReports() {
  const files = [$("file1").files[0]];
  if ($("mode").value !== "solo") files.push($("file2").files[0]);
  resetAudit();
  auditView();
  const summary = $("results");
  try {
    if (files.some(f => !f)) throw Error("Choose the required decoded report from each machine.");
    if (files.some(f => f.size > 24 * 1024 * 1024)) throw Error("Expected a short game report under 24 MB.");
    const loaded = await Promise.all(files.map(async f => JSON.parse(await f.text())));
    const audits = loaded.map(r => Engine.audit(r));
    reports = loaded;
    issues = audits.flatMap((a,i) => a.errors.map(s => "Report " + (i+1) + " · " + s));
    if (reports.length === 2) {
      const conflict = Engine.compare(...reports);
      if (conflict) issues.push(conflict);
      if (!reports.every(r => r.Netplay === 1)) issues.push("Expected two NetPlay reports.");
      if (files[0].name === files[1].name && files[0].size === files[1].size &&
          files[0].lastModified === files[1].lastModified) issues.push("Check for the same file twice. Use separate copies with distinct names.");
    }
    if ($("mode").value === "broadcast") {
      const logs = [$("board1").files[0],$("board2").files[0]];
      if (logs.some(f => !f || f.size > 4000000)) throw Error("Choose two compact PRSH logs from watch.cjs.");
      if (logs[0].name === logs[1].name && logs[0].lastModified === logs[1].lastModified &&
          logs[0].size === logs[1].size) issues.push("Choose distinct logs for each feed.");
      for (const [i,f] of logs.entries()) {
        const rows = (await f.text()).trim().split(/\r?\n/).map(line => JSON.parse(line));
        const feed = Engine.checkBoard(reports[i],rows,ids);
        feeds.push(feed);
        if (feed.differences.length) issues.push("PRSH " + (i+1) + " · " + feed.differences[0]);
      }
    }
    const {away,home,count} = audits[0];
    summary.replaceChildren(el("h2","Away " + away + " – " + home + " Home · " + count + " events"));
    feeds.forEach((f,i) => summary.append(el("p","PRSH " + (i+1) + " · " + f.matched + " of " + f.total + " starts match.")));
    if (issues.length) {
      const list = el("ul");
      for (const issue of issues) list.append(el("li",issue));
      summary.append(el("p","Evidence incomplete. No passes awarded.","warn"), list);
    } else {
      summary.append(el("p",reports.length === 2 ? "Both reports passed the data checks. Review the plays below." :
        "Report passed the data checks. Review the plays below.","good"));
    }
    auditDone = true;
    auditView();
  } catch (e) {
    resetAudit();
    auditView();
    summary.replaceChildren(el("p",e instanceof SyntaxError ? "Invalid JSON. Choose a complete decoded report." : e.message, "warn"));
  }
}
function exportReview() {
  const report = reports[0];
  const outcomes = ids.map((id,i) => {
    const played = report.Events.some(e => Engine.group(e) === i);
    return {half:halves[i], id, target:targets[i], locked:i<=begun,
      candidates:id && index.get(id).signal ? Engine.find(report,id,i) : [],
      ...reviews[i] || {outcome:!id ? "Unassigned" : !played ? "Not played" :
        issues.length ? "Invalid run" : i > begun ? "Not scripted" : "Awaiting review"}};
  });
  save("game-review.json",{format:"mssb-review-v1",fixture:$("fixture").value, mode:$("mode").value,
    reportCount:reports.length, issues, revisions, feeds, score:[report["Away Score"], report["Home Score"]],
    completedEvents:report.Events.length, outcomes, passes:outcomes.filter(x => x.outcome === "Pass").length});
}

document.querySelectorAll("nav button").forEach(b => b.onclick = () => view(b.dataset.view));
for (const a of new Set(library.cases.map(c => c.area))) choice($("area"),a,a);
halves.forEach((h,i) => choice($("assign"),String(i),h));
library.abilities.forEach((id,i) => choice($("ability"),String(i),index.get(id).title));
choice($("preset"),"","Custom selection");
for (const title of Object.keys(library.presets)) choice($("preset"),title,title);
$("preset").value = firstPreset;
$("preset").onchange = () => {
  if (begun >= 0 || !$("preset").value) return;
  ids = [...library.presets[$("preset").value]];
  targets.fill("");
  selected = 0;
  resetAudit();
  render();
};
$("clear").onclick = () => {
  ids = empty(); targets.fill(""); selected = 0; $("preset").value = ""; resetAudit(); render();
};
$("mode").onchange = resetAudit;
for (const key of ["search","area","assign"]) $(key).oninput = catalog;
for (const key of ["name","ability"]) $(key).oninput = roster;
$("matrix").onclick = csv;
$("print").onclick = printPlan;
$("save").onclick = () => save("game-plan.json",planData());
$("import").onclick = () => $("source").click();
$("source").onchange = async () => {
  try {
    const file = $("source").files[0];
    if (!file) return;
    if (file.size>100000) throw Error("Choose a small saved plan.");
    openPlan(JSON.parse(await file.text()));
  } catch { message("Invalid plan. Check the format, case IDs and order of the six halves."); }
  finally { $("source").value = ""; }
};
$("load").onclick = loadReports;
$("file1").onchange = $("file2").onchange = $("board1").onchange = $("board2").onchange = () => { resetAudit(); auditView(); };
$("export").onclick = exportReview;
$("reset").onclick = () => {
  if (!window.confirm("Clear the review and unlock the same plan for a new game? Save any needed results first.")) return;
  begun = -1; selected = 0; revisions = []; resetAudit();
  $("file1").value = $("file2").value = $("board1").value = $("board2").value = "";
  view("plan");
};
render();
