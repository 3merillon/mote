/**
 * WHY: a change makes only some bricks anew, and the others stay as they are. If one of those that stay is not what it would be if it were made now, the ground is torn open where it meets one that was made: at the trunk of the
 * World Tree a hole of 14 m opened a slit 19 m beside it (`same_eighths`, choose.wgsl, and prints.wgsl). No picture tells of that for certain, for from most sides such a slit is hidden. So the bricks themselves are held against
 * each other, along the face that two of them share (check-border.wgsl): after digs in the steep wood of the tree, and after digs in rock, which goes by how the ground faces.
 */
import type { Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import { bind, computeProgram } from '../gpu/programs.ts';
import { plus, unit } from '../vectors.ts';
import type { Ground } from '../world/ground.ts';
import type { Edit } from '../world/shapes.ts';
import { TAKES } from '../world/spade.ts';
import type { Tools } from './light.ts';
import { count, dice, must, pause, read } from './tools.ts';

/** The hole at the trunk, from where it was dug, and the place where the slit was. */
const HOLE: Edit = { at: [6459536.082, -1751.258, 964.66], radius: 14.407, rough: 0.2, hold: TAKES.soft, seed: 26692, deep: -0.39 };
const BARK_EYE: Vec3 = [6459539.459, -1718.734, 946.745], SLIT: Vec3 = [6459500, -1741, 959];
/** Two bites in a hillside, and from where they were seen. They turned rock that they did not touch, by how the ground faced at the corners of its bricks. */
const HILL_EYE: Vec3 = [161075.532, 2690666.009, -5775776.014], HILL_DIGS: readonly Edit[] = [
    { at: [161011.882, 2690655.972, -5775597.332], radius: 126.63, rough: 0.2, hold: TAKES.ground, seed: 13839, deep: 0 },
    { at: [160945.719, 2690808.481, -5775615.133], radius: 64.253, rough: 0.2, hold: TAKES.soft, seed: 60143, deep: 0 },
];
/** And others in the land, so many metres wide, each followed by so many close by. */
const DIGS = 4, LEAST = 150, MOST = 2500, BITES = 4, ABOVE = 10;
/** The finest level that is asked in the land. In the finer ones there are boulders, and a few of those lie on a guess of the ground beside their brick (`below`, gather.wgsl). On the bark there are none. */
const ROCK_TO = 17, BARK_TO = 31;

export interface Borders { asked: number; off: number; bricks: number; worst: number; first: string }

/** Have all bricks side by side the same ground on the face between them? `off`: corners of cells where they have not. */
export async function bordersMeet(gpu: Gpu, ground: Ground, to: number): Promise<Borders> {
    const program = await computeProgram(gpu, 'check-border'), { STORAGE, COPY_SRC, UNIFORM, COPY_DST } = GPUBufferUsage, { nodes, field } = ground.ground!;
    const tally = gpu.device.createBuffer({ size: 16 + 64 * 32, usage: STORAGE | COPY_SRC }), told = gpu.device.createBuffer({ size: 16, usage: UNIFORM | COPY_DST });
    gpu.device.queue.writeBuffer(told, 0, new Uint32Array([to, 0, 0, 0]));
    const encoder = gpu.device.createCommandEncoder(), pass = encoder.beginComputePass();
    pass.setPipeline(program);
    pass.setBindGroup(0, bind(gpu, program, null, nodes, field, tally, told));
    pass.dispatchWorkgroups(Math.ceil(3 * ground.pageCount / 64));
    pass.end();
    gpu.device.queue.submit([encoder.finish()]);
    const u = new Uint32Array(await read(gpu, tally)), i = new Int32Array(u.buffer), f = new Float32Array(u.buffer);
    for (const b of [tally, told]) b.destroy();
    return {
        asked: u[0]!, off: u[1]!, bricks: u[2]!, worst: u[3]! / 1000,
        first: u[2]! ? `the one at ${i[4]} ${i[5]} ${i[6]} of level ${u[7]} and the next one along ${'xyz'[u[8]!]}, ${f[9]!.toFixed(2)} and ${f[10]!.toFixed(2)} cells` : '',
    };
}
const bordersText = ({ off, bricks, worst, first }: Borders): string => `${count(off)} corners of ${bricks} bricks, by ${worst.toFixed(2)} cells at most, one of them ${first}`;

export async function borderChecks(t: Tools): Promise<void> {
    const { gpu, ground, renderer, camera, check, stand, settle, idle } = t, { edits } = ground, { moving, deep } = renderer, { flight } = camera;
    const dug = async (edit: Edit): Promise<void> => {
        edits.add([edit]);
        for (let frames = 0; edits.busy; frames++) {
            if (frames > 3000) throw new Error('a dig never came into the picture');
            renderer.frame(camera.view(), null);
            await idle();
            await pause(1);
        }
    };
    const run = async (name: string, least: number, work: (ask: (where: string, to: number) => Promise<void>) => Promise<string>): Promise<void> => check(name, async () => {
        let asked = 0;
        const wrong: string[] = [];
        ground.shaped(new ArrayBuffer(0));
        const what = await work(async (where, to) => {
            await settle();
            const borders = await bordersMeet(gpu, ground, to);
            asked += borders.asked;
            if (borders.off > 0) wrong.push(`${where}, ${bordersText(borders)}`);
        });
        const report = `${what}: ${count(asked)} corners that two bricks share, ${wrong.length ? `and not the same ground in both at ${wrong.join('; ')}` : 'and in both the same ground'}`;
        must(asked > least, `${report}: it proves nothing`);
        must(wrong.length === 0, report);
        return report;
    });
    try {
        renderer.moving = false;
        camera.flight = 'free';
        renderer.resize(1280, 720);
        renderer.deep = 2620;
        if (ground.timber.length > 0) await run('A hole in the World Tree leaves no slit in the bark beside it', 1e5, async (ask) => {
            camera.look(BARK_EYE, HOLE.at);
            await ask('before', BARK_TO);
            await dug(HOLE);
            await ask('after the dig', BARK_TO);
            camera.look(plus(SLIT, 0.3, plus(BARK_EYE, -1, SLIT)), SLIT);
            await ask('close by', BARK_TO);
            return 'one hole, three pictures';
        });
        await run('A dig in rock leaves no step where the ground begins that it did not touch', 1e5, async (ask) => {
            camera.look(HILL_EYE, HILL_DIGS[0]!.at);
            await settle();
            for (const dig of HILL_DIGS) await dug(dig);
            await ask('the hillside', ROCK_TO);
            const next = dice(611), way = (): Vec3 => unit([next() - 0.5, next() - 0.5, next() - 0.5]);
            for (let k = 0; k < DIGS; k++) {
                const up = way(), wide = LEAST * (MOST / LEAST) ** ((k + next()) / DIGS);
                ground.shaped(new ArrayBuffer(0));
                await stand(up, ABOVE, 0, -0.3);
                const middle = plus(camera.eye, -ABOVE, up);
                camera.look(plus(middle, 1.5 * wide, unit(plus(up, 0.5, way()))), middle);
                await settle();
                for (let n = 0; n < BITES; n++) await dug({ at: plus(middle, n ? 1.5 * wide * next() : 0, way()), radius: wide * (n ? 0.3 + 0.7 * next() : 1), rough: 0.2, hold: [TAKES.ground, TAKES.soft, TAKES.all][(k + n) % 3]!, seed: Math.floor(65536 * next()), deep: 0 });
                await ask(`dig ${k}, ${wide.toFixed(0)} m wide`, ROCK_TO);
            }
            return `A hillside, and ${DIGS} places with ${BITES} digs in each`;
        });
    } finally {
        ground.shaped(new ArrayBuffer(0));
        renderer.moving = moving;
        renderer.deep = deep;
        renderer.resize(800, 450);
        camera.flight = flight;
        await settle();
    }
}
