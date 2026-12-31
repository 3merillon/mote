/**
 * WHY: families of bricks and their fields are handed out and taken back by thousands of threads at once, and a change of the ground hands whole trees over from one brick to another. What goes wrong there shows
 * long after, somewhere else, and not every time. So the tree itself is asked, at the end of whatever has shaken it (check-tree.wgsl).
 */
import type { Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import { bind, computeProgram } from '../gpu/programs.ts';
import type { Ground } from '../world/ground.ts';
import { stepsOf } from '../world/shapes.ts';
import { count, must, read } from './tools.ts';

/** Every brick and its children must know each other, whatever was made and let go before. */
export async function treeHolds(gpu: Gpu, ground: Ground): Promise<string> {
    const program = await computeProgram(gpu, 'check-tree');
    const { STORAGE, COPY_SRC } = GPUBufferUsage;
    const tally = gpu.device.createBuffer({ size: 32, usage: STORAGE | COPY_SRC });
    const held = gpu.device.createBuffer({ size: ground.pageCount, usage: STORAGE });
    const encoder = gpu.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(program);
    pass.setBindGroup(0, bind(gpu, program, ground.ground!.nodes, tally, held, null, ground.pages));
    pass.dispatchWorkgroups(Math.ceil(ground.pageCount / 64));
    pass.end();
    gpu.device.queue.submit([encoder.finish()]);
    const [families, strangers, lost, twice, misled, bare, shared, astray] = new Uint32Array(await read(gpu, tally));
    for (const b of [tally, held]) b.destroy();
    const report = `${count(families!)} families; ${strangers} children that are another's, ${lost} bricks unknown to their parent, ${twice} families held twice, ${misled} parents that think wrongly of their children, ${bare} without the field that their grandchildren are made from, ${shared} fields held twice, ${astray} that lie elsewhere than their page says`;
    must(families! > 1000 && strangers === 0 && lost === 0 && twice === 0 && misled === 0 && bare === 0 && shared === 0 && astray === 0, report);
    return report;
}

/** Every free place of the store looks as if a brick of rock had been there last, `size` metres wide, with its corner at `at`. For the next bricks that must not matter (check-litter.wgsl). */
export async function litter(gpu: Gpu, frame: GPUBuffer, ground: Ground, at: Vec3, size: number): Promise<number> {
    const program = await computeProgram(gpu, 'check-litter'), { STORAGE, COPY_SRC, COPY_DST, UNIFORM } = GPUBufferUsage;
    const wanted = gpu.device.createBuffer({ size: 16, usage: UNIFORM | COPY_DST }), places = gpu.device.createBuffer({ size: 16, usage: STORAGE | COPY_SRC });
    gpu.device.queue.writeBuffer(wanted, 0, new Int32Array(stepsOf(at)));
    gpu.device.queue.writeBuffer(wanted, 12, new Float32Array([size]));
    const encoder = gpu.device.createCommandEncoder(), pass = encoder.beginComputePass();
    pass.setPipeline(program);
    pass.setBindGroup(0, bind(gpu, program, frame, ground.ground!.nodes, ground.pages, ground.table, wanted, places));
    pass.dispatchWorkgroups(Math.ceil(ground.pageCount / 64));
    pass.end();
    gpu.device.queue.submit([encoder.finish()]);
    const [free] = new Uint32Array(await read(gpu, places));
    for (const b of [wanted, places]) b.destroy();
    return free!;
}
