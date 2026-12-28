/** WHY: the walker and the check that turns the eye ask the same question, so the answer stands in one place. */
import type { Vec3 } from '../camera.ts';
import { unit } from '../vectors.ts';

/**
 * Where a turning head will look a quarter of a second from now, so that ground about to come into view is made
 * first. `swing` is how fast the gaze moves, per second. The check that turns right round asks the same.
 */
export function lookingSoon(ahead: Vec3, swing: Vec3): Vec3 {
    const turned = [0, 1, 2].map((k) => ahead[k]! + Math.max(-4, Math.min(4, swing[k]!)) * 0.25) as Vec3;
    return unit(turned);
}
