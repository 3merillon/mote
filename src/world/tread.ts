/** WHY: the layer that feet and the shovel shape is one square of 32 m. On the beach it lies still, in the frame that the
 * tide pools and the broken rocks share. Anywhere else it goes with the walker: this says where it lies, and
 * moves it by whole columns, so what has been trodden stays to the hair where it was. */
import type { Vec3 } from '../camera.ts';
import { BACK, LEFT, SCALE, SIDE } from './sand.ts';

const STEP = 1 / 256;
export interface Frame { root: Vec3; rest: Vec3; x: Vec3; up: Vec3; z: Vec3; reach: number; dark: number; rough: number }

// The same numbers as BANK_X and the others in common.wgsl.
export const bank: Frame = {
    root: [-333588986, 578991624, -1487807044], rest: [0, 0, 0],
    x: [0.3166643, 0.9058044, 0.2814998], up: [-0.20453335, 0.35499702, -0.91221885], z: [0.9262234, -0.231291, -0.2976821],
    reach: 6, dark: 0.4, rough: 0.57,
};
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Metres across, up and along, of a place in metres from the middle of the world. */
export function local(f: Frame, p: Vec3): Vec3 {
    const d = p.map((v, i) => v - f.root[i]! * STEP - f.rest[i]!) as Vec3;
    return [dot(d, f.x), dot(d, f.up), dot(d, f.z)];
}
function rooted(f: Frame, p: Vec3): Frame {
    const root = p.map((v) => Math.floor(v / STEP)) as Vec3;
    return { ...f, root, rest: p.map((v, i) => v - root[i]! * STEP) as Vec3 };
}
/** And back: the place in metres from the middle of the world. */
export const from = (f: Frame, x: number, y: number, z: number): Vec3 =>
    f.root.map((v, i) => v * STEP + f.rest[i]! + x * f.x[i]! + y * f.up[i]! + z * f.z[i]!) as Vec3;

/** A new square with this place in its middle. It reaches 14 m up and down: sixteen metres along a slope may climb so far. */
export function around(p: Vec3, dark: number, rough: number): Frame {
    const l = Math.hypot(...p), up = p.map((v) => v / l) as Vec3;
    const flat = Math.hypot(up[0], up[2]);
    const x: Vec3 = [up[2] / flat, 0, -up[0] / flat];
    const z: Vec3 = [x[1] * up[2] - x[2] * up[1], x[2] * up[0] - x[0] * up[2], x[0] * up[1] - x[1] * up[0]];
    const f: Frame = { root: [0, 0, 0], rest: [0, 0, 0], x, up, z, reach: 14, dark, rough };
    const middle = SIDE / SCALE / 2;
    return rooted(f, p.map((v, i) => v - (LEFT + middle) * x[i]! - (BACK + middle) * z[i]!) as Vec3);
}
/** The same square moved by whole columns, and to the height the walker is at. */
export const moved = (f: Frame, columns: number, rows: number, up: number): Frame =>
    rooted(f, from(f, columns / SCALE, up, rows / SCALE));
