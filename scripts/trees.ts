/** WHY: test the actual opaque picture that water, cloth and the temporal
 * filter see. Count branches in front of terrain separately from shadows. */
import { Camera } from '../src/camera.ts';
import { Trunks } from '../src/world/trunks.ts';
import { openPage, ready } from './chrome.ts';

// A round post gives an independent answer for a head-on sweep. The same
// flight above it must pass, and a walking body must catch a low stump.
function post() {
    const c = new Camera();
    const trunks = new Trunks();
    trunks.hear(
        { at: [0, 0, 0], down: [0, -1, 0], way: { r: 0, up: [0, 1, 0], course: [1, 0, 0], rise: 0, level: 0 } },
        new Float32Array([2, -2, 0, 0.5, 2, 1, 0, 0.5]),
    );
    c.motion[0] = 100;
    trunks.halt(c, 0.05, 0);
    if (Math.abs(c.motion[0] * 0.05 - 1.24) > 0.001) throw Error('crossed the post');
    c.eye[1] = 2;
    c.motion[0] = 100;
    trunks.halt(c, 0.05, 0);
    if (c.motion[0] !== 100) throw Error('blocked above the post');
    c.walking = true;
    trunks.halt(c, 0.05, 1.35);
    if (Math.abs(c.motion[0] * 0.05 - 1.24) > 0.001 || c.motion[1] !== 0) throw Error('stepped through or climbed the post');
    c.eye = [1.24, 0, 0];
    c.motion[0] = 5;
    c.motion[2] = 4;
    trunks.halt(c, 0.05, 0);
    if (Math.abs(c.motion[0]) > 0.001 || c.motion[2] !== 4) throw Error('lost the slide along a trunk');
}

export async function treesHold(url: string) {
    post();
    const page = await openPage(url + '?biome=grove&seed=Peregrine&room=1.2', { width: 960, height: 576 });
    try {
        await ready(page);
        const result = await page.evaluate<string>(
            `(async()=>{
            const { camera, renderer:r, gpu:{device} }=mote;
            const wait=async n=>{while(n-->0) await new Promise(requestAnimationFrame)};
            mote.grass(0);
            mote.runWaves(false);
            mote.autumn(0);
            r.look.upscale=false;
            await wait(130);
            camera.walking=false;

            const {width,height}=r.smoothed;
            const row=Math.ceil(width/32)*256;
            const out=device.createBuffer({size:row*height,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
            const take=async()=>{
                await wait(5);
                const e=device.createCommandEncoder();
                e.copyTextureToBuffer({texture:r.smoothed},{buffer:out,bytesPerRow:row},[width,height]);
                device.queue.submit([e.finish()]);
                await out.mapAsync(GPUMapMode.READ);
                const src=new Float16Array(out.getMappedRange()).slice();
                out.unmap();
                if (!src.every(Number.isFinite)) throw Error('invalid colour or depth');
                return src;
            };
            const groveDeep=r.deep;
            const green=await take();
            const still=await take();
            mote.autumn(1);
            const autumn=await take();
            mote.trees(0);
            const bare=await take();
            mote.trees(1);
            mote.autumn(0);
            r.meadow.time+=1.7;
            const wind=await take();
            const base=camera.eye.slice();
            const rise=camera.up.slice();
            camera.turn(-0.765);
            const ahead=camera.heading.slice();
            const move=(d,h)=>{camera.eye=base.map((v,i)=>v+ahead[i]*d+rise[i]*h)};
            move(10.3,0.35);
            camera.pitch=0.1;
            mote.wind(0);
            await wait(55);
            const bark=await take();
            mote.bark(0);
            const smooth=await take();
            mote.bark(1);
            let grain=0;
            for(let i=0;i<bark.length;i+=4)
                if (bark[i+3]===smooth[i+3] && Math.abs(bark[i]-smooth[i])>0.002) grain++;
            if (grain<800) throw Error('lost bark relief '+grain);
            const push=camera.motion;
            for(let i=0;i<3;i++) push[i]=ahead[i]*48;
            camera.halt(camera,0.08);
            const stopped=push.reduce((sum,x,i)=>sum+x*ahead[i],0)*0.08;
            push.fill(0);
            if (!(stopped>0.05 && stopped<2.2)) throw Error('grove flight advanced '+stopped+' m through wood');
            // At the elbow of the low fork, look out along its shoots.
            move(8.9,1.55);
            camera.turn(-Math.PI);
            camera.pitch=0.45;
            mote.runWaves(true);
            await wait(90);
            mote.runWaves(false);
            const bent=await take();
            mote.branchResponse(0);
            const relaxed=await take();
            mote.branchResponse(1);
            let elastic=0;
            for(let i=3;i<bent.length;i+=4) if (Math.abs(bent[i]-relaxed[i])>0.003*r.deep) elastic++;
            if (elastic<80) throw Error('no branch contact in calm air '+elastic);
            move(0,90);
            camera.turn(Math.PI+0.765);
            camera.pitch=-0.39;
            await wait(110);
            const hillside=await take();
            mote.treeShade(0);
            const open=await take();
            mote.treeShade(1);
            let farShade=0;
            for(let i=0;i<open.length;i+=4) {
                const z=Math.abs(open[i+3])/r.deep;
                if(z>0 && z<1/130 && open[i+3]===hillside[i+3] && open[i+1]-hillside[i+1]>0.014) farShade++;
            }
            if (farShade<800) throw Error('missing distant shadows '+farShade);
            mote.visit('lake');
            camera.pitch=-0.06;
            await wait(165);
            camera.walking=false;
            const lake=await take();
            mote.treeRange(100);
            const bank=await take();
            out.destroy();
            let distant=0;
            for (let i=3;i<lake.length;i+=4) {
                const near=Math.abs(lake[i])/r.deep;
                if (near>Math.abs(bank[i])/r.deep+0.00001 && near<1/100) distant++;
            }
            if (distant<150) throw Error('only '+distant+' pixels of trees across the lake');
            let seen=0,shade=0,red=0,moved=0,noise=0;
            for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
                const i=y*row/2+x*4;
                const depth=Math.abs(green[i+3])/groveDeep;
                const ground=Math.abs(bare[i+3])/groveDeep;
                if (depth>ground+0.002) {
                    seen++;
                    if (autumn[i]>green[i]+0.012 && autumn[i]>autumn[i+1]) red++;
                    if (Math.abs(wind[i+3]/groveDeep-depth)>0.002) moved++;
                    if (Math.abs(still[i+3]/groveDeep-depth)>0.002) noise++;
                } else if (depth===ground && ground>0 && bare[i+1]-green[i+1]>0.012) shade++;
            }
            const report=grain+' bark pixels, '+elastic+' flexed, '+farShade+' distant shade, '+seen+' tree pixels, '+distant+' across the lake, '+shade+' shaded, '+red+' autumn, '+moved+' moved, '+noise+' changed while paused';
            if (seen<5000 || red<1000 || shade<500 || moved<300 || moved<noise*4) throw Error(report);
            return report;
        })()`,
            110000,
        );
        if (page.trouble.length) throw Error(page.trouble.join('\n'));
        return result;
    } finally {
        await page.close();
    }
}
