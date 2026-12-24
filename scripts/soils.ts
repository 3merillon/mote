/** WHY: every kind of ground gives way in its own manner, and the square it does so in goes along with the walker. The
 * grains are accounted for on the processor. Then a walk in the visitor's world must leave prints, and the ground
 * drawn there must lie as far down as they are deep, before the square has moved on and after. */
import { Sand } from '../src/world/sand.ts';
import { SOILS, wetness } from '../src/world/soils.ts';
import { openPage, ready } from './chrome.ts';

const at = { x: -20, z: -21, dx: 0, dz: 0 };
const skip = (): void => {};
function shape(sand: Sand): { deep: number; rim: number; litres: number } {
    let deep = 0, rim = 0, sum = 0;
    for (let i = -90; i <= 90; i++) for (let j = -90; j <= 90; j++) {
        const h = sand.height(at.x + i / 80, at.z + j / 80);
        deep = Math.max(deep, -h); rim = Math.max(rim, h); sum += h;
    }
    return { deep, rim, litres: sum / 6.4 };
}
function grains(): string {
    const print = (name: string, wet: number, steps = 1) => {
        const sand = new Sand(), soil = SOILS.find((s) => s.name === name)!;
        for (let i = 0; i < steps; i++) sand.apply('left', { ...at, wet, soil }, 0, skip);
        return shape(sand);
    };
    const must = (ok: boolean, words: string): void => { if (!ok) throw new Error(words); };
    for (const soil of SOILS) for (const wet of [0, 1]) {
        const sand = new Sand(), there = { ...at, wet, soil };
        for (let i = 0; i < 4; i++) sand.apply('dig', there, 0, skip);
        for (let i = 0; i < 40; i++) sand.tick(skip);
        must(Math.abs(shape(sand).litres + sand.litres) < 0.02, `${soil.name}: the shovel holds ${sand.litres} l and ${shape(sand).litres} l are missing`);
        while (sand.litres > 0.001) sand.apply('pour', there, 0, skip);
        must(Math.abs(shape(sand).litres) < 0.02, `${soil.name}: ${shape(sand).litres} l lost on the way back`);
        const many = print(soil.name, wet, 30).deep;
        must(many <= Math.min(0.48, soil.pack) + 1e-6, `${soil.name}: feet packed it ${many} m deep`);
    }
    const snow = print('snow', 0), dune = print('dune sand', 0), wet = print('clay', 1), dry = print('clay', 0);
    must(snow.deep > 2 * dune.deep && -snow.litres > 3 * -dune.litres, 'snow does not pack');
    must(wet.deep > 5 * dry.deep && wet.rim > 0.3 * wet.deep && snow.rim < 0.15 * snow.deep, 'wet clay does not come up, or snow does');
    must(wetness(SOILS[0]!, 2) === 0 && wetness(SOILS[5]!, 9) === 0.35 && wetness(SOILS[4]!, 0) === 1, 'damp in the wrong place');
    // Away and back again: what stayed inside the square is untouched, to the last bit.
    const sand = new Sand();
    sand.apply('left', { ...at, wet: 0 }, 0, skip);
    const before = sand.height(at.x, at.z);
    sand.carry(400, -300);
    must(sand.height(at.x, at.z) === 0 && sand.height(at.x - 5, at.z + 3.75) === before, 'the print did not go with the ground');
    sand.carry(-400, 300);
    must(sand.height(at.x, at.z) === before, 'the print did not come back');
    return `print and rim in mm: ${SOILS.flatMap((s) => [0, 1].map((w) => { const p = print(s.name, w); return `${w ? 'wet' : 'dry'} ${s.name} ${(p.deep * 1000).toFixed(0)}/${(p.rim * 1000).toFixed(0)}`; })).join(', ')}`;
}

export async function soilsHold(url: string): Promise<string> {
    const words = grains();
    const page = await openPage(url + '?room=1.1&trees=0&calm=1', { width: 1000, height: 680 });
    try {
        await ready(page, 60);
        const drawn = await page.evaluate<string>(`(async()=>{
            const {renderer:r,camera:c,walker:w,gpu:{device:d,errors}}=mote;
            const {sandMap}=await import('/src/gpu/sand.ts');
            const map=sandMap(mote.gpu);
            const wait=async n=>{while(n-->0) await new Promise(requestAnimationFrame)};
            const out=d.createBuffer({size:8,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
            // Metres from the eye to what is drawn in the middle of the picture.
            const depth=async()=>{
                const e=d.createCommandEncoder();
                e.copyTextureToBuffer({texture:r.picture,origin:[r.picture.width>>1,r.picture.height>>1]},{buffer:out},[1,1]);
                d.queue.submit([e.finish()]);
                await out.mapAsync(GPUMapMode.READ);
                const z=r.deep/new Float16Array(out.getMappedRange())[3];
                out.unmap();
                return z;
            };
            // Looks straight down on a print, with the layer and without it.
            const sunk=async at=>{
                c.walking=false;
                const l=Math.hypot(...at);
                c.eye=at.map(v=>v*(1+1.6/l));
                c.pitch=-1.55;
                const h=c.heading, u=at.map(v=>v/l);
                c.eye=c.eye.map((v,i)=>v-h[i]*1.6*Math.tan(Math.PI/2-1.55));
                await wait(70);
                const with_=await depth();
                const {bounds}=map;
                map.bounds=[1,1,-1,-1];
                await wait(14);
                const without=await depth();
                map.bounds=bounds;
                await wait(4);
                return with_-without;
            };
            mote.grass(0); mote.runWaves(false);
            const said=[];
            for (const [id,kind,least] of [['snow','snow',0.045],['dunes','dune sand',0.02],['basalt','black sand',0.01],['fen','clay|damp soil',0.004]]) {
                mote.visit(id);
                c.walking=true;
                await wait(220);
                const from=mote.tracks().prints, home=[...c.eye], heading=[...c.heading];
                const steps=async n=>{
                    const until=mote.tracks().prints+n;
                    c.held.add('KeyW');
                    for(let i=0;i<500 && mote.tracks().prints<until;i++) await wait(1);
                    c.held.clear();
                    await wait(20);
                };
                let trail=[];
                // The way ahead may lead into the sea or over bare rock.
                for (let turn=0; turn<4 && trail.length<2; turn++) {
                    c.eye=[...home]; c.heading=[...heading]; c.turn(turn*Math.PI/2); c.walking=true;
                    await wait(30);
                    await steps(4);
                    trail=mote.trail().filter(t=>kind.split('|').includes(t.soil));
                }
                if (trail.length<2) throw Error(id+': '+(mote.tracks().prints-from)+' prints, of '+mote.trail().map(t=>t.soil).join());
                // A print may fall on a stone, which takes none. Two of the last four must lie in open ground.
                const there=[...c.eye], way=[...c.heading], seen=[];
                for (const print of trail.slice(-4)) seen.push({print,deep:await sunk(print.at)});
                const good=seen.filter(({print,deep})=>print.deep>least && Math.abs(deep-print.deep)<Math.max(0.006,0.25*print.deep));
                if (good.length<2)
                    throw Error(id+': prints and the ground drawn there, in mm down: '+seen.map(s=>(1000*s.print.deep).toFixed(1)+' '+(1000*s.deep).toFixed(1)).join(', '));
                const {print,deep}=good.at(-1);
                let after=NaN;
                if (id==='snow' || id==='dunes') {
                    // Twelve metres on the square has gone along.
                    c.eye=there; c.heading=way; c.pitch=-0.3; c.walking=true;
                    const root=map.frame;
                    await wait(20);
                    c.held.add('KeyW');
                    const began=performance.now();
                    let was=[...c.eye];
                    for(let i=1;i<1500 && map.frame===root;i++) {
                        await wait(1);
                        // Round a boulder that stands in the way.
                        if (i%50===0) { if (Math.hypot(...was.map((v,k)=>v-c.eye[k]))<0.4) c.turn(0.7); was=[...c.eye]; }
                    }
                    c.held.clear();
                    await wait(60);          // the walk runs out
                    if (map.frame===root) throw Error(id+': the square stayed behind, '+Math.hypot(...there.map((v,k)=>v-c.eye[k])).toFixed(1)+' m on in '+((performance.now()-began)/1000).toFixed(1)+' s, '+mote.camera.wheel+' '+c.walking);
                    after=await sunk(print.at);
                    if (!(Math.abs(after-deep)<0.006)) throw Error(id+': a print '+deep.toFixed(4)+' m deep was '+after.toFixed(4)+' m deep once the square had moved');
                }
                said.push(id+' '+print.soil+' '+(1000*print.deep).toFixed(0)+' mm, drawn '+(1000*deep).toFixed(0)+(after===after?', once the square moved '+(1000*after).toFixed(0):''));
            }
            // Back on the beach its own square lies there again.
            mote.visit('beach'); await wait(200);
            const n=mote.tracks().prints;
            c.held.add('KeyW');
            for(let i=0;i<700 && mote.tracks().prints<n+2;i++) await wait(1);
            c.held.clear();
            if (mote.tracks().prints<n+2 || mote.trail().at(-1).soil!=='sand') throw Error('no prints on the beach after the journey');
            if (errors.length) throw Error(errors.join(' '));
            return said.join('; ');
        })()`, 110000);
        if (page.trouble.length) throw new Error(page.trouble.join(' '));
        return `${drawn}. ${words}`;
    } finally { await page.close(); }
}
