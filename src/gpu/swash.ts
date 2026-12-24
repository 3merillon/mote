/** WHY: keep a fixed, conservative shallow-water grid over the playable
 * beach. Its clock follows the sea, with a separate stability limit. */
import type { ShoreSolid } from './solid-sdf.ts';
import { Liquid } from './liquid.ts';
import type { Gpu } from './device.ts';
import type { Scene } from '../scene/scene.ts';
import type { Records } from './layout.ts';
import type { Dispatch } from './surf.ts';
import { bind, computeProgram } from './programs.ts';
import { sandBindings, sandMap } from './sand.ts';
import { POOL_SIDE, SIDE, SCALE } from '../world/sand.ts';

export class Swash {
    private groups?: GPUBindGroup[];
    private state: GPUBuffer[] = [];
    private last = -1;
    private readonly gpu: Gpu;
    private readonly programs: GPUComputePipeline[];
    readonly liquid: Liquid;
    solid?: ShoreSolid;
    volume = 1;
    active = false;
    seep = 1;
    enabled = true;
    ready = false;

    private constructor(gpu: Gpu, programs: GPUComputePipeline[], liquid: Liquid) {
        this.liquid=liquid;
        this.gpu = gpu;
        this.programs = programs;
    }

    static async load(gpu: Gpu) {
        const [programs, liquid]=await Promise.all([
            Promise.all(['bottom','momentum','continuity'].map(entry=>computeProgram(gpu,'swash',{entry}))),
            Liquid.load(gpu),
        ]);
        return new Swash(gpu,programs,liquid);
    }

    step(r: Records, time: number, tide: number, frame: GPUBuffer, sea: GPUBuffer, waves: GPUBuffer,
        ground: NonNullable<Scene['ground']>, run: Dispatch, pieces: GPUBuffer, ocean: GPUTextureView, smooth: GPUSampler) {
        const gpu=this.gpu, map=sandMap(gpu);
        const active=this.ready && this.enabled && map.pools.width>1;
        r.set('pools',Number(active));
        r.set('solid_contact',Number(active && !!this.solid?.enabled));
        this.active=active;
        if (!active) return;
        if (!this.groups) {
            const buffer=(label:string,words:number)=>gpu.device.createBuffer({
                label, size:POOL_SIDE**2*words*4, usage:GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
            });
            const columns=buffer('water columns',4), flow=buffer('face flux',4), bed=buffer('bank heights',2);
            this.state = [columns, flow];
            this.liquid.connect(frame,sea,columns,flow,map.pools,this.solid?.texture.createView());
            const [bottom,momentum,continuity]=this.programs;
            this.groups=[
                bind(gpu,bottom!,frame,ground.nodes,ground.field,sea,waves,columns,flow,bed,null,smooth,
                    ...Array(13).fill(null),ocean,...sandBindings(gpu,24),pieces),
                bind(gpu,momentum!,null,null,null,sea,null,columns,flow),
                bind(gpu,continuity!,null,null,null,sea,null,columns,flow,null,map.pools.createView()),
            ];
        }
        const first=this.last<0;
        const delta=first ? 1/144 : Math.min(0.05,Math.max(0,time-this.last));
        this.last=time;
        // dx/sqrt(2gh) with the face depth limited to a metre.
        const steps=Math.ceil(delta*120);
        r.set('grid',[SIDE/SCALE/POOL_SIDE,POOL_SIDE,tide,delta/Math.max(1,steps)]);
        r.set('flow',[delta,this.seep,this.volume,Number(first)]);
        const pass=(i:number)=>run('water',this.programs[i]!,this.groups![i]!,POOL_SIDE/8,POOL_SIDE/8);
        if (steps) pass(0);
        for (let n=0;n<steps;n++) { pass(1); pass(2); }
        if (steps) {
            const substeps=Math.ceil(delta*180);
            r.set('liquid_dt',delta/substeps);
            const solid=this.solid;
            this.liquid.step(substeps,run,solid?.enabled ? (stream,capacity)=>
                solid.update(run,frame,sea,ground,pieces,stream,capacity) : undefined);
        }
    }

    reset(): void {
        this.last = -1;
        if (this.state.length) {
            const encoder = this.gpu.device.createCommandEncoder({ label: 'swash reset' });
            for (const buf of this.state) encoder.clearBuffer(buf);
            this.gpu.device.queue.submit([encoder.finish()]);
        }
        this.liquid.reset();
    }
}
