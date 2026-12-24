/** WHY: the real Earth (`?world=earth`) must be the real one. The ground under known places is read from the drawn picture and held against heights
 * anybody can look up, not against the map it was made from; a globe that is mirrored, turned or upside down fails at once. */
import { openPage, ready } from './chrome.ts';

/** Degrees north and east, and metres above the sea as printed in any atlas. Nothing stands for a sea. */
const PLACES: readonly (readonly [string, number, number, number?])[] = [
    ['Denver', 39.74, -104.99, 1609], ['Madrid', 40.42, -3.70, 667], ['Johannesburg', -26.20, 28.05, 1753], ['Oruro', -17.97, -67.11, 3706],
    ['Manaus', -3.10, -60.02, 50], ['Moscow', 55.75, 37.62, 156], ['Nairobi', -1.29, 36.82, 1795], ['Chicago', 41.88, -87.95, 200],
    ['Alice Springs', -23.70, 133.88, 545], ['Nagqu', 31.48, 92.05, 4500], ['South Pole', -89.9, 0, 2835],
    ['the Baltic', 58.5, 20.0], ['the Black Sea', 43.0, 34.0], ['the Red Sea', 20.0, 38.5], ['Hudson Bay', 60.0, -86.0], ['the Tasman Sea', -38.0, 162.0],
    ['the Gulf of Mexico', 25.0, -90.0], ['the Sea of Japan', 40.0, 134.0],
];

export async function earthHolds(url: string): Promise<string> {
    const page = await openPage(`${url}?world=earth&room=1&clouds=0`, { width: 320, height: 320 });
    try {
        await ready(page);
        const said = await page.evaluate<string>(`(async()=>{
            const {camera:c,renderer:r}=mote, device=r.gpu.device, faults=[], report=[];
            const {placeOf}=await import('/src/world/earth.ts');
            const wait=async n=>{while(n-->0) await new Promise(requestAnimationFrame)};
            const over=async(lat,lon,high)=>{
                const {up,east}=placeOf(lat,lon), north=[up[1]*east[2]-up[2]*east[1],up[2]*east[0]-up[0]*east[2],up[0]*east[1]-up[1]*east[0]];
                c.walking=false; const eye=up.map(x=>x*(6371000+high)); c.look(eye,eye.map((x,k)=>x-up[k]*1000+north[k]));
                await wait(12); for(let k=0,still=0;k<40&&still<3;k++){await wait(4);still=r.drawn.pages&&r.drawn.late<=r.drawn.pages*0.002?still+1:0;}
                return eye;
            };
            const ground=async eye=>{
                const {width,height,seen}=r, v=c.view(), f=0.5*height/Math.tan(c.fov/2);
                const out=device.createBuffer({size:width*height*8,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}), e=device.createCommandEncoder();
                e.copyBufferToBuffer(seen,0,out,0,out.size); device.queue.submit([e.finish()]); await out.mapAsync(GPUMapMode.READ);
                const near=new Float32Array(out.getMappedRange()); let sum=0,n=0;
                for(let y=2;y<height;y+=5) for(let x=2;x<width;x+=5) {
                    const z=near[2*(y*width+x)+1]; if(!(z>0)) continue;
                    const a=(x+0.5-width/2)/f, b=(height/2-y-0.5)/f;
                    sum+=Math.hypot(...eye.map((o,k)=>o+(v.ahead[k]+a*v.right[k]+b*v.up[k])/z))-6371000; n++;
                }
                out.destroy(); if(n<2000) throw Error('no ground in view'); return sum/n;
            };
            mote.time(12);
            for(const [name,lat,lon,known] of ${JSON.stringify(PLACES)}) {
                const h=await ground(await over(lat,lon,24000));
                report.push(name+' '+h.toFixed(0)+(known===undefined?'':' ('+known+')'));
                if(known===undefined||known===null ? h>-20 : Math.abs(h-known)>110+0.09*known) faults.push(name+' lies at '+h.toFixed(0)+' m, '+(known??'under water'));
            }
            // What grows there, from the colour of the land alone: sand, leaves, ice.
            const colour=async(name,lat,lon)=>{
                const day=(-156.605-lon)/15; mote.visit('beach'); mote.time(12+day); await over(lat,lon,150000); await wait(20);
                const t=r.smoothed, row=Math.ceil(t.width/32)*256, out=device.createBuffer({size:row*t.height,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}), e=device.createCommandEncoder();
                e.copyTextureToBuffer({texture:t},{buffer:out,bytesPerRow:row},[t.width,t.height]); device.queue.submit([e.finish()]); await out.mapAsync(GPUMapMode.READ);
                const all=new Float16Array(out.getMappedRange()), m=[0,0,0]; let n=0;
                for(let y=1;y<t.height;y+=3) for(let x=1;x<t.width;x+=3,n++) for(let k=0;k<3;k++) m[k]+=all[y*row/2+4*x+k];
                out.destroy(); const v=m.map(x=>x/n); report.push(name+' '+v.map(x=>x.toFixed(2)).join(' ')); return v;
            };
            const sand=await colour('Sahara',24,8), leaves=await colour('Congo',0.5,23), ice=await colour('Greenland',74,-40);
            // By the table in src/world/rules.ts: high Tibet is a steppe and no field of snow, and the middle of Australia is red.
            const steppe=await colour('Tibet',32.5,88), red=await colour('the red centre',-24.5,132), taiga=await colour('the taiga',61,105);
            if(!(sand[0]>1.25*sand[2]&&sand[0]>1.8*leaves[0])) faults.push('the Sahara is no desert');
            if(!(leaves[1]>leaves[0])) faults.push('the Congo is not green');
            if(!(ice[0]>0.8*ice[2]&&ice[0]>2*leaves[0])) faults.push('Greenland has no ice');
            if(!(steppe[0]/steppe[2]>1.12*ice[0]/ice[2])) faults.push('Tibet is white');
            if(!(red[0]/red[1]>1.15*sand[0]/sand[1])) faults.push('the red centre is not red');
            if(!(taiga[1]>taiga[0]&&taiga[0]<0.5*steppe[0])) faults.push('the taiga is not dark and green');
            if(faults.length) throw Error(faults.join('; ')+'. In all: '+report.join('; '));
            return report.join('; ');
        })()`);
        if (page.trouble.length) throw new Error(page.trouble.join('; '));
        return said;
    } finally {
        await page.close();
    }
}
