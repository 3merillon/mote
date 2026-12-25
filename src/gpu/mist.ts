/**
 * WHY: fog that lies in the valleys through the night and burns off in the morning. Where it lies is asked of the charts from
 * above (mist-map.wgsl), all of it in each frame; then it is laid over the finished picture (mist-draw.wgsl). In the hours that have
 * none, nothing is run. Seeded worlds only.
 */
import type { Vec3, View } from '../camera.ts';
import { RADIUS } from '../world/ground.ts';
import type { Air } from './air.ts';
import type { Charts } from './charts.ts';
import type { Gpu } from './device.ts';
import { Records, structLayout } from './layout.ts';
import { bind, computeProgram, shaderText } from './programs.ts';

const text = shaderText('mist');
const SIDE = Number(/const MIST_SIDE = (\d+)/.exec(text)![1]);
const HALF = 12000;             // metres from the middle of the map to its rim
const REMAP = 3500;             // metres the eye may go before the map is laid out anew
const ROUND = 1;                // frames in which all rows are asked once. Asked an eighth at a time each place moved every eighth frame, and in slow fog one saw it step; whole it costs no more (0.2 ms)
const CEILING = 6500;           // metres: from higher up there is none to see
const DRIFT: Vec3 = [-0.36, 0.83, 0.41];    // the wind, as in woodland.wgsl
const PACE = 0.7;               // metres a second: fog lies where the air is nearly still

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const step = (from: number, to: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t); };

/** How much fog the hour brings, 0 to 1. It gathers once the sun is down, is deepest about sunrise and gone when the sun stands 25 degrees high. */
export function fogAt(eye: Vec3, sun: Vec3): number {
    const up = unit(eye);
    const east = unit(cross([0, 1, 0], up));
    const morning = step(-0.45, 0.45, dot(east, sun));
    return (1 - step(0.28 * morning - 0.15, 0.42 * morning, dot(up, sun))) * (0.25 + 0.75 * morning);
}

export class Mist {
    /** Times what the hour brings. At 0 nothing is asked and nothing is drawn. */
    amount = 1;
    /** Seconds of wind. Held while the wind is. */
    time = 0;
    /** What the last frame had. */
    now = 0;

    private readonly gpu: Gpu;
    private readonly mapper: GPUComputePipeline;
    private readonly drawer: GPUComputePipeline;
    private readonly record = new Records(structLayout(text, 'Mist'), 1);
    private readonly uniform: GPUBuffer;
    private readonly kept: GPUBuffer;
    private readonly lies: GPUTexture;
    private readonly noWet: GPUTextureView;
    private readonly smooth: GPUSampler;
    private out: GPUTexture | null = null;
    private mapping: GPUBindGroup | null = null;
    private charts: Charts | null = null;
    private lastWet: GPUTextureView | null = null;
    private readonly draws = new Map<GPUTexture, GPUBindGroup>();
    private middle: Vec3 | null = null;
    private axes: [Vec3, Vec3, Vec3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    private turn = 0;

    private constructor(gpu: Gpu, mapper: GPUComputePipeline, drawer: GPUComputePipeline) {
        this.gpu = gpu; this.mapper = mapper; this.drawer = drawer;
        const { device } = gpu;
        this.uniform = device.createBuffer({ label: 'mist', size: this.record.bytes.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        this.kept = device.createBuffer({ label: 'where fog lies', size: SIDE * SIDE * 16, usage: GPUBufferUsage.STORAGE });
        this.lies = device.createTexture({ label: 'where fog lies', size: [SIDE, SIDE], format: 'rgba16float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC });
        this.noWet = device.createTexture({ label: 'no wet mask', size: [1, 1], format: 'rg32uint', usage: GPUTextureUsage.TEXTURE_BINDING }).createView();
        this.smooth = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    }

    static async load(gpu: Gpu): Promise<Mist> {
        return new Mist(gpu, ...await Promise.all([computeProgram(gpu, 'mist-map'), computeProgram(gpu, 'mist-draw')]));
    }

    /** After a jump: nothing kept is of this place. */
    forget(): void { this.middle = null; }

    /** Lays the fog over `image` and gives back the picture to go on with: the same one when there is none. */
    draw(encoder: GPUCommandEncoder, named: (label: string) => GPUComputePassDescriptor, view: View, sun: Vec3, frame: GPUBuffer, charts: Charts, air: Air, image: GPUTexture, wetMask?: GPUTextureView): GPUTexture {
        const { eye } = view;
        const high = Math.hypot(...eye) - RADIUS;
        this.now = Math.min(1.5, this.amount * fogAt(eye, sun)) * (1 - step(0.6 * CEILING, CEILING, high));
        if (this.now < 0.01 || !charts.sky) { this.middle = null; return image; }
        const { gpu, record: r } = this;
        let fresh = false;
        if (!this.middle || Math.hypot(...eye.map((v, k) => v - this.middle![k]!)) > REMAP) {
            fresh = true;
            this.middle = [...eye] as Vec3;
            const up = unit(eye);
            const x = unit(cross(Math.abs(up[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], up));
            this.axes = [x, cross(up, x), up];
        }
        const [x, z, up] = this.axes;
        const rows = SIDE / ROUND;
        const row = fresh ? 0 : this.turn++ % ROUND * rows;
        r.set('x', x); r.set('z', z); r.set('up', up);
        r.set('half_', HALF);
        r.set('amount', this.now);
        r.set('base', Math.hypot(...this.middle) - RADIUS);
        r.set('off', eye.map((v, k) => v - this.middle![k]!));
        r.set('fresh', fresh ? 1 : 0);
        r.set('drift', DRIFT.map((v) => v * PACE * this.time));
        r.set('row', row);
        r.set('wet', wetMask ? 1 : 0);
        gpu.device.queue.writeBuffer(this.uniform, 0, r.bytes);

        if (this.charts !== charts) { this.charts = charts; this.mapping = null; }
        const [through, , whole, added, left] = air.looks as [GPUTextureView, GPUTextureView, GPUTextureView, GPUTextureView, GPUTextureView];
        if (!this.mapping) {
            const [records, depths, tiles, tops, , level, nearer] = charts.looks;
            this.mapping = bind(gpu, this.mapper, frame, this.uniform, records!, depths!, tiles!, tops!, level!, nearer!, null, null, this.kept, this.lies.createView(), charts.rows);
        }
        if (!this.out || this.out.width !== image.width || this.out.height !== image.height) {
            this.out?.destroy();
            this.out = gpu.device.createTexture({ label: 'fog', size: [image.width, image.height], format: 'rgba16float',
                usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.RENDER_ATTACHMENT });
            this.draws.clear();
        }
        const mask = wetMask ?? this.noWet;
        if (this.lastWet !== mask) {
            this.lastWet = mask;
            this.draws.clear();
        }
        let group = this.draws.get(image);
        if (!group) {
            if (this.draws.size > 3) this.draws.clear();
            group = bind(gpu, this.drawer, frame, this.uniform, image.createView(), this.out.createView(), this.lies.createView(), this.smooth, through, null, whole, added, left, mask);
            this.draws.set(image, group);
        }
        const pass = encoder.beginComputePass(named('fog'));
        pass.setPipeline(this.mapper);
        pass.setBindGroup(0, this.mapping);
        pass.dispatchWorkgroups(SIDE / 8, (fresh ? SIDE : rows) / 8);
        pass.setPipeline(this.drawer);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(Math.ceil(image.width / 8), Math.ceil(image.height / 8));
        pass.end();
        return this.out;
    }
}
