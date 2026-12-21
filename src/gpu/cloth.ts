/** WHY: advance one local sheet on the card and draw its clipped splats
 * into the same light and signed depth that the upscaler already knows. */
import { sandBindings } from './sand.ts';
import type { Vec3 } from '../camera.ts';
import type { Scene } from '../scene/scene.ts';
import type { Charts } from './charts.ts';
import type { Gpu } from './device.ts';
import { Records, structLayout } from './layout.ts';
import { properties, textiles } from '../world/textiles.ts';
import { Wake } from './wake.ts';
import type { Water } from './water.ts';
import { bind, computeProgram, counted, shaderModule, shaderText } from './programs.ts';

const STEPS = ['unfold', 'pick', 'contact', 'empty_bins', 'predict', 'folds_apart', 'warp', 'weft', 'finish_step', 'tailor'] as const;
type Step = typeof STEPS[number];
type Programs = Record<Step, GPUComputePipeline> & { soak: GPUComputePipeline; shadow: GPURenderPipeline; under: GPURenderPipeline; spread: GPURenderPipeline };
const SPLATS = 126 ** 2;
const SIDE = 1024;

async function programs(gpu: Gpu): Promise<Programs> {
    const d = gpu.device;
    const [solver, surface, soak] = await Promise.all([shaderModule(gpu, 'drape'), shaderModule(gpu, 'fabric'), computeProgram(gpu, 'soak')]);
    const entries: GPUBindGroupLayoutEntry[] = Array.from({ length: 8 }, (_, binding) => ({
        binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: binding === 0 || binding === 3 ? 'uniform' : binding < 3 ? 'read-only-storage' : 'storage' },
    }));
    entries.push({ binding: 8, visibility: GPUShaderStage.COMPUTE, texture: {} });
    entries.push({ binding: 9, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 10, visibility: GPUShaderStage.COMPUTE, texture: { viewDimension: '2d-array' } });
    entries.push({binding:24,visibility:GPUShaderStage.COMPUTE,texture:{}},
        {binding:25,visibility:GPUShaderStage.COMPUTE,sampler:{}},
        {binding:26,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}});
    const layout = d.createPipelineLayout({ bindGroupLayouts: [d.createBindGroupLayout({ entries })] });
    const result = {} as Programs;
    const render = (entryPoint: string, fragment?: string) => d.createRenderPipelineAsync({
        label: entryPoint, layout: 'auto', vertex: { module: surface, entryPoint },
        primitive: { topology: 'triangle-strip' },
        fragment: fragment ? { module: surface, entryPoint: fragment, targets: [{ format: 'rgba16float' }] } : undefined,
        depthStencil: { format: 'depth32float', depthWriteEnabled: entryPoint !== 'cover',
            depthCompare: entryPoint === 'shadow' ? 'less' : entryPoint === 'cover' ? 'always' : 'greater' },
    });
    await Promise.all([
        ...STEPS.map(async entryPoint => {
            result[entryPoint] = await counted(d.createComputePipelineAsync({ label: entryPoint, layout, compute: { module: solver, entryPoint } }));
        }),
        render('shadow').then(p => result.shadow = p),
        render('cover', 'under').then(p => result.under = p),
        render('spread', 'yarn').then(p => result.spread = p),
    ]);
    result.soak = soak;
    return result;
}

export class Cloth {
    static async load(gpu: Gpu, anchor: Vec3, across: Vec3, vertical: Vec3, along: Vec3, sea: Water): Promise<Cloth> {
        const sheet = new Cloth(gpu, await programs(gpu), anchor);
        sheet.wake = await Wake.load(gpu, sea, anchor, across, along, sheet.settings);
        sheet.loom.set('across', across);
        sheet.loom.set('vertical', vertical);
        sheet.loom.set('along', along);
        return sheet;
    }
    wake!: Wake;
    wakes = 1;
    splash = 1;
    drips = 1;
    radius = 0.36;
    wind = 0;
    bend = 0.024;
    weave = 1;
    shine = 1;
    fabric = 0;
    running = true;
    pointer = [0.5, 0.5];
    start = this.pointer;
    reach = 0;
    press = 0;
    gap = 0;
    private drop = true;
    private clock = 0;
    private spare = 0;
    private readonly loom = new Records(structLayout(shaderText('linen'), 'Loom'));
    private readonly gpu: Gpu;
    private readonly p: Programs;
    private anchor: Vec3;
    private readonly settings: GPUBuffer;
    private readonly knots: GPUBuffer;
    private readonly hand: GPUBuffer;
    private readonly bins: GPUBuffer;
    private readonly cloth: GPUBuffer;
    private readonly shadow: GPUTextureView;
    private readonly sampler: GPUSampler;
    private readonly groups = new Map<GPUTexture, { step: GPUBindGroup; under: GPUBindGroup; spread: GPUBindGroup }>();
    private bath: GPUBindGroup[] = [];
    private cast?: GPUBindGroup;
    private image?: GPUTexture;
    private depth?: GPUTexture;
    private target?: GPUTextureView;
    private nearest?: GPUTextureView;
    private constructor(gpu: Gpu, p: Programs, anchor: Vec3) {
        this.gpu = gpu;
        this.p = p;
        this.anchor = anchor;
        const d = gpu.device;
        const storage = (label: string, size: number) => d.createBuffer({ label, size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        this.settings = d.createBuffer({ size: this.loom.layout.size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        this.knots = storage('knots', 4096 * structLayout(shaderText('linen'), 'Knot').size);
        this.hand = storage('grip', structLayout(shaderText('drape'), 'Grip').size);
        this.bins = storage('folds', 32768 * Uint32Array.BYTES_PER_ELEMENT);
        this.cloth = storage('sheet', 127 ** 2 * structLayout(shaderText('linen'), 'Swatch').size);
        this.shadow = d.createTexture({ size: [SIDE, SIDE], format: 'depth32float',
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }).createView();
        this.sampler = d.createSampler({ minFilter: 'linear', magFilter: 'linear', compare: 'less-equal' });
    }

    place(at: Vec3, across: Vec3, vertical: Vec3, along: Vec3): void {
        this.anchor = at;
        this.loom.set('across', across);
        this.loom.set('vertical', vertical);
        this.loom.set('along', along);
        this.wake.place(at, across, along);
        this.reset();
    }

    // The solver owns the grip. Keep the drop and the end of the drag
    // in range, including a press that missed. No knot readback per frame.
    private carried?: Vec3;
    nearby(eye: Vec3): boolean {
        const near = (a: Vec3) => Math.hypot(a[0]-eye[0], a[1]-eye[1], a[2]-eye[2]) < 40;
        return near(this.anchor) || (!!this.carried && near(this.carried));
    }

    follow(encoder: GPUCommandEncoder, eye: Vec3, ahead: Vec3): void {
        if (this.press === 2) {
            this.carried = eye.map((v,i) => v + 1.7*ahead[i]!) as Vec3;
            this.wake.follow(encoder, this.carried);
        }
    }

    reset(): void {
        this.carried = undefined;
        this.wake.home(this.anchor);
        this.press = this.clock = this.spare = 0;
        this.drop = true;
        this.running = true;
    }

    // The sea and lens both need the finished opaque picture.
    prepare(source: GPUTexture): GPUTexture {
        const { gpu } = this;
        const { width, height } = source;
        if (!this.image || this.image.width !== width || this.image.height !== height) {
            this.groups.clear();
            this.depth?.destroy();
            this.image?.destroy();
            this.depth = gpu.device.createTexture({ size: [width, height], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT });
            this.image = gpu.device.createTexture({ size: [width, height], format: 'rgba16float',
                usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC });
            this.target = this.image.createView();
            this.nearest = this.depth.createView();
        }
        return this.image;
    }

    draw(encoder: GPUCommandEncoder, named: (label: string) => GPUComputePassDescriptor, eye: Vec3,
        frame: GPUBuffer, ground: NonNullable<Scene['ground']>, source: GPUTexture, charts: Charts, sea: Water | null, pieces:GPUBuffer): void {
        const { gpu, p, loom, settings } = this;
        let groups = this.groups.get(source);
        if (!groups) {
            const base = source.createView();
            this.cast = bind(gpu, p.shadow, frame, this.cloth, null, settings);
            groups = {
                step: bind(gpu, p.predict, frame, ground.nodes, ground.field, settings, this.knots, this.hand, this.bins, this.cloth, base, charts.looks[0]!, charts.looks[3]!, ...sandBindings(gpu,11),pieces),
                under: bind(gpu, p.under, frame, this.cloth, base, settings, this.shadow, this.sampler),
                spread: bind(gpu, p.spread, frame, this.cloth, base, settings, this.shadow, this.sampler),
            };
            this.groups.set(source, groups);
        }
        const origin = this.anchor.map((v, i) => v - eye[i]!);
        const close = this.nearby(eye);
        if (this.running && close && !this.drop) this.spare += Math.min(0.04, this.gap);
        const steps = Math.floor(this.spare * 200);
        this.spare -= steps * 0.005;
        this.clock += steps * 0.005;
        this.wake.reset(encoder, sea, this.drop, close);
        loom.set('dt', steps * 0.005);
        loom.set('origin', origin);
        for (const key of ['radius', 'wind', 'bend', 'clock', 'start', 'pointer', 'press', 'reach', 'fabric', 'weave', 'shine', 'wakes', 'splash', 'drips'] as const) {
            loom.set(key, this[key]);
        }
        const sample = textiles[this.fabric]!;
        for (const key of properties) loom.set(key, sample[key]);
        loom.set('stretch', sample.stretch);
        loom.set('bathing', Number(!!sea));
        loom.set('moving', Number(this.running));
        gpu.device.queue.writeBuffer(settings, 0, loom.bytes);
        const compute = encoder.beginComputePass(named('cloth'));
        compute.setBindGroup(0, groups.step);
        const run = (key: Step, x = 64, y = 1) => {
            compute.setPipeline(p[key]);
            compute.dispatchWorkgroups(x, y);
        };
        if (this.drop) { run('unfold'); this.drop = false; }
        if (this.press === 1) { run('pick', 1); this.press = 2; }
        if (steps && sea) {
            if (!this.bath.length) this.bath = sea.surf.views.map(view =>
                sea.surf.section(p.soak, frame, this.knots, settings, sea.uniform, sea.swellBuffer, view, true));
            compute.setPipeline(p.soak);
            compute.setBindGroup(0, this.bath[sea.surf.slot]!);
            compute.dispatchWorkgroups(64);
            compute.setBindGroup(0, groups.step);
        }
        if (steps) run('contact');
        for (let s = 0; s < steps; s++) {
            run('empty_bins', 256);
            run('predict');
            run('folds_apart');
            for (let j = 0; j < 3; j++) { run('warp'); run('weft'); }
            run('finish_step');
        }
        run('tailor', 16, 16);
        if (steps && sea) this.wake.step(compute, sea, frame, this.knots, ground);
        compute.end();
        const cast = encoder.beginRenderPass({ ...named('cloth'), colorAttachments: [],
            depthStencilAttachment: { view: this.shadow, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
        cast.setPipeline(p.shadow);
        cast.setBindGroup(0, this.cast!);
        cast.draw(4, SPLATS);
        cast.end();
        const pass = encoder.beginRenderPass({ ...named('cloth'),
            colorAttachments: [{ view: this.target!, loadOp: 'clear', storeOp: 'store' }],
            depthStencilAttachment: { view: this.nearest!, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'discard' } });
        pass.setPipeline(p.under);
        pass.setBindGroup(0, groups.under);
        pass.draw(4);
        pass.setPipeline(p.spread);
        pass.setBindGroup(0, groups.spread);
        pass.draw(4, SPLATS);
        pass.end();
    }
}
