/**
 * WHY: what the card says of a frame a few frames later: where each answer lies in the one buffer that is read back, and what the numbers mean. And who gets an answer: feet that stand still ask only now and then.
 */
import { RADIUS } from '../world/ground.ts';
import type { Vec3 } from '../camera.ts';
import { fromHalf } from './half.ts';
import type { Aim, Drawn, Feet, Meter, Pops, Spot } from './look.ts';

export const WORK_BYTES = 48;
export const METER_BYTES = 8;
export const FEET_REST = 8;         // frames after which feet that have not moved ask again,
export const FEET_REST_IN_NEW = 3;  // and while ground is being made, somewhere
export const RAYS = 25;                    // answers of feet.wgsl, four numbers each: rays down, then probes along the way
export const HEIGHTS = 64 * 4;
export const STEPS_BYTES = 2048;
export const WIDE_BYTES = 16;
export const COUNT_BYTES = 48;             // a scene's own, at most
// Where each of these lies in what is read back.
export const AT_METER = WORK_BYTES, AT_HEIGHTS = AT_METER + METER_BYTES, AT_STEPS = AT_HEIGHTS + HEIGHTS * 4, AT_WIDE = AT_STEPS + STEPS_BYTES, AT_COUNTS = AT_WIDE + WIDE_BYTES;
/** The middle pixel of the picture, and of `offsets` (shade.wgsl): how near it is, and how the ground faces there. */
export const AT_AIM = AT_COUNTS + COUNT_BYTES, AIM_BYTES = 8;
export const BACK_BYTES = AT_AIM + 2 * AIM_BYTES;

/** What was asked for the feet last, in which frame, and how many bricks the ground had made by then. */
export interface Asked { readonly feet: Feet; readonly turn: number; readonly made: number }
/** Who stands still asks for the same place in every frame, and that took a third of a millisecond: one thread for each ray, and the card waits for the longest. The answer is the same
 * until new ground arrives. */
export function asksAnew(feet: Feet, asked: Asked | null, turn: number, made: number): boolean {
    if (!asked || turn - asked.turn >= (asked.made === made ? FEET_REST : FEET_REST_IN_NEW)) return true;
    const { feet: was } = asked, near = (a: Vec3, b: Vec3, by: number): boolean => Math.abs(a[0] - b[0]) < by && Math.abs(a[1] - b[1]) < by && Math.abs(a[2] - b[2]) < by;
    const pace = (feet.arc ?? 0) * RADIUS + (feet.straight ?? 0), paced = (was.arc ?? 0) * RADIUS + (was.straight ?? 0);
    if (!near(feet.at, was.at, 0.001) || !near(feet.down, was.down, 1e-6) || Math.abs(pace - paced) > 0.01 || Math.abs((feet.rise ?? 0) - (was.rise ?? 0)) > 0.01) return true;
    return pace > 0.01 && !near(feet.course ?? [0, 0, 0], was.course ?? [0, 0, 0], 0.001);
}

export function drawnIn(w: Uint32Array): Drawn {
    return { splats: w[4]!, pages: w[5]!, blocks: w[7]!, wide: w[AT_WIDE / 4 + 1]!, late: w[10]!, worst: w[11]! / 100 };
}
export function meterIn(w: Uint32Array): Meter {
    return { gaps: w[AT_METER / 4]!, open: w[AT_METER / 4 + 1]! };
}
/** What feet.wgsl found: `RAYS` heights, how far up a roof is, and the probes. */
export function feltIn(all: ArrayBuffer): { heights: Float32Array; probes: Float32Array } {
    const found = new Float32Array(all, AT_HEIGHTS, HEIGHTS), heights = new Float32Array(RAYS + 1);
    for (let i = 0; i < RAYS; i++) heights[i] = found[i * 4]!;
    heights[RAYS] = found[3]!;
    // Behind the probes, how high the land is at each.
    const probes = new Float32Array((HEIGHTS / 4 - RAYS) * 5), count = HEIGHTS / 4 - RAYS;
    probes.set(found.subarray(RAYS * 4));
    for (let k = 0; k < count; k++) probes[count * 4 + k] = found[(k % RAYS) * 4 + 1 + Math.floor(k / RAYS)]!;
    return { heights, probes };
}
/** Where one points, by what that place in the picture was. `way`: `wayThrough`. `deep`: what nearness was told times (`Frame.deep`). Into the sky: null. */
export function aimIn(all: ArrayBuffer, eye: Vec3, way: Vec3, on: Spot, deep: number, version: number): Aim | null {
    const near = fromHalf(new Uint16Array(all, AT_AIM, 4)[3]!), facing = new Int8Array(all, AT_AIM + AIM_BYTES + 4, 3);
    if (!(near > 0)) return null;
    const long = Math.hypot(...way), away = deep / near * long, ahead = way.map((v) => v / long) as Vec3, l = Math.hypot(facing[0]!, facing[1]!, facing[2]!) || 1;
    return {
        at: [eye[0] + ahead[0] * away, eye[1] + ahead[1] * away, eye[2] + ahead[2] * away],
        normal: [facing[0]! / l, facing[1]! / l, facing[2]! / l], eye, ahead, away, on, version, piece: new Uint8Array(all, AT_AIM + AIM_BYTES + 7, 1)[0]!,
    };
}
export function popsIn(w: Uint32Array): Pops {
    const first = AT_STEPS / 4;
    // The value that all but one in a thousand stay below, and the largest.
    const read = (at: number): [number, number] => {
        const steps = w.subarray(at, at + 256);
        const all = steps.reduce((a, b) => a + b, 0);
        let p999 = 0, largest = 0, above = all;
        for (let v = 0; v < 256; v++) {
            above -= steps[v]!;
            if (steps[v]! > 0) largest = v;
            if (above > all * 0.001) p999 = v + 1;
        }
        return [p999, largest];
    };
    const [p999] = read(first);
    const [patch, largest] = read(first + 256);
    return { patch, p999, largest };
}
