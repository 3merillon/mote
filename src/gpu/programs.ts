/**
 * WHY: builds shaders from the .wgsl files. Each is its own file plus common.wgsl, and a mistake is
 * reported with the file's own line number instead of a line in the glued text.
 */
import type { Gpu } from './device.ts';

import { site, worldTree } from '../world/tree-site.ts';

const FILES = import.meta.glob<string>('../shaders/*.wgsl', { query: '?raw', import: 'default', eager: true });

export function shaderText(file: string): string {
    let text = FILES[`../shaders/${file}.wgsl`];
    if (text === undefined) throw new Error(`no shader file ${file}.wgsl`);
    // Static shader usage determines the WebGPU bind layout. Remove
    // complete tree blocks before compiling so a bare planet needs none
    // of their resources. Preserve line numbers for shader diagnostics.
    if (!worldTree) {
        if (file==='fossil') return '';
        text = text.replace(/\/\/! tree-begin[^]*?\/\/! tree-end/g, block=>block.replace(/[^\n]/g,''));
        if (file==='common') text=text.replace('const WORLD_TREE = true;', 'const WORLD_TREE = false;');
    }
    if (file === 'common') {
        return text.replace(/const TREE_UP = .*;/, 'const TREE_UP = vec3f('+site.up.join(',')+');')
            .replace(/const TREE_NORTH = .*;/, 'const TREE_NORTH = vec3f('+site.north.join(',')+');')
            .replace(/const TREE_EAST = .*;/, 'const TREE_EAST = vec3f('+site.east.join(',')+');')
            .replace(/const TREE_ORIGIN = .*;/, 'const TREE_ORIGIN = vec3i('+site.anchor.join(',')+');');
    }
    return text;
}

export const COMMON = shaderText('common');

/** Program counts for the loading bar. */
export const compiling = { start: { asked: 0, made: 0 } };

/**
 * The browser compiles in as many threads as the machine has processors, less one, and draws its own page with the help of the same ones. All programs of a start
 * asked for at once took every one of them: the start-up screen stood still for five seconds of a first visit, and what mote gave the card meanwhile waited behind
 * it. So two are left alone, and no more: each program keeps its thread for a second, however small it is.
 *
 * Waiting jobs run by tier (0: ground-making passes needed for `buildStep`, 1: world frame and chart passes) and within each tier by expanded
 * WGSL size, longest first, so no giant shader sits idle at the end of a queue behind tiny ones.
 */
const AT_ONCE = Math.max(2, (navigator.hardwareConcurrency || 4) - 3);
let busy = 0;

export function compileTierOf(whose: Gpu['whose']): 0 | 1 {
    return whose === 'build' ? 0 : 1;
}

export function pickNextCompile<T extends { readonly tier: number; readonly weight: number }>(queue: T[]): T | undefined {
    if (queue.length === 0) return undefined;
    let best = 0;
    for (let i = 1; i < queue.length; i++) {
        const a = queue[i]!, b = queue[best]!;
        if (a.tier < b.tier || (a.tier === b.tier && a.weight > b.weight)) best = i;
    }
    return queue.splice(best, 1)[0];
}

interface WaitingCompile { readonly tier: 0 | 1; readonly weight: number; readonly go: () => void }
const waiting: WaitingCompile[] = [];

async function inTurn<T>(gpu: Gpu, weight: number, make: () => Promise<T>): Promise<T> {
    const count = compiling.start;
    count.asked++;
    const tier = compileTierOf(gpu.whose);
    if (busy < AT_ONCE) busy++; else await new Promise<void>((go) => { waiting.push({ tier, weight, go }); });
    try { return await make(); } finally {
        count.made++;
        const next = pickNextCompile(waiting);
        if (next) next.go(); else busy--;
    }
}

const moduleCache = new WeakMap<GPUDevice, Map<string, Read>>();

/** How much text there is to compile, so the longest can go first. */
export function shaderWeight(file: string): number {
    const own = shaderText(file);
    const uses = (/^\/\/! uses (.+)$/m.exec(own)?.[1]?.trim().split(/\s+/) ?? [])
        .map((name) => (name === 'nearest' ? `${name}64` : name));
    let bytes = COMMON.length + own.length;
    for (const u of uses) bytes += shaderText(u).length;
    return bytes;
}
interface Read { module: GPUShaderModule; read: Promise<void> }
/**
 * A file may start with `//! uses a b`: those files go in front of it, after common.wgsl.
 * `nearest` is the one of nearest64.wgsl and nearest32.wgsl that the card can run, `read` fails with its mistakes.
 * Asked for the same text again, it gives the module there is: many programs are made of one file, each from an entry or figures of its own.
 */
function shaderModule(gpu: Gpu, file: string, enable: readonly string[] = [], change?: (text: string) => string): Read {
    let byKey: Map<string, Read> | undefined;
    let key = '';
    if (!change) {
        byKey = moduleCache.get(gpu.device);
        if (!byKey) { byKey = new Map(); moduleCache.set(gpu.device, byKey); }
        key = [file, gpu.atomics64 ? 64 : 32, enable.join(',')].join('\0');
        const cached = byKey.get(key);
        if (cached) return cached;
    }
    const own = change ? change(shaderText(file)) : shaderText(file);
    const bits = gpu.atomics64 ? 64 : 32;
    const uses = (/^\/\/! uses (.+)$/m.exec(own)?.[1]?.trim().split(/\s+/) ?? []).map((name) => (name === 'nearest' ? `${name}${bits}` : name));
    const needs = uses.includes('nearest64') ? [...enable, 'atomic_vec2u_min_max'] : enable;
    const parts = [
        { name: 'enable', text: needs.map((name) => `enable ${name};\n`).join('') },
        ...['common', ...uses, file].map((name) => ({ name: `${name}.wgsl`, text: name === file ? own : shaderText(name) })),
    ];
    const module = gpu.device.createShaderModule({ label: file, code: parts.map((p) => p.text).join('') });
    const read = module.getCompilationInfo().then(({ messages }) => {
        const bad = messages.filter((m) => m.type === 'error');
        if (bad.length === 0) return;
        throw new Error(bad.map((m) => {
            let line = m.lineNum;
            for (const part of parts) {
                const lines = part.text.split('\n').length - 1;
                if (line <= lines) return `${part.name}:${line}:${m.linePos} ${m.message}`;
                line -= lines;
            }
            return m.message;
        }).join('\n'));
    });
    const entry = { module, read };
    byKey?.set(key, entry);
    return entry;
}

/**
 * A program is asked for in the same breath as its module. When it waited for word that the module was sound, it waited for
 * all modules of a start: the browser reads those one after the other before it answers, a quarter of a second. Should
 * both fail, the module says why.
 */
async function sound<P>(read: Promise<void>, made: Promise<P>): Promise<P> {
    made.catch(() => undefined);
    await read;
    return made;
}

export interface ComputeOptions {
    readonly entry?: string;
    readonly enable?: readonly string[];
    readonly constants?: Readonly<Record<string, number>>;
    /** For several programs that share one group. Without it each gets the layout its own code needs. */
    readonly layout?: GPUPipelineLayout;
    /** The checks run a pass with another place to write to. */
    readonly change?: (text: string) => string;
}

export function computeProgram(gpu: Gpu, file: string, options: ComputeOptions = {}): Promise<GPUComputePipeline> {
    return inTurn(gpu, shaderWeight(file), () => {
        const { module, read } = shaderModule(gpu, file, options.enable, options.change);
        const entryPoint = options.entry ?? 'main';
        return sound(read, gpu.device.createComputePipelineAsync({
            label: `${file}.${entryPoint}`,
            layout: options.layout ?? 'auto',
            compute: { module, entryPoint, constants: { ...options.constants } },
        }));
    });
}

/** What the triangle hardware draws, from the entry `corner` of a file: `rest` says how. */
export function drawProgram(gpu: Gpu, file: string, enable: readonly string[], rest: (module: GPUShaderModule) => Partial<GPURenderPipelineDescriptor>): Promise<GPURenderPipeline> {
    return inTurn(gpu, shaderWeight(file), () => {
        const { module, read } = shaderModule(gpu, file, enable);
        return sound(read, gpu.device.createRenderPipelineAsync({
            label: file, layout: 'auto', vertex: { module, entryPoint: 'corner' }, ...rest(module),
        }));
    });
}

/** Binds buffers and views in the order of their binding numbers; null skips a number the shader does not use. */
export type Resource = GPUBuffer | GPUBufferBinding | GPUTextureView | GPUSampler | null;
export function bind(gpu: Gpu, pipeline: GPUPipelineBase, ...resources: Resource[]): GPUBindGroup {
    const entries: GPUBindGroupEntry[] = [];
    resources.forEach((resource, binding) => {
        if (resource === null) return;
        entries.push({ binding, resource: resource instanceof GPUBuffer ? { buffer: resource } : resource });
    });
    return gpu.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries });
}
