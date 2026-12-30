"""Render an offline field guide from the pinned, generated inventory."""
import csv
from collections import defaultdict
from html import escape
from pathlib import Path
import json

ROOT = Path(__file__).resolve().parents[1]
DOC = ROOT / "docs"


def data(name):
    with (DOC / name).open(encoding="utf-8") as source:
        return list(csv.DictReader(source))


def render(row, sites):
    keys = ("key", "member","declared","first","width","module","indexing","producer","status","notes")
    key, member, address, first, width, mod, index, code, status, notes = (escape(row[k]) for k in keys)
    links = " · ".join(f'<a href="{escape(row[n])}">{label}</a>' for n,label in
                       (("rio","Rio declaration"),("definition","Field or producer"),
                        ("symbol","Storage"),("gecko","Gecko")) if row[n] and (n!="gecko" or row[n]!=row["definition"]))
    detail = "".join(f'<li><a href="{escape(s["source"])}">{s["file"].split(".")[-1]}:{s["line"]}</a>'
                     f' {escape(s["method"])} · {s["width"]} · {s["kind"]}<br>'
                     f'<code>{escape(s["operand_or_label"])}</code></li>' for s in sites)
    if detail:
        detail = "<ol>"+detail+"</ol>"
    else:
        detail = "<p>No direct reference to this identifier.</p>"
    suffix = f' · member byte +{row["byte"]}' if row["byte"] else ""
    special = "yes" if row["gecko"] else "no"
    return f"""<details data-mod="{mod}" data-state="{status}" data-code="{special}">
<summary><span class="key">{key}<small>{member}</small></span><span>{address}<small>{width or status}</small></span>
<span>{mod}<small>{code}</small></span><span>{len(sites)}</span></summary>
<div class="expanded"><b>{status} · first location {first}{suffix}</b>
<p>{index}</p><p class="note">{notes}</p><p>{links}</p>{detail}</div></details>"""


PAGE = """<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Project Rio · Stat tracker field guide</title>
<style>
:root{color-scheme:light;--ink:#122d3e;--dim:#496375;--accent:#046956;--line:#d6e1e4}
*{box-sizing:border-box}body{margin:0;color:var(--ink);background:#f5f7f7;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
main,header>div{max-width:1160px;margin:auto;padding:1.4rem 3vw}header{background:var(--ink);color:#fff;border-top:6px solid #72dfba}
h1{font-size:clamp(1.8rem,4vw,3.25rem);letter-spacing:-.04em;margin:.3rem 0;line-height:1.14}
h2{font-size:1.35rem;letter-spacing:-.025em;margin:0 0 .5rem}p{margin:.4em 0 .7em}header p{max-width:780px;color:#d9e8ee}
.kicker,.head{font-size:.76rem;text-transform:uppercase;font-weight:700;letter-spacing:.09em}
.kicker{color:#86e6c8}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:.6rem;margin:1.4rem 0 .6rem}
.metrics div{border-left:2px solid #52978e;padding:.2rem .8rem;color:#dcebed}.metrics b{color:white;display:block;font-size:1.8rem}
a{color:var(--accent);text-underline-offset:3px}nav{display:flex;flex-wrap:wrap;gap:.5rem 1rem;margin:0 0 1.2rem;font-size:.93rem}
.case{background:white;padding:1rem 1.25rem;margin-bottom:1.6rem;border:1px solid var(--line);border-radius:.45rem}
table{border-collapse:collapse;font-size:.92rem;width:100%;margin:.7rem 0}td,th{padding:.45rem;text-align:left;border-bottom:1px solid var(--line)}
th{color:var(--dim)}.fail,.note{color:#8c3d11;font-weight:600}.pass{color:var(--accent);font-weight:600}
.filters{display:flex;flex-wrap:wrap;align-items:flex-end;gap:.5rem;background:#f5f7f7;padding:.65rem 0;position:sticky;top:0;z-index:1}
label{font-size:.84rem;font-weight:600}label:first-child{flex:1 0 14rem}input,select,button{display:block;font:inherit;font-size:1rem;border:1px solid #9baeb8;color:var(--ink);background:white;border-radius:.3rem;height:2.55rem;padding:.3rem .7rem;width:100%}
button{background:var(--accent);color:white;cursor:pointer;width:auto;border:none}button:focus-visible,summary:focus-visible{outline:3px solid #147dbb}
.head,summary{display:grid;align-items:center;gap:.7rem;grid-template-columns:minmax(0,1fr) 9rem 12rem 3rem;padding:.82rem 1rem}
.head{background:#e7edee;color:var(--dim)}details{background:white;border-bottom:1px solid var(--line)}
summary{cursor:pointer;font-size:.9rem;overflow-wrap:anywhere}summary::-webkit-details-marker{display:none}
summary:hover,details[open] summary{background:#e7f7f3}summary span:first-child:before{content:"＋ ";color:var(--accent)}details[open] summary span:first-child:before{content:"− "}
.key,code{font:600 .88rem/1.5 ui-monospace,Menlo,Consolas,monospace;overflow-wrap:anywhere}
small{display:block;font:400 .84rem/1.42 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--dim)}
.expanded{margin:.7rem 1.5rem;padding:0 1rem;border-left:3px solid #78bcac;font-size:.94rem}
li{padding:.3rem 0}#count{color:var(--dim);font-size:.92rem}footer{margin:2rem 0}
@media(max-width:760px){.metrics{grid-template-columns:1fr 1fr}.head{display:none}summary{grid-template-columns:1fr 1fr 2rem}.key{grid-column:1/-1}.filters{position:static}table{font-size:.78rem}td,th{padding:.28rem}.case{padding:.7rem}label{max-width:100%}.expanded{margin:.7rem 0}}
</style>
<header><div><span class="kicker">Mario Superstar Baseball &nbsp; / &nbsp; GYQE01 &nbsp; / &nbsp; Rio 2.3.1</span>
<h1>Stat tracker field guide</h1>
<p>Trace a Rio read back to game storage or the code that produced it. Expand a field to see the index calculation, read widths and pinned source lines.</p>
<div class="metrics"><div><b>@sites@</b>read sites</div><div><b>@rel@</b>game.rel keys</div><div><b>@dol@</b>main.dol keys</div><div><b>@scratch@</b>Gecko scratch keys</div></div>
</div></header><main>
<nav><a href="../README.md">Overview</a><a href="in-game.md">Inside game.rel</a><a href="mac.md">Earlier Mac games</a><a href="dependencies.md">System and Gecko map</a><a href="probe.md">Repeat the test</a>
<a href="../results/probe.json">Test data</a><a href="fields.csv">Fields CSV</a><a href="reads.csv">Read sites CSV</a></nav>
<section class="case"><h2>Inside game.rel · Mac, Rio 2.3.0</h2>
<p>Each row compares the original disc with a private build of the same game. The module recorded both captains, every pitch and all three values at contact. The right column compares the field positions in Rio’s HUD with the nine slot-position pairs in the module.</p>
<table><thead><tr><th>Captain slots · away / home</th><th>Away – home</th><th>Pitch matches</th><th>Contact matches</th><th>HUD positions correct</th></tr></thead>
<tbody>@inside@</tbody></table>
<p><b>Which DK pitched?</b> In the reordered case the game identified home slot 2 as pitcher. Rio assigned the position to slot 0. The same error occurred on the original disc.</p>
<small>Three-inning CPU practice. The modified games and their controls produced the same reports and ordered HUD updates except for run metadata. No online play. <a href="../results/in-game.json">View pitch logs</a>.</small></section>
<section class="case"><h2>Earlier Mac games · external observer</h2>
<p>Home slot 2 threw 36 pitches in the reordered game. The pitch log got that right. The field map listed slot 0 as pitcher and the final position breakdown credited slot 0 with 18 batters at pitcher.</p>
<table><thead><tr><th>Practice game</th><th>Away – home</th><th>Pitches matched</th><th>HUD phases with correct positions</th></tr></thead>
<tbody>@games@</tbody></table>
<small>Official Rio 2.3.0 on the original disc. The separate PowerPC observer read selected game data via MemoryWatcher. The second game deliberately reversed two batting rows. The final game used Metal. Its offline Null replay matched all 53 pitch events, 18 stat rows and 106 HUD updates after excluding run metadata.</small></section>
<section class="case"><h2>Isolated test with a pitcher change</h2>
<p>DK in slot 2 pitched once. After the swap, DK in slot 0 pitched twice. Each trial used one of two batting orders. Each order ran on both sides with each assignment of team 0.</p>
<table><thead><tr><th>Batting rows</th><th>Game pitcher</th><th>Rio field map</th><th>Paired reader</th></tr></thead>
<tbody>@trial@</tbody></table>
<p><b>Why it matters</b> &nbsp;The game stores a roster ID and position together. Rio's field map uses the row number as the roster ID. Both readers agree when those numbers match.</p>
<small>Isolated PowerPC modules and compiled Rio field tracking. The ordered triples identify the pitcher on three pitches. Totals count full position maps. This test runs the assignment logic in isolation. See the separate Mac trials above.</small></section>
<h2>Find a dependency</h2>
<div class="filters"><label>Search<input id="q" type="search" placeholder="Field, method, code or address"></label>
<label>Source<select id="mod"><option value="">All sources</option><option>game.rel</option><option>main.dol</option><option>Gecko scratch</option><option value="gecko">Any Gecko dependency</option></select></label>
<label>Use<select id="state"><option value="">All declarations</option><option value="read">Read directly or via TrackerAdr</option><option>calculated alias</option><option>declaration only</option></select></label><button id="clear">Reset</button></div>
<p role="status" id="count">@decl@ entries · @keys@ used keys · 1 calculated alias · 20 unused declarations</p>
<noscript>All entries are available below. Use the browser's Find command.</noscript>
<div class="head"><span>Rio key / game member</span><span>Base / width</span><span>Owner / producer</span><span>Sites</span></div>
@rows@
<footer><a href="#">Back to top</a> · This file uses no remote scripts or fonts. Source links open GitHub.</footer></main>
<script>
const byId = id => document.getElementById(id);
const entries = Array.from(document.querySelectorAll('details'), d => [d,d.textContent.toLowerCase()]);
function update(){
 const q=byId('q').value.trim().toLowerCase(), mod=byId('mod').value, state=byId('state').value;
 let matched=0;
 for (const [d,text] of entries) {
   const source=mod==='gecko' ? d.dataset.code==='yes' : (!mod || d.dataset.mod===mod);
   d.hidden=!(source && (!state || d.dataset.state===state) && text.includes(q));
   if (!d.hidden) matched++;
 }
 byId('count').textContent=matched+' of '+entries.length+' entries · @keys@ used keys · 1 calculated alias · 20 unused declarations';
}
for(const id of ['q','mod','state']) byId(id).addEventListener('input',update);
byId('clear').addEventListener('click',()=>{
 for(const id of ['q','mod','state']) byId(id).value='';
 for(const [d] of entries) d.open=false;
 update(); byId('q').focus();
});
</script></html>
"""


def trials():
    results = json.loads((ROOT/"results/probe.json").read_text())["rio_subset"]["positions"]
    for mode,label in (("identity","Rows equal slots"),("permuted","Rows 0 and 2 reversed")):
        rows = [x for x in results if x["mapping"]==mode]
        output = "<tr><td>"+label+"</td>"
        for prop in ("actual_pitcher","reported_pitcher","paired_pitcher"):
            sequence = [x[prop] for x in rows]
            if sequence != sequence[:3]*4:
                raise ValueError("Review per-side results")
            text = " → ".join(map(str, sequence[:3]))
            if prop != "actual_pitcher":
                good = sum(not x["differing_rows"] for x in rows) if prop=="reported_pitcher" else sum(
                    x[prop]==x["actual_pitcher"] for x in rows)
                text += f'<small class="{"pass" if good==12 else "fail"}">{good}/12 matched</small>'
            output += "<td>"+text+"</td>"
        yield output+"</tr>"


def inside():
    results = json.loads((ROOT/"results/in-game.json").read_text())["games"]
    for key, label in (("standard","Standard"), ("mixed","Mixed captains"), ("reordered","Reordered")):
        result = results[key]
        slots = " / ".join(str(result["observer_captains"][side]) for side in ("Away","Home"))
        score = " – ".join(map(str,result["final_score"]))
        pitches = result["pitch_records"][1]
        total = result["hud_pitch_snapshots"]
        hits = result["contacts"][1]
        correct = result["hud_correct_position_maps"]
        status = "pass" if correct == total else "fail"
        yield (f'<tr><td>{label} · {slots}</td><td>{score}</td>'
               f'<td>{result["pitch_matches"]}/{pitches}</td>'
               f'<td>{result["contact_triplet_matches"]}/{hits}</td>'
               f'<td class="{status}">{correct}/{total}</td></tr>')


def games():
    results = json.loads((ROOT/"results/mac.json").read_text())
    for key,name in (("standard","Standard order"),("reordered","Reversed rows"),
                     ("defensive_change","Switched starting pitchers")):
        g = results[key]
        runs = " – ".join(str(x) for x in g["final_score"])
        total = g["hud_pitch_snapshots"]
        valid = g["hud_correct_position_maps"]
        good = "pass" if total==valid else "fail"
        yield (f'<tr><td>{name}</td><td>{runs}</td><td>{g["pitch_matches"]}/{g["pitch_records"][1]}</td>'
               f'<td class="{good}">{valid}/{total}</td></tr>')


def page():
    hits = defaultdict(list)
    for site in data("reads.csv"):
        for k in site["fields"].split(" or "):
            hits[k].append(site)
    values = json.loads((DOC/"counts.json").read_text())
    rows = sorted(data("fields.csv"),key=lambda r:(r["status"]!="read",r["key"].lower()))
    html = PAGE
    for name,val in {"sites":values["sites"],"rel":values["game.rel"],"dol":values["main.dol"],
                     "scratch":values["Gecko scratch"],"decl":len(rows),"keys":len(hits),
                     "trial":"".join(trials()),"games":"".join(games()),"inside":"".join(inside()),"rows":"\n".join(render(r,hits[r["key"]]) for r in rows)}.items():
        html = html.replace("@"+name+"@",str(val))
    return html


if __name__=="__main__":
    (DOC/"index.html").write_text(page(),encoding="utf-8")
