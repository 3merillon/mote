/**
 * WHY: stones on their way down from the sky, to be watched: each comes in as a line in the style of the spade, with a ring where it will hit, and leaves its crater when it does (impacts.ts).
 *
 * Every one of them meets the ground that is there. The card is asked where that is before the first comes into sight (src/gpu/strikes.ts), and again for each that comes down where another has changed the ground since.
 */
import type { Vec3 } from '../camera.ts';
import type { Line } from '../gpu/lines.ts';
import type { Met, Strike } from '../gpu/strikes.ts';
import { cross, dot, minus, plus, square, times, unit } from '../vectors.ts';
import { crater, farOf, layOf, widthOf, type Land, type Stone } from './impacts.ts';
import { openHoles } from './old-holes.ts';
import { CHANGED, type Edit, type Written } from './shapes.ts';

/** A stone that is to come. `through`: a place on its way, near the ground. `begins`: seconds after the first. `makes`: something else than a crater. `near`: it hits what lies there, whatever else is in its way. */
export interface Throw extends Stone { readonly through: Vec3; readonly begins: number; readonly makes?: readonly Edit[]; readonly near?: boolean }
export type Near = (middle: Vec3, reach: number) => readonly Written[];
export interface Asks { ask(strikes: readonly Strike[], hear: (met: readonly Met[]) => void): boolean; readonly busy: boolean }

interface Flight { readonly of: Throw; readonly up: Vec3; readonly side: Vec3; readonly wide: number; readonly far: number; readonly from: Vec3; land: Land | null; asked: boolean; knows: number; done: boolean; went: number }

const LASTS = 1.1;                      // seconds in sight, at the usual pace
const FADES = 0.8;                      // seconds that its line stays
const COMES = 2.5, TRAIL = 0.8;         // how long its line is, and the bright part of it, in times of how far off all this happens
const HIGH = 20000, HIGHER = 30;        // metres, and times as far: from so far up its way is followed
const AGAIN = 0.35;                     // seconds before it is down it is asked about again, if the ground has changed since
const APART = 2.2;                      // radii of both together: so far from each other two craters know nothing of each other
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Shower {
    private readonly flights: Flight[];
    private readonly away: number;
    private time = 0;
    /** Lots of craters put into the world so far, how many of them are in the picture, and which lots lie where. */
    private lots = 0; private there = 0;
    private readonly made: { at: Vec3; wide: number; lot: number; high: number }[] = [];
    /** `away`: how far off all this happens, metres. */
    constructor(stones: readonly Throw[], away: number) {
        this.away = away;
        this.flights = stones.map((of) => {
            const up = unit(of.through), wide = widthOf(of, up);
            return { of, up, side: square(of.way, up), wide, far: farOf(of, up), from: plus(of.through, -(of.near ? 0.6 * wide : HIGH + HIGHER * away), of.way), land: null, asked: false, knows: 0, done: false, went: 0 };
        });
    }
    get over(): boolean { return this.flights.every((f) => f.done && f.went > FADES); }

    /** What has come down so far: where, how wide, and how high the land round there was above that place. */
    get down(): readonly { readonly at: Vec3; readonly wide: number; readonly high: number }[] { return this.made; }

    /** So many seconds on. What has come down since, to be put into the world. `busy`: the lot before is not in the picture yet. `near`: the shapes that the world has there. */
    step(seconds: number, busy: boolean, asks: Asks, near: Near): Edit[] {
        if (!busy) this.there = this.lots;
        this.wonder(asks);
        // Nothing comes into sight before it is known where it goes.
        if (this.flights.some((f) => !f.asked)) return [];
        this.time += seconds;
        const now: Edit[] = [], lot = this.lots + 1;
        for (const f of this.flights) {
            if (f.done) { f.went += seconds; continue; }
            if (this.left(f) > 0) continue;
            if (!f.land) { f.done = true; f.went = FADES; continue; }
            if (busy || this.stale(f)) continue;
            const some = f.of.makes ?? crater(f.of, f.land, undefined, openHoles(near(f.land.at, 2 * f.far), f.up));
            // What does not go into one frame would be seen half done.
            if (now.length > 0 && now.length + some.length > CHANGED) continue;
            now.push(...some);
            this.made.push({ at: f.land.at, wide: f.wide, lot, high: layOf(f.land).high });
            f.done = true;
        }
        if (now.length > 0) this.lots = lot;
        return now;
    }
    /** Seconds until it is down. */
    private left({ of }: Flight): number { return of.begins + LASTS / of.pace - this.time; }
    /** Has the ground there changed since it was asked about? */
    private stale(f: Flight): boolean { return !f.of.makes && this.made.some((m) => m.lot > f.knows && Math.hypot(...minus(m.at, f.land!.at)) < APART * (m.wide + f.wide)); }
    private wonder(asks: Asks): void {
        if (asks.busy) return;
        const some = this.flights.filter((f) => !f.done && (!f.asked || (f.land && this.left(f) < AGAIN && this.stale(f) && f.knows < this.there))).slice(0, 64), knows = this.there;
        if (some.length === 0) return;
        asks.ask(some.map(({ of, up, side, wide, far, from }) => ({ from, way: of.way, last: of.near ? 3 * wide : 3 * (HIGH + HIGHER * this.away), wide, far, up, side })), (met) => some.forEach((f, k) => {
            const { away, heights, bare } = met[k]!, level = (): Float32Array => new Float32Array(heights.length), bit = bare > heights.length / 4;
            f.asked = true;
            f.knows = knows;
            // A stone that nothing stops goes by. One that was to hit what lies there does so.
            const { up, side, wide, far } = f, lies = { up, side, wide, far };
            f.land = away >= 0 ? { at: plus(f.from, away, f.of.way), ...lies, heights: bit ? level() : heights, bit } : f.of.near ? { at: f.of.through, ...lies, heights: level() } : null;
        }));
    }

    /** What there is to see of them from there. */
    lines(eye: Vec3): Line[] {
        const all: Line[] = [], { away } = this;
        if (this.flights.some((f) => !f.asked)) return all;
        for (const f of this.flights) {
            const { of } = f, lasts = LASTS / of.pace, left = this.left(f), fades = f.done ? 1 - smooth(0, FADES, f.went) : 1;
            if (left > lasts || fades <= 0) continue;
            const reach = COMES * away, comes = smooth(0, 0.25, 1 - left / lasts), end = f.land?.at ?? of.through, high = f.land ? Math.max(0, left) : left;
            const head = plus(end, -reach * high / lasts, of.way), back = (far: number): Vec3 => plus(head, -far, of.way);
            all.push({ from: back(TRAIL * away * of.pace), to: head, sure: 0, sureTo: 0.95 * fades, wide: 2 }, { from: back(3 * reach), to: head, sure: 0, sureTo: 0.22 * fades * comes, wide: 1.2 });
            if (!f.land) continue;
            if (high > 0) {
                all.push({ from: head, to: end, sure: 0.22 * comes, sureTo: 0.5 * comes, wide: 1.2 });
                const off = minus(head, eye), size = Math.max(of.size, 0.003 * Math.hypot(...off)), across = square([0, 1, 0], unit(off));
                loop(all, 14, 0.95, (_k, turn) => plus(plus(head, size * Math.cos(turn), across), size * Math.sin(turn), cross(unit(off), across)));
            }
            // Where it will hit, on the land there.
            const { heights } = f.land, n = heights.length / 2, other = cross(f.up, f.side), sides = 32, height = (k: number): number => { const t = k * n / sides, i = Math.floor(t); return heights[i % n]! + (t - i) * (heights[(i + 1) % n]! - heights[i % n]!); };
            loop(all, sides, 0.6 * comes * fades, (k, turn) => plus(plus(plus(end, height(k) + 0.02 * f.wide, f.up), f.wide * Math.cos(turn), f.side), f.wide * Math.sin(turn), other));
        }
        return all;
    }
}
/** A closed line through so many places. */
function loop(all: Line[], many: number, sure: number, place: (k: number, turn: number) => Vec3): void {
    const p = (k: number): Vec3 => place(k % many, 2 * Math.PI * (k % many) / many);
    for (let k = 0; k < many; k++) all.push({ from: p(k), to: p(k + 1), sure, sureTo: sure, wide: 1.5 });
}

/** So many stones that come from about the same part of the sky, as they do where a larger one has broken up, and a few strays. `place`: of the ground, so far to the side and so far on, `from`: the part of the sky, one long. */
export function rain(many: number, away: number, from: Vec3, place: () => Vec3, next: () => number = Math.random): Throw[] {
    let begins = 0;
    return Array.from({ length: many }, () => {
        const through = place(), up = unit(through), spread = next() < 0.15 ? 1.2 : 0.22, off = (): number => spread * (next() + next() - 1);
        let sky = unit([from[0] + off(), from[1] + off(), from[2] + off()]);
        // None comes out of the ground, or so flat that it never lands.
        const high = dot(sky, up);
        if (high < 0.2) sky = unit(plus(sky, 0.25 - high, up));
        // Many small ones to a large one.
        const size = 0.0018 * away * Math.min(6, (1 - 0.97 * next()) ** -0.62), pace = 0.6 + 0.9 * next();
        begins += 0.23 * next();
        return { way: times(sky, -1), size, pace, through, begins };
    });
}
