/**
 * WHY: whoever has dug a hole wants to fly into it, and through it. The eye keeps a hand's breadth off all rock, and what is asked of it there led into the wall most of the time: then the whole step was taken back,
 * with the part of it that goes along the wall and the push away from it, and the eye hung where it was for as long as the key was held. Here somebody flies into holes of several sizes, straight,
 * beside the middle and at a slant, and at the rim of a crater, with W held and nothing else.
 */
import type { Vec3 } from '../camera.ts';
import { dot, minus, plus, unit } from '../vectors.ts';
import type { Check } from './hands.ts';
import { pilot } from './pretend.ts';
import { dice, must } from './tools.ts';

/** Metres that the eye may come to rock at the least. */
const NEAR = 0.05;
const FLIGHTS = 60;

export async function dugFlightChecks(check: Check): Promise<void> {
    /** Flies with W held along a way that goes so many metres to the right and up for each metre ahead. How many metres it has gone ahead, how long it stood, and how near it came to rock. */
    const fly = (high: number, aside: number, right: number, rises: number, speed: number, make: Parameters<typeof pilot>[3], seconds: number, beat = 60, goal = Infinity): { gone: number; took: number; stood: number; near: number } => {
        const { camera, world } = pilot(high, 0, aside, make), up = unit(camera.eye), way = unit(camera.heading as Vec3), side = unit([way[1] * up[2] - way[2] * up[1], way[2] * up[0] - way[0] * up[2], way[0] * up[1] - way[1] * up[0]]);
        camera.look(camera.eye, plus(plus(plus(camera.eye, 30, way), 30 * right, side), 30 * rises, up));
        camera.speed = speed;
        for (let i = 0; i < 20; i++) world.frame(1 / beat);
        const from = [...camera.eye] as Vec3;
        camera.held.add('KeyW');
        let near = Infinity, stood = 0, took = 0, gone = 0;
        for (let i = 0; i < seconds * beat && gone < goal; i++) {
            const was = [...camera.eye] as Vec3;
            world.frame(1 / beat);
            took += 1 / beat;
            near = Math.min(near, world.far);
            gone = dot(minus(camera.eye, from), way);
            if (i > 0.3 * beat && Math.hypot(...minus(camera.eye, was)) * beat < 0.05 * speed) stood += 1 / beat;
        }
        return { gone, took, stood, near };
    };
    for (const radius of [0.7, 1, 1.6, 4]) await check(`Whoever flies into a hole ${radius} m wide on every side gets through, also at a slant`, async () => {
        const said: string[] = [], wrong: string[] = [];
        for (const rough of [0, 0.2]) for (const beat of [60, 144]) for (const speed of [4, 40]) for (const [name, aside, right, rises] of [['straight', 0, 0, 0], ['beside the middle', 0.5, 0, 0], ['at a slant', 0, 0.12, 0], ['downwards', 0, 0, -0.15], ['up and aside', 0.2, -0.2, 0.15]] as const) {
            // Aimed at the opening, 8 m ahead.
            const f = fly(12 - 8 * rises, aside * radius - 8 * right, right, rises, speed, (world) => { world.cliff = { ahead: 8, high: 40 }; world.dug = [{ from: [7, 0, 12], to: [60, 0, 12], radius, rough }]; }, 8 + 60 / speed, beat, 30);
            const how = `${name} at ${speed} m/s, ${beat} pictures, rough ${rough}: ${f.gone.toFixed(1)} m in ${f.took.toFixed(1)} s, stood ${f.stood.toFixed(1)} s, ${f.near.toFixed(2)} m from rock`;
            if (f.gone < 30 || f.near < NEAR) wrong.push(how); else said.push(how);
        }
        if (globalThis.process?.env.ALL) console.log([...said, ...wrong].join('\n'));
        must(wrong.length === 0, `${wrong.length} of ${wrong.length + said.length}: ${wrong.join('; ')}`);
        return `${said.length} ways; the last: ${said.at(-1)}`;
    });
    await check('Any keys in any order in a hole lead nobody into its walls', async () => {
        const wrong: string[] = [];
        let least = Infinity, on = 0, pictures = 0;
        for (let flight = 0; flight < FLIGHTS; flight++) {
            // Each with its own chance, so that one can be flown again by itself.
            const next = dice(flight * 7919 + 11), pick = <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)]!;
            for (let i = 0; i < 5; i++) next();
            const way = pick(['free', 'free', 'level'] as const), radius = 0.5 + 2.5 * next() ** 2, rough = 0.25 * next(), speed = pick([4, 15, 40, 200]), beat = pick([30, 60, 60, 144]), bend = 6 * (next() - 0.5);
            const { camera, world } = pilot(12, 0, 0, (w) => {
                w.lag = beat > 100 ? 7 : beat > 45 ? pick([2, 3, 5]) : 2;
                w.cliff = { ahead: 8, high: 40 };
                w.dug = [{ from: [-2, 0, 12], to: [20, 0, 12], radius, rough }, { from: [20, 0, 12], to: [40, bend, 12 + 0.5 * bend], radius: 0.8 * radius, rough }];
            });
            const way_ = camera.heading as Vec3, inside = plus(camera.eye, 14, way_);
            camera.flight = way;
            camera.look(inside, plus(inside, 30, way_));
            camera.speed = speed;
            for (let i = 0; i < 30; i++) world.frame(1 / beat);
            let near = Infinity, went = 0;
            for (let i = 0, left = 0; i < 5 * beat; i++) {
                if (left-- <= 0) { left = (0.2 + next()) * beat; camera.held.clear(); for (const key of pick([['KeyW'], ['KeyW'], ['KeyS'], ['KeyA', 'KeyW'], ['KeyD'], ['Space'], ['KeyC'], ['KeyW', 'KeyC'], ['KeyW', 'Space'], ['KeyW', 'ShiftLeft'], []])) camera.held.add(key); }
                camera.turn((next() - 0.5) * 0.12, (next() - 0.5) * 0.06);
                const was = [...camera.eye] as Vec3;
                world.frame(1 / beat);
                went += Math.hypot(...minus(camera.eye, was));
                near = Math.min(near, world.far);
                pictures++;
            }
            on += went;
            least = Math.min(least, near);
            if (near < 0) wrong.push(`flight ${flight}, ${way}, ${radius.toFixed(2)} m, rough ${rough.toFixed(2)}, ${speed} m/s, ${beat} pictures: ${near.toFixed(2)} m, went ${went.toFixed(0)} m`);
        }
        must(wrong.length === 0, `${wrong.length} of ${FLIGHTS}: ${wrong.join('; ')}`);
        return `${FLIGHTS} flights, ${pictures} pictures, ${(on / FLIGHTS).toFixed(0)} m each, never nearer than ${least.toFixed(2)} m`;
    });
    await check('No rim of a crater holds whoever flies into it or out of it', async () => {
        const said: string[] = [], wrong: string[] = [];
        for (const radius of [1.3, 1.75, 4]) for (const rough of [0, 0.2]) for (const speed of [4, 40]) for (const [name, high, aside, rises] of [['over the rim', 0.5, 0, -0.1], ['down into it', 2, 0, -0.35], ['beside the middle', 1, 0.6, -0.2], ['along the ground', 0.3, 0.3, 0]] as const) {
            const f = fly(high, aside * radius, 0, rises, speed, (world) => { world.dug = [{ from: [6, 0, 0.2], to: [6, 0, 0.2], radius, rough }]; }, 4 + 40 / speed, 60, 6 + 2 * radius);
            const how = `${name}, ${radius} m at ${speed} m/s, rough ${rough}: ${f.gone.toFixed(1)} m in ${f.took.toFixed(1)} s, stood ${f.stood.toFixed(1)} s, ${f.near.toFixed(2)} m from rock`;
            if (f.gone < 6 + 0.5 * radius || f.near < NEAR) wrong.push(how); else said.push(how);
        }
        must(wrong.length === 0, `${wrong.length} of ${wrong.length + said.length}: ${wrong.join('; ')}`);
        return `${said.length} ways; the last: ${said.at(-1)}`;
    });
}
