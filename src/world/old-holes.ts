/**
 * WHY: a rim is the flank of a flat dome (impacts.ts), and an old hole beside it was filled by that up to its brim, with a round top: "holes with bulges". What a stone throws out is a thin layer, and leaves a hole of
 * about its own size as it is. So those that the dome reaches into are dug once more right after it, by the very same shapes. The table forgets the first of two that are the same, so there are no more of them for it.
 */
import type { Vec3 } from '../camera.ts';
import { plus } from '../vectors.ts';
import type { Written } from './shapes.ts';

/** How far a place lies from the axis of a shape, in times of how thick that is there: less than 1 is within it. */
export function howFar({ at, to, radius, end }: Pick<Written, 'at' | 'to' | 'radius' | 'end'>, p: Vec3): number {
    const x = p[0] - at[0], y = p[1] - at[1], z = p[2] - at[2], long = to[0] ** 2 + to[1] ** 2 + to[2] ** 2;
    const t = long > 0 ? Math.min(1, Math.max(0, (x * to[0] + y * to[1] + z * to[2]) / long)) : 0;
    return Math.hypot(x - t * to[0], y - t * to[1], z - t * to[2]) / (radius + t * (end - radius));
}
/** From its middle to its edge, on level land. */
export const broadOf = ({ radius, deep }: Pick<Written, 'radius' | 'deep'>): number => Math.sqrt(Math.max(0, radius * radius - deep * deep));
/** Is this ground the floor or the wall of it? */
export const liesIn = (hole: Written, p: Vec3): boolean => howFar(hole, p) < 1.03 + hole.rough;

const FLOOR = 0.08;                     // of its breadth: so far over its floor
/** Those among some shapes, in the order they came, that are holes one can still look into: nothing was heaped up in them later. Of two that are the same only one. */
export function openHoles(near: readonly Written[], up: Vec3): Written[] {
    const open: Written[] = [], heaps: Written[] = [];
    for (let n = near.length - 1; n >= 0; n--) {
        const s = near[n]!;
        if (s.keeps || s.ruin) continue;
        if (s.ground) { heaps.push(s); continue; }
        const middle = plus(s.at, 0.5, s.to), floor = plus(middle, FLOOR * broadOf(s) - 0.5 * (s.radius + s.end), up);
        if (heaps.some((heap) => howFar(heap, floor) < 1) || open.some((o) => o.seed === s.seed && o.radius === s.radius && o.at.every((v, k) => v === s.at[k]))) continue;
        open.push(s);
    }
    return open;
}
