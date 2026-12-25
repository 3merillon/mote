/** WHY: under a closed layer the light comes from all of the sky and from no sun. Three things went wrong with that at first: stones stood blue, for the sky's own
 * light still counted as clear; trees threw a sun's shadow; and grass was black on bright sand, for it took only the light of the horizon. */
import { openPage, ready } from './chrome.ts';

export async function overcastHolds(url: string): Promise<string> {
    const page = await openPage(url + '?seed=1&room=1.2', { width: 1280, height: 720 });
    try {
        await ready(page);
        const result = await page.evaluate<string>(`(async()=>{
            const {camera,renderer:r,gpu:{device}}=mote;
            const wait=async n=>{while(n-->0) await new Promise(requestAnimationFrame)};
            const {width,height}=r.upscaler.histories[0], row=Math.ceil(width/32)*256, line=row/8;
            const past=async()=>{
                const out=device.createBuffer({size:row*height,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
                const e=device.createCommandEncoder();
                e.copyTextureToBuffer({texture:r.upscaler.histories[r.upscaler.flip^1]},{buffer:out,bytesPerRow:row},[width,height]);
                device.queue.submit([e.finish()]);
                await out.mapAsync(GPUMapMode.READ);
                const all=new Float16Array(out.getMappedRange()).slice();
                out.destroy();
                if(!all.every(Number.isFinite)) throw Error('a number that is none');
                return all;
            };
            // Tone mapping undone, and the eye's own opening taken out, so that what is compared is light.
            const mean=(s,y0,y1)=>{const m=[0,0,0];let n=0;
                for(let y=Math.floor(y0*height);y<y1*height;y+=2) for(let x=0;x<width;x+=2) {
                    const i=4*(y*line+x),k=1/(Math.max(0.02,1-Math.max(s[i],s[i+1],s[i+2]))*r.exposure); n++;
                    for(let c=0;c<3;c++) m[c]+=s[i+c]*k; }
                return m.map(v=>v/n);};
            const lum=m=>0.2126*m[0]+0.7152*m[1]+0.0722*m[2];
            const faults=[],report=[],f=v=>v.toFixed(2);
            mote.runWaves(false); mote.wind(0);
            // Plants and sand, each against itself under a clear sky.
            const share={};
            for(const [place,hour] of [['beach',13],['meadow',13]]) {
                mote.visit(place); mote.time(hour); await wait(200);
                camera.pitch=-0.75;
                mote.clouds(0); await wait(140);
                const clear=mean(await past(),0.4,1);
                mote.clouds(2); await wait(140);
                const grey=mean(await past(),0.4,1);
                share[place]=lum(grey)/lum(clear);
                report.push(place+' keeps '+f(share[place])+' of its light');
                if(!(share[place]>0.12&&share[place]<0.6)) faults.push(place+' has '+f(share[place])+' of a clear day\\'s light');
                // Grey light leaves a thing its own colour: against a clear noon blue may gain on red, but not by much.
                const tint=grey[2]/grey[0]/(clear[2]/clear[0]);
                if(!(tint>0.75&&tint<1.6)) faults.push(place+' turns '+f(tint)+' times as blue');
                report.push('tint '+f(tint));
            }
            if(share.meadow<0.6*share.beach) faults.push('grass is dark against sand: '+f(share.meadow/share.beach));
            // No sun, no shadow of it: with shadows switched off only the dark at the foot of grass goes. Under a clear sky much more must, or this asks nothing.
            mote.time(16); camera.pitch=-0.3;
            const change=async()=>{r.look.shadows=true; await wait(130); const a=await past(); r.look.shadows=false; await wait(130); const b=await past(); r.look.shadows=true;
                let d=0; for(let i=0;i<a.length;i+=4) d+=Math.abs(a[i+1]-b[i+1]); return 255*d/(a.length/4);};
            mote.clouds(0); const sunny=await change();
            mote.clouds(2); const dull=await change();
            report.push('shadows change '+f(sunny)+' of 255 under a clear sky and '+f(dull)+' under a closed one');
            if(sunny<1.5) faults.push('no shadows to look for: '+f(sunny));
            if(dull>0.3*sunny) faults.push('a sun\\'s shadow under a closed sky: '+f(dull));
            // The sky is grey, much the same to and from the sun, and no brighter below than above.
            const sky=async(turn,pitch)=>{const from=[...camera.eye],sun=r.look.sun;camera.look(from,from.map((v,i)=>v+1000*sun[i]));camera.turn(turn);camera.pitch=pitch;await wait(130);return mean(await past(),0,0.4);};
            // Over the trees.
            const to=await sky(0,0.75),from=await sky(3.14,0.75),top=await sky(0,1.4);
            const blue=to[2]/to[0],side=lum(to)/lum(from),rise=lum(top)/lum(to);
            report.push('sky blue against red '+f(blue)+', towards the sun against away '+f(side)+', overhead against low '+f(rise));
            if(!(blue>0.8&&blue<1.3)) faults.push('the closed sky has a colour: '+f(blue));
            if(!(side>0.8&&side<1.25)) faults.push('the closed sky has a sunny side: '+f(side));
            if(!(rise>0.9)) faults.push('the closed sky is dark overhead: '+f(rise));
            if(faults.length) throw Error(faults.join('; ')+'. In all: '+report.join('; '));
            return report.join('; ');
        })()`);
        if (page.trouble.length) throw new Error(page.trouble.join('; '));
        return result;
    } finally {
        await page.close();
    }
}
