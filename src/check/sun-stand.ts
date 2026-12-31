/**
 * WHY: the grid of the sun's view has to stay where it is over the ground while the sun goes round, for a day and longer, its axes have to stay axes, and its levels have to follow the sun without a jump. None of this needs
 * a card.
 */
import type { Vec3 } from '../camera.ts';
import { along, cross, dot, gap, plus, square, times, unit } from '../vectors.ts';
import { sunOver } from '../world/broken.ts';
import { SunPace } from '../gpu/sun-pace.ts';
import { onGrid, standing, type Stand } from '../gpu/sun-stand.ts';
import type { Check } from './hands.ts';
import { must } from './tools.ts';

export async function sunStandChecks(check: Check): Promise<void> {
    await check('The grid of the sun lies still under the eye while the sun goes round', async () => {
        const eye: Vec3 = times(unit([0.4262, -0.2226, 0.8768]), 6.37e6);
        let s: Stand | null = null, creeps = 0, sways = 0, worst = 0;
        // A day in steps of a frame, as it goes by in 24 minutes, and a place a hundred metres from the eye, towards which shadows of that size fall.
        const near = plus(eye, 100, unit(cross(eye, [0, 1, 0])));
        for (let k = 0; k < 86400; k++) {
            const next: Stand = standing(s, eye, sunOver((24 * k) / 86400));
            if (s) {
                const a = onGrid(s, eye), b = onGrid(next, eye), c = onGrid(s, near), d = onGrid(next, near);
                creeps = Math.max(creeps, Math.hypot(a[0] - b[0], a[1] - b[1]));
                sways = Math.max(sways, Math.hypot(c[0] - d[0], c[1] - d[1]));
            }
            worst = Math.max(worst, Math.abs(Math.hypot(...next.right) - 1), Math.abs(dot(next.right, next.sun)), Math.abs(dot(next.up, next.right)), Math.abs(dot(next.up, next.sun)));
            s = next;
        }
        const report = `under the eye it creeps by ${(1e6 * creeps).toFixed(3)} thousandths of a millimetre in a frame at most, 100 m off by ${(1000 * sways).toFixed(1)} mm; its axes are off by ${worst.toExponential(1)}`;
        must(creeps < 1e-6 && sways < 0.008 && worst < 1e-9, report);
        return report;
    });
    await check('The sun has its axes wherever it stands', async () => {
        let worst = 0;
        const ways: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], unit([1, 1e-5, 0]), unit([1, 2, 3])];
        for (const first of ways) for (const next of ways) {
            const one = square(first, first), two = square(one, next), other = cross(next, two);
            worst = Math.max(worst, Math.abs(Math.hypot(...one) - 1), Math.abs(Math.hypot(...two) - 1), Math.abs(dot(two, next)), Math.abs(Math.hypot(...other) - 1));
        }
        must(worst < 1e-9, `off by up to ${worst}`);
        return `${ways.length ** 2} pairs of places, off by up to ${worst.toExponential(1)}`;
    });
    await check('The levels of the sun go along with it evenly, and come to rest where it stops', async () => {
        const said: string[] = [], LEVELS = 27;
        // Radians in a frame. A day of 24 minutes goes 0.000073 at 60 frames a second.
        for (const [what, pace, evenly] of [['at 120 frames', 3.6e-5, true], ['at 60', 7.3e-5, true], ['at 30', 1.45e-4, true], ['a day of a day', 1.2e-6, true], ['turned by hand', 2e-3, false]] as const) {
            const all = new SunPace(LEVELS), still = (): Vec3 => [0, 0, 6.37e6], at = (f: number): Vec3 => unit([Math.cos(f * pace), 0.4, Math.sin(f * pace)]);
            // Where the picture has the sun, going over from the one side to the other.
            const has = (): Vec3 => { const [a, b] = all.stands.map((side) => side[0]?.sun ?? null); return a && b ? along(a, 1 - all.share, b, all.share) : (a ?? b)!; };
            let off = 0, jump = 0, most = 0, drawn = 0, last: Vec3 | null = null;
            const FRAMES = 2000;
            for (let f = 0; f < FRAMES; f++) {
                all.go(at(f), still);
                const n = all.anew.flat().filter(Boolean).length, now = has();
                if (f > 0) { off = Math.max(off, gap(now, at(f))); drawn += n; most = Math.max(most, n); if (last) jump = Math.max(jump, gap(last, now)); }
                last = now;
            }
            let rests = 0;
            while (rests < 400 && !(gap(has(), at(FRAMES - 1)) < 1e-6 && all.stands.some((side) => side.every((s) => !s)))) { all.go(at(FRAMES - 1), still); rests++; }
            said.push(`${what}: ${(drawn / FRAMES).toFixed(1)} levels a frame, ${most} at most, no further than ${(1000 * off).toFixed(1)} mrad off, at rest after ${rests} frames`);
            must(off < (evenly ? 0.0045 : 1e-9) && rests < 200 && (!evenly || (most <= 3 && jump < Math.max(4 * pace, 2.5e-4))), `${said.at(-1)}, in one frame by ${(1000 * jump).toFixed(2)} mrad`);
        }
        return said.join('; ');
    });
}
