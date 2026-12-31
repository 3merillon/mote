/**
 * WHY: builds shaders from the .wgsl files. Each is its own file plus common.wgsl, and a mistake is
 * reported with the file's own line number instead of a line in the glued text.
 */
import type { Gpu } from './device.ts';

import { site, worldTree } from '../world/tree-site.ts';

const FILES = import.meta.glob<string>('../shaders/*.wgsl', { query: '?raw', import: 'default', eager: true });

/** `pieces`: with the lines for pieces that have come loose (bodies.wgsl). Without, as nearly always, none of it is asked for. */
export function shaderText(file: string, pieces = false): string {
    let text = FILES[`../shaders/${file}.wgsl`];
    if (text === undefined) throw new Error(`no shader file ${file}.wgsl`);
    if (!pieces) text = text.replace(/\/\/! piece-begin[^]*?\/\/! piece-end/g, (block) => block.replace(/[^\n]/g, ''));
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

/**
 * What programs are for, and the order in which a start has them compiled. The start-up screen counts each kind by itself: with one count for all, whoever waited saw neither what
 * for nor how much was still to come.
 */
export const PURPOSES = ['ground', 'picture', 'shadows', 'digging'] as const;
export type Purpose = (typeof PURPOSES)[number];
const none = { asked: 0, made: 0, weight: 0, done: 0 };
/** `asked` and `made`: how many. `weight` and `done`: how much, for the bar. `now`: those the browser is at. */
export const compiling: Readonly<Record<Purpose, typeof none>> & { readonly now: Set<string> } = { ground: { ...none }, picture: { ...none }, shadows: { ...none }, digging: { ...none }, now: new Set() };

/** By the file, unless whoever asks says otherwise. */
export function purposeOf(file: string, whose: Gpu['whose']): Purpose {
    if (/^(edit-|piece-|strike$|lines$|bite$|glow$)/.test(file)) return 'digging';
    if (/^(sun-|sky-)/.test(file)) return 'shadows';
    return whose === 'build' ? 'ground' : 'picture';
}

/**
 * The browser compiles in as many threads as the machine has processors, less one, and draws its own page with the help of the same ones. All programs of a start
 * asked for at once took every one of them: the start-up screen stood still for five seconds of a first visit, and what mote gave the card meanwhile waited behind
 * it. So two are left alone, and no more: each program keeps its thread for a second, however small it is.
 *
 * Waiting jobs run by tier (0: ground-making passes needed for `buildStep`, 1: world frame and the sun's view, 2: what only digging needs) and within each tier the longest first. The few giants are all of the
 * first tier, whatever they are for: one that began last would still go on when all else is done. What is asked for in one breath is all waiting before the first of it begins.
 */
const AT_ONCE = Math.max(2, (navigator.hardwareConcurrency || 4) - 3);
let busy = 0;

export function compileTierOf(purpose: Purpose, seconds: number): 0 | 1 | 2 {
    return purpose === 'ground' || seconds >= GIANT ? 0 : purpose === 'digging' ? 2 : 1;
}
/** How long a program takes to compile with few others beside it, seconds (measured 2026-12-31 on an i7-12700F). The bar counts by it too: by their number, nine tenths of the bar were a quarter of the time. */
const LONG: Readonly<Record<string, number>> = { 'emit.splats': 8, refine: 7, gather: 7, shade: 2, 'emit.cells': 1.5, 'edit-crowd.work': 1.5, 'emit.page': 1.2, 'edit-few': 1.1 };
const USUAL = 0.4, GIANT = 5;
export const secondsOf = (name: string): number => LONG[name] ?? USUAL;

export function pickNextCompile<T extends { readonly tier: number; readonly weight: number }>(queue: T[]): T | undefined {
    if (queue.length === 0) return undefined;
    let best = 0;
    for (let i = 1; i < queue.length; i++) {
        const a = queue[i]!, b = queue[best]!;
        if (a.tier < b.tier || (a.tier === b.tier && a.weight > b.weight)) best = i;
    }
    return queue.splice(best, 1)[0];
}

interface WaitingCompile { readonly tier: 0 | 1 | 2; readonly weight: number; readonly go: () => void }
const waiting: WaitingCompile[] = [];
let handing = false;
/** Lets waiting jobs begin as long as threads are free. To read a long shader takes this page some milliseconds and the browser some more: between two of them the page may draw itself. */
async function handOut(): Promise<void> {
    if (handing) return;
    handing = true;
    for (await Promise.resolve(); busy < AT_ONCE; await pause()) {
        const next = pickNextCompile(waiting);
        if (!next) break;
        busy++;
        next.go();
    }
    handing = false;
}
const { scheduler } = globalThis as { scheduler?: { yield?(): Promise<void> } };
const pause = (): Promise<unknown> => scheduler?.yield?.() ?? new Promise((done) => { setTimeout(done); });

async function inTurn<T>(name: string, purpose: Purpose, make: () => Promise<T>): Promise<T> {
    const count = compiling[purpose], weight = secondsOf(name);
    count.asked++;
    count.weight += weight;
    await new Promise<void>((go) => { waiting.push({ tier: compileTierOf(purpose, weight), weight, go }); void handOut(); });
    compiling.now.add(name);
    try { return await make(); } finally {
        compiling.now.delete(name);
        count.made++;
        count.done += weight;
        busy--;
        void handOut();
    }
}

const moduleCache = new WeakMap<GPUDevice, Map<string, Read>>();

interface Read { module: GPUShaderModule; read: Promise<void> }
/**
 * A file may start with `//! uses a b`: those files go in front of it, after common.wgsl.
 * `nearest` is the one of nearest64.wgsl and nearest32.wgsl that the card can run, `read` fails with its mistakes.
 * Asked for the same text again, it gives the module there is: many programs are made of one file, each from an entry or figures of its own.
 */
function shaderModule(gpu: Gpu, file: string, enable: readonly string[] = [], change?: (text: string) => string, pieces = false): Read {
    let byKey: Map<string, Read> | undefined;
    let key = '';
    if (!change) {
        byKey = moduleCache.get(gpu.device);
        if (!byKey) { byKey = new Map(); moduleCache.set(gpu.device, byKey); }
        key = [file, gpu.atomics64 ? 64 : 32, enable.join(','), pieces ? 'pieces' : ''].join('\0');
        const cached = byKey.get(key);
        if (cached) return cached;
    }
    const own = change ? change(shaderText(file, pieces)) : shaderText(file, pieces);
    const bits = gpu.atomics64 ? 64 : 32;
    const uses = (/^\/\/! uses (.+)$/m.exec(own)?.[1]?.trim().split(/\s+/) ?? []).map((name) => (name === 'nearest' ? `${name}${bits}` : name));
    if (pieces) uses.push('bodies');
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
    /** With what it takes to show pieces that have come loose: bodies.wgsl. */
    readonly pieces?: boolean;
    /** What it is for, if its file does not say it: `purposeOf`. */
    readonly purpose?: Purpose;
}

export function computeProgram(gpu: Gpu, file: string, options: ComputeOptions = {}): Promise<GPUComputePipeline> {
    const entryPoint = options.entry ?? 'main', purpose = options.purpose ?? (options.pieces ? 'digging' : purposeOf(file, gpu.whose));
    return inTurn(entryPoint.startsWith('main') ? file : `${file}.${entryPoint}`, purpose, () => {
        const { module, read } = shaderModule(gpu, file, options.enable, options.change, options.pieces);
        return sound(read, gpu.device.createComputePipelineAsync({
            label: `${file}.${entryPoint}`,
            layout: options.layout ?? 'auto',
            compute: { module, entryPoint, constants: { ...options.constants } },
        }));
    });
}

/** What the triangle hardware draws, from the entry `corner` of a file: `rest` says how. */
export function drawProgram(gpu: Gpu, file: string, enable: readonly string[], rest: (module: GPUShaderModule) => Partial<GPURenderPipelineDescriptor>): Promise<GPURenderPipeline> {
    return inTurn(file, purposeOf(file, gpu.whose), () => {
        const { module, read } = shaderModule(gpu, file, enable);
        return sound(read, gpu.device.createRenderPipelineAsync({
            label: file, layout: 'auto', vertex: { module, entryPoint: 'corner' }, ...rest(module),
        }));
    });
}

/** `own` with what tells of the great tree's wood behind it, for a program that asks how hard ground is or what is in it: from this number on, wood.wgsl and `crosscut`, field.wgsl. A planet without the tree has none. */
const TIMBER_FROM = 16;
export const withTimber = (timber: readonly GPUBuffer[], ...own: Resource[]): Resource[] => timber.length === 0 ? own : [...own, ...Array<null>(TIMBER_FROM - own.length).fill(null), ...timber];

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
