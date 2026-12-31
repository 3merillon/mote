/**
 * WHY: what is drawn over the finished picture for a ball in the world needs only the pixels round it, and not all of them.
 */
import type { Vec3, View } from '../camera.ts';
import { minus } from '../vectors.ts';

/** Pixels round it that are drawn as well. */
const SPARE = 4;
/** Pixels from the left and the top: where it begins and ends. */
export type Box = readonly [number, number, number, number];
/** The box round a ball, or round a stroke from one ball to another, each `reach` times as large; all of the picture where the eye is close to it, and null where it is out of view. */
export function frameOf(view: View, shape: { readonly at: Vec3; readonly to?: Vec3; readonly radius: number; readonly end?: number }, reach: number, width: number, height: number): Box | null {
    const { at, to = [0, 0, 0], radius, end = radius } = shape, long = Math.hypot(...to), wide = reach * Math.max(radius, end) + 0.5 * long;
    const off = minus(at.map((v, k) => v + 0.5 * to[k]!) as Vec3, view.eye), away = Math.hypot(...off), along = (axis: Vec3): number => axis.reduce((sum, v, k) => sum + v * off[k]!, 0), ahead = along(view.ahead);
    if (away <= 1.2 * wide) return [0, 0, width, height];
    // Seen along the picture's other side a ball is a circle, and the eye's two lines that touch it are where it ends:
    // exact at the picture's edge too, where a ball looks drawn out.
    const focal = 0.5 * height / Math.tan(0.5 * view.fov);
    const ends = (side: number): [number, number] => {
        const far = Math.hypot(side, ahead), middle = Math.atan2(side, ahead), half = far > wide ? Math.asin(wide / far) : Math.PI;
        const slope = (angle: number): number => (angle <= -0.5 * Math.PI ? -Infinity : angle >= 0.5 * Math.PI ? Infinity : focal * Math.tan(angle));
        return [slope(middle - half) - SPARE, slope(middle + half) + SPARE];
    };
    const [left, right] = ends(along(view.right)), [low, high] = ends(along(view.up)), x = 0.5 * width, y = 0.5 * height;
    const box = [Math.max(0, Math.floor(x + left)), Math.max(0, Math.floor(y - high)), Math.min(width, Math.ceil(x + right)), Math.min(height, Math.ceil(y - low))] as const;
    return box[2] > box[0] && box[3] > box[1] ? box : null;
}
