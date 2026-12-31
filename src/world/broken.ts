/**
 * WHY: worlds of other shapes than a ball, to look at and to be checked: with a shaft through the middle, hollow, with craters as wide as continents, broken into hundreds of bits, with stones
 * that hang over whole ground, and with the World Tree cut open. Whatever is said of light and shadow must hold in all of them. Each is a list of shapes like any other, the same every time, with places to look at it from.
 * `mote.world('bits', 1)` or `?world=bits&from=1`. None of it is kept for the next visit.
 */
import type { Vec3 } from '../camera.ts';
import { along, cross, dot, minus, plus, times, unit } from '../vectors.ts';
import { LEAST_RADIUS, MOST_RADIUS, type Edit } from './shapes.ts';

/** Where to stand, what to look at, and the hour. */
export interface Sight { readonly name: string; readonly eye: Vec3; readonly to: Vec3; readonly hours: number }
export interface Broken { readonly edits: readonly Edit[]; readonly sights: readonly Sight[] }

/** Flat open land, and how far its ground is from the middle of the world, metres. */
export const HOME: Vec3 = unit([0.4262082947874388, -0.22255922368036696, 0.8768203244731363]);
const GROUND = 6372020;
const SEASON = 10 * Math.PI / 180;
/** Towards the sun there, as day.ts has it. */
export function sunOver(hours: number, home: Vec3 = HOME): Vec3 {
    const turn = Math.atan2(home[2], home[0]) + (hours - 12) / 12 * Math.PI;
    return [Math.cos(SEASON) * Math.cos(turn), Math.sin(SEASON), Math.cos(SEASON) * Math.sin(turn)];
}
const EAST = unit(cross([0, 1, 0], HOME)), NORTH = cross(HOME, EAST);
/** So far east, north and up of the flat land, metres; along the ground as long as it is near. */
export const near = (east: number, north: number, up: number): Vec3 => {
    const p = plus(plus(times(HOME, GROUND), east, EAST), north, NORTH), r = Math.hypot(...p);
    return times(p, (GROUND + up) / r);
};
const dice = (seed: number): (() => number) => { let s = seed; return () => (s = (s * 48271) % 2147483647) / 2147483647; };
const anywhere = (throw_: () => number): Vec3 => { const z = 2 * throw_() - 1, a = 2 * Math.PI * throw_(), r = Math.sqrt(1 - z * z); return [r * Math.cos(a), z, r * Math.sin(a)]; };
/** The six ways along the axes and the eight into the corners. */
const FOURTEEN: readonly Vec3[] = [...[0, 1, 2].flatMap((k) => [1, -1].map((s) => [0, 1, 2].map((i) => (i === k ? s : 0)) as unknown as Vec3)),
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => unit([n & 1 ? 1 : -1, n & 2 ? 1 : -1, n & 4 ? 1 : -1]))];

/** A shaft from one side of the world to the other, 1,800 km wide. In the middle of the afternoon the sun shines right through it. */
function shaft(): Broken {
    const axis = sunOver(15), side = unit(cross(axis, [0, 1, 0])), wide = 9e5;
    const into = (deep: number, off: number): Vec3 => plus(times(axis, 6.37e6 - deep), off, side);
    return {
        edits: [{ at: times(axis, -7.6e6), to: times(axis, 15.2e6), radius: wide, rough: 0.12, hold: 0, seed: 5, passing: true }],
        sights: [
            { name: 'down the shaft from above', eye: plus(times(axis, 9.5e6), 2.6e6, side), to: times(axis, 5e6), hours: 16.2 },
            { name: 'in the shaft, the sun aslant', eye: into(4e5, 5.5e5), to: into(1.9e6, -9e5), hours: 16.1 },
            { name: 'over its rim', eye: unitTimes(into(0, 1.12e6), 6.46e6), to: into(4e5, -5e5), hours: 16.5 },
            { name: 'from far off, the sun from the side', eye: plus(times(axis, 1.7e7), 1.1e7, side), to: [0, 0, 0], hours: 20.5 },
        ],
    };
}
const unitTimes = (p: Vec3, r: number): Vec3 => times(unit(p), r);

/** A shell some 300 km thick with windows in it. */
function shell(): Broken {
    const throw_ = dice(77), windows: Vec3[] = [];
    while (windows.length < 14) { const w = anywhere(throw_); if (windows.every((v) => dot(v, w) < 0.75)) windows.push(w); }
    // One where the sun comes in at three in the afternoon.
    windows[0] = sunOver(15);
    const sun = sunOver(15), side = unit(cross(sun, [0, 1, 0]));
    return {
        edits: [
            ...FOURTEEN.map((w, k): Edit => ({ at: times(w, 2.45e6), radius: 3.6e6, rough: 0, hold: 0, seed: k + 1, passing: true })),
            ...windows.map((w, k): Edit => ({ at: times(w, 6.1e6), radius: 5e5 + 6e5 * throw_(), rough: 0.25, hold: 0, seed: 40 + k, passing: true })),
        ],
        sights: [
            { name: 'inside, light through the windows', eye: plus(times(sun, 1e6), 3.2e6, side), to: times(sun, -6e6), hours: 15 },
            { name: 'inside, close to the lit wall', eye: plus(times(sun, -5.1e6), 9e5, side), to: plus(times(sun, -5.9e6), 0, side), hours: 15 },
            { name: 'from outside', eye: plus(times(sun, 1.3e7), 1e7, side), to: [0, 0, 0], hours: 15 },
        ],
    };
}

/** Craters as wide as continents, one over the other. */
function craters(): Broken {
    const throw_ = dice(4242), edits: Edit[] = [];
    const dig = (at: Vec3, wide: number, deep: number, seed: number): void => {
        const up = unit(at), bowl = (wide * wide + deep * deep) / (2 * deep);
        edits.push({ at: times(up, GROUND + bowl - deep), radius: Math.min(MOST_RADIUS, bowl), rough: 0.05, hold: 0, seed, deep: -(bowl - deep), passing: true });
    };
    dig(unit(plus(HOME, 0.18, EAST)), 9e5, 4.2e5, 11);
    for (let k = 0; k < 22; k++) { const wide = 9e4 * (1 - 0.985 * throw_()) ** -0.62; dig(anywhere(throw_), Math.min(1.7e6, wide), 0.42 * Math.min(1.7e6, wide), 60 + k); }
    for (let k = 0; k < 16; k++) { const w = unit(along(plus(HOME, (throw_() - 0.2) * 0.35, EAST), 1, NORTH, (throw_() - 0.5) * 0.3)), wide = 9000 * (1 - 0.97 * throw_()) ** -0.8; dig(w, wide, 0.4 * wide, 90 + k); }
    const middle = unit(plus(HOME, 0.18, EAST));
    return {
        edits,
        sights: [
            { name: 'over the rim, the sun low', eye: times(unit(plus(HOME, 0.0, EAST)), 6.55e6), to: times(middle, 6.05e6), hours: 16.6 },
            { name: 'on the floor of the great one', eye: times(middle, 6.02e6), to: plus(times(middle, 6.0e6), 5e5, EAST), hours: 15.5 },
            { name: 'from orbit, evening', eye: plus(times(middle, 1.25e7), -6e6, EAST), to: times(middle, 5e6), hours: 17.2 },
        ],
    };
}

/** Nothing of the world is left but some three hundred bits of it, from a pebble to a moon. */
function bits(): Broken {
    const throw_ = dice(1234);
    // Small ones are bare earth, large ones have the face of the land they were part of.
    const all: Edit[] = [], put = (at: Vec3, radius: number, rough = 0.32): void => { all.push({ at, radius: Math.max(LEAST_RADIUS, radius), ground: true, rough, stuff: radius < 400 ? 1 : 0, seed: 200 + all.length, passing: true }); };
    // One to stand on, nine kilometres wide, with its top where the ground was.
    put(near(0, 0, -4500), 4500, 0.12);
    // Five between a sixth and the sun as it stands at three, each further off than the one before: the shadows on its face go from sharp to soft.
    const sun = sunOver(15), side = unit(cross(sun, HOME)), over = cross(side, sun), screen = plus(plus(times(HOME, GROUND + 2.2e5), 1.7e5, EAST), 1.4e5, NORTH);
    put(screen, 3e4, 0.1);
    for (const [away, x, y, r] of [[4.2e4, -13e3, -8e3, 3e3], [7e4, -3e3, 12e3, 3.6e3], [1.3e5, 5e3, -9e3, 4.4e3], [2.6e5, 14e3, 6e3, 5.4e3], [5.2e5, 0, 1e3, 5e3]] as const) put(plus(plus(plus(screen, away, sun), x, side), y, over), r, 0.25);
    const far = (sizes: () => number, count: number, spread: number, clear: number): void => {
        for (let k = 0, tries = 0; k < count && tries < 9000; tries++) {
            const r = sizes(), at = plus(times(HOME, GROUND + 0.1 * spread), spread * throw_() ** 0.6, anywhere(throw_));
            if (dot(minus(at, times(HOME, GROUND)), HOME) < 0 && Math.hypot(...minus(at, near(0, 0, -4500))) < 4700 + r) continue;
            if (all.some((b) => Math.hypot(...minus(b.at, at)) < (b.radius + r) * clear) || Math.hypot(...minus(at, near(0, 0, 3))) < 1.5 * r + 4) continue;
            put(at, r);
            k++;
        }
    };
    far(() => 0.15 + 0.35 * throw_() ** 3, 50, 9, 1.4);
    far(() => 0.5 * (1 - 0.98 * throw_()) ** -0.7, 60, 120, 1.4);
    far(() => 8 * (1 - 0.98 * throw_()) ** -0.8, 50, 3000, 1.4);
    far(() => 150 * (1 - 0.98 * throw_()) ** -0.8, 50, 6e4, 1.4);
    far(() => 4000 * (1 - 0.98 * throw_()) ** -0.8, 50, 1.2e6, 1.4);
    // The moons: all over where the world was.
    for (let k = 0, tries = 0; k < 40 && tries < 9000; tries++) {
        const r = Math.min(1.4e6, 9e4 * (1 - 0.985 * throw_()) ** -0.7), at = times(anywhere(throw_), 6.2e6 * throw_() ** 0.4);
        if (all.some((b) => Math.hypot(...minus(b.at, at)) < (b.radius + r) * 1.2 + 2e4) || Math.hypot(...minus(at, times(HOME, GROUND))) < 1.6 * r + 1.2e5) continue;
        put(at, r, 0.4);
        k++;
    }
    const gone: Edit[] = [{ at: [0, 0, 0], radius: MOST_RADIUS, rough: 0, hold: 0, passing: true }, ...FOURTEEN.map((w): Edit => ({ at: times(w, 4.3e6), radius: MOST_RADIUS, rough: 0, hold: 0, passing: true }))];
    return {
        edits: [...gone, ...all],
        sights: [
            { name: 'on a bit, pebbles over the ground', eye: near(-9, -5, 2), to: near(3, 2, 0), hours: 14.5 },
            { name: 'among the bits', eye: near(-3500, -9000, 6000), to: near(1500, 2500, -2500), hours: 14 },
            { name: 'among the larger ones', eye: near(-2.5e5, -3.2e5, 2.6e5), to: near(0, 1e5, -6e4), hours: 15 },
            { name: 'five before the sun', eye: plus(plus(plus(screen, 5.2e4, sun), -5.5e4, side), 2.4e4, over), to: plus(screen, 1.4e4, sun), hours: 15 },
            { name: 'the moons', eye: plus(plus(times(HOME, 1.05e7), 9e6, NORTH), -9e6, EAST), to: [0, 0, 0], hours: 15.5 },
        ],
    };
}

/** Whole ground with balls of rock over it, from a hand's breadth to 60 km across, each at the same height in its own size and at ten times that. */
function stones(): Broken {
    const edits: Edit[] = [];
    for (const [k, r] of [0.15, 0.6, 2.5, 10, 160, 2500, 30000].entries()) for (const [j, high] of [0.6, 3, 14].entries())
        edits.push({ at: near(3 + 4.6 * r * (j - 0.6), 4 + 5 * r + k, r * (1 + high)), radius: r, ground: true, rough: 0.25, stuff: r < 400 ? 1 : 0, seed: 300 + 10 * k + j, passing: true });
    return {
        edits,
        sights: [
            { name: 'the small ones', eye: near(-5, -5, 2.2), to: near(3, 12, 0.5), hours: 14.5 },
            { name: 'the middle ones', eye: near(-90, -130, 80), to: near(60, 160, 0), hours: 15 },
            { name: 'the large ones', eye: near(-14000, -26000, 17000), to: near(3000, 18000, 0), hours: 15.5 },
            { name: 'evening', eye: near(-60, -70, 12), to: near(40, 60, 6), hours: 17.4 },
        ],
    };
}

/** The World Tree, cut open by three large balls, as somebody dug it: thin walls, a hollow of 50 km with the sky in it, and roots beside it. */
function tree(): Broken {
    const eye: Vec3 = [6409175.8, 390.4, -26584.2], ahead: Vec3 = [-0.3112899, -0.2692755, 0.9113667], middle = plus(eye, 27000, ahead);
    const balls: [Vec3, number, number][] = [[[6418420.3, -744.4, -21833.6], 27407.8, 45627], [[6420915, -6113.4, -6188.8], 24750.7, 5944], [[6401938.8, -1488.9, -13043.4], 11730.3, 21483]];
    return {
        edits: balls.map(([at, radius, seed]) => ({ at, radius, rough: 0.2, hold: 0.349, seed })),
        sights: [
            { name: 'into the hollow, the sun above', eye, to: middle, hours: 7.18 },
            { name: 'from further off, the sun aslant', eye: plus(middle, -90000, ahead), to: middle, hours: 9.6 },
            { name: 'in the hollow, looking out', eye: plus(middle, -4000, ahead), to: eye, hours: 9.6 },
            { name: 'from 500 km, evening', eye: plus(middle, -5e5, ahead), to: middle, hours: 12.2 },
        ],
    };
}

/** The world as it is, from the same places as the others. */
function whole(): Broken {
    return {
        edits: [],
        sights: [
            { name: 'on flat land', eye: near(-9, -5, 1.8), to: near(3, 6, 1), hours: 15 },
            { name: 'evening from 300 m', eye: near(-9, -5, 300), to: near(2000, 2500, 0), hours: 17.3 },
            { name: 'from 60 km', eye: near(0, 0, 60000), to: near(1e5, 1.2e5, 0), hours: 16.5 },
            { name: 'from orbit', eye: plus(times(HOME, 1.2e7), 5e6, EAST), to: [0, 0, 0], hours: 16 },
        ],
    };
}

export const WORLDS = { shaft, shell, craters, bits, stones, tree, whole } as const;
export type WorldName = keyof typeof WORLDS;
