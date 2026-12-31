/**
 * WHY: the ground must look the same on the whole however far off it is and however large its cells are: `Patch` sums up one round piece of it as the last frame shows it, in the
 * colours and shares it is made of (check-far.wgsl), so that two distances can be held side by side.
 */
import type { Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import { structLayout } from '../gpu/layout.ts';
import { bind, computeProgram, shaderText } from '../gpu/programs.ts';
import type { Scene } from '../scene/scene.ts';
import { read } from './tools.ts';

const SUMS = structLayout(shaderText('check-far'), 'Sums');
export interface Means {
    /** Pixels it was seen in, counted less towards its edge. */
    count: number;
    /** Linear, 0 to 1: without snow, with it, and as it reaches the eye. */
    ground: Vec3; all: Vec3; light: Vec3;
    /** Shares: of snow, of the sun, of the sky; how rough; how much of the sunlight is thrown back. */
    white: number; free: number; sky: number; rough: number; direct: number;
    /** The mean cosine between the way it faces and up, and the square of the sine. `hidden`: the slopes that the cells are too wide for, squared. */
    faces: number; slope2: number; hidden: number;
    /** Powers of two of the metres between splats, and kilometres over the sea. */
    spacing: number; high: number;
}

export class Patch {
    private readonly gpu: Gpu;
    private readonly renderer: Renderer;
    private readonly program: GPUComputePipeline;
    private readonly where: GPUBuffer;

    private constructor(gpu: Gpu, renderer: Renderer, program: GPUComputePipeline) {
        this.gpu = gpu; this.renderer = renderer; this.program = program;
        this.where = gpu.device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    }
    static async for(gpu: Gpu, renderer: Renderer): Promise<Patch> { return new Patch(gpu, renderer, await computeProgram(gpu, 'check-far')); }
    destroy(): void { this.where.destroy(); }

    /** What `Sums` (check-far.wgsl) holds of each block of 8 x 8 pixels in the last frame drawn, for the ground within `radius` metres of the direction `up`. */
    async blocks(scene: Scene, up: Vec3, radius: number): Promise<{ readonly across: number; readonly down: number; readonly all: Float32Array }> {
        const { gpu, where, program } = this, r = this.renderer, { width, height } = r;
        const across = Math.ceil(width / 8), down = Math.ceil(height / 8), { STORAGE, COPY_SRC } = GPUBufferUsage;
        const drawing = (r as unknown as { drawing: GPUBuffer }).drawing;
        const out = gpu.device.createBuffer({ size: across * down * SUMS.size, usage: STORAGE | COPY_SRC });
        gpu.device.queue.writeBuffer(where, 0, new Float32Array([...up, radius]));
        const encoder = gpu.device.createCommandEncoder(), pass = encoder.beginComputePass();
        pass.setPipeline(program);
        pass.setBindGroup(0, bind(gpu, program, r.uniform, r.seen!, scene.look, scene.pages, scene.place, scene.table, drawing, r.snowed_!.createView(), r.smoothed!.createView(), out, where,
            null, ...r.sunMap.looks, r.nearest, r.sampler, ...Array<null>(10).fill(null), r.openings.createView()));
        pass.dispatchWorkgroups(across, down);
        pass.end();
        gpu.device.queue.submit([encoder.finish()]);
        const all = new Float32Array(await read(gpu, out));
        out.destroy();
        return { across, down, all };
    }

    /** The means over the same ground. */
    async means(scene: Scene, up: Vec3, radius: number): Promise<Means> {
        const { all } = await this.blocks(scene, up, radius), words = SUMS.size / 4, sum = new Float64Array(words);
        for (let o = 0; o < all.length; o += words) if (all[o + 3]! > 0) for (let k = 0; k < words; k++) sum[k]! += all[o + k]!;
        const f = SUMS.fields, at = (name: string, k = 0): number => sum[f[name]!.offset / 4 + k]! / Math.max(sum[f['count']!.offset / 4]!, 1e-9), three = (name: string): Vec3 => [at(name), at(name, 1), at(name, 2)];
        return {
            count: sum[f['count']!.offset / 4]!, ground: three('ground'), all: three('all'), light: three('light'), white: at('white'), free: at('free'), sky: at('sky'), rough: at('rough'),
            direct: at('direct'), faces: at('faces'), slope2: at('slope2'), hidden: at('hidden'), spacing: at('spacing'), high: at('high'),
        };
    }
}
