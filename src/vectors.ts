/** WHY: the few sums of places and directions that everything here needs, written once: seven files had their own. None of them changes what it is given. */
import type { Vec3 } from './camera.ts';

export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const times = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
/** From `a` so many times `b` on. */
export const plus = (a: Vec3, s: number, b: Vec3): Vec3 => [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
/** `a` so many times and `b` so many times. */
export const along = (a: Vec3, s: number, b: Vec3, t: number): Vec3 => [a[0] * s + b[0] * t, a[1] * s + b[1] * t, a[2] * s + b[2] * t];
export const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** How far apart two places are. This and the next run for dozens of charts in every frame: no small arrays in them. */
export const gap = (a: Vec3, b: Vec3): number => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
/** How far `a` lies from `b` along `c`. */
export const further = (a: Vec3, b: Vec3, c: Vec3): number => (a[0] - b[0]) * c[0] + (a[1] - b[1]) * c[1] + (a[2] - b[2]) * c[2];
/** An axis at right angles to `axis`, as near to the one before as can be. Where that one points along it none is nearer than another, and a new one is taken: nothing at all came of it once, for good. */
export function square(old: Vec3, axis: Vec3): Vec3 {
    const flat = along(old, 1, axis, -dot(old, axis));
    return Math.hypot(...flat) > 1e-3 ? unit(flat) : unit(cross(axis, Math.abs(axis[0]) > 0.8 ? [0, 1, 0] : [1, 0, 0]));
}
