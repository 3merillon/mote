/**
 * WHY: two programs refine the ground. refine.wgsl does every brick there is; refine-plain.wgsl does the plain ones, most of those that are made in flight, with a sixth of the memory of a workgroup, and gives
 * back what turns out to need more. Whoever changes a formula in one and not in the other makes seams where the two meet. Fields that were kept are compared elsewhere (again.ts), but not those of the bricks that
 * get splats, nor what is kept of the land for these. So here both do the same bricks, the real ones of the store with the stones they were made with, and check-plain.wgsl counts what differs.
 */
import type { Gpu } from '../gpu/device.ts';
import { bind, computeProgram } from '../gpu/programs.ts';
import { FIELD_BYTES, MADE_BYTES, type Ground } from '../world/ground.ts';
import { refineElsewhere } from './again.ts';
import { LIST_BYTES } from './figures.ts';

const PART = 1024;      // nodes at a time
const TOLD = 24 + 32 * 8;       // `Told`, check-plain.wgsl

export interface Plainly { plain: number; given: number; field: number; land: number; landed: boolean; last: number; levels: [level: number, bricks: number, given: number][] }

/** Bricks the plain program took on, those it gave back, words that differ of the fields and of what is kept of the land, the last of these, whether anything was kept at all, and the first two for each level. */
export async function plainAsFull(gpu: Gpu, ground: Ground): Promise<Plainly> {
    const { device } = gpu;
    const { nodes, field, stock } = ground.ground!;
    const { STORAGE, COPY_SRC, COPY_DST, INDIRECT, UNIFORM, MAP_READ } = GPUBufferUsage;
    const own = (size: number, usage: number): GPUBuffer => device.createBuffer({ size, usage });
    const which = own(16, UNIFORM | COPY_DST), found = own(4, STORAGE), tally = own(192, STORAGE | COPY_SRC), nobody = own(48, STORAGE);
    const lists = own(PART * LIST_BYTES, STORAGE), order = own(16, STORAGE | INDIRECT | COPY_DST), told = own(TOLD, STORAGE | COPY_SRC);
    const [plainQ, fullQ] = [0, 1].map(() => own(16 + PART * 4, STORAGE | INDIRECT | COPY_DST)) as [GPUBuffer, GPUBuffer];
    const [fieldPlain, fieldFull] = [0, 1].map(() => own(PART * FIELD_BYTES, STORAGE)) as [GPUBuffer, GPUBuffer];
    const [madePlain, madeFull] = [0, 1].map(() => own(PART * MADE_BYTES, STORAGE | COPY_DST)) as [GPUBuffer, GPUBuffer];
    // Its fields go to a store of their own.
    const elsewhere = (text: string): string => {
        const changed = text.replace(/field\[(?=base_out|job\.target_)/g, 'fresh[').replace('\n@compute', '\n@group(0) @binding(9) var<storage, read_write> fresh : array<u32>;\n@compute');
        if (changed.split('fresh[').length < 6 || !changed.includes('> fresh :')) throw new Error('refine-plain.wgsl changed: the checks cannot make its fields elsewhere');
        return changed;
    };
    const [list, count, recall, full, route, plain, compare] = await Promise.all([
        computeProgram(gpu, 'check-again'), computeProgram(gpu, 'check-again', { entry: 'order' }), computeProgram(gpu, 'gather', { entry: 'recall' }), refineElsewhere(gpu, { KEEP_LAND: 1 }),
        computeProgram(gpu, 'refine-plain', { entry: 'route', constants: { ORDER_INDEX: 0 } }), computeProgram(gpu, 'refine-plain', { constants: { KEEP_LAND: 1 }, change: elsewhere }),
        computeProgram(gpu, 'check-plain', { constants: { MADE_WORDS: MADE_BYTES / 4 } }),
    ]);
    for (let first = 0; first < ground.pageCount; first += PART) {
        device.queue.writeBuffer(which, 0, new Uint32Array([first, PART, 0, 0]));
        for (const queue of [plainQ, fullQ]) device.queue.writeBuffer(queue, 0, new Uint32Array([0, 1, 1, 0]));
        const encoder = device.createCommandEncoder();
        const run = (label: string, steps: [GPUComputePipeline, GPUBindGroup, number | GPUBuffer][]): void => {
            const pass = encoder.beginComputePass({ label });
            for (const [program, group, size] of steps) {
                pass.setPipeline(program);
                pass.setBindGroup(0, group);
                if (typeof size === 'number') pass.dispatchWorkgroups(size); else pass.dispatchWorkgroupsIndirect(size, 0);
            }
            pass.end();
        };
        // A word that only one of the two writes would differ by chance from what the part before left there.
        for (const made of [madePlain, madeFull]) encoder.clearBuffer(made);
        run('bricks to make twice', [[list, bind(gpu, list, which, nodes, lists, tally, null, null, found, stock, null, nobody), PART / 64], [count, bind(gpu, count, null, null, null, tally, null, null, found), 1]]);
        encoder.copyBufferToBuffer(tally, 0, order, 0, 12);
        run('made by both', [
            [recall, bind(gpu, recall, lists, nodes, null, null, stock), order],
            [full, bind(gpu, full, lists, field, null, madeFull, fieldFull, null, ground.rockFigures), order],
            [route, bind(gpu, route, lists, null, order, null, plainQ, fullQ, null, null, ground.rockFigures), PART / 64],
            [plain, bind(gpu, plain, lists, field, null, madePlain, null, fullQ, plainQ, null, ground.rockFigures, fieldPlain), plainQ],
        ]);
        run('compared', [[compare, bind(gpu, compare, plainQ, fullQ, fieldPlain, fieldFull, madePlain, madeFull, told, lists), plainQ]]);
        device.queue.submit([encoder.finish()]);
        if (first % (PART * 64) === 0) await device.queue.onSubmittedWorkDone();
    }
    const back = own(TOLD, MAP_READ | COPY_DST);
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(told, 0, back, 0, TOLD);
    device.queue.submit([encoder.finish()]);
    await back.mapAsync(GPUMapMode.READ);
    const w = new Uint32Array(back.getMappedRange().slice(0));
    for (const buffer of [which, found, tally, nobody, lists, order, told, plainQ, fullQ, fieldPlain, fieldFull, madePlain, madeFull, back]) buffer.destroy();
    return { plain: w[0]!, given: w[1]!, field: w[2]!, land: w[3]!, last: w[4]!, landed: w[5] === 1,
        levels: [...Array(32).keys()].map((n): [number, number, number] => [n, w[6 + n]!, w[38 + n]!]).filter(([, n]) => n > 0) };
}
