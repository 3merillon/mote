/** WHY: check the picture the tools and water receive. Grass must have
 * depth, move in wind, spring back underfoot, keep smooth coverage across
 * LOD rings out to distant hills, and leave terrain turf intact beyond reach. */
import { openPage, ready } from './chrome.ts';

export async function meadowHolds(url: string) {
    const page = await openPage(url + '?room=1.1', { width: 1024, height: 640 });
    try {
        await ready(page, 50);
        const result = await page.evaluate<string>(
            `(async()=>{
            const {camera,renderer:r,gpu:{device}} = mote;
            const wait = async n=>{while(n-->0) await new Promise(requestAnimationFrame)};
            window.dispatchEvent(new KeyboardEvent('keydown',{code:'Digit0'}));
            r.look.upscale = false;
            mote.runWaves(false);
            await wait(160);
            if (!camera.walking || Math.abs(mote.walker.clearance-1.7)>0.08 || !r.water.enabled)
                throw Error('did not settle on the bank');
            camera.walking=false;
            const {width,height}=r.smoothed;
            const row=Math.ceil(width/32)*256;
            const out=device.createBuffer({size:row*height,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
            const depths=async(green=false)=>{
                await wait(3);
                const e=device.createCommandEncoder();
                e.copyTextureToBuffer({texture:r.smoothed},{buffer:out,bytesPerRow:row},[width,height]);
                device.queue.submit([e.finish()]);
                await out.mapAsync(GPUMapMode.READ);
                const image=new Float16Array(out.getMappedRange());
                const values=new Float32Array(width*height);
                for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
                    const v=image[y*row/2+4*x+3];
                    if (!Number.isFinite(v)) throw Error('invalid depth');
                    values[y*width+x]=green ? image[y*row/2+4*x+1] : Math.abs(v)/r.deep;
                }
                out.unmap();
                return values;
            };
            const changed=(a,b)=>a.reduce((n,v,i)=>n+Number(Math.abs(v-b[i])>0.004),0);
            const normal=await depths();
            const still=changed(normal,await depths());
            mote.grass(0);
            const bare=await depths();
            let seen=0, behind=0;
            for (let i=0;i<bare.length;i++) {
                if (normal[i]>bare[i]+0.004) seen++;
                if (normal[i]<bare[i]-0.004) behind++;
            }
            if (seen<0.10*bare.length || behind>0.005*seen || still>0.02*seen)
                throw Error('grass depth, covered '+seen+', behind ground '+behind+', still changed '+still);
            mote.grass(1);
            r.meadow.time+=1;
            const wind=changed(normal,await depths());
            if (wind<0.2*seen) throw Error('no travelling wind');
            // Look at the tuft underfoot. With no wind, a stationary flier
            // should see the compressed patch recover and then hold still.
            camera.pitch=-1.51;
            mote.wind(0);
            r.meadow.time+=16;
            await wait(80);
            const before=await depths();
            camera.walking=true;
            await wait(100);
            camera.walking=false;
            const flat=await depths();
            r.meadow.time+=12;
            const free=await depths();
            const bent=changed(before,flat);
            const recovered=changed(flat,free);
            const rest=changed(free,await depths());
            if (bent<0.01*free.length || recovered<0.01*free.length || rest>0.08*recovered)
                throw Error('trail changed '+bent+' then '+recovered+', still changed '+rest);
            // Compare depth from an elevated coastal pose with and without the
            // outer rings. Catch both missing distant volume and an abrupt
            // transition across the 40-100 m to 100-240 m band.
            camera.eye=camera.eye.map((v,i)=>v+camera.up[i]*14);
            camera.pitch=-0.16;
            camera.turn(-1.3);
            await wait(140);
            const reach=mote.grassRange();
            const measureCoast=async()=>{
                const wide=await depths();
                mote.grassRange(25);
                const short=await depths();
                mote.grassRange(reach);
                let bundles=0, beyond220=0, midGround=0, midHit=0, farGround=0, farHit=0;
                for(let i=0;i<wide.length;i++) {
                    const s=short[i], w=wide[i];
                    if (s<=0) continue;
                    const dist=1/s;
                    const hit=w>s+Math.max(1e-6,s*0.0005);
                    if (hit && dist>115) bundles++;
                    if (hit && dist>220) beyond220++;
                    if (dist>=40 && dist<100) { midGround++; if (hit) midHit++; }
                    else if (dist>=100 && dist<240) { farGround++; if (hit) farHit++; }
                }
                return {
                    bundles, beyond220,
                    midPct: midHit/Math.max(1,midGround),
                    farPct: farHit/Math.max(1,farGround),
                };
            };
            const coast0=await measureCoast();
            if (coast0.bundles<5000 || coast0.beyond220<1200)
                throw Error('distant coastal volume too thin: '+coast0.bundles+' beyond 115 m, '+coast0.beyond220+' beyond 220 m');
            if (coast0.farPct<0.30*coast0.midPct)
                throw Error('abrupt grass transition: '+(coast0.midPct*100).toFixed(1)+'% in 40-100 m vs '+(coast0.farPct*100).toFixed(1)+'% in 100-240 m');
            // Advance across the coastal hill to confirm smooth continuity while moving.
            camera.eye=camera.eye.map((v,i)=>v+camera.heading[i]*26);
            await wait(45);
            const coast1=await measureCoast();
            if (coast1.bundles<4000 || coast1.farPct<0.30*coast1.midPct)
                throw Error('moving coastal transition failed: '+coast1.bundles+' beyond 115 m, '+(coast1.midPct*100).toFixed(1)+'% vs '+(coast1.farPct*100).toFixed(1)+'%');
            // Distant rolling hills: verify real added geometry beyond 400 m.
            mote.visit('hills');
            await wait(165);
            camera.walking=false;
            camera.eye=camera.eye.map((v,i)=>v+camera.up[i]*18);
            camera.pitch=-0.12;
            await wait(120);
            const hillsWide=await depths();
            mote.grassRange(25);
            const hillsShort=await depths();
            mote.grassRange(reach);
            let beyond400=0;
            for(let i=0;i<hillsWide.length;i++) {
                const s=hillsShort[i], w=hillsWide[i];
                if (s>0 && s<1/400 && w>s+Math.max(1e-6,s*0.0005)) beyond400++;
            }
            if (beyond400<350) throw Error('only '+beyond400+' grass pixels beyond 400 m on distant hills');
            // Look down from high altitude with blade range capped at 25 m so
            // no geometry can reach the ground: cover must come from the splats.
            camera.eye=camera.eye.map((v,i)=>v+camera.up[i]*532);
            camera.pitch=-1.4;
            mote.grassRange(25);
            await wait(120);
            const far=await depths();
            const turf=await depths(true);
            const stable=changed(turf,await depths(true));
            mote.grass(0);
            const soil=await depths(true);
            mote.grass(1);
            mote.grassRange(reach);
            let covered=0;
            for (let i=0;i<far.length;i++)
                if (far[i]>0 && far[i]<1/400 && Math.abs(turf[i]-soil[i])>0.004) covered++;
            if (covered<0.1*far.length || covered<4*stable)
                throw Error('far grass covered '+covered+', stationary changes '+stable);
            out.destroy();
            return seen+' grass pixels, '+behind+' behind ground, '+wind+' moved, '+recovered+' recovered, '
                +coast0.bundles+' beyond 115 m ('+(coast0.midPct*100).toFixed(1)+'% -> '+(coast0.farPct*100).toFixed(1)+'%), '
                +beyond400+' hill pixels beyond 400 m, '+covered+' turf pixels beyond 400 m';
        })()`,
            90000,
        );
        if (page.trouble.length) throw Error(page.trouble.join('\n'));
        return result;
    } finally {
        await page.close();
    }
}
