/**
 * WHY: a finer brick is made only where the one above it expects a face, and the wood of the World Tree moves further from one level to the next than land does (`WOOD_MOVES`, wood.wgsl). When it was given no more room than land, limbs
 * ended straight at the edge of a brick, with the sky behind them. Most of that could be seen from a few places only, so places close to the limbs are asked instead (check-wood.wgsl).
 */
import { constant } from '../gpu/layout.ts';
import { bind, computeProgram, shaderText } from '../gpu/programs.ts';
import type { Tools } from './light.ts';
import { count, must, read } from './tools.ts';

const GROUPS = 4096;            // of 64 threads with up to four places each
const LEVELS = 14, WORDS = 5;

export async function limbChecks({ gpu, ground, check }: Tools): Promise<void> {
    if (ground.timber.length === 0) return;
    await check('No limb of the World Tree moves out of the bricks that are made for it', async () => {
        const program = await computeProgram(gpu, 'check-wood'), { STORAGE, COPY_SRC, UNIFORM, COPY_DST } = GPUBufferUsage, emit = shaderText('emit');
        const tally = gpu.device.createBuffer({ size: 4 * WORDS * LEVELS, usage: STORAGE | COPY_SRC }), land = gpu.device.createBuffer({ size: 16, usage: UNIFORM | COPY_DST });
        gpu.device.queue.writeBuffer(land, 0, new Float32Array([constant(emit, 'BAND'), constant(emit, 'STANDS'), 0, 0]));
        const encoder = gpu.device.createCommandEncoder(), pass = encoder.beginComputePass();
        pass.setPipeline(program);
        pass.setBindGroup(0, bind(gpu, program, null, tally, land, ...Array<null>(9).fill(null), ...ground.wood, ...ground.timber.slice(1, 2)));
        pass.dispatchWorkgroups(GROUPS);
        pass.end();
        gpu.device.queue.submit([encoder.finish()]);
        const u = new Uint32Array(await read(gpu, tally)), said: string[] = [];
        for (const b of [tally, land]) b.destroy();
        let crossed = 0, beyond = 0;
        for (let level = 0; level < LEVELS; level++) {
            const [asked, over, off, in_, out] = u.subarray(WORDS * level);
            if (!asked) continue;
            crossed += over!;
            beyond += off!;
            said.push(`level ${level} ${(in_! / 1000).toFixed(2)} in and ${(out! / 1000).toFixed(2)} out`);
        }
        const report = `${count(crossed)} times a place is wood in one level and air in a finer one, ${count(beyond)} of them further from the face than bricks reach; cells at most: ${said.join(', ')}`;
        must(crossed > 1e5 && beyond === 0, report);
        return report;
    });
}
