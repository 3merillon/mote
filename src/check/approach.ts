/**
 * WHY: coming near the real ground, with cliffs, boulders and bricks that load finer under the eye. "The flight model pops me up as I approach, with a high speed set I cannot
 * reach the ground, and C moves me all over the place": so this flies down with the page's own camera, walker and keys, at 60 and at 30 pictures a second with the answers as late
 * as they are there, and writes down frame by frame what the eye does. dives.ts has the same over a ground of known shape, without a card.
 */
import type { Vec3 } from '../camera.ts';
import { PLACES } from '../world/places.ts';
import { Walker } from '../world/walker.ts';
import type { Tools } from './light.ts';

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const less = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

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
    const at = async (place: keyof typeof PLACES): Promise<void> => {
        const { at } = PLACES[place];
        up = unit(at as unknown as Vec3);
        await stand(up, 2, 0.4, 0);
        ground = Math.hypot(...camera.eye) - 2;
    };
    const fly = async (f: Flight): Promise<Flown> => {
        const walker = new Walker(), post: Parameters<Walker['hear']>[] = [], beat = f.beat ?? 60, late = beat > 45 ? 5 : 3;
        renderer.onFeet = (from, heights, probes) => { post.push([from, heights, probes]); if (post.length > late) walker.hear(...post.shift()!); };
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
            camera.guide = (_, wish) => walker.guide(camera, wish);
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
                const beside = less(camera.eye, first.map((v) => v * dot(camera.eye, first)) as Vec3);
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

    for (const place of ['snowfield', 'cliff', 'valley', 'start'] as const) await check(`Down to the real ground, ${place}`, async () => {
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
            // Off from the ground at 680 m/s and straight up a mountainside, it brushes the slope before it has risen: by less than a metre. And whoever comes over the crest at that
            // speed, rising by 200 m/s, needs three pictures to stop rising: two metres.
            if (!(r.least > (f.from < 2 && f.wheel > 100 ? -1 : 0) && r.thrown < (!still && f.wheel > 100 ? 3 : 1) && (!still || (r.step < 0.05 && r.aside < 0.05 && r.end < 1 && r.speed < 0.05 && r.down < 14)))) wrong.push(report);
        }
        must(wrong.length === 0, `${wrong.length} of ${flights.length}: ${(talks ? said : wrong).join('; ')}`);
        return said.join('; ');
    });
}
