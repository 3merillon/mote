/** WHY: without incident waves, only the falling sheet can disturb
 * the bay. Look beyond its corners for a travelling wave, then lift the
 * soaked cloth and count drops separately from the impact spray. */
import { readFileSync } from 'node:fs';
import { structLayout } from '../src/gpu/layout.ts';
import type { Page } from './chrome.ts';

interface Reading { spray: number; drips: number; peak: number; outside: number }

export async function wakeHolds(page: Page): Promise<string> {
    const bead = structLayout(readFileSync('src/shaders/linen.wgsl', 'utf8'), 'Bead');
    await page.evaluate(`let readWake=(()=>{
        const sheet=mote.renderer.cloth,device=mote.gpu.device,w=sheet.wake;
        const f=w.field,b=w.beads,row=Math.ceil(f.width*8/256)*256;
        const copy=device.createBuffer({size:b.size+row*f.height,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
        return async elapsed=>{
            const until=sheet.clock+elapsed;
            while(sheet.clock<until) await new Promise(requestAnimationFrame);
            const e=device.createCommandEncoder();
            e.copyBufferToBuffer(b,0,copy,0,b.size);
            e.copyTextureToBuffer({texture:f},{buffer:copy,offset:b.size,bytesPerRow:row},[f.width,f.height]);
            device.queue.submit([e.finish()]);
            await copy.mapAsync(GPUMapMode.READ);
            const mem=copy.getMappedRange(),data=new Float32Array(mem),tags=new Uint32Array(mem);
            const h=new Float16Array(mem,b.size);
            let spray=0,drips=0,peak=0,outside=0;
            for(let i=0;i<b.size/4;i+=${bead.size/4}){
                if(data[i+${bead.fields.radius!.offset/4}]<=0)continue;
                if(tags[i+${bead.fields.drip!.offset/4}]) drips++; else spray++;
            }
            for(let y=0;y<f.height;y++) for(let x=0;x<f.width;x++){
                const height=Math.abs(h[y*row/2+x*4]);
                peak=Math.max(peak,height);
                if(Math.hypot(x+0.5-f.width/2,y+0.5-f.height/2)*8/f.width>1.88) outside=Math.max(outside,height);
            }
            copy.unmap();
            return {spray,drips,peak,outside};
        };
    })();mote.waves(1);mote.highTide(true);mote.fabric(0);mote.sphere(false);mote.drop();true`);
    await page.press('8');
    if (await page.evaluate('mote.waves()!==0')) throw new Error('still water shortcut');
    const sample = async (seconds: number) => {
        const value = await page.evaluate<Reading>(`readWake(${seconds})`, 12000);
        if (!Object.values(value).every(Number.isFinite) || value.peak > 0.066) throw new Error('invalid wake');
        return value;
    };
    const impact = await sample(0.58);
    const ring = await sample(0.55);
    if (impact.spray < 8 || impact.peak < 0.001 || ring.outside < 0.0001 || ring.outside <= impact.outside)
        throw new Error('splash or propagation ' + JSON.stringify({ impact, ring }));
    await sample(1.5);
    await page.pointer('mousePressed', 550, 305);
    for (let i = 1; i <= 16; i++) {
        await page.pointer('mouseMoved', 550+9*i, 305-16*i);
        await sample(0.025);
    }
    const lifted = await sample(0.14);
    const held = await sample(0.32);
    await page.pointer('mouseReleased', 694, 49);
    if (!lifted.drips && !held.drips) throw new Error('no drainage after lifting');
    await page.evaluate('mote.clothWake(0);mote.drips(0);mote.clothSplash(0);mote.drop();true');
    const quiet = await sample(0.65);
    if (quiet.peak || quiet.spray || quiet.drips) throw new Error('residual wake after reset');
    await page.press('8');
    if (await page.evaluate('mote.waves()!==1')) throw new Error('wave restoration');
    return `${impact.spray} spray drops, ${(1000*ring.outside).toFixed(1)} mm beyond 1.88 m, ${Math.max(held.drips,lifted.drips)} drips`;
}
