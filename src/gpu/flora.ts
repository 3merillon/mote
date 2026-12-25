/** WHY: flowers, ferns and bushes among the grass: the lists they go through and the two passes. They share the meadow's settings and its
 * drawing pass, so a blade before a flower hides it. Which kinds there are: src/world/flora.ts. */
import type { Scene } from '../scene/scene.ts';
import { FORMS, KINDS } from '../world/flora.ts';
import type { Air } from './air.ts';
import type { Charts } from './charts.ts';
import type { Gpu } from './device.ts';
import { Records, structLayout } from './layout.ts';
import { bind, computeProgram, counted, shaderModule, shaderText } from './programs.ts';

const text = shaderText('flora');
const constant = (name: string): number => Number(new RegExp(`const ${name} = (\\d+)u`).exec(text)![1]);
const list = (name: string): number[] => new RegExp(`const ${name} = vec\\du\\(([^)]*)\\)`).exec(text)![1]!.split(',').map((x) => parseInt(x));
const square = constant('SQUARE'), rings = constant('RINGS'), herbCount = constant('MAX_HERBS');
const draw = structLayout(text, 'HerbDraw');
if (constant('KINDS') !== KINDS.length) throw new Error(`flora.wgsl counts ${constant('KINDS')} kinds, src/world/flora.ts has ${KINDS.length}`);

export class Flora {
    private readonly gpu: Gpu;
    private readonly sow: GPUComputePipeline;
    private readonly paint: GPURenderPipeline;
    private readonly dark: GPURenderPipeline;
    private readonly casts: GPURenderPipeline[];
    private readonly commands = new Records(draw, 7);
    private frame?: GPUBuffer;
    private shades?: GPUBindGroup[];
    /** Whether this frame has found its plants. */
    private found = false;
    private readonly herbs: GPUBuffer;
    private readonly lists: GPUBuffer;
    private readonly indirect: GPUBuffer;
    private readonly kinds: GPUBuffer;
    private groups?: [GPUBindGroup, GPUBindGroup, GPUBindGroup];

    static async load(gpu: Gpu, sand: number): Promise<Flora> {
        const [sow, module, shade] = await Promise.all([computeProgram(gpu, 'flora-sow', { constants: { BEACH: sand } }), shaderModule(gpu, 'flora-draw'), shaderModule(gpu, 'flora-cast')]);
        const program = (label: string, vertex: string, fragment: string, solid: boolean): Promise<GPURenderPipeline> => counted(gpu.device.createRenderPipelineAsync({
            label, layout: 'auto',
            vertex: { module, entryPoint: vertex },
            fragment: { module, entryPoint: fragment, targets: [{ format: 'rgba16float', ...(solid ? {} : { blend: {
                color: { srcFactor: 'zero', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } as const }) }] },
            primitive: { topology: 'triangle-strip' },
            depthStencil: { format: 'depth32float', depthWriteEnabled: solid, depthCompare: solid ? 'less' : 'equal' },
        }));
        const caster = (layer: number): Promise<GPURenderPipeline> => counted(gpu.device.createRenderPipelineAsync({
            label: 'shadows of bushes ' + layer, layout: 'auto',
            vertex: { module: shade, entryPoint: 'throw_', constants: { LAYER: layer } },
            fragment: { module: shade, entryPoint: 'holes', constants: { LAYER: layer }, targets: [] },
            depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
        }));
        const [paint, dark, ...casts] = await Promise.all([program('flowers', 'part', 'paint', true), program('dark under bushes', 'below', 'darken', false), caster(0), caster(1)]);
        return new Flora(gpu, sow, paint, dark, casts);
    }

    private constructor(gpu: Gpu, sow: GPUComputePipeline, paint: GPURenderPipeline, dark: GPURenderPipeline, casts: GPURenderPipeline[]) {
        this.gpu = gpu;
        this.sow = sow;
        this.paint = paint;
        this.dark = dark;
        this.casts = casts;
        const { STORAGE, UNIFORM, COPY_DST, COPY_SRC, INDIRECT } = GPUBufferUsage;
        const buffer = (label: string, size: number, usage: number): GPUBuffer => gpu.device.createBuffer({ label, size, usage });
        this.herbs = buffer('herbs', herbCount * structLayout(text, 'Herb').size, STORAGE | COPY_SRC);
        this.lists = buffer('herb lists', list('ROOM').reduce((a, b) => a + b) * 4, STORAGE | COPY_SRC);
        this.indirect = buffer('herb draws', this.commands.bytes.byteLength, STORAGE | INDIRECT | COPY_DST | COPY_SRC);
        const r = new Records(structLayout(text, 'Kind'), KINDS.length);
        KINDS.forEach((k, i) => {
            for (const name of ['warm', 'rain', 'shade', 'wet', 'share', 'petal', 'heart', 'leaf', 'high', 'wide', 'stalks', 'head', 'petals'] as const) r.set(name, k[name], i);
            r.set('blade', k.blade ?? 0, i);
            r.set('form', FORMS.indexOf(k.form), i);
        });
        this.kinds = buffer('kinds of plants', r.bytes.byteLength, UNIFORM | COPY_DST);
        gpu.device.queue.writeBuffer(this.kinds, 0, r.bytes);
        for (let i = 0; i < 3; i++) { this.commands.set('vertices', 6, i); this.commands.set('start', 6 * i, i); }
        this.commands.set('vertices', 4, 3);
        list('CASTS').forEach((n, i) => this.commands.set('vertices', 12 * n, 5 + i));
    }

    attach(frame: GPUBuffer, meadow: GPUBuffer, ground: NonNullable<Scene['ground']>, charts: Charts, air: Air, picture: GPUTexture): void {
        const { gpu, herbs, lists, indirect, kinds } = this;
        const c = charts.looks, view = picture.createView();
        this.frame = frame;
        this.shades = undefined;
        this.groups = [
            bind(gpu, this.sow, frame, ground.nodes, ground.field, meadow, herbs, lists, indirect, kinds, c[0], c[1], c[2], c[3], c[5], c[6],
                air.looks[0], air.looks[2], null, air.looks[3], air.looks[4], view, charts.rows),
            bind(gpu, this.paint, frame, herbs, lists, meadow, kinds, view),
            bind(gpu, this.dark, frame, herbs, lists, null, kinds, view),
        ];
    }

    find(pass: GPUComputePassEncoder): void {
        this.gpu.device.queue.writeBuffer(this.indirect, 0, this.commands.bytes);
        this.found = true;
        pass.setPipeline(this.sow);
        pass.setBindGroup(0, this.groups![0]);
        pass.dispatchWorkgroups(square / 8, square / 8, rings);
    }

    /** A new frame, and nothing found yet: there may be no meadow in it. */
    rest(): void { this.found = false; }

    /** Their shadows, into one of the trees' own maps: `wood` is the trees' settings. */
    cast(pass: GPURenderPassEncoder, layer: number, wood: GPUBuffer): void {
        const { gpu, casts, herbs, lists, kinds } = this;
        if (!this.found || layer >= casts.length) return;
        this.shades ??= casts.map((c) => bind(gpu, c, this.frame!, herbs, lists, wood, kinds));
        pass.setPipeline(casts[layer]!);
        pass.setBindGroup(0, this.shades[layer]!);
        pass.drawIndirect(this.indirect, (5 + layer) * draw.size);
    }

    draw(pass: GPURenderPassEncoder): void {
        pass.setPipeline(this.paint);
        pass.setBindGroup(0, this.groups![1]);
        for (let i = 0; i < 3; i++) pass.drawIndirect(this.indirect, i * draw.size);
        // On ground that no leaf has covered.
        pass.setPipeline(this.dark);
        pass.setBindGroup(0, this.groups![2]);
        pass.drawIndirect(this.indirect, 3 * draw.size);
    }
}
