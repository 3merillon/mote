/** WHY: carry reflected waves from frame to frame near the eye. The grid follows whole
 * cells of a fixed tangent plane. Turning or moving a fraction of a cell never resamples it. */
import { sandBindings, sandMap } from './sand.ts';
import type { Vec3 } from '../camera.ts';
import type { Scene } from '../scene/scene.ts';
import type { Ocean } from './ocean.ts';
import type { Gpu } from './device.ts';
import { type Records, structLayout } from './layout.ts';
import { bind, shaderModule, shaderText } from './programs.ts';

const SIZE = 256;
// One root slot per two metre cell. Two stems with 24 pairs of splats
// per plant, 20 sediment and bubble splats, then one fleck per cubic metre.
const ROOTS = 64 * 64;
// holdfast.wgsl puts the projected eye in cell 32. At ten cells
// away even the nearest edge is 18 m away. suspended() stops at 17 m.
const PARTICLE_SIDE = 2 * 9 + 1;
const CELL = 0.3125;
export type Dispatch = (label: string, program: GPUComputePipeline, group: GPUBindGroup, x: number, y: number, z?: number) => void;
const dot = (x: Vec3, y: Vec3) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];

export async function splatProgram(gpu: Gpu, file: 'spray' | 'kelp' | 'particles' | 'beads', layered = false): Promise<GPURenderPipeline> {
    const module = await shaderModule(gpu, file);
    return gpu.device.createRenderPipelineAsync({
        label: file, layout: 'auto',
        vertex: { module, entryPoint: 'launch', constants: file === 'particles' ? { PARTICLE_SIDE } : undefined },
        primitive: { topology: 'triangle-strip' },
        depthStencil: file === 'kelp' ? { format: 'depth16unorm', depthWriteEnabled: true, depthCompare: 'less' } : undefined,
        multisample: { count: layered ? 4 : 1 },
        fragment: { module, entryPoint: layered ? 'layered' : 'mist', targets: [{
            format: 'rgba16float', writeMask: file === 'kelp' ? GPUColorWrite.ALL : GPUColorWrite.RED | GPUColorWrite.GREEN | GPUColorWrite.BLUE,
            blend: file === 'kelp' ? undefined : {
                color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: {},
            },
        }] },
    });
}

export class Surf {
    compactParticles = true;
    cullSpray = true;
    measureParticles = false;
    measureKelp = false;
    fastKelp = true;
    layered = false;
    private readonly reference?: GPUComputePipeline;
    private fullBeds: GPUBindGroup[] = [];
    private readonly layers?: GPURenderPipeline;
    private samples?: GPUTexture;
    private sampleDepth?: GPUTexture;
    private sampleGroup?: GPUBindGroup;
    private sampleView?: GPUTextureView;
    private depthView?: GPUTextureView;
    get particleCount(): number {
        return (this.compactParticles ? PARTICLE_SIDE ** 2 : ROOTS) * 20 + 16 ** 3;
    }

    private readonly gpu: Gpu;
    private readonly program: GPUComputePipeline;
    readonly ocean: Ocean;
    private readonly roots: GPUComputePipeline;
    private readonly kelp: GPURenderPipeline;
    private readonly particles: GPURenderPipeline;
    private readonly compact: GPUComputePipeline;
    private readonly list: GPUBindGroup;
    private readonly live: GPUBuffer;
    readonly command: GPUBuffer;
    private motes?: GPUBindGroup;
    // The water check reads the layer to measure distance to visible leaves.
    canopy?: GPUTexture;
    private depth?: GPUTexture;
    private nearest?: GPUTextureView;
    private layer?: GPUTextureView;
    private readonly plants: GPUBuffer;
    private beds: GPUBindGroup[] = [];
    private blades?: GPUBindGroup;
    private readonly drops: GPUBuffer;
    private readonly impacts: GPUBuffer;
    readonly sprayDraw: GPUBuffer;
    private readonly emptySpray = new Uint32Array([4,0,0,0]);
    private readonly spray: GPURenderPipeline;
    private sprayGroups: GPUBindGroup[] = [];
    private target?: GPUTextureView;
    private groups: GPUBindGroup[] = [];
    readonly views: GPUTextureView[];
    readonly scatter: GPUTexture[];
    private centre?: Vec3;
    private scattered = false;
    private u: Vec3 = [1, 0, 0];
    private v: Vec3 = [0, 1, 0];
    private time = -1;
    private level = 0;
    private x = 0;
    private y = 0;
    private current = 0;
    get slot(): number { return this.current; }
    readonly smooth: GPUSampler;
    // With no sheet the uniform switches off the lookup. Reuse an
    // existing sampled view for the unused binding.
    patch?: { view: GPUTextureView; origin: Vec3; x: number[]; z: number[] };
    get ripples(): GPUTextureView { return this.patch?.view ?? this.views[0]!; }

    // The spray and the vertical section check both ask the water shader which side a point lies on.
    section(program: GPUPipelineBase, frame: GPUBuffer, first: GPUBuffer | GPUTextureView, rock: GPUTextureView | GPUBuffer | null,
        sea: GPUBuffer, waves: GPUBuffer, view = this.views[this.current]!, flow = false): GPUBindGroup {
        return bind(this.gpu, program, frame, first, rock, sea, this.smooth, ...Array(12).fill(null), waves, view, null, this.ripples, null, null, flow ? this.ocean.view : null);
    }

    constructor(gpu: Gpu, program: GPUComputePipeline, spray: GPURenderPipeline, roots: GPUComputePipeline, kelp: GPURenderPipeline,
        particles: GPURenderPipeline, compact: GPUComputePipeline, ocean: Ocean, layers?: GPURenderPipeline, reference?: GPUComputePipeline) {
        this.ocean = ocean;
        this.reference = reference;
        this.layers = layers;
        this.particles = particles;
        this.compact = compact;
        this.roots = roots;
        this.kelp = kelp;
        this.plants = gpu.device.createBuffer({ label: 'holdfasts', size: ROOTS * structLayout(shaderText('sea'), 'Column').size, usage: GPUBufferUsage.STORAGE });
        this.live = gpu.device.createBuffer({ label: 'kelp list', size: ROOTS * Uint32Array.BYTES_PER_ELEMENT, usage: GPUBufferUsage.STORAGE });
        this.command = gpu.device.createBuffer({ label: 'kelp draw', size: 4 * Uint32Array.BYTES_PER_ELEMENT,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_SRC });
        this.list = bind(gpu, compact, this.plants, this.live, this.command);
        this.impacts=gpu.device.createBuffer({label:'live impacts',size:SIZE*SIZE*4,usage:GPUBufferUsage.STORAGE});
        this.sprayDraw=gpu.device.createBuffer({label:'spray draw',size:16,
            usage:GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC | GPUBufferUsage.INDIRECT});
        this.spray = spray;
        this.smooth = gpu.device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
        this.drops = gpu.device.createBuffer({ label: 'spray', size: SIZE * SIZE * 4 * Float32Array.BYTES_PER_ELEMENT, usage: GPUBufferUsage.STORAGE });
        this.gpu = gpu;
        this.program = program;
        this.scatter = [0, 1].map(() => gpu.device.createTexture({
            label: 'wave scatter', size: [SIZE, SIZE], format: 'rgba16float',
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
        }));
        this.views = this.scatter.map(texture => texture.createView());
    }

    attach(frame: GPUBuffer, ground: NonNullable<Scene['ground']>, sea: GPUBuffer, waves: GPUBuffer, source: GPUTexture, output: GPUTexture, pieces: GPUBuffer): GPUTextureView {
        this.canopy?.destroy();
        this.depth?.destroy();
        this.depth = this.gpu.device.createTexture({ label: 'nearest leaf', format: 'depth16unorm',
            size: [source.width, source.height], usage: GPUTextureUsage.RENDER_ATTACHMENT });
        this.nearest = this.depth.createView();
        this.canopy = this.gpu.device.createTexture({ label: 'kelp', format: 'rgba16float', size: [source.width, source.height],
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC });
        this.layer = this.canopy.createView();
        this.target = output.createView();
        const beds = (program: GPUComputePipeline) => this.views.map(view => bind(this.gpu, program, frame, ground.nodes, ground.field,
            sea, this.smooth, this.plants, ...Array(11).fill(null), waves, view, null, this.ripples, null, null, this.ocean.view));
        this.beds = beds(this.roots);
        if (this.reference) this.fullBeds = beds(this.reference);
        this.blades = bind(this.gpu, this.kelp, frame, this.plants, source.createView(), sea, this.live);
        if (this.layers) {
            this.samples?.destroy();
            this.sampleDepth?.destroy();
            const size = [source.width, source.height];
            const make = (format: GPUTextureFormat) => this.gpu.device.createTexture({
                size, format, sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT,
            });
            this.samples = make('rgba16float');
            this.sampleDepth = make('depth16unorm');
            this.sampleView = this.samples.createView();
            this.depthView = this.sampleDepth.createView();
            this.sampleGroup = bind(this.gpu, this.layers, frame, this.plants, source.createView(), sea, this.live);
        }
        this.motes = bind(this.gpu, this.particles, frame, this.plants, source.createView(), sea, this.layer,
            null, this.smooth, ...Array(16).fill(null), this.ocean.view);
        this.sprayGroups = this.views.map(view => bind(this.gpu,this.spray,frame,this.drops,source.createView(),
            sea,this.smooth,this.impacts,...Array(11).fill(null),waves,view,null,this.ripples));
        this.groups = this.views.map((view, i) => bind(this.gpu, this.program, frame, ground.nodes,
            ground.field, sea, waves, this.views[1 - i]!, view, this.drops, this.impacts, this.sprayDraw, sandMap(this.gpu).pools.createView(), this.ocean.view, ...sandBindings(this.gpu,12)));
        this.ocean.attach(frame, ground, sea, waves, this.smooth, this.views, this.ripples, pieces);
        this.centre = undefined;
        return this.layer;
    }

    vegetation(encoder: GPUCommandEncoder, descriptor: GPUComputePassDescriptor, run: Dispatch): void {
        const multi = this.layered && !!this.layers;
        run(this.measureKelp || this.ocean.measure ? 'canopy' : 'water', this.compact, this.list, 1, 1);
        const pass = encoder.beginRenderPass({ ...descriptor, colorAttachments: [{
            view: multi ? this.sampleView! : this.layer!, resolveTarget: multi ? this.layer : undefined,
            loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: multi ? 'discard' : 'store',
        }], depthStencilAttachment: {
            view: multi ? this.depthView! : this.nearest!, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard',
        } });
        pass.setPipeline(multi ? this.layers! : this.kelp);
        pass.setBindGroup(0, multi ? this.sampleGroup! : this.blades!);
        pass.drawIndirect(this.command, 0);
        pass.end();
    }

    root(run: Dispatch): void {
        const label = this.ocean.measure ? 'roots' : 'water';
        if (!this.fastKelp && this.reference) {
            run(label, this.reference, this.fullBeds[this.current]!, ROOTS / 64, 1);
        } else {
            run(label, this.roots, this.beds[this.current]!, ROOTS / 16, 1);
        }
    }

    draw(encoder: GPUCommandEncoder, descriptor: GPUComputePassDescriptor, submerged: boolean): void {
        const pass = encoder.beginRenderPass({ ...descriptor,
            colorAttachments: [{ view: this.target!, loadOp: 'load', storeOp: 'store' }],
        });
        pass.setPipeline(submerged ? this.particles : this.spray);
        pass.setBindGroup(0, submerged ? this.motes! : this.sprayGroups[this.current]!);
        if (submerged) pass.draw(4, this.particleCount);
        else pass.drawIndirect(this.sprayDraw,0);
        pass.end();
    }

    step(r: Records, eye: Vec3, height: number, level: number, seconds: number, strength: number, volume: number, run: Dispatch): number {
        if (!volume) {
            r.set('surf', 0);
            r.set('volume', [0, 0, 0, 0]);
            this.centre = undefined;
            return this.current;
        }
        if (!this.centre || Math.hypot(...eye.map((x, k) => x - this.centre![k]!)) > 16384) {
            this.centre = [...eye];
            const length = Math.hypot(...eye);
            const [a, b, c] = eye.map(x => x / length) as Vec3;
            const d = Math.hypot(a, c);
            this.u = d > 1e-8 ? [c / d, 0, -a / d] : [1, 0, 0];
            const [x, , z] = this.u;
            this.v = [b * z, c * x - a * z, -b * x];
            this.time = -1;
        }
        const x = dot(eye, this.u) / CELL, y = dot(eye, this.v) / CELL;
        const ix = Math.round(x), iy = Math.round(y);
        const dx = ix - this.x, dy = iy - this.y;
        const dt = seconds - this.time;
        const reset = this.time < 0 || dt < 0 || dt > 0.25 || this.level !== level || Math.max(Math.abs(dx), Math.abs(dy)) >= SIZE;
        r.set('surf', strength);
        r.set('across', this.u);
        r.set('along', this.v);
        r.set('cell', CELL);
        r.set('offset', [x - ix, y - iy]);
        r.set('origin', [(ix % SIZE + SIZE) % SIZE, (iy % SIZE + SIZE) % SIZE]);
        r.set('scroll', reset || !this.scattered ? [SIZE, SIZE] : [dx, dy]);
        r.set('dt', reset ? 0 : Math.min(0.036, dt));
        if (strength && (!this.scattered || reset || dt > 0 || dx || dy)) {
            this.gpu.device.queue.writeBuffer(this.sprayDraw,0,this.emptySpray);
            this.current = 1 - this.current;
            run(this.ocean.measure ? 'surf' : 'water', this.program, this.groups[this.current]!, SIZE / 8, SIZE / 8);
        }
        this.scattered = strength > 0;
        this.ocean.step(r, this.current, x, y, height, CELL, reset ? 0 : Math.min(0.036, dt), reset, volume, run);
        this.x = ix;
        this.y = iy;
        this.time = seconds;
        this.level = level;
        return this.current;
    }
}
