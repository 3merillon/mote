/** WHY: drop a real sheet, compare its knots with an analytic sphere,
 * then pull one fold using the same pointer capture as a visitor. */
import { readFileSync } from 'node:fs';
import { structLayout } from '../src/gpu/layout.ts';
import { openPage, ready } from './chrome.ts';
import { wakeHolds } from './wake.ts';

export async function clothHolds(url: string): Promise<string> {
    // The contacts below are surveyed on the original rock bed.
    const page = await openPage(url + '?world=classic&cloth=1&room=0.75', { width: 1100, height: 690 });
    try {
        await ready(page, 40);
        const layout = structLayout(readFileSync('src/shaders/linen.wgsl', 'utf8'), 'Knot');
        await page.evaluate(`let sheet=mote.renderer.cloth, device=mote.gpu.device, knots=sheet.knots;
            let snapshot=device.createBuffer({size:knots.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
            let measure=async()=>{
                let encoder=device.createCommandEncoder();
                encoder.copyBufferToBuffer(knots,0,snapshot,0,knots.size);
                device.queue.submit([encoder.finish()]);
                await snapshot.mapAsync(GPUMapMode.READ);
                let data=new Float32Array(snapshot.getMappedRange());
                const width=${layout.size/4}, start=${layout.fields.p!.offset/4};
                let mean=0,wet=0,driest=1,soaked=0,high=-10,low=10,near=0,gap=10,longest=0,centre=0;
                for(let k=0;k<4096;k++){
                    let i=k*width+start,x=data[i],y=data[i+1],z=data[i+2];
                    const w=data[k*width+${layout.fields.wet!.offset/4}];
                    wet+=w/4096;mean+=y/4096;driest=Math.min(driest,w);soaked=Math.max(soaked,w);
                    high=Math.max(y,high);low=Math.min(y,low);centre+=x/4096;
                    let d=Math.hypot(x,y-0.33,z)-0.36;
                    gap=Math.min(gap,d);if(Math.abs(d)<0.015)near++;
                    for(let j of [k%64===63?0:width,k>=4032?0:64*width]){
                        longest=Math.max(longest,Math.hypot(data[i+j]-x,data[i+j+1]-y,data[i+j+2]-z));
                    }
                }
                snapshot.unmap();
                return {high,low,near,gap,longest,centre,mean,wet,driest,soaked};
            };true`);
        type Stats = { high: number; low: number; near: number; gap: number; longest: number; centre: number;
            mean: number; wet: number; driest: number; soaked: number };
        const sample = async (seconds: number) => {
            const result = await page.evaluate<Stats>(`(async()=>{
                const until=sheet.clock+${seconds};
                while(sheet.clock<until) await new Promise(requestAnimationFrame);
                return measure();
            })()`, 25_000);
            if (!Object.values(result).every(Number.isFinite)) throw new Error('invalid cloth state');
            return result;
        };
        const first = await sample(2);
        const drape = await sample(1);
        if (drape.gap < 0 || drape.near < 100 || drape.low > 0.16 || drape.longest > 0.044 ||
            Math.abs(drape.centre - first.centre) > 0.04) throw new Error('drape ' + JSON.stringify(drape));
        await page.pointer('mousePressed', 550, 280);
        await sample(0.08);
        const picked = await page.evaluate<number>(`(async()=>{
            if (sheet.press!==2) return -1;
            const e=device.createCommandEncoder();
            e.copyBufferToBuffer(sheet.hand,0,snapshot,0,sheet.hand.size);
            device.queue.submit([e.finish()]);
            await snapshot.mapAsync(GPUMapMode.READ);
            const index=new Uint32Array(snapshot.getMappedRange())[${structLayout(readFileSync('src/shaders/drape.wgsl','utf8'), 'Grip').fields.index!.offset/4}];
            snapshot.unmap();
            return index;
        })()`);
        if (picked < 0 || picked >= 4096) throw new Error('missed the cloth on press ' + picked);
        for (let i = 1; i <= 10; i++) {
            await page.pointer('mouseMoved', 550 + 15*i, 280 - 20*i);
            await sample(0.04);
        }
        const held = await sample(0.25);
        await page.pointer('mouseReleased', 700, 80);
        const free = await sample(1.2);
        if (held.high < drape.high + 0.35 || free.high > held.high - 0.25) {
            throw new Error('lift ' + JSON.stringify({ held, free }));
        }
        await page.press('5');
        await page.press('4');
        if (!await page.evaluate('!sheet.running && sheet.fabric===1')) throw new Error('pause or fabric shortcut');
        await page.press('3');
        if (!await page.evaluate('sheet.running && !sheet.radius')) throw new Error('drop on bare rock shortcut');
        const flat = await sample(1.4);
        if (flat.high > 0.35 || flat.low < -0.25) throw new Error('rock ' + JSON.stringify(flat));
        // Same launch, same wind. Measure sideways travel before any
        // corner meets rock. A purely cosmetic material switch fails.
        const drift: number[] = [];
        for (const fabric of [0, 1, 2]) {
            await page.evaluate(`mote.fabric(${fabric});mote.clothWind(8);mote.drop();true`);
            const wind = await sample(0.4);
            drift.push(wind.centre-0.035);
        }
        if (!(drift[1]! > drift[0]! * 1.25 && drift[0]! > drift[2]! * 1.15 && drift[2]! > 0.01))
            throw new Error('wind travel ' + JSON.stringify(drift));
        // Hold the surface flat. The waterline should split the sheet
        // into wet and dry regions, then the retained water should drain.
        await page.evaluate('mote.clothWind(0);mote.fabric(0);mote.waves(0);mote.sphere(true);true');
        await sample(1.6);
        await page.press('7');
        const tide = await sample(1.2);
        await page.press('7');
        const drying = await sample(1.4);
        if (tide.driest > 0.05 || tide.soaked < 0.65 || drying.wet >= tide.wet - 0.02 || drying.wet < 0.2)
            throw new Error('waterline or drainage ' + JSON.stringify({ tide, drying }));
        // Flood the bare patch beneath a light sheet. Air caught in the
        // weave initially lifts it. Once saturated it must sink again.
        await page.evaluate('mote.fabric(1);mote.sphere(false);true');
        const ground = await sample(1.4);
        await page.press('7');
        const afloat = await sample(0.85);
        const sunk = await sample(6);
        if (ground.wet !== 0 || afloat.mean < ground.mean + 0.15 || sunk.wet < 0.9 || sunk.mean > afloat.mean - 0.1)
            throw new Error('buoyancy ' + JSON.stringify({ ground, afloat, sunk }));
        const wake = await wakeHolds(page);
        const errors = [...page.trouble, ...await page.evaluate<string[]>('mote.errors')];
        if (errors.length) throw new Error(errors.join(' '));
        return `${drape.near} contacts, ${(drape.gap*1000).toFixed(1)} mm minimum gap, lifted ${(held.high-drape.high).toFixed(2)} m, released onto rock, `
            + `wind travel ${drift.map(x => (100*x).toFixed(1)).join('/')} cm, rose ${(afloat.mean-ground.mean).toFixed(2)} m, `
            + `sank ${(afloat.mean-sunk.mean).toFixed(2)} m at ${(100*sunk.wet).toFixed(0)}% saturation, ${wake}`;
    } finally { await page.close(); }
}
