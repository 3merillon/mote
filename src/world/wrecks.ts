/**
 * WHY: a planet that is hardly there any more, made in one go, to look at its air and its light: what a hand would need an hour for. `?wreck=bits` in the address or `mote.wreck('bits')` in the console makes one and puts the
 * eye where the whole of it is seen. None of it is kept, and what somebody has dug stays written down for the next visit.
 */
import type { Vec3 } from '../camera.ts';
import { cross, dot, plus, times, unit } from '../vectors.ts';
import type { Edit } from './shapes.ts';

const KM = 1000;
/** The side that the holes open to. The World Tree stands a quarter of the way round. */
const FRONT: Vec3 = unit([0.4262, -0.2226, 0.8768]);
const SIDE: Vec3 = unit(cross([0, 1, 0], FRONT)), UP: Vec3 = cross(FRONT, SIDE);

/** Ways spread evenly over a ball. */
const round = (count: number): Vec3[] => Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * i + 1) / count, r = Math.sqrt(1 - y * y), turn = 2.39996323 * i;
    return [r * Math.cos(turn), y, r * Math.sin(turn)];
});
const air = (at: Vec3, radius: number, more: Partial<Edit> = {}): Edit => ({ at, radius, rough: 0.05, passing: true, seed: 7, ...more });
/** All that lies nearer to the middle than about `radius`. No shape is larger than 4,000 km, and no stroke longer than six times its radius. */
const hollow = (radius: number): Edit[] => {
    const off = radius - 3700 * KM;
    return [air([0, 0, 0], 4000 * KM), ...round(off > 2000 * KM ? 40 : 20).map((way) => air(times(way, off), 4000 * KM))];
};
/** Balls of rock, as if the rest had flown off: kilometres to the front, to the side and up, and how large. */
const BITS: readonly (readonly [number, number, number, number])[] = [
    [5200, 900, 1500, 900], [4300, -2900, -700, 620], [2600, 2500, 3900, 520], [1500, -4600, 2300, 760], [900, 1200, -2400, 430], [300, 5200, -900, 680], [-400, -700, 500, 340],
    [-1200, 2600, 2100, 300], [-1700, -2600, -3600, 820], [-2600, 900, -5000, 460], [-3300, 3600, 2900, 700], [-4100, -1500, 1400, 540], [-5300, 1500, -900, 880], [3500, 300, -4300, 380],
    [2300, -900, 1100, 170], [3100, 1700, -500, 140], [1100, -2200, -900, 210], [4700, -900, 3300, 230], [-700, 3900, 4100, 160], [200, -3300, 4600, 190], [6100, -1300, 200, 120], [5600, 2700, -1500, 130],
];
const place = (front: number, side: number, up: number): Vec3 => plus(plus(times(FRONT, front * KM), side * KM, SIDE), up * KM, UP);

export interface Wreck { readonly says: string; readonly shapes: () => Edit[]; /** Where one looks from, kilometres to the front, to the side and up, and what at. */ readonly from: readonly [number, number, number]; readonly to?: readonly [number, number, number]; /** Towards the sun, the same way. */ readonly sun: readonly [number, number, number] }
export const WRECKS = {
    crater: { says: 'A crater as wide as half the planet, down to its core', shapes: () => [{ ...air(times(FRONT, 6900 * KM), 3450 * KM), to: times(FRONT, -6900 * KM), end: 700 * KM }], from: [17000, 5000, 5000], sun: [0.75, 0.6, 0.3] },
    shaft: { says: 'A shaft right through the middle', shapes: () => [7200, 2400, -2400].map((from) => ({ ...air(times(FRONT, from * KM), 800 * KM), to: times(FRONT, -4800 * KM), end: 800 * KM })), from: [16500, 2200, 1500], sun: [0.8, 0.5, 0.35] },
    shell: { says: 'A shell with a window in it', shapes: () => [...hollow(5600 * KM), air(times(FRONT, 6000 * KM), 2600 * KM)], from: [16000, 4000, 3500], sun: [0.7, -0.6, 0.35] },
    third: { says: 'A third of a world', shapes: () => [...[0, 1, 2, 3, 4, 5].flatMap((k) => { const turn = k * Math.PI / 3; return [[2100, 4200], [4300, 2600]].map(([front, off]) => air(place(front!, off! * Math.cos(turn), off! * Math.sin(turn)), 3900 * KM)); }), air(place(2500, 0, 0), 4000 * KM), air(place(5000, 0, 0), 4000 * KM)], from: [9000, 15500, 4500], sun: [0.8, 0.2, 0.45] },
    bits: { says: 'Pieces that hang where the planet was', shapes: () => [...hollow(6900 * KM), ...BITS.map(([f, s, u, r], k): Edit => ({ at: place(f, s, u), radius: r * KM, rough: 0.35, ground: true, stuff: 1, seed: 11 * k + 3, passing: true }))], from: [14500, 9500, 5500], sun: [0.35, 0.85, 0.4] },
    nothing: { says: 'Nothing left at all', shapes: () => hollow(6900 * KM), from: [15000, 9000, 5000], sun: [0.3, 0.9, 0.3] },
} as const satisfies Record<string, Wreck>;
export type WreckName = keyof typeof WRECKS;
export const isWreck = (name: string | null): name is WreckName => name !== null && Object.hasOwn(WRECKS, name);

/** A place or a way of a wreck in the world's own axes: metres, or of length 1. */
export const wreckPlace = ([f, s, u]: readonly [number, number, number]): Vec3 => place(f, s, u);
export const wreckWay = ([f, s, u]: readonly [number, number, number]): Vec3 => unit(place(f, s, u));
/** How much of the land it leaves, by asking places spread through the world: for the checks. */
export const near = (p: Vec3, edit: Edit): boolean => {
    const to = edit.to ?? [0, 0, 0], long = dot(to, to), off = plus(p, -1, edit.at), t = long > 0 ? Math.min(1, Math.max(0, dot(off, to) / long)) : 0;
    return Math.hypot(...plus(off, -t, to)) < edit.radius;
};
