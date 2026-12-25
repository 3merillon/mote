/** WHY: the far forest is drawn by other programs than the near one, and past nine kilometres it is only a colour of the ground. The
 * eye must not find where one takes over. So the near one is the test of the far one: the same trees in the same places as
 * bright, and the ground's colour is held to the trees that are drawn. */
import { openPage, ready } from './chrome.ts';

export async function farHolds(url: string): Promise<string> {
    const page = await openPage(url + '?biome=grove&seed=Peregrine&room=1.4&clouds=0&grass=0', { width: 1280, height: 720 });
    try {
        await ready(page);
        const result = await page.evaluate<string>(`(async()=>{
            const {camera,renderer:r,gpu:{device}}=mote;
            const wait=async n=>{while(n-->0) await new Promise(requestAnimationFrame)};
            const {width,height}=r.smoothed;
            const row=Math.ceil(width/32)*256;
            const read=async(texture)=>{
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
            const take=async()=>{await wait(6);return read(r.smoothed);};
            const far=(s,i)=>r.deep/Math.abs(s[i+3]);
            mote.runWaves(false);
            mote.wind(0);
            const report=[], faults=[];
            for(const [site,up,turn] of [['grove',0.25,0],['river',0.35,0.2]]) {
                mote.visit(site);
                mote.time(15);
                await wait(140);
                camera.walking=false;
                camera.turn(turn);
                camera.pitch=-0.12;
                const l=Math.hypot(...camera.eye);
                camera.eye=camera.eye.map(v=>v*(1+up*1000/l));
                await wait(160);
                r.look.upscale=false;           // each frame is shifted by a part of a pixel otherwise
                mote.trees(0);
                const bare=await take();
                mote.trees(1);
                mote.treeCrowns(1300);
                const models=await take();
                mote.treeCrowns(400);
                const pictures=await take();
                mote.treeCrowns(900);

                // Between 450 and 850 m one draws every tree as a model, the other as a picture.
                let both=0,one=0,a=0,b=0,pa=0,pb=0;
                for(let i=0;i<bare.length;i+=4) {
                    const z=far(bare,i);
                    if(!(z>450 && z<850)) continue;
                    const p=far(models,i)<z-1.5, q=far(pictures,i)<z-1.5;
                    if(p&&q) both++; else if(p||q) one++;
                    if(p) pa++;
                    if(q) pb++;
                    if(p&&q) { a+=models[i+1]; b+=pictures[i+1]; }
                }
                const same=both/(both+one), light=b/a;
                const cover=pb/pa;
                if(both<3000) faults.push(site+': only '+both+' pixels of trees to compare');
                if(same<0.55) faults.push(site+': pictures and models of the trees share only '+(100*same).toFixed(0)+' % of their pixels');
                if(Math.abs(cover-1)>0.15) faults.push(site+': pictures cover '+cover.toFixed(2)+' times the pixels of the models');
                if(Math.abs(light-1)>0.15) faults.push(site+': pictures give '+light.toFixed(2)+' times the light of the models');

                // Trees stand far out, and where they end the ground has their brightness.
                const all=await take();
                mote.farTrees(1400);
                const ground=await take();
                mote.farTrees(9000);
                let distant=0,n=0,t=0,g=0;
                for(let i=0;i<bare.length;i+=4) {
                    const z=far(bare,i);
                    if(z>3000 && far(all,i)<z*0.998 && far(all,i)>2500) distant++;
                    if(z>5000 && z<9000) { n++; t+=all[i+1]; g+=ground[i+1]; }
                }
                if(distant<1500) faults.push(site+': only '+distant+' pixels of trees beyond 2.5 km');
                if(n>2000 && Math.abs(g/t-1)>0.06) faults.push(site+': beyond 5 km the ground has '+(g/t).toFixed(2)+' times the light of the trees on it');

                r.look.upscale=true;
                await wait(90);
                const past=()=>read(r.upscaler.histories[r.upscaler.flip^1]);
                const x=await past(); await wait(37); const y=await past();
                let moved=0;
                for(let i=0;i<x.length;i+=4) moved+=Math.abs(x[i+1]-y[i+1]);
                moved*=255/(x.length/4);
                if(moved>0.5) faults.push(site+': at rest the far trees tremble by '+moved.toFixed(2)+' of 255');
                report.push(site+': '+(100*same).toFixed(0)+' % of pixels shared with the models, '+cover.toFixed(2)+' times their cover and '+light.toFixed(2)+' times their light, '+distant+' pixels of trees beyond 2.5 km, ground '+(n>2000?(g/t).toFixed(2):'not seen')+' times as light, at rest '+moved.toFixed(2)+' of 255');
            }
            if(faults.length) throw Error(faults.join('; ')+'. In all: '+report.join('; '));
            return report.join('; ');
        })()`);
        if (page.trouble.length) throw new Error(page.trouble.join('; '));
        return result;
    } finally {
        await page.close();
    }
}
