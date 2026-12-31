/**
 * WHY: a rock lies in many bricks at once, and each of them works out for itself what several bites, some that spare rock and some that do not, have left of it. Where two of them disagree the rock stands open:
 * whoever looks at it sees into it, and through it. That hangs on the order of the bites, on what a brick may forget of them, and on where the rock lies in its bricks. So rocks are taken one after another here, dug
 * at by all three settings in no particular order, buried and dug out again, and looked at from all round (check-through.wgsl).
 */
import type { Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import { constant } from '../gpu/layout.ts';
import { bind, computeProgram, shaderText } from '../gpu/programs.ts';
import { dot, minus, plus, times, unit } from '../vectors.ts';
import type { Ground } from '../world/ground.ts';
import type { Edit } from '../world/shapes.ts';
import { TAKES } from '../world/spade.ts';
import type { Tools } from './light.ts';
import { dice, pause, read } from './tools.ts';

const HEAD = 16, PLACES = constant(shaderText('check-through'), 'PLACES');
export interface Through { asked: number; holes: number; sky: number; worst: number; marks: Float32Array }

/** Asks the bricks in the store: `entry` of check-through.wgsl, with its two numbers. */
async function ask(gpu: Gpu, renderer: Renderer, ground: Ground, entry: 'main' | 'rocks', one: number, two: number): Promise<Through> {
    const program = await computeProgram(gpu, 'check-through', { entry }), { STORAGE, COPY_SRC, UNIFORM, COPY_DST } = GPUBufferUsage, { device } = gpu, { nodes, field, stock } = ground.ground!;
    const tally = device.createBuffer({ size: HEAD + 16 * PLACES, usage: STORAGE | COPY_SRC }), told = device.createBuffer({ size: 16, usage: UNIFORM | COPY_DST });
    device.queue.writeBuffer(told, 0, new Float32Array([one, two, 0, 0]));
    const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass(), rays = entry === 'main';
    pass.setPipeline(program);
    pass.setBindGroup(0, bind(gpu, program, renderer.uniform, nodes, rays ? field : null, rays ? renderer.smoothed!.createView() : null, tally, rays ? null : stock, told));
    if (rays) pass.dispatchWorkgroups(Math.ceil(renderer.width / 16), Math.ceil(renderer.height / 16));
    else pass.dispatchWorkgroups(Math.ceil(ground.pageCount / 64));
    pass.end();
    device.queue.submit([encoder.finish()]);
    const back = await read(gpu, tally), [asked, holes, worst, sky] = new Uint32Array(back, 0, 4);
    for (const b of [tally, told]) b.destroy();
    return { asked: asked!, holes: holes!, sky: sky!, worst: worst! / 1000, marks: new Float32Array(back, HEAD, 4 * Math.min(holes!, PLACES)) };
}
/** Of the frame just drawn: rays that go through what is solid, no further off than `reach` metres. In `marks` of each: the pixel, how far in it was solid, and what is seen there. */
export const through = (gpu: Gpu, renderer: Renderer, ground: Ground, reach = 1e9): Promise<Through> => ask(gpu, renderer, ground, 'main', renderer.deep, reach);
/** The rocks round the eye, the largest first. */
export async function rocksRound(gpu: Gpu, renderer: Renderer, ground: Ground, eye: Vec3, reach: number, least: number): Promise<{ at: Vec3; radius: number }[]> {
    const { marks } = await ask(gpu, renderer, ground, 'rocks', reach, least);
    return Array.from({ length: marks.length / 4 }, (_, i) => ({ at: plus(eye, 1, [marks[4 * i]!, marks[4 * i + 1]!, marks[4 * i + 2]!]), radius: marks[4 * i + 3]! })).sort((a, b) => b.radius - a.radius || a.at[0] - b.at[0]);
}

const PASTURE: Vec3 = [0.5583581, -0.1855888, -0.8085748];
const ROCKS = 5, BITES = 8, VIEWS = 6;
const SPADES = [0, 0, TAKES.ground, TAKES.ground, TAKES.soft, null] as const;       // null: ground is heaped up

export async function boulderChecks(t: Tools): Promise<void> {
    const { gpu, ground, renderer, camera, check, must, stand, settle, idle } = t, { edits } = ground, { moving } = renderer;
    const swapped = async (): Promise<void> => {
        for (let frames = 0; edits.busy; frames++) {
            if (frames > 3000) throw new Error('a bite never came into the picture');
            renderer.frame(camera.view(), null);
            await idle();
            await pause(1);
        }
    };
    try {
        renderer.moving = false;
        await check('A rock that was dug at in every way has no holes in it', async () => {
            const next = dice(4), wrong: string[] = [];
            const any = (): Vec3 => { for (;;) { const v: Vec3 = [2 * next() - 1, 2 * next() - 1, 2 * next() - 1], long = Math.hypot(...v); if (long > 0.1 && long < 1) return times(v, 1 / long); } };
            await stand(PASTURE, 2, 0, -0.3);
            await settle();
            const up = unit(camera.eye), start = plus(camera.eye, -2, up), all = (await rocksRound(gpu, renderer, ground, camera.eye, 40, 0.4)).slice(0, 40);
            must(all.length >= 3 * ROCKS, `only ${all.length} rocks lie there`);
            let asked = 0, holes = 0;
            for (let rock = 0; rock < ROCKS; rock++) {
                const { at, radius } = all[Math.floor(all.length * (rock + next()) / ROCKS)]!, did: string[] = [];
                const from = async (way: Vec3): Promise<void> => { const eye = plus(at, 2.6 * radius, way); camera.look(eye, at); await settle(); };
                await from(unit(plus(any(), 1.2, up)));
                for (let k = 0; k < BITES; k++) {
                    const hold = SPADES[Math.floor(next() * SPADES.length)]!, size = radius * 0.3 * 7 ** next();
                    const middle = plus(at, radius * (0.2 + 1.1 * next()) + (next() < 0.5 ? 0.7 * size : 0), any());
                    const bite: Edit = { at: middle, radius: size, rough: 0.2, seed: Math.floor(next() * 65536), ground: hold === null, hold: hold ?? 0, deep: Math.max(0, dot(minus(start, middle), up)) };
                    edits.add([bite]);
                    did.push(`${hold ?? 'heap'} ${(size / radius).toFixed(2)}`);
                    if (next() < 0.7) await swapped();
                }
                await swapped();
                for (let k = 0; k < VIEWS; k++) {
                    const way = any();
                    await from(unit(plus(way, Math.max(0, 0.3 - dot(way, up)), up)));
                    const told = await through(gpu, renderer, ground, 12 * radius);
                    asked += told.asked;
                    holes += told.holes;
                    if (told.holes > FEW) wrong.push(`${told.holes} in rock ${rock} of ${radius.toFixed(2)} m, up to ${told.worst.toFixed(2)} m too deep, after ${did.join(', ')}`);
                }
                ground.shaped(new ArrayBuffer(0));
                await settle();
            }
            const report = `${asked} rays at ${ROCKS} rocks: ${holes} go through what is solid${wrong.length ? `: ${wrong.join('; ')}` : ''}`;
            must(asked > 1e6, `${report}: it proves nothing`);
            must(wrong.length === 0, report);
            return report;
        });
    } finally {
        renderer.moving = moving;
        ground.shaped(new ArrayBuffer(0));
        await settle();
    }
}
/** Pixels of a picture where a ray may slip past the very edge of a rock. */
const FEW = 24;
