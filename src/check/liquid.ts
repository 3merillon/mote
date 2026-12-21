/** WHY: send a strip of water over a half-metre ledge with no ocean,
 * seepage or column flow updates. Only 3D transport can cross the gap. */
import type { Gpu } from '../gpu/device.ts';
import { Liquid } from '../gpu/liquid.ts';
import { COMMON, shaderText } from '../gpu/programs.ts';
import { Records, structLayout } from '../gpu/layout.ts';
import { POOL_SIDE as side } from '../world/sand.ts';

export async function liquidHolds(gpu:Gpu):Promise<string> {
    const {device}=gpu;
    const solver=await Liquid.load(gpu);
    const dt=1/30, dx=0.05, lip=300;
    const frame=new Records(structLayout(COMMON,'Frame'));
    frame.set('deposit',[0,0,1/dx,0]);
    const sea=new Records(structLayout(shaderText('sea'),'Sea'));
    sea.set('grid',[dx,side,0,0]);
    sea.set('liquid_dt',dt/6);
    const {UNIFORM,STORAGE,COPY_DST,COPY_SRC,MAP_READ}=GPUBufferUsage;
    const buffers:GPUBuffer[]=[];
    const make=(size:number,usage:number)=>{
        const b=device.createBuffer({size,usage});
        buffers.push(b);
        return b;
    };
    const f=make(frame.bytes.byteLength,UNIFORM|COPY_DST);
    const s=make(sea.bytes.byteLength,UNIFORM|COPY_DST);
    const size=side*side*16;
    const columns=make(size,STORAGE|COPY_DST|COPY_SRC);
    const flow=make(size,STORAGE|COPY_DST|COPY_SRC);
    const out=make(size*2,MAP_READ|COPY_DST);
    const pools=device.createTexture({size:[side,side],format:'rgba16float',
        usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING});
    solver.connect(f,s,columns,flow,pools);
    const bed=new Float32Array(side*side*4), flux=new Float32Array(bed.length);
    const width=24;
    for (let z=300;z<300+width;z++) {
        const k=(z*side+lip)*4;
        bed[k]=0.50;
        bed[k+1]=0.1;
        flux[k]=flux[k-4]=0.2;
    }
    device.queue.writeBuffer(columns,0,bed);
    device.queue.writeBuffer(flow,0,flux);
    device.queue.writeBuffer(f,0,frame.bytes);
    const step=async (frames:number,source:number)=>{
        sea.set('flow',[dt,0,source,0]);
        device.queue.writeBuffer(s,0,sea.bytes);
        const e=device.createCommandEncoder();
        for (let n=0;n<frames;n++) solver.step(6,(label,program,group,x,y)=>{
            const pass=e.beginComputePass({label});
            pass.setPipeline(program);
            pass.setBindGroup(0,group);
            pass.dispatchWorkgroups(x,y);
            pass.end();
        });
        e.copyBufferToBuffer(columns,0,out,0,size);
        e.copyBufferToBuffer(flow,0,out,size,size);
        device.queue.submit([e.finish()]);
        await out.mapAsync(GPUMapMode.READ);
        const data=new Float32Array(out.getMappedRange());
        let litres=0, across=0, push=0;
        for (let i=0;i<side*side;i++) {
            const volume=data[4*i+1]!*dx*dx*1000;
            litres+=volume;
            if (i%side>lip+4) {
                across+=volume;
                push+=data[bed.length+4*i]!;
            }
        }
        out.unmap();
        return {litres,across,push};
    };
    try {
        const initial=width*0.1*dx*dx*1000;
        const start=await step(1,2);
        const air=await step(4,0);
        const end=await step(14,0);
        // 0.6 m of fall takes about 0.35 s. No landing at 0.17 s.
        const sent=initial-start.litres;
        if (!(sent>1 && Math.abs(air.litres-start.litres)<0.001 && air.across===0 &&
            Math.abs(initial-end.litres)<0.001 && end.across>sent*0.95 && end.push>0))
            throw Error('water transfer '+JSON.stringify({start,air,end}));
        return sent.toFixed(3)+' L airborne, '+end.across.toFixed(3)+' L across the gap, total '+end.litres.toFixed(3)+' L';
    } finally {
        for (const b of buffers) b.destroy();
        pools.destroy();
    }
}
