/** WHY: the shadows clouds throw and the clouds one sees are drawn by two programs that share no step but the noise. So one is
 * the test of the other: where a place on the land has no sun, somebody standing there and looking at the sun must see a cloud. */
import { openPage, ready } from './chrome.ts';

export async function cloudsHold(url: string): Promise<string> {
    const page = await openPage(url + '?biome=lake&seed=Peregrine&room=1.2&trees=0&grass=0', { width: 960, height: 576 });
    try {
        await ready(page);
        const result = await page.evaluate<string>(`(async()=>{
            const {camera,renderer:r,gpu:{device}}=mote, c=r.clouds;
            const wait=async n=>{while(n-->0) await new Promise(requestAnimationFrame)};
            const read=async(texture,origin,size,bytes)=>{
                const row=Math.ceil(size[0]*bytes/256)*256;
                const out=device.createBuffer({size:row*size[1],usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
                const e=device.createCommandEncoder();
                e.copyTextureToBuffer({texture,origin},{buffer:out,bytesPerRow:row},size);
                device.queue.submit([e.finish()]);
                await out.mapAsync(GPUMapMode.READ);
                const all=new Float16Array(out.getMappedRange()).slice();
                out.destroy();
                if(!all.every(Number.isFinite)) throw Error('a number that is none');
                return {all,row:row/2};
            };
            mote.runWaves(false);
            mote.time(12);
            await wait(120);
            camera.walking=false;
            const high=(km)=>{const l=Math.hypot(...camera.eye);camera.eye=camera.eye.map(v=>v/l*(6371000+km*1000));};
            high(1.1);
            const wisps=mote.cloudWisps();
            const share=mote.clouds();
            mote.clouds(0.62);
            mote.cloudWisps(0);                 // ice is too thin for a shadow
            const sun=r.look.sun, from=[...camera.eye];
            camera.look(from,from.map((v,i)=>v+1000*sun[i]));
            await wait(30);

            // Where the eye stands on the map: as told to the shaders.
            const F={}, set=r.record.set.bind(r.record);
            r.record.set=(name,value,i)=>{ if(name==='cloud_s'||name==='cloud_t') F[name]=[...value]; set(name,value,i); };
            await wait(2);

            // The same place under sixty skies.
            let dark=0, bright=0, wrong=0;
            for(let k=0;k<60;k++){
                c.blown=100000+k*5300;
                c.forget();
                await wait(18);
                const s=F.cloud_s,t=F.cloud_t;
                const at=[s[3],t[3]].map(v=>Math.floor((v*0.5+0.5)*768));
                const map=await read(r.air.textures[0],[at[0],at[1]+64,0],[1,1],8);
                const p=c.pictures[c.shown];
                const see=await read(p,[Math.round(p.width/2)-2,Math.round(p.height/2)-2,0],[4,4],8);
                let left=0; for(let y=0;y<4;y++) for(let x=0;x<4;x++) left+=see.all[y*see.row+x*4+3]/16;
                const lit=map.all[0];
                if(left<0.1){dark++; if(lit>0.72) wrong++;}
                if(left>0.97){bright++; if(lit<0.8) wrong++;}
            }
            if(dark<8||bright<8) throw Error('the skies were all alike: '+dark+' with cloud, '+bright+' without');
            if(wrong>3) throw Error('in '+wrong+' of '+(dark+bright)+' skies the shadow did not lie under its cloud');

            // Held still, the picture settles although each frame starts its steps elsewhere.
            mote.cloudWisps(wisps);
            camera.pitch=0.5;
            await wait(120);
            const past=async()=>(await read(r.upscaler.histories[r.upscaler.flip^1],[0,0,0],[960,576],8)).all;
            const a=await past(); await wait(37); const b=await past();
            mote.clouds(share);
            let moved=0; for(let i=0;i<a.length;i+=4) moved+=Math.abs(a[i+1]-b[i+1]);
            moved*=255/(a.length/4);
            if(moved>0.12) throw Error('at rest the sky trembles by '+moved.toFixed(2)+' of 255');

            // From above they stand before the water, which is drawn after the ground.
            high(6);
            camera.pitch=-1.1;
            mote.clouds(0.8);
            await wait(120);
            const over=await past();
            mote.clouds(0);
            await wait(60);
            const none=await past();
            let covered=0; for(let i=0;i<over.length;i+=4) if(over[i]-none[i]>0.08) covered++;
            covered/=over.length/4;
            if(covered<0.15) throw Error('from above clouds cover '+(100*covered).toFixed(1)+' % of the lake');
            // From space no cloud is drawn one by one, yet the sky must hold as much of them, or they go out as the eye climbs.
            mote.clouds(0.62); mote.cloudWisps(0); camera.pitch=-Math.PI/2;
            const shares=[];
            for(const km of [40,150,400,1200]) {
                high(km); let sum=0;
                for(let k=0;k<12;k++) {
                    c.blown=100000+k*170000; c.forget(); await wait(12);
                    const p=c.pictures[c.shown], w=Math.min(p.width,p.height), see=await read(p,[(p.width-w)>>1,(p.height-w)>>1,0],[w,w],8);
                    let stopped=0; for(let y=0;y<w;y++) for(let x=0;x<w;x++) stopped+=1-see.all[y*see.row+x*4+3];
                    sum+=stopped/(w*w)/12;
                }
                shares.push(sum);
            }
            const said=shares.map(v=>(100*v).toFixed(0)).join(', ');
            if(shares.some(v=>v<0.4*shares[0]||v>2.5*shares[0])) throw Error('from 40, 150, 400 and 1200 km up the low clouds cover '+said+' %');
            return dark+' skies with cloud before the sun and '+bright+' without, '+wrong+' told otherwise by the shadow; at rest '+moved.toFixed(2)+' of 255; from above over '+(100*covered).toFixed(0)+' % of the view; from 40, 150, 400 and 1200 km up they cover '+said+' %';
        })()`);
        if (page.trouble.length) throw new Error(page.trouble.join('; '));
        return result;
    } finally {
        await page.close();
    }
}

/** Two things the owner saw: past the edge of the globe the last clouds were drawn over the empty sky and smeared there as the eye flew, and on high
 * plains the clouds lay on the ground. So: beyond the rim there is nothing, in flight too; and between the eye and a high plain below it no cloud. */
export async function cloudsKeepOff(url: string): Promise<string> {
    const page = await openPage(url + '?world=earth&room=1&trees=0&grass=0&stars=0', { width: 640, height: 400 });
    try {
        await ready(page);
        const result = await page.evaluate<string>(`(async()=>{
            const {camera,renderer:r,gpu:{device}}=mote, c=r.clouds;
            const {placeOf}=await import('/src/world/earth.ts');
            const wait=async n=>{while(n-->0) await new Promise(requestAnimationFrame)};
            const read=async p=>{
                const row=Math.ceil(p.width/32)*256, out=device.createBuffer({size:row*p.height,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}), e=device.createCommandEncoder();
                e.copyTextureToBuffer({texture:p},{buffer:out,bytesPerRow:row},[p.width,p.height]); device.queue.submit([e.finish()]);
                await out.mapAsync(GPUMapMode.READ); const all=new Float16Array(out.getMappedRange()).slice(); out.destroy(); return {all,row:row/2,w:p.width,h:p.height};
            };
            mote.runWaves(false); mote.clouds(0.7); camera.walking=false;
            // Out into space, looking past the globe to one side.
            const {up,east}=placeOf(10,-30); mote.visit('beach'); camera.walking=false; /* a visit walks, and the walker pulled the eye back to the ground from space */ mote.time(12+(-156.605+30)/15); let worst=0, rim=0;
            for(const [from,to] of [[3e7,1.8e7],[1.2e7,2.4e7]]) for(let k=0;k<=80;k++) {
                const l=6371000+from+(to-from)*k/80, eye=up.map(v=>v*l);
                camera.look(eye,eye.map((v,i)=>v+1e6*(-up[i]+0.35*east[i])));
                await wait(1);
                if(k%20||!k) continue;
                const p=await read(c.pictures[c.shown]), v=camera.view(), f=0.5*p.h/Math.tan(camera.fov/2); let n=0, there=0;
                for(let y=0;y<p.h;y+=2) for(let x=0;x<p.w;x+=2) {
                    const a=(x+0.5-p.w/2)/f, b=(p.h/2-y-0.5)/f, d=v.ahead.map((q,i)=>q+a*v.right[i]+b*v.up[i]), m=Math.hypot(...d);
                    const along=-d.reduce((s,q,i)=>s+q*eye[i],0)/m, by=Math.sqrt(l*l-along*along);
                    const stopped=1-p.all[y*p.row+4*x+3];
                    // The eye is a frame ahead of the picture, up to 190 km, and a pixel there is some 200 km wide.
                    if(by>6371000+400000+3*l/f){n++; if(stopped>0.03) there++;} else if(by<6300000&&stopped>0.2) rim++;
                }
                if(n<2000) throw Error('no sky beside the globe'); worst=Math.max(worst,there/n);
            }
            if(rim<500) throw Error('no clouds on the globe');
            // Two high plains and a low one.
            const said=[];
            for(const [name,lat,lon] of [['Tibet',32,89],['the Altiplano',-19,-67.6],['the Serengeti',-2.3,34.8]]) {
                const {up:u,east:e}=placeOf(lat,lon); mote.time(12+(-156.605-lon)/15);
                camera.walking=false; let eye=u.map(v=>v*(6371000+9000)); camera.look(eye,eye.map((v,i)=>v-u[i]*1000+e[i]*300));
                await wait(150);
                // Down to 250 m over the ground, by the rays that look for it.
                const {seen,width,height}=r, out=device.createBuffer({size:seen.size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}), q=device.createCommandEncoder();
                q.copyBufferToBuffer(seen,0,out,0,seen.size); device.queue.submit([q.finish()]); await out.mapAsync(GPUMapMode.READ);
                const z=1/new Float32Array(out.getMappedRange())[2*((height>>1)*width+(width>>1))+1]; out.destroy();
                const v=camera.view(), ground=Math.hypot(...eye.map((o,i)=>o+v.ahead[i]*z))-6371000;
                eye=u.map(v=>v*(6371000+ground+250)); let most=0;
                for(let k=0;k<5;k++) {
                    c.blown=100000+k*90000; c.forget(); camera.look(eye,eye.map((v,i)=>v-u[i]*600+e[i]*1000)); await wait(k?14:120);
                    const p=await read(c.pictures[c.shown]); let there=0; for(let i=0;i<p.h;i++) for(let x=0;x<p.w;x++) there+=1-p.all[i*p.row+4*x+3];
                    most=Math.max(most,there/(p.w*p.h));
                }
                said.push(name+' at '+ground.toFixed(0)+' m: '+(100*most).toFixed(1)+' %');
                if(most>0.02) throw Error('clouds lie on '+said.at(-1));
            }
            if(worst>0.002) throw Error('beyond the rim of the globe clouds cover '+(100*worst).toFixed(1)+' % of the empty sky');
            return 'nothing beyond the rim in flight; cloud between the eye and the ground below, '+said.join(', ');
        })()`);
        if (page.trouble.length) throw new Error(page.trouble.join('; '));
        return result;
    } finally {
        await page.close();
    }
}
