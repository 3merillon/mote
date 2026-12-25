/** WHY: a plant must keep its place whatever the eye does, and must grow only where the table in src/world/flora.ts lets it. So the plants on
 * the card are read back and asked where they stand: before a walk and after, and in what warmth, worked out here from the latitude. */
import { openPage, ready } from './chrome.ts';

export async function floraHolds(url: string): Promise<string> {
    const page = await openPage(url + '?seed=Peregrine&room=1.4&clouds=0', { width: 1280, height: 720 });
    try {
        await ready(page);
        const result = await page.evaluate<string>(`(async()=>{
            const {camera,renderer:r,gpu:{device}}=mote, flora=r.meadow.flora;
            const {KINDS}=await import('/src/world/flora.ts'), {regionAt,waterAt}=await import('/src/world/atlas.ts');
            const wait=async n=>{while(n-->0) await new Promise(requestAnimationFrame)};
            const copy=async(b)=>{
                const out=device.createBuffer({size:b.size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
                const e=device.createCommandEncoder();
                e.copyBufferToBuffer(b,0,out,0,b.size);
                device.queue.submit([e.finish()]);
                await out.mapAsync(GPUMapMode.READ);
                const all=out.getMappedRange().slice(0);
                out.destroy();
                return all;
            };
            const past=async()=>{
                const texture=r.upscaler.histories[r.upscaler.flip^1], {width,height}=texture, row=Math.ceil(width/32)*256;
                const out=device.createBuffer({size:row*height,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
                const e=device.createCommandEncoder();
                e.copyTextureToBuffer({texture},{buffer:out,bytesPerRow:row},[width,height]);
                device.queue.submit([e.finish()]);
                await out.mapAsync(GPUMapMode.READ);
                const all=new Float16Array(out.getMappedRange()).slice();
                out.destroy();
                if(!all.every(Number.isFinite)) throw Error('a number that is none');
                return all;
            };
            const plants=async()=>{
                const [h,d,l]=await Promise.all([copy(flora.herbs),copy(flora.indirect),copy(flora.lists)]);
                const n=new Uint32Array(d), f=new Float32Array(h), u=new Uint32Array(h), list=new Uint32Array(l), room=[4096,16384,28672,8192], parts=[28,12,4,1];
                const out=new Map(); let from=0;
                for(let i=0;i<4;i++){
                    const many=n[4*i+1]/parts[i];
                    if(many>=0.95*room[i]) throw Error('list '+i+' is full: '+many+' of '+room[i]);
                    if(i<3) for(let k=0;k<many;k++){
                        const at=list[from+k]*20;
                        out.set(u[at+15],{at:[0,1,2].map(j=>camera.eye[j]+f[at+j]),near:Math.hypot(f[at],f[at+1],f[at+2]),kind:KINDS[u[at+17]],high:f[at+3]});
                    }
                    from+=room[i];
                }
                if(n[17]>=49152) throw Error('more plants than there is room for: '+n[17]);
                return out;
            };
            mote.runWaves(false);
            mote.wind(0);
            const report=[], faults=[], asked=[];
            for(const [site,least] of [['river',400],['grove',400],['tundra',200],['savanna',60]]) {
                mote.visit(site);
                mote.time(14);
                await wait(200);
                camera.pitch=-0.15;
                await wait(60);
                const a=await plants();
                const kinds={};
                for(const p of a.values()) {
                    kinds[p.kind.name]=(kinds[p.kind.name]??0)+1;
                    const l=Math.hypot(...p.at), up=p.at.map(v=>v/l), high=l-6371000-waterAt(up).level;
                    // The rule, by another road: 27 degrees at the equator, 9 below nothing at the poles, 6.5 less a kilometre up.
                    let warm=27-36*up[1]**2-0.0065*Math.max(0,high);
                    if(Math.max(regionAt(up,'tundra'),regionAt(up,'snow'))>0.99) warm=Math.min(warm,-5);
                    if(warm<p.kind.warm[0]-1.6||warm>p.kind.warm[1]+1.6) faults.push(site+': '+p.kind.name+' at '+warm.toFixed(1)+' degrees');
                    // The card keeps them 0.08 m above the water under the eye, and a river falls a few centimetres on its way.
                    if(high<0.03) faults.push(site+': '+p.kind.name+' in the water, '+high.toFixed(2)+' m');
                }
                if(a.size<least) faults.push(site+': only '+a.size+' plants');

                const x=await past(); await wait(37); const y=await past();
                let moved=0; for(let i=0;i<x.length;i+=4) moved+=Math.abs(x[i+1]-y[i+1]);
                moved*=255/(x.length/4);
                if(moved>0.5) faults.push(site+': at rest the picture trembles by '+moved.toFixed(2)+' of 255');

                // Five metres on, who stood close by stands there still.
                camera.walking=false;
                const eye=[...camera.eye], step=[...camera.heading];
                camera.eye=eye.map((v,i)=>v+5*step[i]);
                await wait(90);
                const b=await plants();
                let same=0, gone=0, off=0, other=0;
                for(const [id,p] of a) {
                    if(p.near<8||p.near>60) continue;
                    const q=b.get(id);
                    if(!q) { gone++; continue; }
                    same++;
                    const d=Math.hypot(...p.at.map((v,i)=>v-q.at[i]));
                    if(q.kind!==p.kind) other++;
                    if(d>0.35) off++;
                }
                if(other>0.01*same) faults.push(site+': '+other+' of '+same+' turned into another kind');
                if(off>0.02*same) faults.push(site+': '+off+' of '+same+' plants moved');
                if(gone>0.35*(same+gone)) faults.push(site+': '+gone+' of '+(same+gone)+' plants were gone after five metres');
                const most=Object.entries(kinds).sort((p,q)=>q[1]-p[1]).slice(0,3).map(([k,n])=>n+' '+k).join(', ');
                report.push(site+': '+a.size+' ('+most+'), '+same+' kept their place ('+other+' changed kind) and '+gone+' left the view, at rest '+moved.toFixed(2)+' of 255');
            }
            // What the eye asked for: plants far out, shadows of bushes on the grass, and far ground as bright as the grass on it.
            mote.visit('savanna'); mote.time(9); mote.clouds(0); await wait(200); camera.walking=false;
            const l=Math.hypot(...camera.eye); camera.eye=camera.eye.map(v=>v*(1+25/l)); camera.pitch=-0.2;
            await wait(260);
            const far=[...(await plants()).values()].filter(p=>p.kind.form==='shrub'&&p.near>800).length;
            if(far<100) faults.push('only '+far+' bushes beyond 800 m');
            const mean=async()=>{await wait(60); return past();};
            const with_=await mean(); const cast=flora.cast; flora.cast=()=>{}; const bare=await mean(); flora.cast=cast;
            let darker=0; for(let i=0;i<bare.length;i+=4) if(with_[i+1]<0.8*bare[i+1]) darker++;
            darker*=400/bare.length;
            if(darker<0.25) faults.push('bushes throw no shadow: '+darker.toFixed(2)+' % of the picture');
            const reach=r.meadow.reach, some=r.meadow.flowers; r.meadow.flowers=0; mote.time(12); await wait(60); const blades=await mean(); r.meadow.reach=20; const ground=await mean(); r.meadow.reach=reach; r.meadow.flowers=some;
            const sums=[0,0]; for(let i=0;i<ground.length;i+=4) if(Math.abs(blades[i+1]-ground[i+1])>0.02) {sums[0]+=blades[i+1]; sums[1]+=ground[i+1];}
            const ratio=sums[0]/sums[1];
            if(!(ratio>0.70&&ratio<1.30)) faults.push('grass is '+ratio.toFixed(2)+' times as bright as the ground that stands for it');
            report.push(far+' bushes beyond 800 m, their shadows on '+darker.toFixed(1)+' % of the picture, grass '+ratio.toFixed(2)+' times as bright as the ground that stands for it');
            if(faults.length) throw Error(faults.slice(0,8).join('; ')+' ('+faults.length+' in all). '+report.join('; '));
            return report.join('; ');
        })()`);
        if (page.trouble.length) throw new Error(page.trouble.join('; '));
        return result;
    } finally {
        await page.close();
    }
}
