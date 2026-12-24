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

/** Shader modules and compute pipelines asked for and made, for the loading screen's bar. Nothing else reads it. */
export const compiling = { asked: 0, made: 0 };
export function counted<T>(making: Promise<T>): Promise<T> {
    compiling.asked++;
    return making.finally(() => { compiling.made++; });
}

/** A file may start with `//! uses a b`: those files go in front of it, after common.wgsl. */
export async function shaderModule(gpu: Gpu, file: string, enable: readonly string[] = [], change = (text: string): string => text): Promise<GPUShaderModule> {
    const own = change(shaderText(file));
    const uses = /^\/\/! uses (.+)$/m.exec(own)?.[1]?.trim().split(/\s+/) ?? [];
    const parts = [
        { name: 'enable', text: enable.map((name) => `enable ${name};\n`).join('') },
        ...['common', ...uses.flatMap(name => name === 'field' ? [name, 'biome', 'grounds'] : [name]), file].map((name) => ({ name: `${name}.wgsl`, text: name === file ? own : shaderText(name) })),
    ];
    const module = gpu.device.createShaderModule({ label: file, code: parts.map((p) => p.text).join('') });
    const { messages } = await counted(module.getCompilationInfo());
    const bad = messages.filter((m) => m.type === 'error');
    if (bad.length > 0) {
        throw new Error(bad.map((m) => {
            let line = m.lineNum;
            for (const part of parts) {
                const lines = part.text.split('\n').length - 1;
                if (line <= lines) return `${part.name}:${line}:${m.linePos} ${m.message}`;
                line -= lines;
            }
            return m.message;
        }).join('\n'));
    }
    return module;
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
    const module = await shaderModule(gpu, file, options.enable, options.change);
    const entryPoint = options.entry ?? 'main';
    return counted(gpu.device.createComputePipelineAsync({
        label: `${file}.${entryPoint}`,
        layout: options.layout ?? 'auto',
        compute: { module, entryPoint, constants: { ...options.constants } },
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
