/**
 * WHY: where a walk may begin. The first is the one a visitor sees. The others are ground of another kind each, for a planet the size of the
 * Earth has far too much of it to come upon them by chance: `?at=cliff`, or `mote.go('snowfield')`.
 */
import type { Vec3 } from '../camera.ts';

/** `at`: as a direction from the middle of the world. `look`: the compass bearing one faces there, degrees. */
export interface Place { readonly at: Vec3; readonly look?: number }

export const PLACES = {
    start: { at: [0.2, 0.6, -0.8] },
    /** A green hillside with boulders taller than a man. */
    valley: { at: [0.20238846, 0.58954248, -0.78197095], look: -74 },
    /** A steep, stony slope, 2,000 m up. */
    cliff: { at: [-0.60213249, -0.27416419, -0.74984696], look: 200 },
    /** Open grass, with mountains far off. */
    lowland: { at: [0.03669054, -0.5839467, -0.81096242], look: 170 },
    /** Boulders in the snow, 3,360 m up. */
    snowfield: { at: [-0.54391, -0.68065, 0.49078], look: 60 },
} satisfies Record<string, Place>;

/** By name; or any direction, as three numbers. */
export function placeOf(name: string): Place | undefined {
    const named = (PLACES as Record<string, Place>)[name];
    if (named) return named;
    const at = name.split(',').map(Number);
    return at.length === 3 && at.every(Number.isFinite) && Math.hypot(...at) > 0 ? { at: at as unknown as Vec3 } : undefined;
}

/** 100 m level over the ground there, towards a compass bearing. North is the axis of the world, y. */
export function bearing(at: Vec3, degrees: number): Vec3 {
    const long = Math.hypot(...at), [x, y, z] = at.map((v) => v / long) as [number, number, number], side = Math.hypot(x, z) || 1, a = degrees * Math.PI / 180;
    const east: Vec3 = [z / side, 0, -x / side], north: Vec3 = [-y * x / side, side, -y * z / side];
    return east.map((v, k) => 100 * (v * Math.sin(a) + north[k]! * Math.cos(a))) as Vec3;
}
