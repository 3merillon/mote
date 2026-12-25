/** WHY: account for the grains independently, then read the rendered
 * ground and the water over it. A painted footprint cannot pass. */
import { Sand, SCALE, POOL_SIDE as WIDTH } from '../src/world/sand.ts';
import { drainage } from '../src/world/pools.ts';
import { readFileSync } from 'node:fs';
import { structLayout } from '../src/gpu/layout.ts';
import { openPage, ready } from './chrome.ts';

function balance(wet: number) {
    const sand = new Sand();
    const cut = { x: -19, z: -21, dx: 0, dz: 0, wet };
    const heap = { ...cut, x: -15 };
    const skip = () => {};
    const volume = (x: number) => {
        let sum = 0;
        for (let j=-SCALE;j<=SCALE;j++) for (let i=-SCALE;i<=SCALE;i++) {
            sum += sand.height(x+i/SCALE,cut.z+j/SCALE);
        }
        return sum*1000/(SCALE*SCALE);
    };
    if (sand.apply('pour',heap,0,skip)) throw new Error('empty shovel poured sand');
    for (let i=0;i<10;i++) sand.apply('dig',cut,0,skip);
    const before = sand.height(cut.x,cut.z);
    for (let i=0;i<50;i++) sand.tick(skip);
    const depth = -sand.height(cut.x,cut.z);
    const removed = -volume(cut.x);
    if (!(removed>50 && Math.abs(removed-sand.litres)<0.01 && depth>0.2 && depth<-before)) throw new Error('cut failed to settle or lost sand');
    for (let i=0;i<14;i++) sand.apply('pour',heap,0,skip);
    for (let i=0;i<50;i++) sand.tick(skip);
    if (Math.abs(volume(heap.x)-removed)>0.01 || sand.litres>0.001 || sand.height(heap.x,heap.z)<0.2) throw new Error('pile lost sand');
    sand.apply('right',{...cut,x:-23},0,skip);
    const heel = sand.height(-23,cut.z-0.08);
    for (let i=0;i<22;i++) sand.rinse(-23,cut.z,1,skip);
    if (!(heel<-0.008 && sand.height(-23,cut.z-0.08)>heel*0.6)) throw new Error('wash missed the heel');
    return depth;
}

function besideRock() {
    const sand=new Sand(), skip=()=>{};
    const at={x:-19,z:-21,dx:0,dz:0,wet:0};
    const rim=Float32Array.from({length:64},(_,i)=>i%8>=4 ? 1.5 : 1);
    sand.protect(at,1,rim);
    sand.apply('dig',{...at,x:-21},0,skip);
    sand.apply('pour',at,0,skip);
    for (let i=0;i<40;i++) sand.tick(skip);
    if (sand.height(at.x-0.1,at.z)<=0 || sand.height(at.x+0.15,at.z)!==0) throw new Error('sand crossed stone');
}

function receding() {
    // A 9 cm sill on an otherwise 30 cm rim. Lowering its dogleg
    // outlet right down to the bed should release all of the water.
    const bed = new Map<number,number>();
    for (let j=0;j<9;j++) for (let i=0;i<9;i++) {
        bed.set(j*WIDTH+i,i>=2 && i<=6 && j>=2 && j<=6 ? 0 : 0.30);
    }
    for (const i of [4*WIDTH+1,5*WIDTH+1,5*WIDTH]) bed.set(i,0.09);
    const cut=drainage(bed);
    if (cut.length!==1 || cut[0]!.spill!==0.09) throw new Error('missed the lower outlet');
    for (const i of [4*WIDTH+1,5*WIDTH+1,5*WIDTH]) bed.set(i,0);
    if (drainage(bed).length) throw new Error('open outlet retained water');

}

export async function sandHolds(url: string, contact = false) {
    besideRock();
    receding();
    const dry = balance(0), wet = balance(1);
    if (!(wet>dry+0.04)) throw new Error('damp walls collapsed as far as dry ones');
    const shard = structLayout(readFileSync('src/shaders/shard.wgsl','utf8'),'Shard');
    // The contacts below are surveyed on the original rock bed.
    const page = await openPage(url+'?world=classic&room=1.1&calm=1&sdfCache='+Number(contact),{width:1000,height:680});
    try {
        await ready(page,50);
        const result = await page.evaluate<string>(`(async()=>{
            const {renderer:r,camera:c,gpu:{device:d}}=mote;
            const canvas=document.querySelector('#view');
            const frame=()=>new Promise(requestAnimationFrame);
            const wait=async n=>{while(n-->0) await frame()};
            const key=code=>document.body.dispatchEvent(new KeyboardEvent('keydown',{code,bubbles:true}));
            if (mote.sdfOcean()!==${contact}) throw Error('wrong ocean boundary mode');
            if (${contact}) {
                const slider=[...document.querySelectorAll('label')].find(e=>e.textContent.startsWith('Ocean SDF boundaries')).querySelector('input');
                for(const state of [0,1]) {
                    slider.value=String(state);
                    slider.dispatchEvent(new Event('input'));
                    if (mote.sdfOcean()!==Boolean(state) || !mote.sdfCache()) throw Error('ocean switch changed shore contact');
                }
            }
            const out=d.createBuffer({size:16,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
            const read=async()=>{
                const e=d.createCommandEncoder();
                const origin=[r.smoothed.width>>1,r.smoothed.height>>1];
                for (const [i,texture] of [r.smoothed,r.picture].entries())
                    e.copyTextureToBuffer({texture,origin},{buffer:out,offset:i*8},[1,1]);
                d.queue.submit([e.finish()]);
                await out.mapAsync(GPUMapMode.READ);
                const p=new Float16Array(out.getMappedRange());
                const z=r.deep/p[3], water=Math.hypot(p[0]-p[4],p[1]-p[5],p[2]-p[6]);
                out.unmap();
                return {z,water};
            };
            // Sample off-centre scan lines through an edit. Compare
            // against the darker endpoint so a new lasting shadow is fine.
            const lightDuring=async()=>{
                const tex=r.picture, w=tex.width, frames=44, rows=8;
                const stride=8*w*rows;
                const b=d.createBuffer({size:frames*stride,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
                for(let i=0;i<frames;i++){
                    const e=d.createCommandEncoder();
                    for(let y=0;y<rows;y++){
                        const origin=[0,Math.floor((y+0.5)*tex.height/rows)];
                        e.copyTextureToBuffer({texture:tex,origin},{buffer:b,offset:i*stride+y*w*8},[w,1]);
                    }
                    d.queue.submit([e.finish()]);
                    await frame();
                }
                await b.mapAsync(GPUMapMode.READ);
                const data=new Float16Array(b.getMappedRange());
                const light=Array.from({length:frames},(_,i)=>{
                    let sum=0;
                    for(let j=0;j<w*rows;j++) {
                        if(Math.abs(j%w-w*0.5)>w*0.19) sum+=data[4*(i*w*rows+j)+1];
                    }
                    return sum;
                });
                b.destroy();
                return Object.assign([Math.min(...light)/Math.min(light[0],light.at(-1))],{all:light.map(v=>Math.round(100*v/light[0])).join()});
            };
            key('Tab');
            const spade=[...document.querySelectorAll('#sectors button')].find(b=>b.textContent.trim()==='Shovel');
            spade.click();
            c.pitch=-0.83;
            await wait(60);
            const start=[...c.eye];
            const dry=await read();
            const digging=lightDuring();
            for (let i=0;i<8;i++){
                canvas.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}));
                canvas.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0}));
                await wait(3);
            }
            await wait(95);
            const hole=await read();
            const [digLight]=await digging;
            if (!(digLight>0.9)) throw Error('sand shadow flash '+digLight);
            if (!(hole.z>dry.z+0.15 && mote.tracks().litres>40)) throw Error('shovel failed to lower the surface '+JSON.stringify({hole,dry}));
            const seconds=async t=>{
                const until=r.water.seconds+t;
                while(r.water.seconds<until) await frame();
            };
            if (await mote.poolVolume()>0.1) throw Error('water in a dry cut');
            // The bank stood 0.545 m higher when these tides were measured: at 0 the waves would now reach the pool.
            mote.level(0.945);
            await wait(3);
            const first=await mote.poolVolume();
            const pending=await read();
            if (first>0.1 || pending.water>0.001)
                throw Error('water appeared before the front arrived '+JSON.stringify({first,pending}));
            let partial=0, highest=0;
            const deadline=r.water.seconds+12;
            while (r.water.seconds<deadline && highest<15) {
                await seconds(0.06);
                const amount=await mote.poolVolume();
                if (amount>0.1 && amount<15) partial=amount;
                highest=Math.max(amount,highest);
            }
            if (!(highest>15 && partial>0)) throw Error('no progressive inflow '+JSON.stringify({partial,highest}));
            await seconds(0.8);
            const full=await read();
            let crossings=0, agree=0;
            if (${contact}) {
                // The advancing front should have requested solid blocks. Check
                // for actual crossings and the outward slope on the flooded bank.
                const tex=r.water.swash.solid.texture;
                const {sandMap}=await import('/src/gpu/sand.ts');
                const bank=sandMap(mote.gpu).pools;
                const stride=tex.width*8;
                const count=tex.width*tex.height*tex.depthOrArrayLayers;
                const field=d.createBuffer({size:count*8+bank.width*bank.height*8,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
                const e=d.createCommandEncoder();
                e.copyTextureToBuffer({texture:tex},{buffer:field,bytesPerRow:stride,rowsPerImage:tex.height},
                    [tex.width,tex.height,tex.depthOrArrayLayers]);
                e.copyTextureToBuffer({texture:bank},{buffer:field,offset:count*8,bytesPerRow:bank.width*8},
                    [bank.width,bank.height]);
                d.queue.submit([e.finish()]);
                await field.mapAsync(GPUMapMode.READ);
                const bytes=field.getMappedRange();
                const samples=new Float16Array(bytes,0,count*4), water=new Float16Array(bytes,count*8);
                const layer=tex.width*tex.height*4;
                for (let j=0;j<samples.length-layer;j+=4) {
                    const lo=samples[j+3], hi=samples[j+3+layer];
                    if (!(lo<0 && hi>0 && samples[j+1]>0.6 && samples[j+1+layer]>0.6)) continue;
                    // Compare the zero crossing with the independent vertical
                    // survey on the 5 cm grid. Avoid vertical and inverted faces.
                    const x=Math.round(((j/4)%tex.width+0.5)*bank.width/tex.width);
                    const z=Math.round((Math.floor(j/(tex.width*4))%tex.height+0.5)*bank.height/tex.height);
                    const k=4*(z*bank.width+x);
                    const height=-1.5+0.125*(Math.floor(j/layer)+0.5-lo/(hi-lo));
                    if (Math.abs(height-(water[k]-water[k+1]))<0.125) agree++;
                    crossings++;
                }
                field.destroy();
                if (!(crossings>100 && agree>0.9*crossings)) throw Error('shore alignment '+agree+'/'+crossings);
            }
            if (!(hole.water<0.001 && full.water>0.001 && Math.abs(hole.z-full.z)<0.04))
                throw Error('water did not cover the same hollow '+JSON.stringify({hole,full}));
            mote.level(-0.545);
            await seconds(7);
            const pool=await read();
            const trapped=await mote.poolVolume();
            if (!(trapped>1 && pool.water>0.001 && Math.abs(hole.z-pool.z)<0.04))
                throw Error('tide left no pool '+JSON.stringify({hole,full,pool,trapped}));
            mote.seep(0);
            await seconds(0.75);
            const sealed=await mote.poolVolume();
            if (Math.abs(sealed-trapped)>0.4)
                throw Error('isolated pool changed without seepage '+JSON.stringify({trapped,sealed}));
            mote.seep(1);
            await seconds(1.5);
            const draining=await mote.poolVolume();
            if (!(draining>0 && draining<sealed)) throw Error('pool failed to drain '+JSON.stringify({trapped,draining}));
            key('Digit9');
            c.held.add('KeyW');
            for(let i=0;i<600 && mote.tracks().prints<2;i++) await frame();
            c.held.clear();
            if (mote.tracks().prints<2 || r.digging || mote.errors.length) throw Error('missing footprints or GPU error '+mote.errors);
            // Stand by the low slab facing the water and strike it
            // twice. Only rock should get a scar, with no sand collected.
            key('KeyR');
            c.turn(-0.108);
            c.eye=start.map((x,i)=>x+3.45*c.heading[i]);
            c.pitch=-0.82;
            key('Digit9');
            await wait(110);
            const carried=mote.tracks().litres;
            for(let i=0;i<2;i++){
                canvas.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}));
                canvas.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0}));
                await wait(5);
            }
            if (r.scars.length!==1 || r.scars[0].blows!==2 || mote.tracks().litres!==carried)
                throw Error('stone contact failed '+JSON.stringify([r.scars,mote.tracks(),c.pitch]));
            // Walk the sight down to the first sand at the slab's foot.
            // Pour beside the face. Revisit the same ray once it settles.
            const face=await read();
            for(let j=0;j<14;j++){
                c.pitch-=0.014;
                await wait(8);
                if (document.querySelector('#inventory span').textContent.includes('Left dig')) break;
            }
            c.pitch-=0.016;
            await wait(15);
            canvas.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:2}));
            canvas.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:2}));
            await wait(40);
            const poured=carried-mote.tracks().litres;
            c.pitch=-0.82;
            await wait(30);
            const stone=await read();
            if (poured<=0.1 || Math.abs(stone.z-face.z)>0.012 || mote.errors.length)
                throw Error('pile moved rock or missed sand '+JSON.stringify({poured,face,stone,errors:mote.errors}));
            const snapshot=async(first=0,count=6)=>{
                const copy=d.createBuffer({size:r.pieces.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
                const e=d.createCommandEncoder();
                e.copyBufferToBuffer(r.pieces,0,copy,0,copy.size);
                d.queue.submit([e.finish()]);
                await copy.mapAsync(GPUMapMode.READ);
                const v=new Float32Array(copy.getMappedRange());
                const positions=Array.from({length:count},(_,i)=>{
                    const k=(i+first)*${shard.size/4}+${shard.fields.centre!.offset/4};
                    return [...v.slice(k,k+3)];
                });
                copy.destroy();
                return positions;
            };
            for (let i=0;i<2;i++) {
                canvas.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}));
                canvas.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0}));
                await wait(2);
            }
            const flying=await snapshot();
            await seconds(2.2);
            const rest=await snapshot();
            await seconds(0.45);
            const still=await snapshot();
            const broken=await read();
            const diff=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
            if (!(r.cuts.length===1 && broken.z>stone.z+0.026 &&
                rest.filter((p,i)=>diff(p,flying[i])>0.08).length>=4 &&
                rest.every((p,i)=>diff(p,still[i])<0.01 && diff(p,r.cuts[0].at)<3.0)))
                throw Error('breakage failed '+JSON.stringify({stone,broken,flying,rest,still}));
            // Same ray through the chipped face. It must still identify
            // the parent stone until the remaining blows release it.
            // The last bits of its place decide how the pieces fly. Unrounded, a slab
            // once in a while passed close by the eye and halved the light on its own.
            const strike=r.rubble.push.bind(r.rubble);
            r.rubble.push=b=>strike({...b,centre:b.centre.map(v=>Math.round(v*128)/128)});
            const splitting=lightDuring();
            for (let i=0;i<4;i++) {
                canvas.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}));
                canvas.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0}));
                await wait(4);
            }
            if (mote.broken().boulders!==1 || mote.broken().fragments!==18)
                throw Error('failed to release whole slab '+document.querySelector('#inventory span').textContent);
            const launch=await snapshot(48,12);
            await seconds(4);
            const split=await splitting, [splitLight]=split;
            if (!(splitLight>0.80)) throw Error('boulder shadow flash '+splitLight+' in % of the first frame: '+split.all+', thrown from '+r.rubble[0].centre);
            const pile=await snapshot(48,12);
            const exposed=await read();
            await seconds(0.5);
            const later=await snapshot(48,12);
            const moved=pile.filter((p,i)=>diff(p,launch[i])>0.14).length;
            const quiet=pile.filter((p,i)=>diff(p,later[i])<0.03).length;
            if (!(moved>=8 && quiet>=9 && pile.every(p=>diff(p,r.rubble[0].centre)<9)
                    && Math.abs(exposed.z-broken.z)>0.05 && mote.errors.length===0))
                throw Error('boulder debris '+JSON.stringify({moved,quiet,pile,broken,exposed,errors:mote.errors}));
            return (hole.z-dry.z).toFixed(2)+' m further down the sight ray, after the tide dropped '+trapped.toFixed(1)+' L remained, two steps, partial fill '+partial.toFixed(1)+' L, '+poured.toFixed(1)+' L beside rock, break depth '+(broken.z-stone.z).toFixed(3)+' m, six chips settled, '+moved+' large pieces moved, '+quiet+' settled, lowest relative light '+digLight.toFixed(2)+' digging and '+splitLight.toFixed(2)+' splitting'+(crossings?', '+agree+'/'+crossings+' shore crossings within a voxel':'');
        })()`,80000);
        if (page.trouble.length) throw new Error(page.trouble.join(' '));
        return 'dry and damp cuts '+dry.toFixed(2)+' and '+wet.toFixed(2)+' m, volume within 0.01 L, '+result;
    } finally { await page.close(); }
}
