/**
 * WHY: the programs a frame of the ground needs, and the order in which they are asked for: the picture waits for the last of them.
 */
import type { Gpu } from './device.ts';
import { WORK_BYTES } from './frame-answers.ts';
import { structLayout } from './layout.ts';
import { COMMON, computeProgram, drawProgram } from './programs.ts';

/** The two that make ground: a start asks for them before all others. */
export type BuildPrograms = Readonly<Record<'finish' | 'feet', GPUComputePipeline>>;
export interface Programs {
    readonly empty: GPUComputePipeline;
    readonly finish: GPUComputePipeline;
    readonly hull: GPURenderPipeline;
    readonly shrink: GPUComputePipeline;
    readonly pick: GPUComputePipeline;
    readonly picked: GPUComputePipeline;
    readonly splat: GPUComputePipeline;
    readonly wide: GPURenderPipeline;
    readonly ties: GPUComputePipeline | null;
    readonly shade: GPUComputePipeline;
    readonly density: GPUComputePipeline;
    readonly cones: GPUComputePipeline;
    readonly snow: GPUComputePipeline;
    readonly filter: GPUComputePipeline;
    readonly feet: GPUComputePipeline;
    readonly present: GPURenderPipeline;
}

export async function loadPrograms(gpu: Gpu, format: GPUTextureFormat, first: Promise<BuildPrograms>): Promise<Programs> {
    if (structLayout(COMMON, 'Work').size !== WORK_BYTES) throw new Error('the Work record changed size');
    const [{ finish, feet }, shade, empty, hull, shrink, pick, picked, splat, wide, ties, filter, present, snow, density, cones] = await Promise.all([
        first,
        computeProgram(gpu, 'shade'),
        computeProgram(gpu, 'empty'),
        drawProgram(gpu, 'hull', [], () => ({ depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' } })),
        computeProgram(gpu, 'behind', { entry: 'shrink' }),
        computeProgram(gpu, 'behind', { entry: 'pick' }),
        computeProgram(gpu, 'behind', { entry: 'finish' }),
        computeProgram(gpu, 'splat'),
        drawProgram(gpu, 'wide', [], (module) => ({
            fragment: { module, entryPoint: 'show', targets: [] },
            // No test: a disc leans, and its corner's depth says nothing. The shader asks the hull itself.
            depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'always' },
        })),
        gpu.atomics64 ? null : computeProgram(gpu, 'ties'),
        computeProgram(gpu, 'filter'),
        drawProgram(gpu, 'present', [], (module) => ({ fragment: { module, entryPoint: 'show', targets: [{ format }] } })),
        computeProgram(gpu, 'snow-find'),
        computeProgram(gpu, 'sky-density'), computeProgram(gpu, 'sky-cones'),
    ]);
    return { empty, finish, hull, shrink, pick, picked, splat, wide, ties, shade, snow, filter, feet, present, density, cones };
}
