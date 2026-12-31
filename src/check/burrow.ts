/**
 * WHY: a hole is drawn by bricks of their own level, and one that was never told of a bite keeps the old ground there. From above that is a lump that nobody misses; from inside, the ray goes through the back of
 * the lump, and there is the sky. It depends on where in its bricks a bite lies, so one hole shows nothing: several are dug straight down here, small bite by small bite, a few metres from each other.
 * All that is looked at lies below the horizon and deep in the ground, so every ray has to end in rock, at the latest where the bites end.
 */
import type { Vec3, View } from '../camera.ts';
import { dot, minus, plus, times, unit } from '../vectors.ts';
import { WORLD_ENDS, type Edit } from '../world/shapes.ts';
import { RADIUS } from '../world/ground.ts';
import { TAKES } from '../world/spade.ts';
import { picture } from './exact.ts';
import type { Tools } from './light.ts';
import { count, dice, pause } from './tools.ts';
import { litter, treeHolds } from './tree.ts';

const HILLS: Vec3 = [-0.2, 0.35, -0.9];
/** The wood of the World Tree: its trunk, and the limb that fell from it. */
const WOOD: readonly Vec3[] = [[1, 0, 0], [0.99999984, 0.000470884, 0.000313922]];
/** Metres over the sea: no branch reaches higher. */
const CROWN = 144000;
const HOLES = 8;
const BITES = 9;
const ROUGH = 0.2;
/** `Edit.hold` for one hole after the other: dug clean, as hard as the ground is, and soft ground alone. */
const HOLDS = [0, TAKES.ground, TAKES.soft];
const EACH = 5;         // pixels between two rays
/** A hole where no face of the land is near: how wide, and how deep in the rock, metres. */
const WIDE = 2800, DEEP = 100000;
/** It goes towards a brick that is one level too coarse for it: how wide those are, and from how far off. From some 8 km on that one is told of it, and it never touches it. */
const COARSE = 2 ** 15, BESIDE = 12000;
/** A shaft that is dug from so high that nobody up there wants its bricks: how wide, of how many bites, each so much of that further down, and how many of them at once. */
const SHAFT = 1500, SHAFT_BITES = 44, STEP_DOWN = 0.9, AT_A_TIME = 4, HIGH = 6e5;
/** A bite out of the planet itself, so wide, and from where all of that is a few pixels, metres. */
const HUGE = 4e6, FAR = 2e8;
/** How far a splat may lie from the surface that it stands for: a share of the way to it, and of the size of a bite. */
const OFF = 0.02, LOOSE = 0.05;

/** Where a ray leaves the last ball it goes through, as far as their lumps reach at most. */
function leaves(eye: Vec3, ray: Vec3, balls: readonly Edit[]): number {
    let last = 0;
    for (const { at, radius } of balls) {
        const from = minus(eye, at), b = dot(from, ray), inside = b * b - dot(from, from) + (radius * (1 + ROUGH)) ** 2;
        if (inside > 0) last = Math.max(last, Math.sqrt(inside) - b);
    }
    return last;
}

export async function burrowChecks(t: Tools): Promise<void> {
    const { gpu, ground, renderer, camera, check, must, stand, settle, idle } = t, { edits } = ground;
    const { moving, deep } = renderer;
    const dig = async (bites: readonly Edit[]): Promise<void> => {
        for (const bite of bites) {
            edits.add([bite]);
            for (let frames = 0; edits.busy; frames++) {
                if (frames > 3000) throw new Error('a bite never came into the picture');
                renderer.frame(camera.view(), null);
                await idle();
                await pause(1);
            }
        }
    };
    /** The picture in rays: where each goes, and how far it is to what it meets, in lengths of the ray. Infinity where that is nothing. */
    const rays = async (): Promise<{ view: View; met: readonly { ray: Vec3; far: number }[] }> => {
        const view = camera.view(), { width, height, light } = await picture(gpu, renderer.smoothed!), focal = 0.5 * height / Math.tan(view.fov * 0.5), met: { ray: Vec3; far: number }[] = [];
        for (let y = EACH; y < height; y += EACH) for (let x = EACH; x < width; x += EACH) {
            const near = light[(y * width + x) * 4 + 3]!, a = (x + 0.5 - width / 2) / focal, b = (height / 2 - y - 0.5) / focal;
            met.push({ ray: plus(plus(view.ahead, a, view.right), b, view.up), far: near > 0 ? renderer.deep / near : Infinity });
        }
        return { view, met };
    };
    const whole = async (): Promise<void> => { ground.shaped(new ArrayBuffer(0)); await settle(); };
    try {
        renderer.moving = false;
        await check('Nobody who is in a hole sees through the ground, wherever its bites lie in their bricks', async () => {
            const next = dice(5), wrong: string[] = [];
            let asked = 0, through = 0, left = 0;
            for (let hole = 0; hole < HOLES; hole++) {
                const radius = 0.15 + 0.07 * hole, hold = HOLDS[hole % HOLDS.length]!;
                const wood = WOOD[hole - (HOLES - WOOD.length)];
                await (wood ? stand(wood, 1, 0, -0.35, CROWN) : stand(plus(HILLS, 1e-6 * hole, [1, 0, 0]), 1, 0, -0.35));
                await settle();
                const up = unit(camera.eye), foot = plus(camera.eye, -1, up);
                const bites: Edit[] = Array.from({ length: BITES }, (_, k) => {
                    const beside: Vec3 = [next() - 0.5, next() - 0.5, next() - 0.5];
                    return { at: plus(plus(foot, -0.8 * radius * k, up), 0.5 * radius, beside), radius, rough: ROUGH, hold, seed: Math.floor(next() * 65536), deep: 0.8 * radius * k };
                });
                await dig(bites);
                for (const from of [BITES - 5, BITES - 2]) {
                    const { at } = bites[from]!, level = unit(minus(camera.heading as Vec3, times(up, dot(camera.heading as Vec3, up))));
                    camera.look(at, plus(plus(at, 0.35, level), -1, up));
                    await settle();
                    const seen = await rays();
                    let here = 0;
                    for (const { ray, far } of seen.met) {
                        const long = Math.hypot(...ray), met = far * long;
                        if (dot(ray, up) > -0.3 * long) continue;
                        asked++;
                        if (met > leaves(seen.view.eye, unit(ray), bites) * (1 + OFF) + LOOSE * radius) here++;
                        // Hard ground may stand in the way.
                        if (hold === 0 && met < radius * (1 - ROUGH) * (1 - OFF) - LOOSE * radius) left++;
                    }
                    through += here;
                    if (here) wrong.push(`${here} in hole ${hole} of ${radius.toFixed(2)} m from bite ${from}`);
                }
                await whole();
            }
            const report = `${asked} rays in ${HOLES} holes: ${through} go through the ground, ${left} meet what was dug away${wrong.length ? `: ${wrong.join(', ')}` : ''}`;
            must(asked > 20000, `${report}: it proves nothing`);
            must(through === 0 && left === 0, report);
            return report;
        });
        await check('Whoever builds out to the end of the world finds it closed, on a side and at a corner', async () => {
            // What stood out of the box that the world is kept in was open there, and one looked down into the ground.
            const wide = 9e5, close = 0.06, size = 6e5, face = size * (1 - ROUGH), said: string[] = [];
            for (const [name, up] of [['a side', unit(HILLS)], ['a corner', unit([1, 1, 1])]] as const) {
                const along = WORLD_ENDS / Math.max(...up.map(Math.abs)), aside = unit([up[1], -up[0], 0]), bites: Edit[] = [];
                for (let high = RADIUS; high < along - size; high += 0.9 * wide) bites.push({ at: plus(times(up, high), 0.3 * wide * (bites.length % 3 - 1), aside), radius: wide, ground: true, rough: close, seed: bites.length, deep: 0 });
                // The last one stands out by half.
                const middle = times(up, along - 0.2 * size);
                bites.push({ at: middle, radius: size, ground: true, rough: ROUGH, seed: 99 });
                camera.look(plus(times(up, along + 3e6), 2e6, aside), middle);
                edits.add(bites);
                for (let frames = 0; edits.busy; frames++) {
                    if (frames > 3000) throw new Error('the hill never came into the picture');
                    renderer.frame(camera.view(), null);
                    await idle();
                    await pause(1);
                }
                let asked = 0, flat = 0, through = 0;
                const wrong: string[] = [];
                for (const [out, beside] of [[3e6, 2e6], [2.5e5, -7e5], [-3e5, 1.6e6]] as const) {
                    camera.look(plus(times(up, along + out), beside, aside), middle);
                    // What tells how far a splat is off goes by this, or all there is lies at one of a few distances.
                    renderer.deep = Math.hypot(out, beside) - size;
                    await settle();
                    const view = camera.view(), { width, height, light } = await picture(gpu, renderer.smoothed!), focal = 0.5 * height / Math.tan(view.fov * 0.5), was = through;
                    for (let y = EACH; y < height; y += EACH) for (let x = EACH; x < width; x += EACH) {
                        const a = (x + 0.5 - width / 2) / focal, b = (height / 2 - y - 0.5) / focal, ray = unit(plus(plus(view.ahead, a, view.right), b, view.up)), off = minus(middle, view.eye), to = dot(off, ray);
                        const inside = face * face - (dot(off, off) - to * to);
                        if (to <= 0 || inside <= 0) continue;
                        // Where it comes into the ball, and into the world. It has to end where it is in both.
                        const ball = to - Math.sqrt(inside);
                        let box = 0, leaves_ = to + Math.sqrt(inside);
                        for (let k = 0; k < 3; k++) {
                            const one = (-WORLD_ENDS - view.eye[k]!) / ray[k]!, other = (WORLD_ENDS - view.eye[k]!) / ray[k]!;
                            box = Math.max(box, Math.min(one, other));
                            leaves_ = Math.min(leaves_, Math.max(one, other));
                        }
                        const wanted = Math.max(ball, box);
                        if (wanted > leaves_ - LOOSE * face) continue;
                        const near = light[(y * width + x) * 4 + 3]!, met = near > 0 ? renderer.deep / near / dot(ray, view.ahead) : Infinity;
                        asked++;
                        if (box > ball) flat++;
                        if (met > wanted * (1 + OFF) + LOOSE * face) { if (through++ < was + 3) wrong.push(`at ${x}, ${y} of ${width} x ${height} ${(met / 1000).toFixed(0)} km for ${(wanted / 1000).toFixed(0)}`); }
                    }
                }
                await whole();
                must(asked > 1500 && flat > 300, `${asked} rays on to ${name}, ${flat} where it is cut off, prove nothing`);
                must(through === 0, `${through} of ${asked} rays on to ${name} go into it: ${wrong.join(', ')}`);
                said.push(`${asked} rays on to ${name}, ${flat} of them where it is cut off`);
            }
            return `${said.join('; ')}: none goes into it`;
        });
        await check('No brick stands in a hole that had its place in the store before', async () => {
            // Rock without a face is never made. A hole opens such a brick from below, and the air in a hole the same for a heap. Each time all free places are full of what must not be seen: a cube right before the eye.
            // It must be of the same family as the one that the hole begins in, or it is there before the hole is.
            const [x, y, z] = times(unit(HILLS), RADIUS - DEEP).map((v) => (2 * Math.floor(v / COARSE / 2) + 1) * COARSE) as [number, number, number];
            const at: Vec3 = [x + BESIDE, y + 0.5 * COARSE, z + 0.5 * COARSE], way: Vec3 = [-1, 0, 0], said: string[] = [];
            const go = async (): Promise<void> => { camera.look(at, plus(at, WIDE, way)); await settle(); };
            const next = async (shape: Edit): Promise<number> => { const free = await litter(gpu, renderer.uniform, ground, plus(plus(at, 0.4 * WIDE, way), -0.15 * WIDE, [1, 1, 1]), 0.3 * WIDE); await dig([shape]); await settle(); return free; };
            const look = async (what: string, shapes: readonly Edit[]): Promise<void> => {
                const { view, met } = await rays();
                let before = 0, through = 0;
                for (const { ray, far } of met) {
                    const long = Math.hypot(...ray);
                    if (far * long < WIDE * (1 - ROUGH) * (1 - OFF) - LOOSE * WIDE) before++;
                    if (far * long > leaves(view.eye, unit(ray), shapes) * (1 + OFF) + LOOSE * WIDE) through++;
                }
                said.push(`${what} ${count(met.length)} rays, ${before} that end before the wall and ${through} behind it`);
                must(met.length > 5000 && before === 0 && through === 0, said.at(-1)!);
            };
            renderer.deep = WIDE;
            const hole = (k: number): Edit => ({ at: plus(at, 0.7 * WIDE * k, way), radius: WIDE, rough: ROUGH, seed: k });
            let free = await next(hole(0));
            await go();
            for (let k = 1; k < 4; k++) free = Math.min(free, await next(hole(k)));
            must(free > 10000, `only ${free} free places prove nothing`);
            const holes = [0, 1, 2, 3].map(hole);
            await look('in the hole', holes);
            for (let k = 0; k < 4; k++) await next({ at: plus(plus(at, (1.4 + 0.4 * k) * WIDE, way), 0.25 * WIDE * (k % 2 ? 1 : -1), unit(at)), radius: 0.02 * WIDE * 2 ** k, rough: ROUGH, seed: k, ground: true });
            await look('with heaps in it', holes);
            const tree = await treeHolds(gpu, ground);
            await whole();
            return `${said.join('; ')}, with ${count(free)} free places and more littered; ${tree}`;
        });
        await check('What was dug from far away is there for whoever comes close, and the other way round', async () => {
            // Nobody wants the bricks of a hole that is a speck, so those above it have to remember that there is something below them. They did not, and who flew into such a shaft saw the sky all round it.
            const up = unit(HILLS), aside = unit([up[1], -up[0], 0.1]), at = (down: number, by: number): Vec3 => plus(times(up, RADIUS + (0.4 - STEP_DOWN * down) * SHAFT), by * SHAFT, aside);
            const bites: Edit[] = Array.from({ length: SHAFT_BITES }, (_, k) => ({ at: at(k, 0.2 * (k % 3)), radius: SHAFT, rough: ROUGH, seed: k }));
            camera.look(times(up, RADIUS + HIGH), [0, 0, 0]);
            await settle();
            for (let k = 0; k < SHAFT_BITES; k += AT_A_TIME) {
                edits.add(bites.slice(k, k + AT_A_TIME));
                for (let frames = 0; edits.busy; frames++) {
                    if (frames > 3000) throw new Error('a shaft never came into the picture');
                    renderer.frame(camera.view(), null);
                    await idle();
                    await pause(1);
                }
            }
            const said: string[] = [];
            for (const from of [0.4, 0.8]) {
                camera.look(at(from * SHAFT_BITES, 0.2), at(SHAFT_BITES, 0.2));
                renderer.deep = SHAFT;
                await settle();
                const { view, met } = await rays();
                let through = 0;
                for (const { ray, far } of met) if (far * Math.hypot(...ray) > leaves(view.eye, unit(ray), bites) * (1 + OFF) + LOOSE * SHAFT) through++;
                said.push(`${through} of ${met.length} rays go through its walls from ${Math.round(100 * from)} % of the way down`);
                must(met.length > 5000 && through === 0, said.at(-1)!);
            }
            await whole();
            // And a bite as large as they get, seen as a few pixels: the bricks at the very top have none above them that could make them anew, and the planet was whole again from there.
            camera.look(times(up, FAR), [0, 0, 0]);
            await settle();
            await dig([{ at: times(up, 1.05 * RADIUS), radius: HUGE, rough: 0.1, seed: 7 }]);
            renderer.deep = FAR;
            await settle();
            const { width, height, light } = await picture(gpu, renderer.smoothed!), near = light[((height >> 1) * width + (width >> 1)) * 4 + 3]!, down = near > 0 ? RADIUS - (FAR - renderer.deep / near) : Infinity;
            said.push(`a bite ${HUGE / 1000} km wide is ${Math.round(down / 1000)} km deep from ${FAR / 1000} km away`);
            must(down > 0.6 * (HUGE - 0.05 * RADIUS) && down < 1.4 * HUGE, said.at(-1)!);
            await whole();
            return said.join('; ');
        });
        await check('Bricks that were made for a change have all that the next ones are made from', async () => {
            // Some way ahead: a brick under somebody's feet keeps its field in any case. One without it does no harm at first. But the next brick below it is made from nothing, and stands there like a piece of some
            // other world.
            const next = dice(3);
            let last = '';
            for (const ahead of [3, 4.5]) {
                await stand(HILLS, 2.5, 0, -0.5);
                await settle();
                const up = unit(camera.eye), way = camera.heading as Vec3, face = plus(plus(camera.eye, -2.5, up), ahead, unit(minus(way, times(up, dot(way, up)))));
                await dig(Array.from({ length: 16 }, (_, k) => ({
                    at: plus(plus(face, -0.15 * k, up), 0.6, [next() - 0.5, next() - 0.5, next() - 0.5]), radius: 0.3 + 0.2 * next(), rough: ROUGH, seed: k, ground: k % 5 === 4,
                })));
                await settle();
                last = await treeHolds(gpu, ground);
                await whole();
            }
            return last;
        });
    } finally {
        renderer.moving = moving;
        renderer.deep = deep;
        ground.shaped(new ArrayBuffer(0));
        await settle();
    }
}
