/**
 * WHY: coming near the real ground, with cliffs, boulders and bricks that load finer under the eye. "The flight model pops me up as I approach, with a high speed set I cannot
 * reach the ground, and C moves me all over the place": so this flies down with the page's own camera, walker and keys, at 60 and at 30 pictures a second with the answers as late
 * as they are there, and writes down frame by frame what the eye does. dives.ts has the same over a ground of known shape, without a card.
 */
import type { Vec3 } from '../camera.ts';
import { dot, minus, unit } from '../vectors.ts';
import { VISITS } from '../world/places.ts';
import { Behind } from './behind.ts';
import { halfway, hold, meant, pace, type Key } from './level.ts';
import type { Tools } from './light.ts';


/** Metres over the ground that a fast flight may well keep, and a little for the answers' being late. */
const OVER = 6;

interface Flight { name: string; from: number; keys: string[]; wheel: number; pitch: number; roll?: number; way?: 'free' | 'level'; beat?: number; seconds: number }
interface Flown {
    /** Metres: the most it went up in one frame; and in one go while it was already well over all the ground it passed in the second after: that is what nobody asked for. */
    step: number; thrown: number;
    /** Metres along the ground from where it began. */
    aside: number;
    /** Seconds until it was within a metre of the ground, and of where it came to rest. */
    down: number;
    /** By the bricks as they are drawn: how far from the ground at the end, metres. */
    truth: number; least: number;
    end: number; speed: number; trace: string;
}

export async function approachChecks(t: Tools & { truthAt(places: Vec3[]): Promise<{ metres: number; known: boolean }[]> }): Promise<void> {
    const { renderer, camera, check, must, stand, settle, idle, truthAt } = t;
    let ground = NaN, up: Vec3 = [0, 1, 0];
    const at = async (place: keyof typeof VISITS): Promise<void> => {
        const { at } = VISITS[place];
        up = unit(at as unknown as Vec3);
        await stand(up, 2, 0.4, 0);
        ground = Math.hypot(...camera.eye) - 2;
    };
    const fly = async (f: Flight): Promise<Flown> => {
        const beat = f.beat ?? 60, walker = new Behind(beat > 45 ? 5 : 3);
        renderer.onFeet = (from, heights, probes) => walker.hear(from, heights, probes);
        const flown: Flown = { step: 0, thrown: 0, aside: 0, down: NaN, truth: NaN, least: Infinity, end: NaN, speed: 0, trace: '' };
        try {
            camera.walking = false;
            camera.flight = f.way ?? 'free';
            const eye = up.map((v) => v * (ground + f.from)) as Vec3;
            camera.look(eye, eye.map((v, k) => v + [30, 8, 20][k]!) as Vec3);
            camera.pitch = f.pitch;
            if (f.roll) camera.roll(f.roll);
            renderer.deep = f.from;
            await settle();
            camera.guide = (_, wish, seconds) => walker.guide(camera, wish, seconds);
            camera.halt = () => walker.halt(camera);
            for (let i = 0; i < 12; i++) { walker.step(camera, renderer, 1 / beat); renderer.frame(camera.view(), null); await idle(); }
            camera.speed = f.wheel;
            for (const key of f.keys) camera.held.add(key);
            const start = [...camera.eye] as Vec3, first = unit(start);
            let was = Math.hypot(...start), high = walker.clearance;
            const trace: string[] = [], line: { eye: number; land: number }[] = [];
            for (let i = 0; i < f.seconds * beat; i++) {
                camera.step(1 / beat);
                walker.step(camera, renderer, 1 / beat);
                renderer.frame(camera.view(), null);
                await idle();
                const far = Math.hypot(...camera.eye), went = far - was;
                high = walker.clearance;
                flown.step = Math.max(flown.step, went);
                line.push({ eye: far, land: far - high });
                flown.least = Math.min(flown.least, walker.nearest);
                const beside = minus(camera.eye, first.map((v) => v * dot(camera.eye, first)) as Vec3);
                flown.aside = Math.max(flown.aside, Math.hypot(...beside) * ground / far);
                if (Number.isNaN(flown.down) && high < 1) flown.down = (i + 1) / beat;
                was = far;
                if (i % Math.round(beat / 12) === 0 || went > 0.3) trace.push(`${((i + 1) / beat).toFixed(2)}:${(far - ground).toFixed(1)}/${high.toFixed(1)}/${walker.nearest.toFixed(1)}`);
            }
            flown.end = high;
            let rising = 0;
            for (let i = 1; i + beat <= line.length; i++) {
                const { eye } = line[i]!, went = eye - line[i - 1]!.eye, needed = Math.max(...line.slice(i, i + beat).map(({ land }) => land));
                rising = went > 0 && eye > needed + OVER ? rising + went : 0;
                flown.thrown = Math.max(flown.thrown, rising);
            }
            flown.speed = Math.hypot(...camera.motion);
            const [told] = await truthAt([[0, 0, 0]]);
            if (told!.known) flown.truth = told!.metres;
            flown.trace = trace.join(' ');
            return flown;
        } finally {
            camera.held.clear();
            camera.guide = camera.halt = null;
            camera.flight = 'level';
            renderer.feet = renderer.onFeet = renderer.soon = null;
            renderer.speed = [0, 0, 0];
        }
    };
    const told = (f: Flight, r: Flown): string => `${f.name}, wheel ${f.wheel}${f.keys.includes('ShiftLeft') ? ' with Shift' : ''}, ${f.beat ?? 60} a second${f.way === 'level' ? ', level flight' : ''}: up by ${r.step.toFixed(2)} m in a frame, `
        + `${r.thrown.toFixed(2)} m in one go for nothing, ${r.aside.toFixed(2)} m aside, within a metre after ${r.down.toFixed(1)} s, in the end ${r.end.toFixed(2)} m up (${r.truth.toFixed(2)} from the ground as drawn) at ${r.speed.toFixed(1)} m/s, least ${r.least.toFixed(2)}`;
    const talks = (globalThis as { location?: Location }).location?.search.includes('traces') ?? false;

    for (const place of ['snowfield', 'gneiss', 'alps', 'start'] as const) await check(`Down to the real ground, ${place}`, async () => {
        const said: string[] = [], wrong: string[] = [];
        await at(place);
        const flights: Flight[] = [
            ...([[40, false, 60], [200, true, 60], [680, false, 30], [2000, true, 60]] as const).map(([wheel, shift, beat], i): Flight => ({
                name: 'C from 1 km', from: 1000, keys: ['KeyC', ...(shift ? ['ShiftLeft'] : [])], wheel, pitch: [-0.4, 0.3, -1.2, 0][i]!, roll: [0.7, 0, -1.5, 3][i]!, way: i === 1 ? 'level' : 'free', beat, seconds: wheel === 40 ? 14 : 8,
            })),
            { name: 'flying at it', from: 400, keys: ['KeyW', 'ShiftLeft'], wheel: 680, pitch: -1.2, beat: 60, seconds: 6 },
            { name: 'flying at it', from: 400, keys: ['KeyW'], wheel: 680, pitch: -0.45, beat: 30, seconds: 5 },
            { name: 'fast from the ground', from: 1.5, keys: ['KeyW'], wheel: 680, pitch: -0.05, beat: 60, seconds: 4 },
            { name: 'slowly from the ground', from: 1.5, keys: ['KeyW'], wheel: 12, pitch: -0.2, beat: 60, seconds: 5 },
        ];
        for (const f of flights) {
            const r = await fly(f), report = told(f, r) + (talks ? `\n      ${r.trace}\n     ` : '');
            said.push(report);
            const still = f.keys.includes('KeyC');
            // Whether the eye is where the walker takes it to be, only the ground as drawn can say, for all the rest are the walker's own answers. At rest it was 0.25 to 0.44 m from it wherever this ran, and 0.40 m
            // above it: on a slope the ground beside is nearer than the ground below. NaN is a brick that nobody knows, which where the eye is never happens.
            const there = r.truth > 0 && (!still || (r.truth > 0.1 && Math.abs(r.truth - r.end) < 0.25));
            // Off from the ground at 680 m/s and straight up a mountainside, it brushes the slope before it has risen: by less than a metre. And whoever comes over the crest at that
            // speed, rising by 200 m/s, needs three pictures to stop rising: two metres.
            if (!(there && r.least > (f.from < 2 && f.wheel > 100 ? -1 : 0) && r.thrown < (!still && f.wheel > 100 ? 3 : 1) && (!still || (r.step < 0.05 && r.aside < 0.05 && r.end < 1 && r.speed < 0.05 && r.down < 14)))) wrong.push(report);
        }
        must(wrong.length === 0, `${wrong.length} of ${flights.length}: ${(talks ? said : wrong).join('; ')}`);
        return said.join('; ');
    });

    for (const place of ['alps', 'gneiss'] as const) await check(`Level flight does what the keys say over the real ground, ${place}`, async () => {
        const said: string[] = [], wrong: string[] = [];
        await at(place);
        for (const [wheel, turned] of [[700, 0], [700, 0.6], [200, 4.2], [2000, 1]] as const) {
            const walker = new Behind();
            renderer.onFeet = (from, heights, probes) => walker.hear(from, heights, probes);
            try {
                camera.walking = false;
                camera.flight = 'level';
                const eye = up.map((v) => v * (ground + 80)) as Vec3;
                camera.look(eye, eye.map((v, k) => v + [30, 8, 20][k]!) as Vec3);
                camera.pitch = -0.05;
                camera.turn(turned, 0);
                camera.speed = wheel;
                renderer.deep = 80;
                await settle();
                camera.guide = (_, wish, seconds) => walker.guide(camera, wish, seconds);
                camera.halt = () => walker.halt(camera);
                for (let i = 0; i < 20; i++) { walker.step(camera, renderer, 1 / 60); renderer.frame(camera.view(), null); await idle(); }
                const line: { eye: number; land: number; asks: number }[] = [], felt: string[] = [];
                let least = Infinity, between = Infinity, late = 0, low = '';
                // Ground that nobody knows is no ground that he is clear of: NaN stays, and fails.
                const truth = async (before: number): Promise<number> => { const [told] = await truthAt([[0, 0, 0]]); return Math.min(before, told!.known ? told!.metres : NaN); };
                // Forwards; down as well; and then, close over the ground, to a side, back, up, and nothing.
                for (const [seconds, keys] of [[1.5, ['KeyW']], [1.2, ['KeyW', 'KeyC']], [0.5, ['KeyW', 'KeyA']], [0.5, ['KeyD']], [0.5, ['KeyS']], [0.5, ['Space']], [0.4, []]] as [number, Key[]][]) {
                    hold(camera, keys);
                    const from = [...camera.motion] as Vec3;
                    const begins = line.length, sinks: number[] = [];
                    let half = 0;
                    for (let i = 1; i <= seconds * 60; i++) {
                        const wants = meant(camera, keys).map((v) => v * (keys.length ? pace(camera, false) : 0)) as Vec3, before = Math.hypot(...camera.eye), above = unit(camera.eye);
                        camera.step(1 / 60);
                        walker.step(camera, renderer, 1 / 60);
                        renderer.frame(camera.view(), null);
                        await idle();
                        const far = Math.hypot(...camera.eye);
                        if (!half && halfway(from, camera.motion, wants)) half = i;
                        sinks.push(-dot(wants, above));
                        // While the last key fades and this one comes, a rise is neither's.
                        line.push({ eye: far, land: far - walker.clearance, asks: i <= 10 ? far : before + dot(wants, above) / 60 });
                        if (i % 10 === 0) between = await truth(between);
                    }
                    // The key for down has done all it can where the ground is reached: at 700 m/s that is any ground of the next fifth of a second which it would touch in three pictures. On a slope of stones
                    // it asked for 500 m/s down 16 m over the next rise, and had half of that when it was past it.
                    if (keys.includes('KeyC')) {
                        const room = (i: number): number => line[begins + i]!.eye - Math.max(...line.slice(begins + i, begins + i + 13).map(({ land }) => land));
                        const there = sinks.findIndex((sink, i) => room(i) < sink * 0.05) + 1;
                        if (there && (!half || there < half)) half = there;
                        low = `${room(0).toFixed(0)} m over the ground of the next 0.2 s`;
                    }
                    least = await truth(least);
                    felt.push(`${keys.map((k) => k.replace('Key', '')).join('+') || 'none'} ${half || 'never'}${keys.includes('KeyC') ? ` (${low})` : ''}`);
                    late = Math.max(late, half || Infinity);
                }
                // How far it rose without being asked while it was well over all the ground of the third of a second after. Over a crest at 700 m/s, rising by 200, it needs a tenth of a second to bend: 7 m.
                let rising = 0, thrown = 0;
                for (let i = 1; i + 20 <= line.length; i++) {
                    const { eye, asks } = line[i]!, needed = Math.max(...line.slice(i, i + 20).map(({ land }) => land)), more = eye - Math.max(asks, line[i - 1]!.eye);
                    rising = more > 0.02 && eye > needed + OVER ? rising + more : 0;
                    thrown = Math.max(thrown, rising);
                }
                const report = `wheel ${wheel}: pictures until each key is half there: ${felt.join(', ')}; at the end of a key never nearer than ${least.toFixed(2)} m to the ground as drawn, and ${between.toFixed(2)} m in every tenth picture, up by ${thrown.toFixed(1)} m for nothing`;
                said.push(report);
                // On the way he may brush a slope at 700 m/s, by less than a metre.
                if (!(late <= 9 && least > 0 && between > -1 && thrown < 9)) wrong.push(report);
            } finally {
                camera.held.clear();
                camera.guide = camera.halt = null;
                renderer.feet = renderer.onFeet = renderer.soon = null;
                renderer.speed = [0, 0, 0];
            }
        }
        must(wrong.length === 0, `${wrong.length} of ${said.length}: ${wrong.join('; ')}`);
        return said.join('; ');
    });
}
