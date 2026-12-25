/**
 * WHY: clouds over the visitor's world, and the shadows they throw. The noise they are cut from is baked once. Every frame
 * draws the map of shadows (cloud-cast.wgsl) before anything asks for the sun, and the clouds themselves (cloud-draw.wgsl) once it
 * is known which pixels show sky. The classic world of the checks has none.
 */
import type { Vec3, View } from '../camera.ts';
import { RADIUS } from '../world/ground.ts';
import type { Air } from './air.ts';
import type { Charts } from './charts.ts';
import type { Gpu } from './device.ts';
import { Records, structLayout } from './layout.ts';
import { bind, computeProgram, counted, shaderModule, shaderText } from './programs.ts';

const text = shaderText('cloud');
const wide = (name: string): number => Number(new RegExp(`const ${name} = ([\\d.]+)`).exec(text)![1]);
const NOISE = wide('NOISE_SIZE'), LEVELS = 6, SLABS = 16;
const SIDE = wide('FLOOR_SIDE'), SPAN = wide('FLOOR_HALF');      // the map of the land under them: cloud-floor.wgsl
const HALF = 24, HALF_1 = 84, HALF_2 = 280;     // km from the middle of each shadow cascade to its rim: common.wgsl
const REMAP = 24000;            // metres the eye may go before the map is laid out anew
const START = 3000;             // seconds of wind before the first frame: a sky with clouds and sun at the start
const DRIFT: Vec3 = [-0.36, 0.83, 0.41];    // the wind, as in woodland.wgsl

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export class Clouds {
    /** Share of the sky, 0 to 1. At 0 nothing is drawn and nothing is asked. */
    amount = 0.45;
    /** Strength of their shadows. */
    shade = 1;
    /** Floor of the layer over the sea and its depth, kilometres. */
    low = 1.35;
    depth = 1.9;
    /** How far the floor follows the land below, tens of kilometres of it at a time: 0 keeps it level over the sea, and clouds lie on high plains. */
    follow = 1;
    /** Sunlight lost for each kilometre of dense cloud. */
    thick = 42;
    /** Thin ice clouds, far above. */
    wisps = 0.34;
    /** How much the damp air below shows the sun's rays: 0 none. */
    beams = 7;
    /** Frames gathered into the picture of a cloud. */
    most = 14;
    /** Seconds of wind. Held while the wind is. */
    time = 0;
    wind = 1;
    warmed = false;

    private blown = START * 9;      // metres
    private last = 0;
    private readonly record: Records;
    private readonly uniform: GPUBuffer;
    private pictures: GPUTexture[] = [];
    private fars: GPUTexture[] = [];
    private picLooks: GPUTextureView[] = [];
    private farLooks: GPUTextureView[] = [];
    private readonly imageViews = new WeakMap<GPUTexture, GPUTextureView>();
    private readonly casts: (GPUBindGroup | null)[] = [null, null];
    private draws: (GPUBindGroup | null)[] = [null, null, null, null];
    private overs: (GPUBindGroup | null)[] = [null, null];
    private lastSeen: GPUBuffer | null = null;
    private lastHull: GPUTextureView | null = null;
    private lastOverSeen: GPUBuffer | null = null;
    private flip = 0;
    private turn = 0;
    private was: { view: View; focal: number; width: number; height: number } | null = null;
    private middle: Vec3 | null = null;
    private axes: [Vec3, Vec3, Vec3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    private floorWas: { x: Vec3; z: Vec3; off: number[] } | null = null;
    private readonly floors: GPUTexture[];
    private readonly told: GPUBuffer;
    private readonly surveys: (GPUBindGroup | null)[] = [null, null];
    private readonly tells: (GPUBindGroup | null)[] = [null, null];
    private surveyed: Charts | null = null;
    private side = 0;
    private readonly layout = structLayout(text, 'Clouds');

    private readonly gpu: Gpu;
    private readonly noise: GPUTexture;
    private readonly surveyor: GPUComputePipeline;
    private readonly teller: GPUComputePipeline;
    private readonly caster: GPUComputePipeline;
    private readonly drawer: GPUComputePipeline;
    private readonly layer: GPURenderPipeline;
    private readonly again: GPUSampler;
    private readonly smooth: GPUSampler;

    private constructor(gpu: Gpu, noise: GPUTexture, surveyor: GPUComputePipeline, teller: GPUComputePipeline, caster: GPUComputePipeline, drawer: GPUComputePipeline, layer: GPURenderPipeline, again: GPUSampler, smooth: GPUSampler) {
        this.gpu = gpu; this.noise = noise; this.surveyor = surveyor; this.teller = teller; this.caster = caster; this.drawer = drawer; this.layer = layer; this.again = again; this.smooth = smooth;
        const layout = this.layout;
        this.record = new Records(layout, 1);
        this.uniform = gpu.device.createBuffer({ label: 'clouds', size: layout.size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        this.floors = [0, 1].map((i) => gpu.device.createTexture({ label: `land under the clouds ${i}`, size: [SIDE, SIDE], format: 'rgba16float',
            usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC }));
        this.told = gpu.device.createBuffer({ label: 'where the cloud layer lies', size: 24, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    }

    static async load(gpu: Gpu): Promise<Clouds> {
        const over = await shaderModule(gpu, 'cloud-over');
        const [bake, halve, surveyor, teller, caster, drawer, layer] = await Promise.all([
            computeProgram(gpu, 'cloud-noise', { entry: 'bake' }), computeProgram(gpu, 'cloud-noise', { entry: 'halve' }),
            computeProgram(gpu, 'cloud-floor'), computeProgram(gpu, 'cloud-floor', { entry: 'tell' }),
            computeProgram(gpu, 'cloud-cast'), computeProgram(gpu, 'cloud-draw'),
            counted(gpu.device.createRenderPipelineAsync({
                label: 'cloud over', layout: 'auto', vertex: { module: over, entryPoint: 'corner' },
                fragment: { module: over, entryPoint: 'over', targets: [{
                    // The picture's fourth number is nearness: leave it.
                    format: 'rgba16float', writeMask: GPUColorWrite.RED | GPUColorWrite.GREEN | GPUColorWrite.BLUE,
                    blend: { color: { srcFactor: 'one', dstFactor: 'src-alpha' }, alpha: {} },
                }] },
            })),
        ]);
        const { device } = gpu;
        const noise = device.createTexture({
            label: 'cloud noise', size: [NOISE, NOISE, NOISE], dimension: '3d', format: 'rgba8unorm', mipLevelCount: LEVELS + 1,
            usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
        });
        const level = (baseMipLevel: number): GPUTextureView => noise.createView({ baseMipLevel, mipLevelCount: 1 });
        // In slabs, each handed over alone: in one piece it could hold a slow card for too long.
        for (let i = 0; i < SLABS; i++) {
            const slab = device.createBuffer({ label: 'slab', size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            device.queue.writeBuffer(slab, 0, new Uint32Array([i * NOISE / SLABS, NOISE, 0, 0]));
            const encoder = device.createCommandEncoder({ label: 'cloud noise' });
            const pass = encoder.beginComputePass();
            pass.setPipeline(bake);
            pass.setBindGroup(0, bind(gpu, bake, slab, level(0)));
            pass.dispatchWorkgroups(NOISE / 4, NOISE / 4, NOISE / SLABS / 4);
            pass.end();
            device.queue.submit([encoder.finish()]);
        }
        const encoder = device.createCommandEncoder({ label: 'cloud noise, smaller' });
        for (let i = 1; i <= LEVELS; i++) {
            const pass = encoder.beginComputePass();
            pass.setPipeline(halve);
            pass.setBindGroup(0, bind(gpu, halve, null, level(i), level(i - 1)));
            const groups = Math.ceil((NOISE >> i) / 4);
            pass.dispatchWorkgroups(groups, groups, groups);
            pass.end();
        }
        device.queue.submit([encoder.finish()]);
        const again = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' });
        return new Clouds(gpu, noise, surveyor, teller, caster, drawer, layer, again, device.createSampler({ magFilter: 'linear', minFilter: 'linear' }));
    }

    get on(): boolean { return this.amount > 0; }

    /** After a jump, or a change of what is drawn: the next frame starts anew. */
    forget(): void { this.was = null; }

    /** For a picture of this size. True if the pictures are new, and whoever holds the old must ask again. */
    size(width: number, height: number): boolean {
        const w = Math.ceil(width / 2), h = Math.ceil(height / 2);
        if (this.pictures[0]?.width === w && this.pictures[0].height === h) return false;
        for (const old of [...this.pictures, ...this.fars]) old.destroy();
        const own = (label: string, format: GPUTextureFormat): GPUTexture => this.gpu.device.createTexture({
            label, size: [w, h], format, usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
        });
        this.pictures = [own('clouds 0', 'rgba16float'), own('clouds 1', 'rgba16float')];
        this.fars = [own('cloud distance 0', 'rg32float'), own('cloud distance 1', 'rg32float')];
        this.picLooks = this.pictures.map((t) => t.createView());
        this.farLooks = this.fars.map((t) => t.createView());
        this.draws = [null, null, null, null];
        this.overs = [null, null];
        this.was = null;
        return true;
    }

    /** How far the gaps between the clouds are shut in this frame, 0 to 1: at 1 it is overcast. That is weather, not a planet's lid: from 40 km up they
     * open again, and by 400 km the globe has its usual clouds. */
    closed = 0;

    /** The two pictures, drawn in turn, and which of them was drawn last. */
    get looks(): GPUTextureView[] { return this.picLooks; }
    get farViews(): GPUTextureView[] { return this.farLooks; }
    get shown(): number { return this.flip ^ 1; }
    get depthViews(): { pic: GPUTextureView; far: GPUTextureView } {
        return { pic: this.picLooks[this.shown]!, far: this.farLooks[this.shown]! };
    }

    /** Fills in this frame's numbers: its own, and those every shader reads (`F`). */
    write(frame: Records, view: View, sun: Vec3, focal: number, width: number, height: number): void {
        const r = this.record;
        const wasBlown = this.blown;
        this.blown += Math.min(1, Math.max(0, this.time - this.last)) * 9 * this.wind;
        const windStep = (this.blown - wasBlown) / 1000;
        this.last = this.time;
        const { eye } = view;
        const away = Math.hypot(...eye);
        const up = unit(eye);
        const far = Math.min(1, Math.max(0, (away - RADIUS - 40000) / 360000));
        const asked = Math.min(1, Math.max(0, this.amount - 1)), out = far * far * (3 - 2 * far);
        this.closed = asked * (1 - out);
        const amount = Math.min(1, Math.max(0, this.amount)) - 0.55 * asked * out;
        // Metres in 64 bits here, a share of one period on the card.
        const phase = (size: number, share: number, turned = (p: Vec3): Vec3 => p): number[] => {
            const p = turned(eye.map((v, k) => v - DRIFT[k]! * this.blown * share) as Vec3);
            return p.map((v) => { const x = v / (size * 1000); return x - Math.floor(x); });
        };
        r.set('body', phase(wide('BODY_WIDE'), 1));
        r.set('curl', phase(wide('CURL_WIDE'), 1.12));
        r.set('near_patch', phase(wide('NEAR_WIDE'), 1));
        r.set('far_patch', phase(wide('FAR_WIDE'), 1));
        r.set('land_patch', phase(wide('LAND_WIDE'), 1));
        const drift = unit(DRIFT);
        r.set('high_at', phase(17, 2.6, (p) => { const along = dot(p, drift) * 0.86; return p.map((v, k) => v - drift[k]! * along) as Vec3; }));
        r.set('drift', drift);
        r.set('amount', amount + this.closed);
        r.set('thick', this.thick);
        r.set('low', this.low);
        r.set('high', this.low + this.depth);
        r.set('wisps', this.wisps);
        r.set('wisp_height', 8.2);
        const was = this.was;
        const old = was?.view ?? view;
        r.set('was_right', old.right);
        r.set('was_up', old.up);
        r.set('was_ahead', old.ahead);
        r.set('was_focal', was?.focal ?? focal);
        r.set('was_width', was?.width ?? width);
        r.set('was_height', was?.height ?? height);
        r.set('moved', eye.map((v, k) => (v - old.eye[k]!) / 1000));
        r.set('wind_moved', DRIFT.map((v) => v * windStep));
        r.set('fresh', was ? 0 : 1);
        r.set('turn', this.turn++);
        r.set('most', this.most);
        this.was = { view: { ...view, eye: [...eye] as Vec3 }, focal, width, height };

        // The map keeps its axes and its grid while the eye is near, or its texels would swim over the ground.
        if (!this.middle || Math.hypot(...eye.map((v, k) => v - this.middle![k]!)) > REMAP) {
            this.middle = [...eye] as Vec3;
            const x = unit(cross(Math.abs(up[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], up));
            this.axes = [x, cross(up, x), up];
        }
        const [x, z, plumb] = this.axes;
        const from = eye.map((v, k) => v - this.middle![k]!) as Vec3;
        const snapFor = (half: number): [number, number] => {
            const texel = 2 * half * 1000 / 768;
            return [x, z].map((axis) => { const d = dot(from, axis); return (Math.round(d / texel) * texel - d) / 1000; }) as [number, number];
        };
        const [sx, sz] = snapFor(HALF);             // km from the eye to the middle of each shadow cascade
        const [sx1, sz1] = snapFor(HALF_1);
        const [sx2, sz2] = snapFor(HALF_2);
        r.set('map_x', x);
        r.set('map_z', z);
        r.set('map_up', plumb);
        r.set('map_half', HALF);
        r.set('map_off', [sx, sz]);
        r.set('map_off1', [sx1, sz1]);
        r.set('map_off2', [sx2, sz2]);
        const plot = 2 * SPAN * 1000 / SIDE;
        const off = [x, z].map((axis) => { const d = dot(from, axis); return (Math.round(d / plot) * plot - d) / 1000; });
        const old_ = this.floorWas ?? { x, z, off };
        r.set('floor_off', off);
        r.set('floor_was_x', old_.x);
        r.set('floor_was_z', old_.z);
        r.set('floor_was_off', old_.off);
        r.set('floor_share', this.follow * (1 - Math.min(1, Math.max(0, (away - RADIUS - 30000) / 90000))));
        r.set('land_least', 0);
        r.set('land_most', 0);
        this.floorWas = { x, z, off };
        this.gpu.device.queue.writeBuffer(this.uniform, 0, r.bytes);

        // A place, followed down the sun's ray to the height of the sea, on the map from -1 to 1.
        const mu = Math.max(dot(sun, plumb), 0.07);
        const high = away - RADIUS;
        const row = (axis: Vec3, off: number): number[] => {
            const lean = dot(sun, axis) / mu;
            const a = axis.map((v, k) => (v - plumb[k]! * lean) / (HALF * 1000));
            return [...a, -(high * lean) / (HALF * 1000) - off / HALF];
        };
        frame.set('cloud_s', row(x, sx));
        frame.set('cloud_t', row(z, sz));
        frame.set('cloud_far', [(sx - sx1) / HALF_1, (sz - sz1) / HALF_1, (sx - sx2) / HALF_2, (sz - sz2) / HALF_2]);
        // Beyond the map the mean of the land's light stands in.
        frame.set('clouds', [this.shade, this.low, this.low + this.depth, 1 - 0.42 * Math.min(1, amount * 1.3) - 0.4 * this.closed]);
        frame.set('cloud_least', this.low);
    }

    /** How high the land lies under them, and so the layer. First of all that ask: its three heights go straight into the frame's numbers and into
     * their own, on the card, since nothing may be waited for. */
    survey(encoder: GPUCommandEncoder, named: (label: string) => GPUComputePassDescriptor, frame: GPUBuffer, at: { clouds: number; least: number }, charts: Charts): void {
        const i = this.side;
        if (this.surveyed !== charts) { this.surveyed = charts; this.surveys.fill(null); }
        const [records, , , tops, , level] = charts.looks;
        this.surveys[i] ??= bind(this.gpu, this.surveyor, frame, this.uniform, records!, tops!, level!, this.floors[i ^ 1]!.createView(), this.floors[i]!.createView());
        this.tells[i] ??= bind(this.gpu, this.teller, null, this.uniform, null, null, this.smooth, this.floors[i]!.createView(), null, this.told);
        const pass = encoder.beginComputePass(named('cloud shadows'));
        pass.setPipeline(this.surveyor);
        pass.setBindGroup(0, this.surveys[i]!);
        pass.dispatchWorkgroups(SIDE / 8, SIDE / 8);
        pass.setPipeline(this.teller);
        pass.setBindGroup(0, this.tells[i]!);
        pass.dispatchWorkgroups(1);
        pass.end();
        encoder.copyBufferToBuffer(this.told, 0, frame, at.clouds + 4, 8);
        encoder.copyBufferToBuffer(this.told, 8, frame, at.least, 4);
        encoder.copyBufferToBuffer(this.told, 12, this.uniform, this.layout.fields['land_least']!.offset, 4);
        encoder.copyBufferToBuffer(this.told, 16, this.uniform, this.layout.fields['land_most']!.offset, 4);
        this.side ^= 1;
    }
    private get land(): GPUTextureView { return this.floors[this.side ^ 1]!.createView(); }

    /** The shadows, before anything that asks for the sun. */
    shadow(encoder: GPUCommandEncoder, named: (label: string) => GPUComputePassDescriptor, frame: GPUBuffer, air: Air): void {
        if (this.shade <= 0) return;
        const cast = this.casts[this.side] ??= bind(this.gpu, this.caster, frame, this.uniform, this.noise.createView(), this.again, air.looks[0]!, this.land, this.smooth);
        const pass = encoder.beginComputePass(named('cloud shadows'));
        pass.setPipeline(this.caster);
        pass.setBindGroup(0, cast);
        pass.dispatchWorkgroups(96, 96);
        pass.end();
    }

    /** The clouds, once it is known which pixels show sky. */
    draw(encoder: GPUCommandEncoder, named: (label: string) => GPUComputePassDescriptor, frame: GPUBuffer, seen: GPUBuffer, air: Air, hull: GPUTextureView): void {
        if (seen !== this.lastSeen || hull !== this.lastHull) {
            this.draws = [null, null, null, null];
            this.lastSeen = seen;
            this.lastHull = hull;
        }
        const i = this.flip;
        const [through, many, whole, added, left] = air.looks as [GPUTextureView, GPUTextureView, GPUTextureView, GPUTextureView, GPUTextureView];
        const group = this.draws[i + 2 * this.side] ??= bind(this.gpu, this.drawer, frame, this.uniform, this.noise.createView(), this.again, this.smooth, seen,
            through, many, whole, added, left, this.picLooks[i ^ 1]!, this.farLooks[i ^ 1]!, this.picLooks[i]!, this.farLooks[i]!, this.land, hull);
        const pass = encoder.beginComputePass(named('clouds'));
        pass.setPipeline(this.drawer);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(Math.ceil(this.pictures[0]!.width / 8), Math.ceil(this.pictures[0]!.height / 8));
        pass.end();
        this.flip ^= 1;
    }

    /** Whether the eye may be up among them, so that they go over everything: `over`. The card knows for certain, and leaves it if not. */
    before(view: View): boolean { return Math.hypot(...view.eye) - RADIUS > this.low * 1000; }

    /** Lays them over the finished picture. */
    over(encoder: GPUCommandEncoder, named: (label: string) => GPUComputePassDescriptor, frame: GPUBuffer, image: GPUTexture, seen: GPUBuffer): void {
        if (seen !== this.lastOverSeen) {
            this.overs = [null, null];
            this.lastOverSeen = seen;
        }
        this.overs[this.shown] ??= bind(this.gpu, this.layer, frame, this.picLooks[this.shown]!, this.smooth, this.farLooks[this.shown]!, seen);
        let view = this.imageViews.get(image);
        if (!view) { view = image.createView(); this.imageViews.set(image, view); }
        const pass = encoder.beginRenderPass({ ...named('clouds'), colorAttachments: [{ view, loadOp: 'load', storeOp: 'store' }] });
        pass.setPipeline(this.layer);
        pass.setBindGroup(0, this.overs[this.shown]!);
        pass.draw(3);
        pass.end();
        this.warmed = true;
    }
}
