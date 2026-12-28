/**
 * WHY: the charts of the land rest at night (`sunGone`, charts.ts), and they may do so only while the sun lights no ground in sight: a peak beyond the horizon that still had the sun would lose its shadows.
 * And what the charts are laid by must be an axis wherever one stands. Neither needs a card.
 */
import type { Vec3 } from '../camera.ts';
import { sunGone } from '../gpu/charts.ts';
import { cross, dot, square, unit } from '../vectors.ts';
import { RADIUS } from '../world/ground.ts';
import type { Check } from './hands.ts';

const TALLEST = 15000;      // metres: no land is higher

/** Does the straight way from `a` on, `far` metres along `way`, stay clear of the world? In the plane of the eye, the sun and the middle of the world. */
function clear(x: number, y: number, dx: number, dy: number, far: number): boolean {
    const nearest = Math.max(0, Math.min(far, -(x * dx + y * dy)));
    return Math.hypot(x + dx * nearest, y + dy * nearest) >= RADIUS - 1e-3;
}
/** Is there ground, up to so high, that the eye can see and the sun shines on? Tried place by place, all the way round and at every height. */
function litInSight(high: number, sinks: number): boolean {
    const eye = RADIUS + high, sx = Math.cos(sinks), sy = -Math.sin(sinks);        // the sun lies towards +x, so far below the level of the eye
    for (let i = -3000; i <= 3000; i++) {
        const turn = (i / 3000) * Math.PI;
        for (let up = 0; up <= TALLEST; up += TALLEST / 8) {
            const r = RADIUS + up, x = r * Math.sin(turn), y = r * Math.cos(turn);
            const dx = x, dy = y - eye, far = Math.hypot(dx, dy) || 1;
            if (clear(0, eye, dx / far, dy / far, far) && clear(x, y, sx, sy, Infinity)) return true;
        }
    }
    return false;
}

export async function nightChecks(check: Check): Promise<void> {
    await check('The charts of the land rest at night, and only when the sun lights no ground in sight', async () => {
        const said: string[] = [];
        let good = true;
        for (const high of [2, 500, 5000, 60000, 1e6, 1.5e7]) {
            let rests = NaN, dark = NaN;
            for (let k = 0; k <= 360; k++) {
                const sinks = (k / 360) * (Math.PI / 2);
                const eye: Vec3 = [0, RADIUS + high, 0], sun: Vec3 = [Math.cos(sinks), -Math.sin(sinks), 0];
                if (Number.isNaN(rests) && sunGone(eye, sun)) rests = sinks;
                if (Number.isNaN(dark) && !litInSight(high, sinks)) dark = sinks;
            }
            // From far out some lit ground is in sight unless the sun stands right behind the world, so there may be no such height of it.
            good &&= Number.isNaN(dark) ? Number.isNaN(rests) : rests >= dark && rests - dark < 0.06;
            said.push(`${high} m: dark from ${((dark * 180) / Math.PI).toFixed(1)}, rest from ${((rests * 180) / Math.PI).toFixed(1)} degrees below`);
        }
        if (!good) throw new Error(said.join('; '));
        return said.join('; ');
    });

    await check('A chart has its axes wherever one stands', async () => {
        let worst = 0;
        const ways: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], unit([1, 1e-5, 0]), unit([1, 2, 3])];
        for (const first of ways) for (const next of ways) {
            const one = square(first, first), two = square(one, next), other = cross(next, two);
            worst = Math.max(worst, Math.abs(Math.hypot(...one) - 1), Math.abs(Math.hypot(...two) - 1), Math.abs(dot(two, next)), Math.abs(Math.hypot(...other) - 1));
        }
        if (!(worst < 1e-9)) throw new Error(`off by up to ${worst}`);
        return `${ways.length ** 2} pairs of places, off by up to ${worst.toExponential(1)}`;
    });
}
