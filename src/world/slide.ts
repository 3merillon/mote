/**
 * WHY: what a wall leaves of a motion is the part along it, and several walls were taken one after the other. In a cleft that ends nowhere near: the way along the first is taken into the second, and
 * what is left there may lead back past the start. With W held before broken rock an eye went backwards at up to 160 m/s, in one picture of ten. Here is the motion nearest to the one that is asked, of
 * all that go into none of them, and that one never leads back.
 */
import type { Vec3 } from '../camera.ts';
import { along, cross, dot } from '../vectors.ts';

/** The motion must go at least `least` metres a second along `out`, which lies along the ground and need not be of length one. */
export interface Side { readonly out: Vec3; readonly least: number }

/** Metres a second that a side may be missed by. Answers one after the other tell of the same wall nearly the same, and where two such edges cross is anywhere. */
export const SLACK = 0.05;

/** The motion along the ground that is nearest to `flat` and keeps to all sides, or null where none does. */
export function nearest(flat: Vec3, sides: readonly Side[], up: Vec3): Vec3 | null {
    let v = flat;
    for (let i = 0; i < sides.length; i++) {
        const { out, least } = sides[i]!, square = dot(out, out), short = least - dot(v, out);
        if (square < 1e-9 || short <= SLACK / 2) continue;
        // Now it lies on the edge of this side, as near as the ones before let it: from `foot`, `t` along the edge.
        const foot = along(flat, 1, out, (least - dot(flat, out)) / square), edge = cross(up, out);
        let from = -Infinity, to = Infinity;
        for (let j = 0; j < i; j++) {
            const other = sides[j]!, turn = dot(edge, other.out), room = other.least - dot(foot, other.out);
            if (Math.abs(turn) < 1e-4) { if (room > SLACK + 1e-4 * Math.hypot(...foot)) return null; } else if (turn > 0) from = Math.max(from, room / turn); else to = Math.min(to, room / turn);
        }
        if (from > to + SLACK) return null;
        v = along(foot, 1, edge, Math.min(to, Math.max(from, 0)));
    }
    return v;
}
