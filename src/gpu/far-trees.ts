/** WHY: the forest beyond the last modelled tree. The card finds the same trees by the same rule, block by block out to nine
 * kilometres, and draws each as one splat that wears a small picture of itself. The pictures are taken once, at the start. */
import type { Air } from './air.ts';
import type { Charts } from './charts.ts';
import type { Gpu } from './device.ts';
import type { Scene } from '../scene/scene.ts';
import { Records, structLayout } from './layout.ts';
import { bind, computeProgram, counted, shaderModule, shaderText } from './programs.ts';

const text = shaderText('far');
const number = (name: string): number => Number(new RegExp(`const ${name} = (\\d+)u`).exec(text)![1]);
const FIELD = number('FIELD'), MOST = number('MOST_FAR'), ANGLES = number('ANGLES');
const angle = /const ANGLE = array\(([^)]+)\)/.exec(text)![1]!.split(',').map(Number);
const MODELS = 12;
const WIDE = 128, HIGH = 256, LEVELS = 8;

export interface Boughs { parts: Float32Array; offsets: Uint32Array; buffer: GPUBuffer; sprays: GPUTextureView; smooth: GPUSampler }

/** Half the width and the height a model needs from any side, and its middle. Kept in its own units. */
function frameOf(boughs: Boughs, model: number): [number, number, number, number] {
    const [first, count] = [boughs.offsets[(model * 3 + 2) * 4]!, boughs.offsets[(model * 3 + 2) * 4 + 1]!];
    let wide = 0, low = 0, high = 0;
    const ends: [number, number, number][] = [];
    for (let i = first; i < first + count; i++) {
        const p = boughs.parts.subarray(i * 12, i * 12 + 12);
        if (p[7]! < -1.5) continue;
        for (const [x, y, z, r] of [[p[0]!, p[1]!, p[2]!, p[3]!], [p[4]!, p[5]!, p[6]!, p[7]! < 0 ? p[3]! : p[7]!]] as const) {
            const out = Math.hypot(x, z) + r;
            wide = Math.max(wide, out);
            low = Math.min(low, y - r);
            high = Math.max(high, y + r);
            ends.push([out, y, r]);
        }
    }
    const middle = (low + high) / 2;
    const tall = ends.reduce((most, [out, y, r]) => Math.max(most, Math.hypot(out - r, y - middle) + r), 0);
    return [wide, tall, middle, 0];
}

async function takePictures(gpu: Gpu, boughs: Boughs, frames: readonly (readonly number[])[]): Promise<GPUTextureView> {
    const { device } = gpu;
    const module = await shaderModule(gpu, 'far-bake');
    const format = 'rgba8unorm';
    const [pose, halve] = await Promise.all([
        counted(device.createRenderPipelineAsync({
            label: 'tree picture', layout: 'auto', vertex: { module, entryPoint: 'pose' },
            fragment: { module, entryPoint: 'print', targets: [{ format }] }, primitive: { topology: 'triangle-strip' },
            depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
        })),
        counted(device.createRenderPipelineAsync({
            label: 'tree picture, smaller', layout: 'auto', vertex: { module, entryPoint: 'screen' },
            fragment: { module, entryPoint: 'halve', targets: [{ format }] },
        })),
    ]);
    const prints = device.createTexture({
        label: 'tree pictures', size: [WIDE, HIGH, MODELS * ANGLES], format, mipLevelCount: LEVELS,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const depth = device.createTexture({ label: 'tree picture depth', size: [WIDE, HIGH], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const layout = structLayout(shaderText('far-bake'), 'Shot');
    const stride = Math.ceil(layout.size / 256) * 256;
    const shots = device.createBuffer({ label: 'tree picture views', size: stride * MODELS * ANGLES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const one = (layer: number, level: number): GPUTextureView => prints.createView({ dimension: '2d', baseArrayLayer: layer, arrayLayerCount: 1, baseMipLevel: level, mipLevelCount: 1 });
    const encoder = device.createCommandEncoder({ label: 'tree pictures' });
    for (let model = 0; model < MODELS; model++) for (let k = 0; k < ANGLES; k++) {
        const layer = model * ANGLES + k;
        const up = angle[k]!, out = Math.sqrt(1 - up * up);
        const r = new Records(layout);
        r.set('right', [0, 0, -1, 0]);
        r.set('top', [-up, out, 0, 0]);
        r.set('eye', [out, up, 0, 0]);
        r.set('frame', frames[model]!);
        r.set('layers', [Math.floor(model / 4) * 3 + 2, 0, 0, 0]);
        device.queue.writeBuffer(shots, layer * stride, r.bytes);
        const shot = encoder.beginRenderPass({
            colorAttachments: [{ view: one(layer, 0), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
            depthStencilAttachment: { view: depth.createView(), depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'discard' },
        });
        shot.setPipeline(pose);
        shot.setBindGroup(0, bind(gpu, pose, { buffer: shots, offset: layer * stride, size: layout.size }, boughs.buffer, boughs.sprays, boughs.smooth));
        shot.draw(4, boughs.offsets[(model * 3 + 2) * 4 + 1]!, 0, boughs.offsets[(model * 3 + 2) * 4]!);
        shot.end();
        for (let level = 1; level < LEVELS; level++) {
            const step = encoder.beginRenderPass({ colorAttachments: [{ view: one(layer, level), loadOp: 'clear', storeOp: 'store' }] });
            step.setPipeline(halve);
            step.setBindGroup(0, bind(gpu, halve, null, null, null, null, one(layer, level - 1)));
            step.draw(3);
            step.end();
        }
    }
    device.queue.submit([encoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    depth.destroy();
    shots.destroy();
    return prints.createView({ dimension: '2d-array' });
}

export class FarTrees {
    /** Metres. Zero leaves the far hills bare. */
    reach = 9000;
    private readonly gpu: Gpu;
    private readonly finder: GPUComputePipeline;
    private readonly planter: GPUComputePipeline;
    private readonly drawer: GPURenderPipeline;
    private readonly prints: GPUTextureView;
    private readonly smooth: GPUSampler;
    private readonly frames: GPUBuffer;
    private readonly blocks: GPUBuffer;
    private readonly asked: GPUBuffer;
    private readonly trees: GPUBuffer;
    private readonly drawn: GPUBuffer;
    private groups?: [GPUBindGroup, GPUBindGroup, GPUBindGroup];

    static async load(gpu: Gpu, sand: number, boughs: Boughs): Promise<FarTrees> {
        const frames = Array.from({ length: MODELS }, (_, i) => frameOf(boughs, i));
        const module = await shaderModule(gpu, 'far-draw');
        const constants = { BEACH: sand };
        const [finder, planter, drawer, prints] = await Promise.all([
            computeProgram(gpu, 'far-plant', { entry: 'find' }), computeProgram(gpu, 'far-plant', { constants }),
            counted(gpu.device.createRenderPipelineAsync({
                label: 'far forest', layout: 'auto', vertex: { module, entryPoint: 'crown' },
                fragment: { module, entryPoint: 'surface', targets: [{ format: 'rgba16float' }] },
                primitive: { topology: 'triangle-strip' },
                depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' },
            })),
            takePictures(gpu, boughs, frames),
        ]);
        return new FarTrees(gpu, finder, planter, drawer, prints, boughs.smooth, new Float32Array(frames.flat()));
    }

    private constructor(gpu: Gpu, finder: GPUComputePipeline, planter: GPUComputePipeline, drawer: GPURenderPipeline, prints: GPUTextureView, smooth: GPUSampler, frames: Float32Array<ArrayBuffer>) {
        this.gpu = gpu; this.finder = finder; this.planter = planter; this.drawer = drawer; this.prints = prints; this.smooth = smooth;
        const { STORAGE, UNIFORM, COPY_DST, INDIRECT } = GPUBufferUsage;
        const buffer = (label: string, size: number, usage: number): GPUBuffer => gpu.device.createBuffer({ label, size, usage });
        this.frames = buffer('tree picture frames', frames.byteLength, UNIFORM | COPY_DST);
        gpu.device.queue.writeBuffer(this.frames, 0, frames);
        this.blocks = buffer('far forest blocks', FIELD * FIELD * 2, STORAGE);
        this.asked = buffer('far forest blocks to do', 16, STORAGE | INDIRECT | COPY_DST);
        this.trees = buffer('far forest', MOST * structLayout(text, 'FarTree').size, STORAGE);
        this.drawn = buffer('far forest draw', 16, STORAGE | INDIRECT | COPY_DST);
    }

    /** After a change of size or scene. `soil` is the picture before any tree. */
    attach(frame: GPUBuffer, wood: GPUBuffer, ground: NonNullable<Scene['ground']>, charts: Charts, air: Air, soil: GPUTextureView, shadows: GPUTextureView, compare: GPUSampler): void {
        const c = charts.looks;
        const { gpu, finder, planter, drawer } = this;
        this.groups = [
            bind(gpu, finder, frame, ground.nodes, ground.field, wood, this.blocks, this.asked, null, null, c[0]!, null, null, c[3]!, c[5]!, null, null, null, null, soil),
            bind(gpu, planter, frame, ground.nodes, ground.field, wood, this.blocks, null, this.trees, this.drawn,
                c[0]!, c[1]!, c[2]!, c[3]!, c[5]!, c[6]!, air.looks[0]!, air.looks[2]!, null, soil, charts.rows),
            bind(gpu, drawer, frame, this.trees, this.frames, wood, this.prints, this.smooth, null, air.looks[3]!, air.looks[4]!, shadows, compare),
        ];
    }

    find(encoder: GPUCommandEncoder, pass: GPUComputePassDescriptor): void {
        const { queue } = this.gpu.device;
        queue.writeBuffer(this.asked, 0, new Uint32Array([0, 1, 1, 0]));
        queue.writeBuffer(this.drawn, 0, new Uint32Array([4, 0, 0, 0]));
        const g = this.groups!;
        const step = encoder.beginComputePass(pass);
        step.setPipeline(this.finder);
        step.setBindGroup(0, g[0]);
        step.dispatchWorkgroups(FIELD / 8, FIELD / 8);
        step.setPipeline(this.planter);
        step.setBindGroup(0, g[1]);
        step.dispatchWorkgroupsIndirect(this.asked, 0);
        step.end();
    }

    draw(pass: GPURenderPassEncoder): void {
        pass.setPipeline(this.drawer);
        pass.setBindGroup(0, this.groups![2]);
        pass.drawIndirect(this.drawn, 0);
    }
}
