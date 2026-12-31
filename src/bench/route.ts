/**
 * Camera tracks for the timed flight. Survey coordinates stay in the frame of
 * the terrain or the tree. Only the final View is in planet space, in metres.
 */
import type { Vec3, View } from '../camera.ts';
import { along, cross, minus, plus, times, unit } from '../vectors.ts';
import { Day } from '../world/day.ts';
import { RADIUS } from '../world/ground.ts';
import { destination, isOutlook } from '../world/outlooks.ts';
import { gaze } from '../world/places.ts';
import type { Edit } from '../world/shapes.ts';
import { onPlanet, worldTree } from '../world/tree-site.ts';

const DEG = Math.PI / 180;
export const HOLD = 3;
export const ESCAPE = 1_000_000; // m/s, measured separately during the pullback

export interface Shot {
    name: string;
    seconds: number;
    sun: Vec3;
    view(seconds: number): View;
    /** What is dug on the way, and when it is asked for. */
    cuts?: readonly Cut[];
}
export interface Cut { readonly at: number; readonly shapes: readonly Edit[] }

// Monotone cubic interpolation. A stop or reversal has zero tangent, so a
// camera passing a sill cannot overshoot it between the surveyed positions.
type Key = readonly [seconds: number, ...values: number[]];
function curve(keys: readonly Key[]) {
    const rate = (i: number, n: number) => {
        const a = keys[i]!, b = keys[i + 1]!;
        return (b[n]! - a[n]!) / (b[0] - a[0]);
    };
    const slopes = keys.map((key, i) => key.map((_, n) => {
        if (i === 0 || i === keys.length - 1) return 0;
        const a = rate(i - 1, n), b = rate(i, n);
        return a * b > 0 ? 2 * a * b / (a + b) : 0;
    }));
    return (seconds: number) => {
        let i = 0;
        while (i < keys.length - 2 && seconds > keys[i + 1]![0]) i++;
        const a = keys[i]!, b = keys[i + 1]!, span = b[0] - a[0];
        const t = Math.max(0, Math.min(1, (seconds - a[0]) / span)), u = 1 - t;
        return (n: number) => a[n]! * u*u*(1 + 2*t) + b[n]! * t*t*(1 + 2*u)
            + span * t*u * (u * slopes[i]![n]! - t * slopes[i + 1]![n]!);
    };
}

function frame(eye: Vec3, axis: Vec3, pan: number, tilt: number, lens: number, leaps: number): View {
    const vertical = unit(eye), side = unit(cross(axis, vertical)), flat = cross(vertical, side);
    const right = along(side, Math.cos(pan * DEG), flat, -Math.sin(pan * DEG));
    const ahead = along(cross(vertical, right), Math.cos(tilt * DEG), vertical, Math.sin(tilt * DEG));
    return { eye, ahead, right, up: cross(right, ahead), fov: lens * DEG, leaps };
}

// What is dug: when, from where to where (forward, sideways, rise), how wide, and how far below the land as it was, metres.
type Spot = readonly [number, number, number];
type Bite = readonly [seconds: number, from: Spot, to: Spot, radius: number, deep: number];
// A tunnel bitten out piece by piece, each from where the last one ended.
function bore([begins, from]: readonly [number, Spot], [ends, to]: readonly [number, Spot], pieces: number, radius: number, deep: number): Bite[] {
    const along = (k: number): Spot => from.map((v, i) => v + (to[i]! - v) * k / pieces) as unknown as Spot;
    return Array.from({ length: pieces }, (_, k) => [begins + (ends - begins) * k / (pieces - 1), along(k), along(k + 1), radius, deep] as const);
}

// Time, forward, sideways, rise (metres), pan, tilt and vertical lens (degrees).
function landscape(key: string, leaps: number, keys: Key[], { hours, name, bites = [] }: { hours?: number; name?: string; bites?: readonly Bite[] } = {}): Shot {
    const place = destination(key)!;
    if (!isOutlook(place)) throw new Error('Missing benchmark outlook ' + key);
    const up = unit(place.at), way = unit(gaze(place)), right = cross(way, up);
    const track = curve(keys);
    const there = (forward: number, sideways: number, rise: number): Vec3 => plus(plus(times(up, place.radius + rise), forward, way), sideways, right);
    return {
        name: name ?? place.name, cuts: bites.map(([at, from, to, radius, deep], n) => ({
            at, shapes: [{ at: there(...from), to: minus(there(...to), there(...from)), radius, rough: 0.2, hold: 0.35, seed: 7 * n + 1, deep }],
        })), seconds: keys.at(-1)![0], sun: new Day(place.at, hours ?? place.hours).sun,
        view(seconds) {
            const k = track(seconds);
            const eye = there(k(1), k(2), k(3));
            return frame(eye, way, k(4), k(5), k(6), leaps);
        },
    };
}

// Follow the lower arcade in fossil.wgsl out along its +Z axis. Clear the
// lip before climbing. Log distances keep the acceleration smooth over six
// orders of magnitude. The last tilt places the planet below the wordmark.
const exit = curve([
    // seconds, height over datum, north, east (km), pan, tilt, lens
    [0,   8.75,  0.8, 11.8,  58,   0, 53],
    [3,   8.95,  0.5, 13.8,  33,  -2, 57],
    [6,   9.35,  0.1, 17.6,   5,  -2, 60],
    [8,  10.20,  0,   22.5,   0,   3, 61],
    [10, 16,    -1,   32,    -1,  15, 62],
    [12, 38,    -7,   63,    -2,  16, 62],
    [14, 68,   -16,  114,    -2,   2, 60],
    [16, 99,   -24,  190,    -1,  -8, 59],
    [18, 290,  -46,  348,     1, -28, 58],
    [20, 1550, -92,  590,     6, -61, 58],
    [22, 9500,-250,  780,    23, -82, 59],
    [24, 35500,-390, 820,    51, -83.2,60],
].map(([t, h, y, z, pan, tilt, lens]) => [t!, Math.log(h!), y!, Math.log(z!), pan!, tilt!, lens!]));

const fallback = destination('trench')!;
const basin = unit(fallback.at), back = times(unit(gaze(fallback)), -1);
const departure = worldTree ? onPlanet([1, 0, 0]) : basin;
const retreat = worldTree ? onPlanet([0, 0, 1]) : back;
const sideways = cross(retreat, departure);
const treeSun = new Day([1, 0, 0], 16.8).sun;
const finale: Shot = {
    name: worldTree ? 'World Tree' : 'Trench bend', seconds: 24,
    sun: worldTree ? onPlanet(treeSun) : new Day(basin, fallback.hours!).sun,
    view(seconds) {
        const k = exit(seconds), rise = Math.exp(k(1)), east = Math.exp(k(3));
        // Sweep to the night side as the horizon closes into a disc.
        const swing = Math.max(0, Math.min(1, (seconds - 18) / 6));
        const turn = 0.37 * swing*swing*(3 - 2*swing);
        const radius = RADIUS + rise * 1000;
        const eye = plus(plus(times(departure, radius * Math.cos(turn)), 1000 * k(2), sideways),
            east * 1000 - radius * Math.sin(turn), retreat);
        // With the tree disabled, keep the trench in sight until the horizon curves away.
        const blend = Math.max(0, Math.min(1, (seconds - 10) / 8));
        const tilt = worldTree ? k(5) : -36 + (k(5) + 36) * blend*blend*(3 - 2*blend);
        return frame(eye, times(retreat, -1), k(4), tilt, k(6), -3);
    },
};

// The crown of the arch is bitten off from afar. Then a tunnel goes through its pier, always a second and more ahead of
// the eye that flies in after it, comes out under the span, and the land behind it falls into one last hole.
const digging = landscape('keystone', -4, [
    [0,    -250, -1750, 520,  48,  -1, 50],
    [2.6,   180, -1290, 400,  47,  -1, 52],
    [4.6,   850,  -620, 262,  44,  -1, 60],
    [6.3,  1080,  -400, 258,  44,  -1, 63],
    [7.6,  1262,  -225, 258,  38,   0, 64],
    [8.6,  1430,  -170, 285,  12,   6, 63],
    [10,   1750,  -230, 480,  -3, -12, 60],
    [12,   2050,  -290, 730,  -5, -23, 58],
], { name: 'Digging at Sunlit arch', bites: [
    [0.4, [1270, -830, 600], [1290, -790, 610], 130, 0],
    [0.9, [900, -490, 690], [930, -440, 700], 130, 0],
    [1.4, [1060, -680, 670], [1090, -640, 680], 190, 0],
    ...bore([2.1, [835, -634, 264]], [6, [1290, -198, 256]], 20, 36, 480),
    [8.8, [3400, -420, -190], [3400, -220, -110], 460, 0],
] });

export const ROUTE: readonly Shot[] = [
    // Follow the ripple crest, glance into the sunrise and turn along the ridge.
    landscape('windward', -1, [
        [0,      0,    0, -0.86, -11, -39, 50],
        [1.7,  3.8, -0.8, -0.45, -37, -23, 54],
        [3.8,   18,   -7,   1.4, -65,  -6, 60],
        [5.5,   42,  -11,   4.5, -39, -10, 63],
        [7.5,   92,   -4,    15,   7, -16, 62],
        [10,   183,   48,    42,  34,  -5, 55],
    ]),
    // The gravel falls away between two boulders. Skim it in direct sun
    // before lifting over the edge and looking back towards the high wall.
    landscape('cirque', -2, [
        [0,     16.30, -14.18, -6.86, -25, -51, 49],
        [1.4,   16.78, -14.47, -6.99, -34, -38, 54],
        [2.75,  18.35, -15.41, -7.29, -46, -24, 60],
        [3.8,   21.25, -17.15, -7.42, -60, -17, 63],
        [5.3,      34,    -28,  -3.8, -70, -17, 65],
        [7,        78,    -83,    25, -46,   0, 62],
        [8.6,     183,   -143,    94,  -8,   9, 57],
        [10,      350,   -157,   218,  17,   4, 54],
    ], { hours: 8.85 }),
    digging,
    finale,
];
export const DURATION = ROUTE.reduce((s, shot) => s + shot.seconds, 0);
