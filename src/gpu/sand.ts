/** WHY: the hull, charts, splats, contact and surf all need to see the same
 * edit in one frame. Upload only the square under a foot or shovel. */
import type { Gpu } from './device.ts';
import { BACK, LEFT, SCALE, SIDE, POOL_SIDE } from '../world/sand.ts';

const maps = new WeakMap<Gpu, SandMap>();
export function sandMap(gpu: Gpu, enabled = false) {
    if (!maps.has(gpu)) maps.set(gpu,new SandMap(gpu,enabled));
    return maps.get(gpu)!;
}

class SandMap {
    readonly bounds = [1,1,-1,-1];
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
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
        this.views = [this.texture.createView(), gpu.device.createSampler({minFilter:'linear',magFilter:'linear'})];
    }
    upload = (x: number, z: number, width: number, data: Float16Array<ArrayBuffer>) => {
        const b = this.bounds;
        const lo = LEFT+x/SCALE, back = BACK+z/SCALE;
        if (b[2]<b[0]) { b[0]=b[2]=lo; b[1]=b[3]=back; }
        b[0]=Math.min(b[0],lo); b[1]=Math.min(b[1],back);
        b[2]=Math.max(b[2],lo+width/SCALE); b[3]=Math.max(b[3],back+width/SCALE);
        this.device.queue.writeTexture({texture:this.texture,origin:[x,z]},data,{bytesPerRow:width*8},[width,width]);
        this.changed = true;
    };
}

// The texture and sampler use the same slots in every pass.
export function sandBindings(gpu: Gpu, first: number) {
    return [...Array(24-first).fill(null),...sandMap(gpu).views];
}
