/**
 * WHY: which way a camera is turned when nothing says where up is. Two angles cannot say it: looking straight down, one of
 * them loses its meaning, and from orbit the planet is always straight down. So it is one turn, four numbers of length one
 * (a quaternion). The camera's own axes are x to the right, y up, z backwards.
 */
import type { Vec3 } from './camera.ts';

export type Turn = readonly [number, number, number, number];

export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const along = (a: Vec3, s: number, b: Vec3, t: number): Vec3 => [a[0] * s + b[0] * t, a[1] * s + b[1] * t, a[2] * s + b[2] * t];

/** Every sum of turns drifts off length one by a rounding; kept there, a million of them still turn and never stretch. */
const whole = (q: Turn): Turn => { const l = Math.hypot(...q); return l > 0 && Number.isFinite(l) ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1]; };

/** Round an axis of length one. */
export const about = (axis: Vec3, angle: number): Turn => {
    const s = Math.sin(angle / 2);
    return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
};
/** `b` first and then `a`: `a` round axes of the world, `b` round the camera's own. */
export const after = (a: Turn, b: Turn): Turn => whole([
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]);
export const undo = (q: Turn): Turn => [-q[0], -q[1], -q[2], q[3]];

export interface Axes { right: Vec3; up: Vec3; ahead: Vec3 }

export function axesOf([x, y, z, w]: Turn): Axes {
    return {
        right: [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
        up: [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
        ahead: [-2 * (x * z + y * w), -2 * (y * z - x * w), -(1 - 2 * (x * x + y * y))],
    };
}

/** The turn whose axes these are. They must stand square to each other. */
export function turnTo({ right: r, up: u, ahead: a }: Axes): Turn {
    const m00 = r[0], m10 = r[1], m20 = r[2], m01 = u[0], m11 = u[1], m21 = u[2], m02 = -a[0], m12 = -a[1], m22 = -a[2];
    // The largest of the four first: divided by a small one, what is left is rounding.
    const trace = m00 + m11 + m22;
    if (trace > 0) { const s = 2 * Math.sqrt(1 + trace); return whole([(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]); }
    if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); return whole([s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]); }
    if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); return whole([(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]); }
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    return whole([(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]);
}

/** The same as an axis and an angle, the short way round. */
export function axisOf(q: Turn): { axis: Vec3; angle: number } {
    const s = Math.hypot(q[0], q[1], q[2]);
    if (s < 1e-12) return { axis: [0, 0, 1], angle: 0 };
    const angle = 2 * Math.atan2(s, Math.abs(q[3])), way = q[3] < 0 ? -1 : 1;
    return { axis: [way * q[0] / s, way * q[1] / s, way * q[2] / s], angle };
}

/** The smallest turn that takes one direction to another, or that share of it. */
export function between(from: Vec3, to: Vec3, share = 1): Turn {
    const round = cross(from, to), s = Math.hypot(...round);
    return s < 1e-15 ? [0, 0, 0, 1] : about([round[0] / s, round[1] / s, round[2] / s], Math.atan2(s, dot(from, to)) * share);
}
