/**
 * WHY: the programs that work on what was dug, in one place: a ground asks for them when it is built, and every piece that breaks out of it uses the same ones again.
 */
import type { Gpu } from '../gpu/device.ts';
import { constant } from '../gpu/layout.ts';
import { computeProgram, shaderText } from '../gpu/programs.ts';

/** The bricks that are made in a frame, in the order in which it makes them: src/world/ground.ts. */
export type Kind = 'again' | 'splits' | 'kids';
export interface EditPrograms { file: GPUComputePipeline; find: GPUComputePipeline; sift: Record<Exclude<Kind, 'again'>, GPUComputePipeline>; tidy: GPUComputePipeline; cover: GPUComputePipeline; used: GPUComputePipeline; few: GPUComputePipeline; crowd: readonly GPUComputePipeline[]; pick: GPUComputePipeline; judge: GPUComputePipeline }
/** The steps of edit-crowd.wgsl. */
const CROWD_STEPS = ['main', 'work', 'finish'] as const;
export async function editPrograms(gpu: Gpu): Promise<EditPrograms> {
    const sift = (part: number): Promise<GPUComputePipeline> => computeProgram(gpu, 'edit-sift', { constants: { PART: part } });
    const thin = (entry: string): Promise<GPUComputePipeline> => computeProgram(gpu, 'edit-thin', { entry });
    const [file, find, kids, splits, tidy, cover, used, few, crowd, pick, judge] = await Promise.all([
        computeProgram(gpu, 'edit-file'), computeProgram(gpu, 'edit-find'), sift(0), sift(constant(shaderText('forest'), 'SPLITS_PART')),
        computeProgram(gpu, 'edit-tidy'), computeProgram(gpu, 'edit-tidy', { entry: 'cover' }), computeProgram(gpu, 'edit-tidy', { entry: 'mark_used' }),
        computeProgram(gpu, 'edit-few'), Promise.all(CROWD_STEPS.map((entry) => computeProgram(gpu, 'edit-crowd', { entry }))), thin('pick'), thin('judge'),
    ]);
    return { file, find, sift: { kids, splits }, tidy, cover, used, few, crowd, pick, judge };
}
