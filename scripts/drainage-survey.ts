/** WHY: give observers a single offline file without the names, scores or answer key. Run after E0. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const folder = join(process.argv[2] ?? 'scratch/drainage/stored', 'blind');
// The pack can shrink on a later run. Only include pairs in this run's index.
const pairs = Object.keys(JSON.parse(readFileSync(join(folder, '_key.json'), 'utf8')));
if (!pairs.length || pairs.some((pair, i) => pair !== `pair-${i + 1}`)) throw new Error('Expected numbered pairs from E0');
const images = pairs.map(pair => ['A', 'B'].map(side =>
    readFileSync(join(folder, `${pair}-${side}.png`)).toString('base64')));
const file = join(folder, 'survey.html');
writeFileSync(file, `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Following the water | mote.gs</title>
<style>
*{box-sizing:border-box}body{max-width:1260px;margin:32px auto;padding:0 4%;background:#121d21;color:#f2f8f2;font:16px/1.5 system-ui;accent-color:#a9d9ec}
h1{font-size:clamp(23px,3vw,38px);margin:10px 0 0;font-weight:500;letter-spacing:-.035em}
nav,footer,section{display:flex;gap:20px;justify-content:space-between;align-items:center;flex-wrap:wrap}
small,p,output{color:#b7c8cb}small{letter-spacing:.12em;text-transform:uppercase}button,select{padding:9px 13px;border:1px solid #486578;border-radius:7px;background:#203339;color:inherit;font:inherit}button{cursor:pointer}button:hover{background:#3d5660}
figure{flex:1;margin:0;min-width:min(265px,100%);position:relative}img{width:100%;display:block}b{position:absolute;top:8px;left:8px;width:32px;height:32px;background:#061017;color:#c2edf5;text-align:center;line-height:32px;border-radius:6px}
footer{margin:20px 0 12px}label{margin-right:1em}button:disabled{opacity:.45;cursor:default}a{color:#93d5e3}
</style><nav><small>mote.gs · Drainage study</small><output></output></nav>
<h1>Follow a stream to its outlet</h1>
<p>Which side is easier to follow all the way to the edge? Blue marks the same share of terrain on each side. Follow a fork downhill. Look for a gap, a crossing over a ridge, or a dark patch with no way out. The two sides may be identical.</p>
<section><figure><img alt="Catchment A"><b>A</b></figure><figure><img alt="Catchment B"><b>B</b></figure></section>
<footer><div><label><input type=radio name=v value=A> A</label><label><input type=radio name=v value=B> B</label><label><input type=radio name=v value=same> No preference</label></div>
<select aria-label="Confidence"><option>Unsure</option><option>Likely</option><option>Confident</option></select>
<div><button id=prev>Previous</button> <button id=nxt>Next</button></div></footer>
<nav><small id=tally></small><button id=save>Save responses</button></nav>
<script>
const prev=document.getElementById('prev'), nxt=document.getElementById('nxt')
const save=document.getElementById('save'), tally=document.getElementById('tally')
const pairs=${JSON.stringify(images)}, all=document.querySelectorAll('input'), confidence=document.querySelector('select'), answers=pairs.map((_,i)=>({pair:i+1,choice:null,confidence:'Unsure'}))
let n=0
function show(){document.querySelector("output").textContent="Pair "+(n+1)+" of "+pairs.length
document.querySelectorAll("img").forEach((image,j)=>image.src="data:image/png;base64,"+pairs[n][j])
prev.disabled=n===0;nxt.disabled=n===pairs.length-1;all.forEach(e=>e.checked=answers[n].choice===e.value);confidence.value=answers[n].confidence
tally.textContent=answers.filter(a=>a.choice).length+' of '+pairs.length+' reviewed'}
prev.onclick=()=>{n--;show()};nxt.onclick=()=>{n++;show()};confidence.onchange=()=>answers[n].confidence=confidence.value
all.forEach(e=>e.onchange=()=>{answers[n].choice=e.value;show()})
save.onclick=()=>{const a=document.createElement('a');a.download='mote-drainage.json';a.href=URL.createObjectURL(new Blob([JSON.stringify(answers,null,2)],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)}
show()
</script></html>`);
console.log(`${file} contains ${pairs.length} pairs`);
