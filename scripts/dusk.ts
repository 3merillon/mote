/** WHY: a sea throws back the sky and has no light of its own. Once it shone three times as bright as the sky after sunset, and nobody asked. The rays
 * between the clouds belong to the air below them and to the side of the sun: elsewhere the sky keeps its light. */
import { openPage, ready } from './chrome.ts';

export async function duskHolds(url: string): Promise<string> {
    const page = await openPage(url + '?seed=Peregrine&room=1.2&trees=0&grass=0', { width: 1280, height: 720 });
    try {
        await ready(page);
        const result = await page.evaluate<string>(`(async()=>{
            const {camera,renderer:r,gpu:{device}}=mote;
            const wait=async n=>{while(n-->0) await new Promise(requestAnimationFrame)};
            const {width,height}=r.upscaler.histories[0], row=Math.ceil(width/32)*256;
            const past=async(texture=r.upscaler.histories[r.upscaler.flip^1])=>{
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
            // The history is stored tone mapped: undone here, so that a ratio is one of light.
            const line=row/8, light=(s,x,y)=>{const i=4*(y*line+x),m=Math.max(s[i],s[i+1],s[i+2]);return (0.2126*s[i]+0.7152*s[i+1]+0.0722*s[i+2])/Math.max(0.02,1-m);};
            const report=[], faults=[];
            mote.clouds(0);
            camera.pitch=0;
            const ratios=[];
            for(const hour of [15,18,18.5,19]) {
                mote.time(hour);
                await wait(110);
                const s=await past(), solid=await past(r.smoothed);
                const across=[];
                for(let x=8;x<width;x+=8) {
                    // Where nothing but sky stands over the water: a dark headland there once passed for a dark sky.
                    let a=0,b=0,open=true;
                    for(let k=6;k<20;k++) {
                        if(Math.abs(solid[4*(((height>>1)-k)*line+x)+3])>0) open=false; a+=light(s,x,(height>>1)-k); b+=light(s,x,(height>>1)+k); }
                    if(open) across.push(b/a);
                }
                if(across.length<20) { faults.push('at '+hour+' h only '+across.length+' columns of open sea'); continue; }
                across.sort((p,q)=>p-q);
                const middle=across[across.length>>1];
                ratios.push(middle);
                if(!(middle<1.05)) faults.push('at '+hour+' h the sea is '+middle.toFixed(2)+' times as bright as the sky over it');
                if(!(middle>0.1)) faults.push('at '+hour+' h the sea is black: '+middle.toFixed(2)+' of the sky');
            }
            report.push('sea against sky at 15, 18, 18.5 and 19 h: '+ratios.map(v=>v.toFixed(2)).join(', '));

            mote.clouds(0.45);
            mote.time(16.5);
            const rays=mote.sunRays();
            // The share of the upper half they change by more than 3 %, and what they do to its light as a whole.
            const pair=async()=>{
                mote.sunRays(rays); await wait(130);
                const a=await past();
                mote.sunRays(0); await wait(130);
                const b=await past();
                mote.sunRays(rays);
                let up=0,down=0,n=0,p=0,q=0;
                for(let y=0;y<height>>1;y+=2) for(let x=0;x<width;x+=2) {
                    const one=light(a,x,y),two=light(b,x,y),d=one/Math.max(1e-3,two);
                    p+=one; q+=two; n++; if(d>1.03) up++; if(d<0.97) down++;
                }
                return {up:up/n,down:down/n,whole:p/q};
            };
            const face=(turn)=>{const from=[...camera.eye],sun=r.look.sun;camera.look(from,from.map((v,i)=>v+1000*sun[i]));camera.turn(turn);camera.pitch=0.25;};
            face(3.14);
            const away=await pair();
            if(Math.abs(away.whole-1)>0.03) faults.push('away from the sun rays change the sky to '+away.whole.toFixed(2)+' times its light');
            face(0);
            const to=await pair();
            if(to.up<0.1||to.down<0.02) faults.push('towards the sun rays brighten only '+(100*to.up).toFixed(0)+' % of the sky and darken '+(100*to.down).toFixed(0));
            if(!(to.whole>0.9&&to.whole<1.3)) faults.push('towards the sun rays change the sky to '+to.whole.toFixed(2)+' times its light');
            mote.runWaves(false); mote.wind(0);
            await wait(130);
            const x=await past(); await wait(37); const y=await past();
            let moved=0; for(let i=0;i<x.length;i+=4) moved+=Math.abs(x[i+1]-y[i+1]);
            moved*=255/(x.length/4);
            if(moved>0.5) faults.push('at rest the picture trembles by '+moved.toFixed(2)+' of 255');
            camera.walking=false;
            const l=Math.hypot(...camera.eye);
            camera.eye=camera.eye.map(v=>v/l*(6371000+9000));
            camera.pitch=-0.5;                // down on them: overhead there is nothing to show a ray
            await wait(60);
            const over=await pair();
            if(over.up+over.down>0.01) faults.push('above the clouds rays still change '+(100*(over.up+over.down)).toFixed(1)+' % of the view');
            report.push('towards the sun rays brighten '+(100*to.up).toFixed(0)+' % of the sky and darken '+(100*to.down).toFixed(0)+', '+to.whole.toFixed(2)+' times its light in all, away from it '+away.whole.toFixed(2)+'; at rest '+moved.toFixed(2)+' of 255; above the clouds they change '+(100*(over.up+over.down)).toFixed(1)+' %');
            if(faults.length) throw Error(faults.join('; ')+'. In all: '+report.join('; '));
            return report.join('; ');
        })()`);
        if (page.trouble.length) throw new Error(page.trouble.join('; '));
        return result;
    } finally {
        await page.close();
    }
}
