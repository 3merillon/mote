/**
 * WHY: a brick is made only where the one above it expects a surface. If a hole's face goes further from one level to the next than anybody reckoned with, it runs into bricks that were never made: nothing is drawn there, and in
 * the wall of a crater stands a piece of sky. No field and no exact picture tells, for such a brick has no field, and says that it is rock. So first the sum is asked that all of them go by (check-moves.wgsl): in shapes of every
 * size and hardness no level may find the face further off than the one before looks for it. Then the ground itself (check-faces.wgsl): whoever is left out has to be what the bricks beside it say that it is.
 */
import type { Vec3 } from '../camera.ts';
import { bind, computeProgram, withTimber } from '../gpu/programs.ts';
import type { Gpu } from '../gpu/device.ts';
import { RADIUS, type Ground } from '../world/ground.ts';
import { LEAST_RADIUS, MOST_RADIUS, SHAPE_BYTES, packed, read as readShape, type Edit } from '../world/shapes.ts';
import { TAKES } from '../world/spade.ts';
import { plus, times, unit } from '../vectors.ts';
import type { Tools } from './light.ts';
import { openTwins } from './again.ts';
import { count, dice, must, pause, read } from './tools.ts';

/** Two bites that take nothing but soft ground, at the foot of the World Tree, and an eye in the hole they leave. In its wall one brick of 8 km was missing: the face went 8.5 km from one level to the next. */
const CRATER: readonly Edit[] = [
    { at: [6377412.402, -15552.555, -160245.066], radius: 99409.484, rough: 0.2, hold: TAKES.soft, seed: 26604, deep: -8120 },
    { at: [6378619.105, -87058.301, -126258.289], radius: 72698.01, rough: 0.2, hold: TAKES.soft, seed: 6394, deep: -8180 },
];
const CRATER_EYE: Vec3 = [6315848.19, -47752.7, -186417.8], CRATER_AHEAD: Vec3 = [-0.16236, -0.545851, -0.822001];

/**
 * And some that go wrong in other ways, by their number: of up to three bites of one hardness, some round the World Tree. One of 130 m and one of 490 m lost their lumps in the wall as that crater did, by sixty cells. In the one of
 * 19 km a root runs through the wall like a slot: no cell saw it that was wider, and the first level that did opened all of it, into bricks that nobody had made.
 */
const HOLES = [1, 3, 8, 20] as const;
function holeOf(k: number): { bites: Edit[]; eye: Vec3; gaze: Vec3 } {
    const next = dice(977 * k + 5), way = (): Vec3 => unit([next() - 0.5, next() - 0.5, next() - 0.5]);
    const wide = 40 * (3e5 / 40) ** ((k % 12 + next()) / 12), hold = [TAKES.soft, TAKES.ground, TAKES.soft, TAKES.all][(k >> 1) % 4]!, up = k % 2 === 0 ? unit(plus([RADIUS, 0, 0], 0.8 * TREE * next(), way())) : way();
    const bites = Array.from({ length: 1 + k % 3 }, (_, n): Edit => {
        const over = unit(plus(up, n ? 0.6 * wide / RADIUS : 0, way())), radius = n ? wide * (0.6 + 0.5 * next()) : wide, deep = radius * (1.3 * next() - 0.1);
        return { at: times(over, RADIUS - deep), radius, rough: radius > 1e5 ? 0.06 : 0.2, hold, seed: Math.floor(65536 * next()), deep };
    });
    return { bites, eye: [...bites[0]!.at], gaze: way() };
}

/** One pit, and so many small bites in the air of it. Where one of them begins no face comes near: each of the bricks there stands alone, and its field is made again from its parent's. */
const PIT_AT: Vec3 = unit([0.55, -0.2, -0.8]), PIT = 6000, BITES = 63, DIGS = 4, FRAMES = 150;
const bitten = (next: () => number): Edit[] => {
    const way = (): Vec3 => unit([next() - 0.5, next() - 0.5, next() - 0.5]), middle = times(PIT_AT, RADIUS - 1000), one = (at: Vec3, radius: number): Edit => ({ at, radius, rough: 0.2, hold: TAKES.all, seed: Math.floor(65536 * next()), deep: 1000 });
    return [one(middle, PIT), ...Array.from({ length: BITES }, () => one(plus(middle, 0.6 * PIT * next(), way()), 90 * 5 ** next()))];
};

const SHAPES = 1536;
/** Metres round the foot of the World Tree where every level works in every shape: `grows_back`, edits.wgsl. */
const TREE = 2e5;

export interface Place { at: [number, number, number]; level: number; beside: [number, number, number]; finer: number; off: number; node: number; asks: number; solid: boolean; side: number; corner: number }
export interface Faces { asked: number; wrong: number; bricks: number; worst: number; near: number[]; places: Place[] }

/** Is every brick that draws nothing what those beside it say? `wrong`: corners of cells where one of them is more than a cell from that. */
export async function facesHold(gpu: Gpu, ground: Ground): Promise<Faces> {
    const program = await computeProgram(gpu, 'check-faces'), { STORAGE, COPY_SRC } = GPUBufferUsage, PLACES = 64, HEAD = 8, WORDS = 12;
    const tally = gpu.device.createBuffer({ size: 4 * (HEAD + PLACES * WORDS), usage: STORAGE | COPY_SRC }), { nodes, field } = ground.ground!;
    const encoder = gpu.device.createCommandEncoder(), pass = encoder.beginComputePass();
    pass.setPipeline(program);
    pass.setBindGroup(0, bind(gpu, program, null, nodes, field, ground.pages, tally));
    pass.dispatchWorkgroups(6 * 65536 / 64, Math.ceil(ground.pageCount / 65536));
    pass.end();
    gpu.device.queue.submit([encoder.finish()]);
    const u = new Uint32Array(await read(gpu, tally)), i = new Int32Array(u.buffer), f = new Float32Array(u.buffer);
    tally.destroy();
    const places = Array.from({ length: Math.min(PLACES, u[2]!) }, (_, k): Place => {
        const o = HEAD + k * WORDS;
        return { at: [i[o]!, i[o + 1]!, i[o + 2]!], level: u[o + 3]!, beside: [i[o + 4]!, i[o + 5]!, i[o + 6]!], finer: u[o + 7]!, off: f[o + 8]!, node: u[o + 9]!, asks: u[o + 10]!, solid: (u[o + 11]! & 1) === 1, side: (u[o + 11]! >> 1) & 7, corner: u[o + 11]! >> 4 };
    });
    return { asked: u[0]!, wrong: u[1]!, bricks: u[2]!, worst: u[3]! / 1000, near: [...u.subarray(4, 8)], places: places.sort((a, b) => b.off - a.off) };
}

export const facesText = ({ asked, wrong, bricks, worst, near, places }: Faces): string => {
    const [first] = places;
    return `${count(asked)} places beside bricks that draw nothing, ${count(wrong)} of them on ${bricks} sides know better, by ${worst.toFixed(2)} cells at most (${near.map(count).join(', ')} by quarters of a cell)`
        + (first ? `; first the one at ${first.at.join(' ')} of level ${first.level}, which says it is ${first.solid ? 'rock' : 'air'}, and ${first.beside.join(' ')} of level ${first.finer} beside it does not` : '');
};

export async function faceChecks(t: Tools): Promise<void> {
    const { gpu, ground, renderer, camera, check, settle, idle } = t;
    await check('No level finds the face of a hole further off than the one before looks for it', async () => {
        const next = dice(41), way = (): Vec3 => unit([next() - 0.5, next() - 0.5, next() - 0.5]), { STORAGE, COPY_SRC, COPY_DST } = GPUBufferUsage;
        const some: Edit[] = Array.from({ length: SHAPES }, (_, k) => {
            const radius = LEAST_RADIUS * (MOST_RADIUS / LEAST_RADIUS) ** next(), up = k % 3 === 0 ? unit(plus([RADIUS, 0, 0], TREE * next(), way())) : way(), deep = radius * (1.6 * next() - 0.6);
            const stroke = k % 4 === 0 ? { to: times(way(), 5 * radius * next()), end: radius * (0.4 + 0.6 * next()) } : {};
            return { at: times(up, RADIUS - deep), radius, ...stroke, rough: k % 5 === 0 ? 0.5 * next() : radius > 1e5 ? 0.06 : 0.2, hold: Object.values(TAKES)[(k >> 2) % 3]!, ground: k % 11 === 0, seed: k, deep };
        });
        const bytes = packed([...CRATER, ...some]), shapes = gpu.device.createBuffer({ size: bytes.byteLength, usage: STORAGE | COPY_DST }), tally = gpu.device.createBuffer({ size: 24, usage: STORAGE | COPY_SRC });
        gpu.device.queue.writeBuffer(shapes, 0, bytes);
        const program = await computeProgram(gpu, 'check-moves'), encoder = gpu.device.createCommandEncoder(), pass = encoder.beginComputePass();
        pass.setPipeline(program);
        pass.setBindGroup(0, bind(gpu, program, ...withTimber(ground.timber, shapes, tally)));
        pass.dispatchWorkgroups(4096 / 64, bytes.byteLength / SHAPE_BYTES);
        pass.end();
        gpu.device.queue.submit([encoder.finish()]);
        const [asked, moved, beyond, worst, by, level] = new Uint32Array(await read(gpu, tally)) as unknown as [number, number, number, number, number, number], one = readShape(bytes, by);
        for (const buffer of [shapes, tally]) buffer.destroy();
        const report = `${count(asked)} places: at ${count(moved)} a finer level has air where the one asked has rock, at ${beyond} of them further off than that looks`
            + (beyond ? `, by ${(worst / 1000).toFixed(2)} cells at level ${level} of one of ${one.radius.toFixed(1)} m that begins at ${one.first}, rough ${one.rough.toFixed(2)}, hold ${one.hold.toFixed(2)}, ${one.ground ? 'ground' : 'air'}` : '');
        must(moved > 0.01 * asked, `${report}: it proves nothing`);
        must(beyond === 0, report);
        return report;
    });
    const { moving, deep } = renderer, { flight } = camera;
    try {
        renderer.moving = false;
        await check('No field is made from one that is itself only being made', async () => {
            const next = dice(7), twins = await openTwins(gpu, ground);
            camera.flight = 'free';
            renderer.resize(2560, 1440);
            for (let dig = 0; dig < DIGS; dig++) {
                camera.look(times(PIT_AT, RADIUS - 1000), times(unit(plus(PIT_AT, 1, [0, 1, 0])), RADIUS));
                ground.shaped(packed(bitten(next)));
                for (let k = 0; k < FRAMES; k++) { renderer.frame(camera.view(), null); twins.look(); await idle(); await pause(1); }
            }
            const { fields, twins: same, early, alone } = await twins.count(), report = `${DIGS} times ${BITES} bites in the air of a pit, ${count(fields)} fields, ${count(alone)} of them of bricks that stand alone: ${count(early)} were made from one that was not there yet, ${same} into the place of another`;
            must(fields > 1000, `${report}: it proves nothing`);
            must(early === 0 && same === 0, report);
            return report;
        });
        await check('Bricks that are left out are what those beside them say, rock or air', async () => {
            camera.flight = 'free';
            renderer.deep = 2620;
            let asked = 0, worst = 0;
            const wrong: string[] = [];
            for (const [name, { bites, eye, gaze }] of [['the crater', { bites: CRATER, eye: CRATER_EYE, gaze: CRATER_AHEAD }] as const, ...HOLES.map((k) => [`hole ${k}`, holeOf(k)] as const)]) {
                camera.look(eye, plus(eye, 1000, gaze));
                ground.shaped(packed(bites));
                await settle();
                const faces = await facesHold(gpu, ground);
                must(faces.asked > 10000, `${name}, ${facesText(faces)}: it proves nothing`);
                asked += faces.asked;
                worst = Math.max(worst, faces.worst);
                if (faces.wrong > 0) wrong.push(`${name}, ${facesText(faces)}`);
            }
            must(wrong.length === 0, wrong.join('; '));
            return `${1 + HOLES.length} holes, ${count(asked)} places beside bricks that draw nothing: where others say anything else it is by ${worst.toFixed(2)} cells at most`;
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
