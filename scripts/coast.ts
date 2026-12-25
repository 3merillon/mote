/** WHY: from high up the sea asks the kept fields of the ground where the coast is. When bricks began to let their fields go it asked coarser ones, and pieces of
 * land with straight edges lay under the sea. The picture's own depth is good to half a kilometre from there, too rough to judge a coast by, so this asks the store:
 * which bricks the sea level cuts is worked out here, in 64 bits and from their places alone, and each of them must still have its field. */
import { openPage, ready } from './chrome.ts';

export async function coastHolds(url: string): Promise<string> {
    const page = await openPage(url + '?seed=1&room=1.2', { width: 1280, height: 720 });
    try {
        await ready(page);
        const result = await page.evaluate<string>(`(async()=>{
            const {camera,gpu:{device},ground:{ground,stats}}=mote;
            const wait=async n=>{while(n-->0) await new Promise(requestAnimationFrame)};
            let of=0, least=1;
            for(const km of [600,30]) {
                camera.walking=false; camera.eye=camera.eye.map(v=>v/Math.hypot(...camera.eye)*(6371000+1000*km)); camera.pitch=-0.8;
                await wait(420);
                const out=device.createBuffer({size:ground.nodes.size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
                const e=device.createCommandEncoder(); e.copyBufferToBuffer(ground.nodes,0,out,0,out.size); device.queue.submit([e.finish()]);
                await out.mapAsync(GPUMapMode.READ);
                const n=new Uint32Array(out.getMappedRange()).slice(), NONE=0xffffffff; out.destroy();
                let cut=0, kept=0;
                for(let i=0;i<n.length;i+=12) {
                    if(!(n[i+7]&1)||n[i+5]===NONE) continue;
                    const edge=16*262144/2**n[i+3], high=Math.hypot(...[0,1,2].map(a=>((n[i+a]|0)+0.5)*edge))-6371000;
                    if(Math.abs(high)>0.8*edge) continue;
                    cut++; if(n[i+6]!==NONE) kept++;
                }
                if(cut<300) throw Error('only '+cut+' bricks at the coast from '+km+' km: this asks nothing');
                least=Math.min(least,kept/cut); of+=cut;
                // A few are always just being made.
                if(kept<0.98*cut) throw Error('from '+km+' km '+(cut-kept)+' of '+cut+' bricks at the coast have let their fields go');
                if(stats.strain>1.001) throw Error('the store ran short: strain '+stats.strain);
            }
            return 'at least '+(100*least).toFixed(1)+' % of '+of+' bricks the sea level cuts have their field';
        })()`);
        if (page.trouble.length) throw new Error(page.trouble.join('; '));
        return result;
    } finally {
        await page.close();
    }
}
