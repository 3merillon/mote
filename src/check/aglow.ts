/**
 * WHY: what tells somebody that their bite is on its way (src/world/works.ts, src/gpu/glow.ts), as far as it can be asked without a card: that it is there from the press on, that it goes out and stays out, and that no part
 * of it is cut off. It is drawn only in a box round the bite, and a box that is a little too small shows as a straight edge.
 */
import { Camera, type Vec3 } from '../camera.ts';
import { heatOf } from '../gpu/glow.ts';
import { frameOf } from '../gpu/round-ball.ts';
import { cross, dot, minus, plus, unit } from '../vectors.ts';
import { COOLS, Works } from '../world/works.ts';
import type { Check } from './hands.ts';
import { dice, must } from './tools.ts';

export async function glowChecks(check: Check): Promise<void> {
    await check('A place that was bitten into glows until its ground is there, cools and is dark', async () => {
        const slow = { since: 1000, done: 0 }, quick = { since: 1000, done: 1090 };
        must(heatOf(slow, 1000).heat === 1, 'it does not light up when it is pressed');
        for (let ms = 0; ms < 60000; ms += 7) must(heatOf(slow, 1000 + ms).heat > 0.4, `after ${ms} ms of waiting it is all but dark`);
        for (const work of [quick, { since: 1000, done: 9000 }]) {
            let was = Infinity, jump = 0;
            for (let now = work.done; now <= work.done + COOLS + 50; now += 4) {
                const { heat } = heatOf(work, now);
                must(heat <= was + 0.002, `it flares up again ${now - work.done} ms after its ground came`);
                if (Number.isFinite(was)) jump = Math.max(jump, was - heat);
                was = heat;
            }
            must(was === 0 && jump < 0.05, `it ends at ${was} and falls by ${jump.toFixed(2)} in one step`);
        }
        // What is taken back before its turn came leaves no light behind, and one that has cooled is not kept.
        const works = new Works(), ball = { at: [0, 0, 0] as Vec3, to: [0, 0, 0] as Vec3, radius: 1, end: 1, digs: true }, a = works.begin(ball), b = works.begin(ball), old = works.begin(ball);
        works.drop([a]);
        works.finish([b, old]);
        old.done -= COOLS + 1;
        must(works.now.length === 1 && works.now[0] === b, `${works.now.length} places glow, and one should`);
        return `from the press on, and ${COOLS} ms longer than the wait`;
    });
    await check('What is drawn round a ball in the world is drawn round all of it', async () => {
        const next = dice(5), wide = 1600, high = 900, focal = (fov: number): number => 0.5 * high / Math.tan(0.5 * fov);
        let whole = 0, none = 0, spare = 0, boxes = 0;
        for (let n = 0; n < 4000; n++) {
            const camera = new Camera(), away = 10 ** (4 * next()), way = unit([next() - 0.5, next() - 0.5, next() - 0.5]), eye: Vec3 = [7e6, 0, 0];
            camera.look(eye, plus(eye, 1, unit([next() - 0.5, next() - 0.5, next() - 0.5])));
            const view = camera.view(), at = plus(view.eye, away, unit(plus(plus(view.ahead, 1.2 * (next() - 0.5), view.right), 0.8, way))), radius = away * 0.6 * next(), to = next() < 0.5 ? [0, 0, 0] as Vec3 : plus([0, 0, 0], 2 * radius * next(), way), end = radius * (0.5 + next());
            const box = frameOf(view, { at, to, radius, end }, 1, wide, high);
            if (box && box[2] - box[0] === wide && box[3] - box[1] === high) whole++;
            // Places on its outline, as the eye sees them.
            const seen: [number, number][] = [];
            for (let k = 0; k < 60; k++) {
                const t = next(), middle = plus(at, t, to), off = minus(middle, view.eye), r = radius + t * (end - radius), side = unit(cross(off, unit([next() - 0.5, next() - 0.5, next() - 0.5]))), p = plus(off, r, side), deep = dot(p, view.ahead);
                if (deep > 0) seen.push([0.5 * wide + dot(p, view.right) / deep * focal(view.fov), 0.5 * high - dot(p, view.up) / deep * focal(view.fov)]);
            }
            const inside = seen.filter(([x, y]) => x >= 0 && y >= 0 && x <= wide && y <= high);
            if (!box) { none++; must(inside.length === 0, `case ${n}: nothing is drawn of a ball that is in view`); continue; }
            for (const [x, y] of inside) must(x >= box[0] && y >= box[1] && x <= box[2] && y <= box[3], `case ${n}: ${x.toFixed(1)}, ${y.toFixed(1)} lies outside of ${box.join(', ')}`);
            if (inside.length === seen.length && seen.length === 60) { boxes++; spare += (box[2] - box[0]) * (box[3] - box[1]) / Math.max(1, (Math.max(...seen.map((p) => p[0])) - Math.min(...seen.map((p) => p[0]))) * (Math.max(...seen.map((p) => p[1])) - Math.min(...seen.map((p) => p[1])))); }
        }
        must(whole < 2600 && none > 0, `${whole} of 4000 are drawn all over the picture, ${none} not at all`);
        return `${boxes} boxes, ${(spare / boxes).toFixed(1)} times as large as what is in them; ${whole} all over the picture, ${none} out of view`;
    });
}
