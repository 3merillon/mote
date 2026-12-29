/** WHY: bricks that touch must have the same ground where they touch (check-meet.wgsl): of every two of one level that both keep a field, the layers they share are compared. */
import type { Gpu } from '../gpu/device.ts';
import { bind, computeProgram } from '../gpu/programs.ts';
import type { Ground } from '../world/ground.ts';
import { read } from './tools.ts';

const NONE = 0xffffffff, WORDS = 12, BUILT = 1;     // of a node, forest.wgsl
export interface Apart { step: number; level: number; at: [number, number, number]; along: number; weight: number }

/** The pairs compared, and of those that differ by more than `least` cells each one, widest first. */
export async function apart(gpu: Gpu, ground: Ground, least: number): Promise<{ pairs: number; each: Apart[] }> {
    const { device } = gpu, { nodes, field } = ground.ground!;
    const n = new Uint32Array(await read(gpu, nodes)), at = new Int32Array(n.buffer), by = new Map<string, number>();
    const kept = (e: number): boolean => (n[e * WORDS + 7]! & BUILT) !== 0 && n[e * WORDS + 6] !== NONE;
    for (let e = 0; e < n.length / WORDS; e++) if (kept(e)) by.set(`${n[e * WORDS + 3]} ${at[e * WORDS]} ${at[e * WORDS + 1]} ${at[e * WORDS + 2]}`, e);
    const pairs: number[] = [];
    for (const [, e] of by) for (let along = 0; along < 3; along++) {
        const q = [0, 1, 2].map((k) => at[e * WORDS + k]! + (k === along ? 1 : 0));
        const other = by.get(`${n[e * WORDS + 3]} ${q.join(' ')}`);
        if (other !== undefined) pairs.push(n[e * WORDS + 6]!, n[other * WORDS + 6]!, along, e);
    }
    const count = pairs.length / 4, { STORAGE, COPY_DST, COPY_SRC } = GPUBufferUsage, PART = 65535 * 64;
    if (count === 0 || count > PART) return { pairs: count, each: [] };
    const asked = device.createBuffer({ size: count * 16, usage: STORAGE | COPY_DST }), told = device.createBuffer({ size: count * 8, usage: STORAGE | COPY_SRC });
    device.queue.writeBuffer(asked, 0, new Uint32Array(pairs));
    const program = await computeProgram(gpu, 'check-meet'), encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
    pass.setPipeline(program);
    pass.setBindGroup(0, bind(gpu, program, asked, field, told));
    pass.dispatchWorkgroups(Math.ceil(count / 64));
    pass.end();
    device.queue.submit([encoder.finish()]);
    const back = await read(gpu, told), most = new Float32Array(back), where = new Uint32Array(back);
    asked.destroy(); told.destroy();
    const each: Apart[] = [];
    for (let i = 0; i < count; i++) {
        if (!(most[2 * i]! > least)) continue;
        const e = pairs[4 * i + 3]!;
        each.push({ step: most[2 * i]!, level: n[e * WORDS + 3]!, at: [at[e * WORDS]!, at[e * WORDS + 1]!, at[e * WORDS + 2]!], along: pairs[4 * i + 2]!, weight: where[2 * i + 1]! });
    }
    return { pairs: count, each: each.sort((a, b) => b.step - a.step) };
}
