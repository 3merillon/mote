/**
 * WHY: builds shaders from the .wgsl files. Each is its own file plus common.wgsl, and a mistake is
 * reported with the file's own line number instead of a line in the glued text.
 */
import { mapConstants, mapped } from '../world/atlas.ts';
import { rulesText } from '../world/rules.ts';
import { groundConstants } from '../world/grounds.ts';
import type { Gpu } from './device.ts';

// The checks run on the development server. Leave their reference shaders out of a visitor's download.
const FILES = import.meta.env.DEV
    ? import.meta.glob<string>('../shaders/*.wgsl', { query: '?raw', import: 'default', eager: true })
    : import.meta.glob<string>(['../shaders/*.wgsl', '!../shaders/check-*.wgsl'], { query: '?raw', import: 'default', eager: true });

export function shaderText(file: string): string {
    const text = FILES[`../shaders/${file}.wgsl`];
    if (text === undefined) throw new Error(`no shader file ${file}.wgsl`);
    if (file === 'biome') return mapConstants + '\n' + shaderText(mapped ? 'earth' : 'earth-none') + '\n' + rulesText(mapped) + text;
    if (file === 'grounds') return groundConstants() + '\n' + text;
    return text;
}

export const COMMON = shaderText('common');

/** Shader modules and programs asked for and made, for the loading screen's bar. Nothing else reads it. */
export const compiling = { asked: 0, made: 0 };
export function counted<T>(making: Promise<T>): Promise<T> {
    compiling.asked++;
    return making.finally(() => { compiling.made++; });
}

const moduleCache = new WeakMap<GPUDevice, Map<string, { module: GPUShaderModule; read: Promise<void> }>>();

/**
 * A file may start with `//! uses a b`: those files go in front of it, after common.wgsl. `nearest` is the one of nearest64.wgsl
 * and nearest32.wgsl that the card can run; `top-hit` likewise picks top-hit64.wgsl or top-hit32.wgsl. `read` fails with its mistakes.
 */
function moduleOf(gpu: Gpu, file: string, enable: readonly string[] = [], change?: (text: string) => string): { module: GPUShaderModule; read: Promise<void> } {
    let byKey: Map<string, { module: GPUShaderModule; read: Promise<void> }> | undefined;
    let key = '';
    if (!change) {
        byKey = moduleCache.get(gpu.device);
        if (!byKey) { byKey = new Map(); moduleCache.set(gpu.device, byKey); }
        key = `${file}\0${gpu.atomics64 ? 64 : 32}\0${enable.join(',')}`;
        const cached = byKey.get(key);
        if (cached) return cached;
    }
    const own = change ? change(shaderText(file)) : shaderText(file);
    const bits = gpu.atomics64 ? 64 : 32;
    const listed = (/^\/\/! uses (.+)$/m.exec(own)?.[1]?.trim().split(/\s+/) ?? []).map((name) => (name === 'nearest' || name === 'top-hit' ? `${name}${bits}` : name));
    const uses = listed.flatMap((name) => (name === 'field' ? [name, 'biome', 'grounds'] : name === 'sun' && !own.includes('fn sun_row(') ? ['sun-row', name] : [name]));
    const needs = uses.includes('nearest64') || uses.includes('top-hit64') ? [...enable, 'atomic_vec2u_min_max'] : enable;
    const parts = [
        { name: 'enable', text: needs.map((name) => `enable ${name};\n`).join('') },
        ...['common', ...uses, file].map((name) => ({ name: `${name}.wgsl`, text: name === file ? own : shaderText(name) })),
    ];
    const module = gpu.device.createShaderModule({ label: file, code: parts.map((p) => p.text).join('') });
    const read = counted(module.getCompilationInfo()).then(({ messages }) => {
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

/** The module alone, once it is known to be sound: for those that make their own pipelines. */
export async function shaderModule(gpu: Gpu, file: string, enable: readonly string[] = []): Promise<GPUShaderModule> {
    const { module, read } = moduleOf(gpu, file, enable);
    await read;
    return module;
}

/**
 * A program is asked for in the same breath as its module. When it waited for word that the module was sound, it waited for
 * all modules of a start: the browser reads those one after the other before it answers, a quarter of a second. Should
 * both fail, the module says why.
 */
async function sound<P>(read: Promise<void>, making: Promise<P>): Promise<P> {
    const made = counted(making);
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

export async function computeProgram(gpu: Gpu, file: string, options: ComputeOptions = {}): Promise<GPUComputePipeline> {
    const { module, read } = moduleOf(gpu, file, options.enable, options.change);
    const entryPoint = options.entry ?? 'main';
    return sound(read, gpu.device.createComputePipelineAsync({
        label: `${file}.${entryPoint}`,
        layout: options.layout ?? 'auto',
        compute: { module, entryPoint, constants: { ...options.constants } },
    }));
}

/** What the triangle hardware draws, from the entry `corner` of a file: `rest` says how. */
export async function drawProgram(gpu: Gpu, file: string, enable: readonly string[], rest: (module: GPUShaderModule) => Partial<GPURenderPipelineDescriptor>): Promise<GPURenderPipeline> {
    const { module, read } = moduleOf(gpu, file, enable);
    return sound(read, gpu.device.createRenderPipelineAsync({
        label: file, layout: 'auto', vertex: { module, entryPoint: 'corner' }, ...rest(module),
    }));
}

/** Binds buffers and views in the order of their binding numbers; null skips a number the shader does not use. */
export function bind(gpu: Gpu, pipeline: GPUPipelineBase, ...resources: (GPUBuffer | GPUBufferBinding | GPUTextureView | GPUSampler | null)[]): GPUBindGroup {
    const entries: GPUBindGroupEntry[] = [];
    resources.forEach((resource, binding) => {
        if (resource === null) return;
        entries.push({ binding, resource: resource instanceof GPUBuffer ? { buffer: resource } : resource });
    });
    return gpu.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries });
}
