/**
 * WHY: a card that only pretends. The real code of the page is handed it in place of the device, makes its programs, stores and groups on it and records its frames, and nothing is ever worked out. But where a real
 * card would refuse something, and with it the whole frame, this one writes down what and why. What a program needs is read from its text (wgsl.ts).
 */
import type { Gpu } from '../gpu/device.ts';
import { Wgsl, type Entry, type Thing } from './wgsl.ts';

/** What a device lets one stage of a program have, unless it is asked for more. mote asks for none of these (device.ts). */
const MOST = { uniform: 12, storage: 8, texture: 16, picture: 4, sampler: 16 };
type Sort = keyof typeof MOST;
const sortOf = (t: Thing): Sort => (t.space === 'uniform' || t.space === 'storage' ? t.space : t.type.startsWith('texture_storage') ? 'picture' : t.type.startsWith('texture') ? 'texture' : 'sampler');

const BUFFER = { MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, INDEX: 16, VERTEX: 32, UNIFORM: 64, STORAGE: 128, INDIRECT: 256, QUERY_RESOLVE: 512 };
const TEXTURE = { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 };

class Store {
    readonly label: string; readonly size: number; readonly usage: number;
    gone = false;
    constructor(d: GPUBufferDescriptor) { this.label = d.label ?? 'a store'; this.size = d.size; this.usage = d.usage; }
    getMappedRange(from = 0, bytes = this.size - from): ArrayBuffer { return new ArrayBuffer(bytes); }
    mapAsync(): Promise<void> { return Promise.resolve(); }
    unmap(): void { /* nothing was in it */ }
    destroy(): void { this.gone = true; }
}
class Picture {
    readonly label: string; readonly usage: number; readonly format: string; readonly layers: number; readonly levels: number; readonly flat: boolean;
    gone = false;
    constructor(d: GPUTextureDescriptor) {
        const size = d.size as number[];
        this.label = d.label ?? 'a picture'; this.usage = d.usage; this.format = d.format; this.layers = size[2] ?? 1; this.levels = d.mipLevelCount ?? 1; this.flat = d.dimension !== '3d';
    }
    createView(d: GPUTextureViewDescriptor = {}): Part {
        const dimension = d.dimension ?? (!this.flat ? '3d' : this.layers === 1 ? '2d' : '2d-array'), from = d.baseArrayLayer ?? 0, level = d.baseMipLevel ?? 0;
        return new Part(this, dimension, from, from + (this.flat ? d.arrayLayerCount ?? (dimension === '2d' ? 1 : this.layers - from) : 1), level, level + (d.mipLevelCount ?? this.levels - level));
    }
    destroy(): void { this.gone = true; }
}
class Part {
    readonly of: Picture; readonly dimension: string; readonly from: number; readonly to: number; readonly level: number; readonly below: number;
    constructor(of: Picture, dimension: string, from: number, to: number, level: number, below: number) { this.of = of; this.dimension = dimension; this.from = from; this.to = to; this.level = level; this.below = below; }
}
class Sampler { readonly compares: boolean; constructor(d: GPUSamplerDescriptor = {}) { this.compares = d.compare !== undefined; } }

/** What a group or a pass does with a store or some layers of a picture: from the first to the last byte, or layer and level. */
interface Use { readonly name: string; readonly of: Store | Picture; readonly writes: boolean; readonly span: readonly [number, number, number, number] }
interface Layout { readonly name: string; readonly wants: ReadonlyMap<number, Thing>; readonly text: Wgsl | null }
interface Program { readonly name: string; readonly layout: Layout; readonly getBindGroupLayout: () => Layout; groups: number; runs: number }
interface Group { readonly layout: Layout; readonly uses: readonly Use[] }

const meet = (a: Use, b: Use): boolean => a.of === b.of && a.span[0] < b.span[1] && b.span[0] < a.span[1] && a.span[2] < b.span[3] && b.span[2] < a.span[3];
/** A store that is written may not be read as well in the same breath, whichever bytes; of a picture the layers count. And in one group nothing may be written through two names. */
function clashes(uses: readonly Use[], group = true): string[] {
    const said: string[] = [];
    uses.forEach((a, i) => uses.slice(i + 1).forEach((b) => {
        if (!(a.writes || b.writes) || a.of !== b.of || (a.writes && b.writes && !group)) return;
        if (a.writes !== b.writes ? a.of instanceof Store || meet(a, b) : meet(a, b)) said.push(`'${a.of.label}' is ${a.writes && b.writes ? `written both as ${a.name} and as ${b.name}` : `written as ${(a.writes ? a : b).name} and read as ${(a.writes ? b : a).name}`}`);
    }));
    return said;
}

export interface StandIn { readonly gpu: Gpu; readonly faults: Set<string>; readonly programs: Program[]; readonly target: GPUTexture }

/** `narrow`: one of the cards that cannot take the nearest of 64 bits at once (nearest32.wgsl). */
export function standIn(narrow = false): StandIn {
    const faults = new Set<string>(), programs: Program[] = [], read = new Map<string, Wgsl>(), entries = new Map<Wgsl, Entry[]>();
    const all = globalThis as unknown as Record<string, unknown>;
    // In a page these are there already, and are the same.
    all['GPUBufferUsage'] ??= BUFFER; all['GPUTextureUsage'] ??= TEXTURE; all['GPUMapMode'] ??= { READ: 1, WRITE: 2 }; all['GPUShaderStage'] ??= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 }; all['GPUBuffer'] ??= Store;

    const module = (d: GPUShaderModuleDescriptor): { text: Wgsl; getCompilationInfo: () => Promise<{ messages: [] }> } => {
        let text = read.get(d.code);
        if (!text) { read.set(d.code, text = new Wgsl(d.label ?? 'a shader', d.code)); entries.set(text, text.entries()); }
        return { text, getCompilationInfo: () => Promise.resolve({ messages: [] }) };
    };
    const program = (label: string, stages: readonly { module: GPUShaderModule; entryPoint?: string }[], given: unknown): Promise<Program> => {
        const wants = new Map<number, Thing>(), text = (stages[0]!.module as unknown as { text: Wgsl }).text, name = `${label}${stages.length > 1 ? `.${stages[0]!.entryPoint}` : ''}`;
        for (const stage of stages) {
            const entry = entries.get((stage.module as unknown as { text: Wgsl }).text)!.find((e) => e.name === stage.entryPoint);
            if (!entry) { faults.add(`${name}: there is no entry ${stage.entryPoint}`); continue; }
            const bound = entry.touches.filter((t) => t.binding !== null);
            for (const t of bound) {
                const other = wants.get(t.binding!);
                if (other && other.name !== t.name) faults.add(`${name}: ${other.name} and ${t.name} are both binding ${t.binding}`);
                wants.set(t.binding!, t);
            }
            for (const sort of Object.keys(MOST) as Sort[]) { const many = bound.filter((t) => sortOf(t) === sort).length; if (many > MOST[sort]) faults.add(`${name}: ${many} bindings of the sort '${sort}', and a stage may have ${MOST[sort]}`); }
        }
        let layout: Layout = { name, wants, text };
        if (given !== 'auto') {
            layout = (given as { groups: Layout[] }).groups[0]!;
            for (const [binding, t] of wants) { const has = layout.wants.get(binding); if (!has || has.space !== t.space || (t.space === 'storage' && has.access !== t.access)) faults.add(`${name}: the layout it is given has no binding ${binding} as it needs it for ${t.name}`); }
        }
        const made: Program = { name, layout, getBindGroupLayout: () => layout, groups: 0, runs: 0 };
        programs.push(made);
        return Promise.resolve(made);
    };

    /** One thing in a group, against what the shader says of it. */
    const use = (layout: Layout, t: Thing, resource: unknown): Use | null => {
        const name = `${layout.name}: ${t.name} (binding ${t.binding})`, sort = sortOf(t), wrong = (why: string): null => { faults.add(`${name} ${why}`); return null; };
        if (sort === 'sampler') return resource instanceof Sampler ? resource.compares === (t.type === 'sampler_comparison') ? null : wrong('is a sampler of the other kind') : wrong('is no sampler');
        if (sort === 'uniform' || sort === 'storage') {
            const { buffer, offset = 0, size } = resource instanceof Store ? { buffer: resource } : resource as { buffer?: unknown; offset?: number; size?: number };
            if (!(buffer instanceof Store)) return wrong('is no store');
            const bytes = size ?? buffer.size - offset, least = layout.text?.size(t.type).bytes ?? 0;
            if (!(buffer.usage & (sort === 'uniform' ? BUFFER.UNIFORM : BUFFER.STORAGE))) wrong(`is '${buffer.label}', which was not made to be a ${sort}`);
            if (offset % 256 !== 0 || offset + bytes > buffer.size) wrong(`is '${buffer.label}' from byte ${offset} on, ${bytes} of them, and it has ${buffer.size}`);
            if (bytes < least) wrong(`has ${bytes} bytes of '${buffer.label}', and the shader reads ${least}`);
            return { name: t.name, of: buffer, writes: t.access !== 'read', span: [offset, offset + bytes, 0, 1] };
        }
        if (!(resource instanceof Part)) return wrong('is no view of a picture');
        const { of } = resource, kind = /^texture_(storage_|depth_)?(\w+?)(?:<\s*(\w+)\s*(?:,\s*(\w+)\s*)?>)?$/.exec(t.type)!, dimension = kind[2]!.replace('_', '-');
        if (resource.dimension !== dimension) wrong(`is '${of.label}' as ${resource.dimension}`);
        if (!(of.usage & (sort === 'picture' ? TEXTURE.STORAGE_BINDING : TEXTURE.TEXTURE_BINDING))) wrong(`is '${of.label}', which was not made to be ${sort === 'picture' ? 'written so' : 'read so'}`);
        if (sort === 'picture') {
            if (of.format !== kind[3]) wrong(`is '${of.label}', which is ${of.format}`);
            if (resource.below - resource.level !== 1) wrong(`is '${of.label}' with ${resource.below - resource.level} levels at once`);
        } else {
            const holds = of.format.startsWith('depth') ? 'depth' : of.format.endsWith('uint') ? 'u32' : of.format.endsWith('sint') ? 'i32' : 'f32';
            if (kind[1] ? holds !== 'depth' : holds !== kind[3] && !(holds === 'depth' && kind[3] === 'f32')) wrong(`is '${of.label}', which is ${of.format}`);
        }
        return { name: t.name, of, writes: sort === 'picture' && kind[4] !== 'read', span: [resource.from, resource.to, resource.level, resource.below] };
    };
    const group = (d: { layout: Layout; entries: Iterable<{ binding: number; resource: unknown }> }): Group => {
        const { layout } = d, given = new Map([...d.entries].map((e) => [e.binding, e.resource])), uses: Use[] = [];
        for (const [binding, t] of layout.wants) if (!given.has(binding)) faults.add(`${layout.name}: ${t.name} (binding ${binding}) is used and was not given`);
        for (const [binding, resource] of given) {
            const t = layout.wants.get(binding);
            if (!t) { faults.add(`${layout.name}: binding ${binding} was given${resource instanceof Store ? ` ('${resource.label}')` : ''} and is not used`); continue; }
            const one = use(layout, t, resource);
            if (one) uses.push(one);
        }
        for (const what of clashes(uses)) faults.add(`${layout.name}: ${what}`);
        for (const p of programs) if (p.layout === layout) p.groups++;
        return { layout, uses };
    };

    const encoder = (d: { label?: string } = {}): object => {
        const touched = new Set<Store | Picture>(), here = d.label ?? 'an encoder';
        const made = (what: Store, usage: 'COPY_SRC' | 'COPY_DST' | 'INDIRECT', from: number, bytes: number, where = here): void => {
            touched.add(what);
            if (!(what.usage & BUFFER[usage])) faults.add(`${where}: '${what.label}' was not made for ${usage}`);
            if (from % 4 !== 0 || bytes % 4 !== 0 || from + bytes > what.size) faults.add(`${where}: ${bytes} bytes from ${from} on of '${what.label}', which has ${what.size}`);
        };
        /** `whole`: in a pass that draws, all it does counts as done in one breath. */
        const pass = (label: string, attached: readonly Use[] | null): object => {
            let running: Program | null = null, bound: Group | null = null;
            const whole: Use[] = [...attached ?? []];
            const run = (indirect?: Store, from = 0, bytes = 12): void => {
                if (!running || !bound) { faults.add(`${label}: runs without a program or a group`); return; }
                running.runs++;
                if (bound.layout !== running.layout) faults.add(`${label}: '${running.name}' runs with the group of '${bound.layout.name}'`);
                for (const { of } of bound.uses) touched.add(of);
                if (indirect) made(indirect, 'INDIRECT', from, bytes, label);
                const order: Use[] = indirect ? [{ name: 'how much there is to do', of: indirect, writes: false, span: [0, indirect.size, 0, 1] }] : [];
                if (attached) whole.push(...bound.uses.filter((u) => !whole.includes(u)), ...order);
                else if (indirect) for (const what of clashes([...bound.uses.filter((u) => u.of === indirect), ...order])) faults.add(`${running.name}: ${what}`);
            };
            return {
                setPipeline: (p: Program) => { running = p; }, setScissorRect: () => undefined, setBindGroup: (_: number, g: Group) => { bound = g; },
                dispatchWorkgroups: () => run(), dispatchWorkgroupsIndirect: (b: Store, from: number) => run(b, from), draw: () => run(), drawIndirect: (b: Store, from: number) => run(b, from, 16),
                end: () => { if (attached) for (const what of clashes(whole, false)) faults.add(`${label}: ${what}`); },
            };
        };
        const onto = (view: Part, writes: boolean): Use => {
            touched.add(view.of);
            if (!(view.of.usage & TEXTURE.RENDER_ATTACHMENT)) faults.add(`${here}: '${view.of.label}' was not made to be drawn on`);
            return { name: 'what is drawn on', of: view.of, writes, span: [view.from, view.to, view.level, view.below] };
        };
        return {
            beginComputePass: (p: { label?: string } = {}) => pass(p.label ?? here, null),
            beginRenderPass: (p: GPURenderPassDescriptor) => pass(p.label ?? here, [...[...p.colorAttachments].map((a) => onto(a!.view as unknown as Part, true)),
                ...(p.depthStencilAttachment ? [onto(p.depthStencilAttachment.view as unknown as Part, !p.depthStencilAttachment.depthReadOnly)] : [])]),
            clearBuffer: (b: Store, from = 0, bytes = b.size - from) => made(b, 'COPY_DST', from, bytes),
            copyBufferToBuffer: (a: Store, from: number, b: Store, to: number, bytes: number) => { made(a, 'COPY_SRC', from, bytes); made(b, 'COPY_DST', to, bytes); if (a === b) faults.add(`${here}: '${a.label}' is copied into itself`); },
            copyBufferToTexture: (a: { buffer: Store; offset?: number; bytesPerRow: number }, b: { texture: Picture; origin?: number[] }, size: number[]) => {
                made(a.buffer, 'COPY_SRC', a.offset ?? 0, a.bytesPerRow * size[1]!);
                if (!(b.texture.usage & TEXTURE.COPY_DST) || a.bytesPerRow % 256 !== 0 || (b.origin?.[2] ?? 0) >= b.texture.layers) faults.add(`${here}: '${a.buffer.label}' cannot be copied into '${b.texture.label}'`);
            },
            copyTextureToTexture: (a: { texture: Picture }, b: { texture: Picture }) => {
                touched.add(a.texture).add(b.texture);
                if (!(a.texture.usage & TEXTURE.COPY_SRC) || !(b.texture.usage & TEXTURE.COPY_DST) || a.texture.format !== b.texture.format) faults.add(`${here}: '${a.texture.label}' cannot be copied into '${b.texture.label}'`);
            },
            finish: () => ({ here, touched }),
        };
    };

    const device = {
        limits: { maxBufferSize: 2 ** 31, maxStorageBufferBindingSize: 2 ** 31 - 4, maxComputeWorkgroupsPerDimension: 65535, maxTextureDimension2D: 8192 }, lost: new Promise(() => { /* never */ }),
        createShaderModule: module,
        createComputePipelineAsync: (d: GPUComputePipelineDescriptor) => program(d.label ?? 'a program', [d.compute], d.layout),
        createRenderPipelineAsync: (d: GPURenderPipelineDescriptor) => program(d.label ?? 'a program', [d.vertex, ...(d.fragment ? [d.fragment] : [])], d.layout),
        createBindGroupLayout: (d: GPUBindGroupLayoutDescriptor): Layout => ({ name: d.label ?? 'a layout', text: null, wants: new Map([...d.entries].map((e) => {
            const type = e.buffer?.type ?? 'uniform';
            return [e.binding, { name: `number ${e.binding}`, space: type === 'uniform' ? 'uniform' : 'storage', access: type === 'storage' ? 'read_write' : 'read', type: 'u32', binding: e.binding }];
        })) }),
        createPipelineLayout: (d: { bindGroupLayouts: Layout[] }) => ({ groups: d.bindGroupLayouts }),
        createBindGroup: group, createBuffer: (d: GPUBufferDescriptor) => new Store(d), createTexture: (d: GPUTextureDescriptor) => new Picture(d), createSampler: (d?: GPUSamplerDescriptor) => new Sampler(d),
        createCommandEncoder: encoder, pushErrorScope: () => { /* `faults` hears it all */ }, popErrorScope: () => Promise.resolve(null),
        queue: {
            writeBuffer: (b: Store, from: number, data: ArrayBuffer | ArrayBufferView, first = 0, many?: number) => {
                const each = 'BYTES_PER_ELEMENT' in data ? data.BYTES_PER_ELEMENT as number : 1, bytes = many === undefined ? data.byteLength - first * each : many * each;
                if (!(b.usage & BUFFER.COPY_DST) || b.gone || from % 4 !== 0 || bytes % 4 !== 0 || from + bytes > b.size) faults.add(`${bytes} bytes cannot be written into '${b.label}' from ${from} on: it has ${b.size}${b.gone ? ' and is gone' : ''}`);
            },
            writeTexture: (to: { texture: Picture }) => { if (!(to.texture.usage & TEXTURE.COPY_DST)) faults.add(`'${to.texture.label}' was not made to be written into`); },
            submit: (done: { here: string; touched: Set<Store | Picture> }[]) => { for (const { here, touched } of done) for (const one of touched) if (one.gone) faults.add(`${here}: '${one.label}' is used and was destroyed before`); },
            onSubmittedWorkDone: () => Promise.resolve(),
        },
    };
    const target = new Picture({ label: 'the canvas', size: [1, 1], format: 'bgra8unorm', usage: TEXTURE.RENDER_ATTACHMENT }) as unknown as GPUTexture;
    return { gpu: { device, card: 'none', timed: false, atomics64: !narrow, hint: '', errors: [] } as unknown as Gpu, faults, programs, target };
}
