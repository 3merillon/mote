/**
 * WHY: "it keeps moving me around all over the place", and "we should be in control". Of all that rock may do to a flight one thing is never right: that a held key leads back. In clefts and between
 * blocks it did, in one picture of ten and at up to 160 m/s, for several walls one after the other bend a way until it points anywhere. So here is one rule, for level flight, free flight and feet: rock
 * may slow somebody, stop him or lead him along it, but what he goes the way of his keys is never less than nothing. Only out of rock that he is in already he is pushed, and slowly.
 */
import type { Camera, Vec3 } from '../camera.ts';
import { dot, unit } from '../vectors.ts';
import { approach, halt, type Probe, type Round } from '../world/approach.ts';
import { contact } from '../world/contact.ts';
import { bearing, VISITS } from '../world/places.ts';
import { nearest, type Side } from '../world/slide.ts';
import { Behind } from './behind.ts';
import { MOMENTS, type Moment } from './cleft-answers.ts';
import type { Check } from './hands.ts';
import type { Tools } from './light.ts';
import { hold, meant, type Key } from './level.ts';
import { pilot, type Pretend } from './pretend.ts';
import { dice, must } from './tools.ts';

export type Way = 'level' | 'free' | 'on foot';
export const WAYS = ['level', 'free', 'on foot'] as const;
const KEYS = [['KeyW'], ['KeyW'], ['KeyW'], ['KeyA'], ['KeyD'], ['KeyS'], ['KeyW', 'KeyA'], ['KeyW', 'KeyD'], ['KeyW', 'KeyC'], ['KeyW', 'KeyC'], ['KeyW', 'Space'], ['KeyA', 'KeyC'], ['KeyS', 'Space'], ['KeyW', 'KeyC', 'ShiftLeft'], ['KeyW', 'ShiftLeft'], ['KeyC'], ['Space']] as Key[][];
/** Seconds after a change of the keys for which the motion may still have the old ones in it: a level flight answers at once, feet and a free flight ease over. */
const EASES = { level: 0.12, free: 0.6, 'on foot': 0.35 } as const;
/** Metres a second: what trembles in the numbers, and how fast rock pushes somebody out (walker.ts). Who is deeper in it than a metre comes out faster. */
const TREMBLES = 1, PUSHED = 5.1;

/** What pictures say of the rule. `now`: after each picture, with the place before it. */
export class Backwards {
    pictures = 0;
    against = 0;
    worst = 0;
    pushed = 0;
    what = '';
    private since = 0;
    private readonly way: Way;
    private readonly name: string;

    constructor(way: Way, name: string) { this.way = way; this.name = name; }

    keys(): void { this.since = 0; }

    now(camera: Camera, keys: readonly Key[], before: Vec3, deep: boolean, seconds: number): void {
        this.since += seconds;
        const asks = keys.filter((k) => k !== 'ShiftLeft' && (this.way !== 'on foot' || (k !== 'KeyC' && k !== 'Space')));
        if (this.since <= EASES[this.way] || asks.length === 0) return;
        const up = unit(camera.eye), wish = meant(camera, asks), rise = dot(wish, up), flat = wish.map((v, k) => v - up[k]! * rise) as Vec3, long = Math.hypot(...flat);
        // Along the ground; and with a key for up or down alone, that way. Who asks for a rise as well may give way to rock that leans out over him: there the whole wish counts.
        const course = long < 0.1 || (rise > 0 && this.way !== 'on foot') ? wish : unit(flat), own = dot(camera.motion, course), moved = camera.eye.reduce((sum, v, k) => sum + (v - before[k]!) * course[k]!, 0) / seconds;
        this.pictures++;
        if (own < -TREMBLES) this.against++;
        if (own < this.worst) { this.worst = own; this.what = `${this.name}: ${keys.map((k) => k.replace('Key', '')).join('+')} at ${own.toFixed(1)} m/s`; }
        if (!deep) this.pushed = Math.min(this.pushed, moved);
    }
}

/** Six numbers for a flight: how it begins, and before what. */
function begin(way: Way, flight: number): { camera: Camera; world: Pretend; beat: number; next: () => number; name: string } {
    const next = dice(flight * 7919 + 3), pick = <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)]!;
    for (let i = 0; i < 5; i++) next();
    const beat = pick([20, 30, 60, 60, 144]), wheel = pick(way === 'on foot' ? [3, 6, 12] : [40, 200, 700, 2000]), high = 20 + next() * 80, ahead = 5 + next() * 30, before = ['broken rock', 'a cliff over rough ground', 'broken rock', 'a cliff that leans', 'broken rock', 'a shelf'][flight % 6]!;
    const { camera, world } = pilot(way === 'on foot' ? 1.7 : 1 + next() * 25, 0, Math.floor(next() * 400) * 7, (w) => {
        w.lag = beat > 100 ? 9 : beat > 45 ? pick([3, 5, 8]) : beat > 25 ? 3 : 2;
        if (before === 'broken rock') w.crag = { ahead, high };
        else if (before === 'a shelf') { const low = 3 + next() * 30; w.shelf = { ahead, out: 4 + next() * 40, low, top: low + 5 + next() * 40 }; }
        else w.cliff = { ahead, high, lean: before === 'a cliff that leans' ? next() * 30 - 15 : 0 };
        if (before === 'a cliff over rough ground') w.rugged = 0.2;
    });
    if (way === 'on foot') camera.walking = true; else camera.flight = way;
    camera.speed = wheel;
    camera.pitch = -0.3 + next() * 0.5;
    camera.turn(next() * 2.4 - 1.2, 0);
    for (let i = 0; i < 24; i++) world.frame(1 / beat);
    return { camera, world, beat, next, name: `${way} before ${before}, flight ${flight}, wheel ${wheel}, ${beat} a second` };
}

export async function backwardsChecks(check: Check): Promise<void> {
    await check('What several walls leave of a motion is the nearest to it that goes into none of them', async () => {
        // The answer worked out another way: of all motions on a fine grid that keep to every wall, none is nearer.
        const next = dice(5), up: Vec3 = [0, 0, 1];
        for (let n = 0; n < 300; n++) {
            const turn = next() * 2 * Math.PI, asked: Vec3 = [100 * Math.cos(turn), 100 * Math.sin(turn), 0];
            const sides: Side[] = Array.from({ length: 1 + Math.floor(next() * 6) }, () => { const at = next() * 2 * Math.PI, long = 0.5 + next() / 2; return { out: [long * Math.cos(at), long * Math.sin(at), 0], least: n % 2 ? -next() * 30 : 0 }; });
            // Two answers about one wall differ by next to nothing.
            for (const s of sides.slice(0, 2)) sides.push({ out: s.out.map((v) => v + (next() - 0.5) * 10 ** -(3 + 8 * next())) as Vec3, least: s.least });
            const keeps = (v: Vec3): boolean => sides.every((s) => dot(v, s.out) >= s.least - 0.1), found = nearest(asked, sides, up), far = (v: Vec3): number => Math.hypot(v[0] - asked[0], v[1] - asked[1]);
            must(found !== null && keeps(found), `${sides.length} walls: what is left of the motion goes into one of them`);
            for (let speed = 0; speed <= 100; speed += 4) for (let at = 0; at < 6.28; at += 0.05) {
                const v: Vec3 = [speed * Math.cos(at), speed * Math.sin(at), 0];
                must(!keeps(v) || far(v) > far(found!) - 2, `${sides.length} walls: another motion is nearer to what is asked, by ${(far(found!) - far(v)).toFixed(1)} of 100 m/s`);
            }
        }
        return '300 times up to eight walls';
    });

    await check('No key leads backwards by what is known in the clefts of real rock', async () => {
        const wrong: string[] = [];
        let on = 0, most = 0;
        for (const [i, m] of MOMENTS.entries()) for (const turn of [0, 45, 90, 180, 270, 315]) {
            const a = turn * Math.PI / 180, wish: Vec3 = [m.wish[0]! * Math.cos(a) - m.wish[1]! * Math.sin(a), m.wish[0]! * Math.sin(a) + m.wish[1]! * Math.cos(a), m.wish[2]!], rise = Math.max(0, m.lift + wish[2]);
            const motion = answer(m, wish), goes = (motion[0] * wish[0] + motion[1] * wish[1] + Math.max(0, motion[2]) * rise) / Math.hypot(wish[0], wish[1], rise);
            on += goes;
            most = Math.min(most, goes);
            if (goes < -TREMBLES) wrong.push(`moment ${i}, ${m.place}, the way of the keys turned by ${turn} degrees: ${(-goes).toFixed(0)} m/s back`);
        }
        must(wrong.length === 0, wrong.join('; '));
        must(on / MOMENTS.length / 6 > 5, `it only stands still: ${(on / MOMENTS.length / 6).toFixed(1)} m/s the way of the keys`);
        return `${MOMENTS.length} moments, six ways each: never faster than ${(-most).toFixed(1)} m/s against the keys, ${(on / MOMENTS.length / 6).toFixed(0)} m/s with them`;
    });

    for (const way of WAYS) await check(`No key leads backwards, ${way}`, async () => {
        const all: Backwards[] = [];
        let on = 0;
        for (let flight = 0; flight < 36; flight++) {
            const { camera, world, beat, next, name } = begin(way, flight);
            if (world.far < 0.2) continue;
            const rule = new Backwards(way, name);
            for (let i = 0, left = 0, keys: Key[] = []; i < 4 * beat; i++) {
                if (left-- <= 0) { left = (0.4 + next() * 1.2) * beat; keys = next() < 0.5 ? ['KeyW'] : KEYS[Math.floor(next() * KEYS.length)]!; hold(camera, keys); rule.keys(); }
                const before = [...camera.eye] as Vec3, deep = world.far < -1;
                world.frame(1 / beat);
                // In flight after a jump, momentum carries through a key reversal.
                // Measure the usual response time from touchdown in that case.
                if (way === 'on foot' && !world.walker.grounded) rule.keys();
                rule.now(camera, keys, before, deep, 1 / beat);
                on += Math.max(0, dot(camera.motion, meant(camera, keys)));
            }
            all.push(rule);
        }
        return verdict(all, on);
    });
}

/** What the walker makes of one of the moments of cleft-answers.ts, if the keys ask for `wish`: the last word of a level or a free flight. */
function answer(m: Moment, wish: Vec3): Vec3 {
    const v = (a: readonly (number | null)[], i = 0): Vec3 => [a[i]!, a[i + 1]!, a[i + 2]!], points = (all: Moment['probes']): Probe[] => all.map((p) => ({ at: v(p), out: v(p, 3), far: p[6]!, top: p[7] ?? NaN, hidden: p[8] === 1 }));
    const round: Round = {
        eye: [0, 0, 0], up: [0, 0, 1], clearance: m.clearance, roof: m.roof ?? Infinity, near: m.near && { far: m.near[0]!, out: v(m.near, 1) }, probes: points(m.probes), older: points(m.older),
        walls: m.walls.map((w) => ({ at: v(w), out: v(w, 3), wide: w[6]!, from: v(w, 7), age: 0 })), sights: m.sights.map((s) => ({ from: v(s), course: v(s, 3), far: s[6]!, rise: s[7]! })),
        level: m.level, motion: v(m.motion), down: m.lift < 0, wish: [wish[0], wish[1], 0], climbs: Math.max(0, m.lift + wish[2]), most: m.most, gentle: m.gentle, late: m.late, beat: m.beat, afoot: false,
    };
    const motion = [...(m.free ? approach(round, wish, m.lift) : contact(round, wish, m.lift, m.held, 0.8))] as Vec3;
    halt({ ...round, motion: [...motion] }, motion);
    return motion;
}

/** The same over the ground that the card makes, before rock that is broken as nothing in pretend.ts is, with answers that come five pictures late. */
export async function backwardsOverGround({ renderer, camera, check, stand, settle, idle }: Tools): Promise<void> {
    for (const place of ['gneiss', 'sandstone', 'granite'] as const) await check(`No key leads backwards over the real ground, ${place}`, async () => {
        const { at, look } = VISITS[place], up = unit(at as unknown as Vec3), all: Backwards[] = [];
        await stand(up, 2, 0.4, 0);
        const ground = Math.hypot(...camera.eye) - 2;
        let on = 0;
        for (const way of WAYS) for (const [turned, wheel] of (way === 'on foot' ? [[0, 6], [1.2, 12]] : [[0, 700], [1.2, 200]]) as [number, number][]) {
            const walker = new Behind(), rule = new Backwards(way, `${way}, ${turned} round, wheel ${wheel}`);
            renderer.onFeet = (from, heights, probes) => walker.hear(from, heights, probes);
            try {
                camera.walking = way === 'on foot';
                camera.flight = way === 'free' ? 'free' : 'level';
                const eye = up.map((v) => v * (ground + 5)) as Vec3, course = bearing(at as unknown as Vec3, look);
                camera.look(eye, eye.map((v, k) => v + 10 * course[k]!) as Vec3);
                camera.pitch = -0.03;
                camera.turn(turned, 0);
                camera.speed = wheel;
                renderer.deep = 5;
                await settle();
                camera.guide = (_, wish, seconds) => walker.guide(camera, wish, seconds);
                camera.halt = () => walker.halt(camera);
                const picture = async (): Promise<void> => { walker.step(camera, renderer, 1 / 60); renderer.frame(camera.view(), null); await idle(); };
                for (let i = 0; i < 30; i++) await picture();
                for (const [seconds, keys] of [[1.2, ['KeyW']], [0.7, ['KeyW', 'KeyD']], [0.7, ['KeyW', 'KeyA']], [0.8, ['KeyW', 'KeyC']], [0.7, ['KeyW', 'Space']], [0.7, ['KeyS']]] as [number, Key[]][]) {
                    hold(camera, keys);
                    rule.keys();
                    for (let i = 0; i < seconds * 60; i++) {
                        const before = [...camera.eye] as Vec3, deep = walker.nearest < -1;
                        camera.step(1 / 60);
                        await picture();
                        if (way === 'on foot' && !walker.grounded) rule.keys();
                        rule.now(camera, keys, before, deep, 1 / 60);
                        on += Math.max(0, dot(camera.motion, meant(camera, keys)));
                    }
                }
                all.push(rule);
            } finally {
                camera.held.clear();
                camera.walking = false;
                camera.flight = 'level';
                camera.guide = camera.halt = null;
                renderer.feet = renderer.onFeet = renderer.soon = null;
                renderer.speed = [0, 0, 0];
            }
        }
        return verdict(all, on);
    });
}

/** Whether the rule was kept, and in words. `on`: metres a second the way of the keys, all pictures together. */
export function verdict(all: readonly Backwards[], on: number): string {
    const pictures = all.reduce((sum, r) => sum + r.pictures, 0), against = all.reduce((sum, r) => sum + r.against, 0), pushed = Math.min(...all.map((r) => r.pushed));
    const worst = [...all].sort((a, b) => a.worst - b.worst).slice(0, 3).map((r) => r.what).join('; ');
    must(against === 0, `in ${against} of ${pictures} pictures the eye goes against the keys: ${worst}`);
    must(pushed > -PUSHED, `rock pushes the eye back at ${(-pushed).toFixed(1)} m/s`);
    // Who stands still never goes back either.
    must(on / pictures > 1, `it only stands still: ${(on / pictures).toFixed(1)} m/s the way of the keys`);
    return `${all.length} flights, ${pictures} pictures, never faster than ${Math.max(0, -Math.min(...all.map((r) => r.worst))).toFixed(1)} m/s against the keys, out of rock at ${Math.max(0, -pushed).toFixed(1)} m/s at the most, ${(on / pictures).toFixed(0)} m/s the way of the keys`;
}
