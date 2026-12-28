/**
 * WHY: that a mountainside has the shape of a real one. Once every step on it was as high as the next, on gentle slopes as well as on cliffs, and whole ranges looked like contour maps. So the finished ground is asked how high it
 * lies at each place of a grid some 300 m wide. Up and down every line of it, wherever the ground is steeper than a roof it is a wall, up to where it is not. Counted is how high those are: a few must be many times as high as
 * most, and on gentle slopes there may be hardly any.
 */
import type { Vec3 } from '../camera.ts';
import { bearing, PLACES } from '../world/places.ts';
import type { Tools } from './light.ts';
import { count } from './tools.ts';

const LINES = 48, LONG = 140, STEP = 2.5;                   // places in the grid, and metres between two along a line: it is 7.5 m from line to line
const WALL = 1.5, LOW = 2.5;                                // so steep, height over length, is a wall; and none lower than that counts, metres
const OWNERS: Vec3 = [1330778.41, 4498929.49, 4316584.24];  // a steep mountainside with snow: the owner's own picture

export interface Walls { heights: number[]; steep: number; gentle: number }
/** Of heights along lines: how high each wall is, from the lowest, and which share of the ground is one or is as level as a path. */
export function wallsIn(lines: number[][], step: number): Walls {
    const heights: number[] = [];
    let steep = 0, gentle = 0, all = 0;
    for (const line of lines) {
        let run = 0;
        for (let i = 1; i <= line.length; i++) {
            const rise = i < line.length ? line[i]! - line[i - 1]! : 0, slope = Math.abs(rise) / step;
            if (i < line.length) { all++; if (slope > WALL) steep++; if (slope < 0.6) gentle++; }
            if (slope > WALL && (run === 0 || Math.sign(rise) === Math.sign(run))) { run += rise; continue; }
            if (Math.abs(run) > LOW) heights.push(Math.abs(run));
            run = slope > WALL ? rise : 0;
        }
    }
    return { heights: heights.sort((a, b) => a - b), steep: steep / all, gentle: gentle / all };
}

export async function bandChecks(t: Tools & { truthAt(places: Vec3[]): Promise<{ metres: number; known: boolean; level: number }[]> }): Promise<void> {
    const { ground, camera, check, must, stand, settle, truthAt } = t;
    /** The ground before the eye, up the slope: heights along `LINES` lines, metres above the eye. */
    const lines = async (place: Vec3, way: number): Promise<number[][]> => {
        await stand(place, 150, 0, 0);
        const long = Math.hypot(...camera.eye), up = camera.eye.map((v) => v / long) as Vec3, flat = bearing(camera.eye, way).map((v) => v / 100) as Vec3;
        const side: Vec3 = [flat[1] * up[2] - flat[2] * up[1], flat[2] * up[0] - flat[0] * up[2], flat[0] * up[1] - flat[1] * up[0]];
        const over = (i: number, high: number): Vec3 => { const x = 3 * STEP * (Math.floor(i / LONG) - LINES / 2), y = STEP * (i % LONG - LONG / 2); return up.map((v, k) => high * v + x * side[k]! + y * flat[k]!) as Vec3; };
        camera.look(camera.eye, camera.eye.map((v, k) => v - 0.9 * up[k]! + 0.4 * flat[k]!) as Vec3);
        await settle();
        // Down from far above, never further than the ground is off: so walls are met from outside, and what hangs over is met from above.
        const high = new Array<number>(LINES * LONG).fill(260), lost = new Set<number>();
        for (let step = 0; step < 34; step++) {
            const told = await truthAt(high.map((h, i) => over(i, h)));
            told.forEach((v, i) => { if (v.known) high[i]! -= Math.max(-40, Math.min(40, 0.85 * v.metres)); else if (step > 20) lost.add(i); });
        }
        must(lost.size < 0.02 * high.length, `${lost.size} of ${high.length} places are not known`);
        return Array.from({ length: LINES }, (_, j) => high.slice(j * LONG, (j + 1) * LONG));
    };
    const at = (heights: number[], share: number): number => heights[Math.min(heights.length - 1, Math.floor(share * heights.length))] ?? 0;
    const tell = (name: string, w: Walls): string => `${name}: ${count(w.heights.length)} walls, half of them lower than ${at(w.heights, 0.5).toFixed(1)} m, one in fifty higher than ${at(w.heights, 0.98).toFixed(0)} m, `
        + `${(100 * w.steep).toFixed(0)} % of the ground, ${(100 * w.gentle).toFixed(0)} % as level as a path`;
    await check('The walls of a mountainside are of very different height, and between them lie benches', async () => {
        const said: string[] = [], found: Walls[] = [];
        try {
            for (const [name, figures] of [['as it is', {}], ['without bands', { bands: 0, gullies: 0 }]] as const) {
                ground.rocks({ bands: 1, gullies: 1, ...figures });
                const w = wallsIn(await lines(OWNERS, 120), STEP);
                found.push(w); said.push(tell(name, w));
            }
            ground.rocks({ bands: 1, gullies: 1 });
            const w = wallsIn(await lines(PLACES.valley.at as Vec3, 0), STEP);
            found.push(w); said.push(tell('the valley', w));
        } finally { ground.rocks({ bands: 1, gullies: 1 }); }
        const text = said.join('; '), [own, none] = found as [Walls, Walls];
        must(at(own.heights, 0.98) > 4 * at(own.heights, 0.5) && at(own.heights, 0.98) > 15 && own.gentle > 0.15, text);
        must(at(none.heights, 0.98) < 0.7 * at(own.heights, 0.98), `${text}: the meter cannot tell them apart`);
        return text;
    });
}
