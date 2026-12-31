/**
 * WHY: what a stone from the sky leaves in the ground. It is made of the same shapes as what a hand digs, but it lies on the land as it is there: the rim follows its slope, and where the land is too uneven to carry one
 * there is none. Before, every rim was a dome laid level at a guessed height, and stood in the air over a valley or lay buried in a hill.
 *
 * How fast a stone comes and how steeply says how large the hole is, how high the rim, and to which side it was thrown.
 */
import type { Vec3 } from '../camera.ts';
import { cross, dot, plus, times, unit } from '../vectors.ts';
import { broadOf, howFar, liesIn } from './old-holes.ts';
import type { Edit, Written } from './shapes.ts';

/** A stone on its way. `way`: where it flies, one long. `size`: its radius, metres. `pace`: how fast, in times of what is usual. */
export interface Stone { readonly way: Vec3; readonly size: number; readonly pace: number }
/** Where it met the ground, and how the land lies there: so many heights round about, metres above or below that place, `wide` away from it, the first to `side` and on towards `cross(up, side)`, and as many more `far` away.
 * `bit`: nothing lies round about, it is a piece on its own in the air, smaller than the crater. */
export interface Land { readonly at: Vec3; readonly up: Vec3; readonly side: Vec3; readonly wide: number; readonly far: number; readonly heights: ArrayLike<number>; readonly bit?: boolean }

const TIMES_SIZE = 10;          // a crater's radius in radii of the stone, straight down at the usual pace
/** From the middle of a crater to its crest, metres: a fast stone makes a larger one, and a slanting one a smaller. */
export const widthOf = ({ way, size, pace }: Stone, up: Vec3): number => TIMES_SIZE * size * pace ** 0.44 * steepness(way, up) ** (1 / 3);
const steepness = (way: Vec3, up: Vec3): number => Math.min(1, Math.max(0.12, -dot(way, up)));

/** How the land lies as a whole: how high it is `wide` away, metres, and the slopes to `side` and across of the plane that fits best all those heights that `counts` lets count. */
export function layOf({ wide, far, heights }: Pick<Land, 'wide' | 'far' | 'heights'>, counts: (k: number) => boolean = () => true): { high: number; along: number; across: number } {
    const n = heights.length / 2, all = Array.from({ length: 2 * n }, (_, k) => k).filter(counts), near = all.filter((k) => k < n);
    const mean = (some: readonly number[], of: (k: number) => number): number => some.reduce((sum, k) => sum + of(k), 0) / Math.max(1, some.length);
    const x = (k: number): number => (k < n ? wide : far) * Math.cos(2 * Math.PI * k / n), y = (k: number): number => (k < n ? wide : far) * Math.sin(2 * Math.PI * k / n), mx = mean(all, x), my = mean(all, y);
    const [xx, xy, yy, xh, yh] = [(k: number) => (x(k) - mx) ** 2, (k: number) => (x(k) - mx) * (y(k) - my), (k: number) => (y(k) - my) ** 2, (k: number) => (x(k) - mx) * heights[k]!, (k: number) => (y(k) - my) * heights[k]!].map((of) => mean(all, of)) as [number, number, number, number, number];
    // Heights that lie on one line say nothing of the slope across it.
    const by = xx * yy - xy * xy, plane = by > 0.02 * (xx + yy) ** 2, along = plane ? (xh * yy - yh * xy) / by : 0, across = plane ? (yh * xx - xh * xy) / by : 0;
    return { high: mean(near, (k) => heights[k]! - along * x(k) - across * y(k)), along, across };
}
/** How far off a crater of that width the land is looked at too: past the foot of its rim, however flat the stone comes in. */
export const farOf = (stone: Stone, up: Vec3): number => { const wide = widthOf(stone, up); return 2.2 * wide + 0.5 * longOf(stone, up, wide); };

const STEEPEST = 0.9;                   // the slope of a rim is no steeper than this, whatever the land does
const GRAZES = 0.42;                    // sine of the angle under which a hole is longer than wide: it ploughs on
const longOf = (stone: Stone, up: Vec3, wide: number): number => 2.2 * wide * Math.max(0, 1 - steepness(stone.way, up) / GRAZES);
const KEPT_FROM = 0.4, LAND_FROM = 1.3;  // of a crater's radius: smaller old holes are buried under its rim, and one that is so much larger, and in which the stone came down, is the land it lies on
const MOST_AGAIN = 12;                  // old holes that are dug again, at most
const SPARED = [1, 2] as const;         // of the heights on either ring, so many may lie as low as they like: there is another hole
const FLAT_FROM = 1500, FLAT_TO = 6000; // metres: a small crater is a bowl. Of these sizes the ground cannot hold one: it is flat, with a mountain in the middle
const EARTH = 1, BROKEN = 2;            // what is thrown out: cuts.wgsl
const SOIL = 3;                         // metres: deeper down there is none, whatever the place
const dice = (): number => Math.floor(Math.random() * 65536);

/** The shapes of a crater: the ground is raised in a flat dome first, whose flank is the rim, and then the bowl is taken out. Where what was thrown went, the dome is higher. `old`: the holes round there: old-holes.ts. */
export function crater(stone: Stone, land: Land, seed: () => number = dice, old: readonly Written[] = []): Edit[] {
    const { at, up, side, heights } = land, n = heights.length / 2, across = cross(up, side), ring = [land.wide, land.far] as const;
    const beside = old.filter((s) => { const broad = broadOf(s); return broad > KEPT_FROM * land.wide && !(broad > LAND_FROM * land.wide && liesIn(s, at)); });
    /** A place so far to either side of it and so high, metres. */
    const place = (x: number, y: number, high: number): Vec3 => plus(plus(plus(at, x, side), y, across), high, up);
    // How the land lay before those holes were there.
    const whole = Array.from({ length: 2 * n }, (_, k) => { const r = ring[k < n ? 0 : 1], a = 2 * Math.PI * k / n, p = place(r * Math.cos(a), r * Math.sin(a), heights[k]!); return !beside.some((s) => liesIn(s, p)); });
    const lay = layOf(land, (k) => whole[k]!), steep = Math.min(1, STEEPEST / Math.max(1e-6, Math.hypot(lay.along, lay.across)));
    const out = unit(plus(plus(up, -steep * lay.along, side), -steep * lay.across, across)), wide = widthOf(stone, out), sine = steepness(stone.way, out);
    const flat = plus(stone.way, -dot(stone.way, out), out), on: Vec3 = Math.hypot(...flat) > 1e-3 ? unit(flat) : [0, 0, 0];
    const long = longOf(stone, out, wide), to = times(on, long), begin = (p: Vec3): Vec3 => plus(p, -0.5, to), line = long > 0.05 * wide ? { to } : {};
    // On the floor of an old hole the new one goes on through rock, and throws that out, not soil.
    const under = Math.max(0, ...old.filter((s) => liesIn(s, at)).map((s) => s.deep - Math.hypot(...at) + Math.hypot(...s.at)));
    const common = { stuff: under > SOIL ? BROKEN : EARTH, passing: true } as const, shapes: Edit[] = [];
    const rise = 0.23 * wide * (0.55 + 0.45 * Math.min(1.6, stone.pace)), radius = (2.4 * wide * wide + rise * rise) / (2 * rise), thrown = 0.42 * wide * (1 - sine * sine);
    const from = begin(plus(plus(times(up, lay.high), rise - radius, out), thrown, on));
    /** How high its top is over a place, metres. */
    const top = (a: number, b: number): number => Math.max(...[0, 0.5, 1].map((t) => { const c = plus(from, t, to); return dot(c, up) + Math.sqrt(Math.max(0, radius * radius - (a - dot(c, side)) ** 2 - (b - dot(c, across)) ** 2)); }));
    // The dome is the cap of a ball some five times as large as the crater. Laid on the flank of an old hole it leant over with that, and stood out of the level land beside it as a hill. So it sinks until nothing of it does,
    // past its foot, and until it is no thicker anywhere than on level land. On uneven land there is little left of it, or nothing.
    const over = (which: 0 | 1, most: number): number => {
        const all = Array.from({ length: n }, (_, k) => k).filter((k) => whole[which * n + k]).map((k) => top(ring[which] * Math.cos(2 * Math.PI * k / n), ring[which] * Math.sin(2 * Math.PI * k / n)) - heights[which * n + k]! - most).sort((a, b) => b - a);
        return all[Math.min(SPARED[which], all.length - 1)] ?? 0;
    };
    const sinks = Math.max(0, over(0, rise), over(1, 0)), stands = whole.slice(0, n).filter(Boolean).length > 1;
    // Nor does a piece in the air carry one: it would be a ball of earth where there was none. Only the hole is left, and takes it away.
    if (!land.bit && stands && rise - sinks > 0.04 * wide) {
        shapes.push({ at: plus(plus(at, 1, from), -sinks, up), radius, ...line, deep: under + sinks - dot(from, up), ground: true, rough: 0.012 * 5 * wide / radius, seed: seed(), ...common });
        // The holes it reaches into, dug again.
        const on_ = Array.from({ length: 96 }, (_, k): [number, number] => { const a = 2 * Math.PI * k / 16, r = (0.7 + 0.18 * Math.floor(k / 16)) * wide, end = long > 0.05 * wide ? (k % 2 - 0.5) : 0; return [r * Math.cos(a) + end * dot(to, side), r * Math.sin(a) + end * dot(to, across)]; });
        const reached = beside.filter((s) => on_.some(([x, y]) => howFar(s, place(x, y, top(x, y) - sinks)) < 1)).sort((a, b) => b.radius - a.radius).slice(0, MOST_AGAIN);
        // They belong to the show like the rest of it. As what they were they would be saved a second time, over what was heaped up in them since.
        shapes.push(...reached.map((s) => ({ ...s, passing: true })));
    }
    const large = Math.min(1, Math.max(0, Math.log(wide / FLAT_FROM) / Math.log(FLAT_TO / FLAT_FROM))), lifted = 0.8 + 1.6 * large, bowl = Math.hypot(lifted, 0.96), middle = plus(at, 0.5 * lay.high, up);
    shapes.push({ at: begin(plus(middle, lifted * wide, out)), radius: bowl * wide, ...line, rough: 0.11 / bowl, seed: seed(), deep: under - lifted * wide, passing: true });
    if (large > 0.2) shapes.push({ at: plus(middle, (lifted - bowl - 0.10) * wide, out), radius: 0.22 * wide, deep: under + (bowl - lifted + 0.10) * wide, ground: true, rough: 0.3, seed: seed(), ...common, stuff: BROKEN });
    return shapes;
}
