/** WHY: the hull, charts, splats, contact and surf all need to see the same
 * edit in one frame. Upload only the square under a foot or shovel. */
import type { Gpu } from './device.ts';
import { bank, type Frame } from '../world/tread.ts';
import { BACK, LEFT, SCALE, SIDE, POOL_SIDE } from '../world/sand.ts';

const maps = new WeakMap<Gpu, SandMap>();
export function sandMap(gpu: Gpu, enabled = false) {
    if (!maps.has(gpu)) maps.set(gpu,new SandMap(gpu,enabled));
    return maps.get(gpu)!;
}

class SandMap {
    bounds = [1,1,-1,-1];
    /** Where the square lies. Change it with `carry` or `lay`, which keep the prints in step. */
    frame: Frame = bank;
    private spare?: GPUTexture;
    private kept?: { texture: GPUTexture; bounds: number[] };
    readonly views: [GPUTextureView,GPUSampler];
    private readonly texture: GPUTexture;
    private readonly device: GPUDevice;
    readonly pools: GPUTexture;
    changed = false;
    strike = false;
    constructor(gpu: Gpu, enabled: boolean) {
        this.device = gpu.device;
        const water = enabled ? POOL_SIDE : 1;
        this.pools = gpu.device.createTexture({ label:'trapped water', size:[water,water], format:'rgba16float',
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC });
        const side = enabled ? SIDE : 1;
        this.texture = gpu.device.createTexture({ label:'loose sand', size:[side,side], format:'rgba16float',
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC | GPUTextureUsage.RENDER_ATTACHMENT });
        this.views = [this.texture.createView(), gpu.device.createSampler({minFilter:'linear',magFilter:'linear'})];
    }
    private another(label: string) {
        const side = this.texture.width;
        return this.device.createTexture({ label, size:[side,side], format:'rgba16float', usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC });
    }
    private wipe(encoder: GPUCommandEncoder) {
        encoder.beginRenderPass({ colorAttachments:[{ view:this.views[0], loadOp:'clear', storeOp:'store', clearValue:[0,0,0,0] }] }).end();
    }
    /** The square goes along by whole columns; prints that stay inside it stay where they are on the ground. */
    carry(columns: number, rows: number, frame: Frame) {
        const side = this.texture.width, wide = side-Math.abs(columns), deep = side-Math.abs(rows);
        const encoder = this.device.createCommandEncoder();
        if (wide>0 && deep>0) {
            this.spare ??= this.another('loose sand on the move');
            const old = [Math.max(0,columns),Math.max(0,rows)], now = [Math.max(0,-columns),Math.max(0,-rows)];
            encoder.copyTextureToTexture({texture:this.texture,origin:old},{texture:this.spare},[wide,deep]);
            this.wipe(encoder);
            encoder.copyTextureToTexture({texture:this.spare},{texture:this.texture,origin:now},[wide,deep]);
        } else { this.wipe(encoder); }
        this.device.queue.submit([encoder.finish()]);
        const span = side/SCALE, dx = columns/SCALE, dz = rows/SCALE, b = this.bounds;
        this.bounds = [Math.max(LEFT,b[0]!-dx),Math.max(BACK,b[1]!-dz),Math.min(LEFT+span,b[2]!-dx),Math.min(BACK+span,b[3]!-dz)];
        if (this.bounds[2]!<=this.bounds[0]! || this.bounds[3]!<=this.bounds[1]!) { this.bounds = [1,1,-1,-1]; }
        this.frame = frame;
    }
    /** Another place altogether. What lies on the beach is put by, and comes back with it. */
    lay(frame: Frame) {
        const all = [this.texture.width,this.texture.height];
        const encoder = this.device.createCommandEncoder();
        if (this.frame===bank) {
            this.kept ??= { texture:this.another('loose sand on the beach'), bounds:[] };
            encoder.copyTextureToTexture({texture:this.texture},{texture:this.kept.texture},all);
            this.kept.bounds = this.bounds;
        }
        this.bounds = [1,1,-1,-1];
        if (frame===bank && this.kept) {
            encoder.copyTextureToTexture({texture:this.kept.texture},{texture:this.texture},all);
            this.bounds = this.kept.bounds;
        } else { this.wipe(encoder); }
        this.device.queue.submit([encoder.finish()]);
        this.frame = frame;
        this.changed = this.strike = true;
    }
    upload = (x: number, z: number, width: number, data: Float16Array<ArrayBuffer>, strike = false) => {
        const b = this.bounds;
        const lo = LEFT+x/SCALE, back = BACK+z/SCALE;
        if (b[2]!<b[0]!) { b[0]=b[2]=lo; b[1]=b[3]=back; }
        b[0]=Math.min(b[0]!,lo); b[1]=Math.min(b[1]!,back);
        b[2]=Math.max(b[2]!,lo+width/SCALE); b[3]=Math.max(b[3]!,back+width/SCALE);
        if (strike) this.strike = true;
        this.device.queue.writeTexture({texture:this.texture,origin:[x,z]},data,{bytesPerRow:width*8},[width,width]);
        this.changed = true;
    };
}

// The texture and sampler use the same slots in every pass.
export function sandBindings(gpu: Gpu, first: number) {
    return [...Array(24-first).fill(null),...sandMap(gpu).views];
}
