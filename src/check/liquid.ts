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
    const dt=1/30, dx=0.05, lip=18;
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
        usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
    // Use identical columns for an open ledge and a wall. Only the
    // independent 3D distance samples distinguish the two obstacles.
    const span=32;
    const solid=device.createTexture({dimension:'3d',size:[span,span,span],format:'rgba16float',
        usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
    solver.connect(f,s,columns,flow,pools,solid.createView());
    const bed=new Float32Array(side*side*4), flux=new Float32Array(bed.length);
    const width=24;
    for (let z=18;z<18+width;z++) {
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
        let litres=0, across=0, push=0, beyond=0, roof=0, sideways=0;
        for (let i=0;i<side*side;i++) {
            const volume=data[4*i+1]!*dx*dx*1000;
            litres+=volume;
            if (i%side>lip+7) beyond+=volume;
            if (i%side>=lip+4 && i%side<=lip+7) roof+=volume;
            sideways+=data[bed.length+4*i+1]!;
            if (i%side>lip+4) {
                across+=volume;
                push+=data[bed.length+4*i]!;
            }
        }
        out.unmap();
        return {litres,across,push,beyond,roof,sideways};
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
        for (let z=0;z<side;z++) for (let i=lip+4;i<=lip+7;i++) bed[(z*side+i)*4]=1.2;
        // A stream at 0.6 m clears a ceiling at 0.9 m. A wall leaning
        // across the same channel must divert it towards positive Z.
        const trial=async(wall:boolean,enabled:boolean)=>{
            solver.reset();
            device.queue.writeTexture({texture:pools},new Uint8Array(side*side*8),{bytesPerRow:side*8},[side,side]);
            const samples=new Float16Array(span**3*4);
            for(let k=0;k<span;k++) for(let j=0;j<span;j++) for(let i=0;i<span;i++){
                const x=(i+0.5)/8, z=(j+0.5)/8, y=(k+0.5)/8-1.5;
                const d=wall ? (1.00-x+0.12*(z-1.5))/Math.hypot(1,0.12) : 0.90-y;
                const face=wall ? [-1/Math.hypot(1,0.12),0,0.12/Math.hypot(1,0.12),d] : [0,-1,0,d];
                samples.set(y<d ? [0,1,0,y] : face,4*(i+span*(j+span*k)));
            }
            device.queue.writeTexture({texture:solid},samples,{bytesPerRow:span*8,rowsPerImage:span},[span,span,span]);
            device.queue.writeBuffer(columns,0,bed);
            device.queue.writeBuffer(flow,0,flux);
            sea.set('solid_contact',Number(enabled));
            await step(1,2);
            return step(60,0);
        };
        const flat=await trial(false,false);
        const arch=await trial(false,true);
        const wall=await trial(true,true);
        if (!(flat.beyond<0.01 && arch.beyond>0.95*sent && arch.roof<0.001 &&
            wall.beyond<0.01 && wall.roof<0.001 && wall.sideways>0.01 &&
            [flat,arch,wall].every(t=>Math.abs(initial-t.litres)<0.001)))
            throw Error('shore contact '+JSON.stringify({sent,flat,arch,wall}));
        return sent.toFixed(3)+' L airborne, '+end.across.toFixed(3)+' L across the gap, '+
            arch.beyond.toFixed(3)+' L under the ledge, '+wall.beyond.toFixed(3)+' L through rock, total '+end.litres.toFixed(3)+' L';
    } finally {
        for (const b of buffers) b.destroy();
        pools.destroy();
        solid.destroy();
    }
}
