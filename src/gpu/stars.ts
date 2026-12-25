/**
 * WHY: the stars and the Milky Way (stars.wgsl), laid over the sky of the finished picture before trees and water go over it. The sky turns with the
 * sun: at the season `Day` keeps, the sun stands at a known place among the stars, and all others follow from it. By day nothing is run.
 */
import type { Vec3 } from '../camera.ts';
import type { Air } from './air.ts';
import type { Gpu } from './device.ts';
import { Records, structLayout } from './layout.ts';
import { bind, counted, shaderModule, shaderText } from './programs.ts';

const TILT = 23.44 * Math.PI / 180;     // of the world's axis against its way round the sun
const DUSK = [0.035, -0.10] as const;   // sine of the sun's height at which the first are looked for, and at which all are out

/** The sun's right ascension while it goes south at this declination: late summer in the north, the Milky Way high in the evening. */
export function sunAmongStars(sun: Vec3): number {
    const way = Math.PI - Math.asin(Math.max(-1, Math.min(1, sun[1] / Math.sin(TILT))));
    return Math.atan2(Math.cos(TILT) * Math.sin(way), Math.cos(way));
}

export class Stars {
    /** How bright, times what is so. 0: none, and nothing is run. */
    strength = 1;
    /** The Milky Way, times what is so. */
    way = 1;

    private readonly gpu: Gpu;
    private readonly points: GPURenderPipeline;
    private readonly band: GPURenderPipeline;
    private readonly table: GPUBuffer;
    private readonly count: number;
    private readonly record = new Records(structLayout(shaderText('stars'), 'Night'), 1);
    private readonly uniform: GPUBuffer;
    private readonly smooth: GPUSampler;
    private readonly groups = new Map<GPUTextureView, [GPUBindGroup, GPUBindGroup]>();
    private depth: GPUTexture | null = null;

    private constructor(gpu: Gpu, points: GPURenderPipeline, band: GPURenderPipeline, bytes: DataView) {
        this.gpu = gpu; this.points = points; this.band = band;
        const { device } = gpu;
        this.count = Math.floor(bytes.byteLength / 6);
        const words = new Uint32Array(this.count * 2);
        for (let i = 0; i < this.count; i++) {
            words[2 * i] = bytes.getUint16(i * 6, true) | bytes.getUint16(i * 6 + 2, true) << 16;
            words[2 * i + 1] = bytes.getUint16(i * 6 + 4, true);
        }
        this.table = device.createBuffer({ label: 'stars', size: Math.max(8, words.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        device.queue.writeBuffer(this.table, 0, words);
        this.uniform = device.createBuffer({ label: 'night', size: this.record.bytes.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        this.smooth = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    }

    static async load(gpu: Gpu): Promise<Stars> {
        const [module, bytes] = await Promise.all([
            shaderModule(gpu, 'stars'),
            fetch(new URL('../world/stars.bin', import.meta.url)).then((r) => { if (!r.ok) throw new Error('the table of stars did not come'); return r.arrayBuffer(); }),
        ]);
        const pipeline = (label: string, vertex: string, fragment: string, topology: GPUPrimitiveTopology): Promise<GPURenderPipeline> => counted(gpu.device.createRenderPipelineAsync({
            label, layout: 'auto', vertex: { module, entryPoint: vertex }, primitive: { topology },
            fragment: { module, entryPoint: fragment, targets: [{
                // Added to the sky. The picture's fourth number is nearness: leave it.
                format: 'rgba16float', writeMask: GPUColorWrite.RED | GPUColorWrite.GREEN | GPUColorWrite.BLUE,
                blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: {} },
            }] },
        }));
        const [points, band] = await Promise.all([pipeline('stars', 'star', 'shine', 'triangle-strip'), pipeline('milky way', 'corner', 'way', 'triangle-list')]);
        return new Stars(gpu, points, band, new DataView(bytes));
    }

    /** `depth`: the picture whose fourth number says which pixels show sky. `clouds`: what they leave of the light behind. */
    draw(encoder: GPUCommandEncoder, named: (label: string) => GPUComputePassDescriptor, eye: Vec3, sun: Vec3, frame: GPUBuffer, air: Air, clouds: GPUTextureView, depth: GPUTexture, image: GPUTexture): void {
        const away = Math.hypot(...eye);
        const sine = eye.reduce((sum, v, k) => sum + v / away * sun[k]!, 0);
        const out = Math.min(1, Math.max(0, (DUSK[0] - sine) / (DUSK[0] - DUSK[1])));
        if (this.strength <= 0 || out <= 0) return;
        const { record: r, gpu } = this;
        // The sky's 0 h, seen from the world that turns: what stands further east comes later, and east is the way z falls.
        const zero = Math.atan2(sun[2], sun[0]) + sunAmongStars(sun);
        r.set('x', [Math.cos(zero), 0, Math.sin(zero), 0]);
        r.set('y', [Math.sin(zero), 0, -Math.cos(zero), 0]);
        r.set('z', [0, 1, 0, 0]);
        r.set('strength', this.strength * out);
        r.set('way', this.strength * this.way * out * out);
        gpu.device.queue.writeBuffer(this.uniform, 0, r.bytes);
        if (this.depth !== depth) { this.depth = depth; this.groups.clear(); }
        let pair = this.groups.get(clouds);
        if (!pair) {
            if (this.groups.size > 3) this.groups.clear();
            const seen = depth.createView(), through = air.looks[0]!;
            pair = [bind(gpu, this.points, frame, through, null, this.smooth, this.uniform, this.table, clouds, seen),
                bind(gpu, this.band, frame, through, null, this.smooth, this.uniform, null, clouds, seen)];
            this.groups.set(clouds, pair);
        }
        const pass = encoder.beginRenderPass({ ...named('stars'), colorAttachments: [{ view: image.createView(), loadOp: 'load', storeOp: 'store' }] });
        if (this.way > 0) {
            pass.setPipeline(this.band);
            pass.setBindGroup(0, pair[1]);
            pass.draw(3);
        }
        pass.setPipeline(this.points);
        pass.setBindGroup(0, pair[0]);
        pass.draw(4, this.count);
        pass.end();
    }
}
