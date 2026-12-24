/** WHY: share water and momentum between the free liquid in three
 * dimensions and the shallow bank. No particle state comes back to JS. */
import type { Gpu } from './device.ts';
import { bind, counted, shaderModule, shaderText } from './programs.ts';
import { structLayout } from './layout.ts';
import { POOL_SIDE } from '../world/sand.ts';
import type { Dispatch } from './surf.ts';

const CAPACITY = 32768, BINS = 65536;
const stages = ['detach','clear_bins','scatter','density','advance','collect'] as const;
type Stage = typeof stages[number];
type Pipelines = Record<Stage,GPUComputePipeline>;

export class Liquid {
    private readonly gpu: Gpu;
    private readonly programs: Pipelines;
    private readonly surface: GPURenderPipeline;
    private groups: Record<Stage,GPUBindGroup>[] = [];
    private layers: GPUBindGroup[] = [];
    private current = 0;
    private target?: GPUTexture;
    private view?: GPUTextureView;
    private readonly streams: GPUBuffer[];
    /** The bench reads the indirect instance count between blocks. */
    readonly draw: GPUBuffer;

    static async load(gpu: Gpu) {
        const module = await shaderModule(gpu,'liquid');
        const device=gpu.device;
        const programs={} as Pipelines;
        const blend: GPUBlendComponent = { srcFactor:'one', dstFactor:'one' };
        const surface=counted(device.createRenderPipelineAsync({
            label:'water thickness', layout:'auto',
            vertex:{module,entryPoint:'project'}, primitive:{topology:'triangle-strip'},
            fragment:{module,entryPoint:'thickness',targets:[{format:'rgba16float',blend:{color:blend,alpha:blend}}]},
        }));
        await Promise.all(stages.map(async entryPoint=>{
            programs[entryPoint]=await counted(device.createComputePipelineAsync({
                label:'liquid.'+entryPoint,layout:'auto',compute:{module,entryPoint},
            }));
        }));
        return new Liquid(gpu,programs,await surface);
    }

    private constructor(gpu:Gpu,programs:Pipelines,surface:GPURenderPipeline) {
        this.gpu=gpu;
        this.programs=programs;
        this.surface=surface;
        const {STORAGE,INDIRECT,COPY_SRC,COPY_DST}=GPUBufferUsage;
        const parcel=structLayout(shaderText('parcels'),'Parcel').size;
        const size=structLayout(shaderText('liquid'),'StreamHead').size+CAPACITY*parcel;
        this.streams=[0,1].map(()=>gpu.device.createBuffer({label:'liquid',size,usage:STORAGE|COPY_SRC|COPY_DST}));
        this.draw=gpu.device.createBuffer({label:'liquid draw',size:16,usage:STORAGE|INDIRECT|COPY_SRC|COPY_DST});
    }

    attach(frame:GPUBuffer,source:GPUTexture) {
        this.target?.destroy();
        this.target=this.gpu.device.createTexture({label:'liquid thickness',size:[source.width,source.height],
            format:'rgba16float',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_SRC});
        this.view=this.target.createView();
        this.layers=this.streams.map(stream=>bind(this.gpu,this.surface,frame,...Array(13).fill(null),stream,source.createView()));
        return this.view;
    }

    connect(frame:GPUBuffer,sea:GPUBuffer,columns:GPUBuffer,flow:GPUBuffer,pools:GPUTexture,solid?:GPUTextureView) {
        const gpu=this.gpu;
        const make=(label:string,size:number)=>gpu.device.createBuffer({label,size,usage:GPUBufferUsage.STORAGE});
        const bins=make('liquid bins',BINS*4), links=make('liquid links',CAPACITY*4);
        const density=make('liquid density',CAPACITY*4);
        const hits=make('liquid landings',POOL_SIDE**2*structLayout(shaderText('liquid'),'Landing').size);
        const p=this.programs;
        const volume=solid ?? gpu.device.createTexture({label:'inactive shore',size:[1,1,1],dimension:'3d',
            format:'rgba16float',usage:GPUTextureUsage.TEXTURE_BINDING}).createView();
        const linear=gpu.device.createSampler({magFilter:'linear',minFilter:'linear'});
        this.groups=this.streams.map((src,i)=>{
            const dst=this.streams[1-i]!;
            const resources=[frame,src,dst,sea,null,columns,flow,pools.createView(),hits,bins,links,density,pools.createView(),this.draw,null,null,volume,linear];
            const group=(program:GPUComputePipeline,...slots:number[])=>
                bind(gpu,program,...resources.map((value,index)=>slots.includes(index)?value:null));
            return {
                detach:group(p.detach,0,1,3,5,6,7,8,16),
                clear_bins:group(p.clear_bins,2,9),
                scatter:group(p.scatter,1,9,10),
                density:group(p.density,1,9,10,11),
                advance:group(p.advance,0,1,2,3,5,8,9,10,11,16,17),
                collect:group(p.collect,1,3,5,6,8,12,13),
            };
        });
    }

    step(steps:number,run:Dispatch,prepare?:(stream:GPUBuffer,capacity:number)=>void) {
        const dispatch=(stage:Stage,x:number,y=1)=>run('water',this.programs[stage],this.groups[this.current]![stage],x,y);
        dispatch('detach',POOL_SIDE/8,POOL_SIDE/8);
        prepare?.(this.streams[this.current]!,CAPACITY);
        for (let j=0;j<steps;j++) {
            dispatch('clear_bins',BINS/128);
            dispatch('scatter',CAPACITY/128);
            dispatch('density',CAPACITY/128);
            dispatch('advance',CAPACITY/128);
            this.current=1-this.current;
        }
        dispatch('collect',POOL_SIDE/8,POOL_SIDE/8);
    }

    reset(): void {
        const encoder = this.gpu.device.createCommandEncoder({ label: 'liquid reset' });
        for (const stream of this.streams) encoder.clearBuffer(stream, 0, 16);
        encoder.clearBuffer(this.draw);
        this.gpu.device.queue.submit([encoder.finish()]);
        this.current = 0;
    }

    render(encoder:GPUCommandEncoder,descriptor:GPURenderPassDescriptor['timestampWrites']) {
        const pass=encoder.beginRenderPass({label:'liquid',timestampWrites:descriptor,
            colorAttachments:[{view:this.view!,loadOp:'clear',clearValue:[0,0,0,0],storeOp:'store'}]});
        pass.setPipeline(this.surface);
        pass.setBindGroup(0,this.layers[this.current]!);
        pass.drawIndirect(this.draw,0);
        pass.end();
    }
}
