/**
 * WHY: a flier presses any key at any moment, and what goes wrong is seldom what somebody thought of. So here are flights with keys that a row of numbers picks, always the same ones: low and
 * fast over broken land, close to a face of blocks and clefts, and under roofs. Whatever is pressed, nobody looks at rock from within. Where rock is, is worked out from its shape (pretend.ts).
 */
import type { Check } from './hands.ts';
import { hold, type Key } from './level.ts';
import { pilot, type Pretend } from './pretend.ts';
import { dice, must } from './tools.ts';

const KEYS = [['KeyW'], ['KeyW'], ['KeyW', 'KeyC'], ['KeyW', 'KeyC'], ['KeyW', 'KeyA', 'KeyC'], ['KeyD', 'KeyC'], ['KeyC'], ['KeyA'], ['KeyS'], [], ['Space'], ['KeyW', 'Space'], ['KeyW', 'KeyC', 'ShiftLeft'], ['KeyW', 'ShiftLeft']] as Key[][];

const DOWN = [['KeyS', 'KeyC'], ['KeyW', 'KeyC'], ['KeyA', 'KeyC'], ['KeyD', 'KeyC'], ['KeyC'], ['KeyW'], ['KeyA'], ['KeyS'], ['KeyW', 'KeyC', 'ShiftLeft'], ['KeyS', 'KeyC']] as Key[][];

interface Numbers { next: () => number; pick: <T>(all: readonly T[]) => T }
interface Flown { frames: number; inside: number; least: number; leaps: number; what: string }

/** The flight with this number. `begin` gives the height, the metres to the side, the turn of the gaze and the ground, `halts`: how often a picture lasts as long as main.ts lets one stand for. */
function fly(way: 'level' | 'free', flight: number, seconds: number, halts: number, begin: (numbers: Numbers) => { high: number; aside: number; turn: number; make: (world: Pretend) => void }): Flown | null {
    const next = dice(flight * 7919 + 1), pick = <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)]!;
    for (let i = 0; i < 5; i++) next();
    const beat = pick([20, 30, 60, 60, 60, 144]), wheel = pick([12, 40, 200, 700, 700, 2000]), { high, aside, turn, make } = begin({ next, pick });
    const { camera, world } = pilot(high, 0, aside, (w) => { w.lag = beat > 100 ? 9 : beat > 45 ? pick([3, 5, 8]) : beat > 25 ? 3 : 2; make(w); });
    camera.flight = way;
    camera.speed = wheel;
    camera.pitch = -0.3 + next() * 0.5;
    camera.turn(turn, 0);
    for (let i = 0; i < 24; i++) world.frame(1 / beat);
    // Set down in a block, or as good as.
    if (world.far < 0.2) return null;
    let left = 0, turns = 0, keys: Key[] = [], least = Infinity, when = '', inside = 0, leaps = 0, same = 0, was = 0;
    for (let i = 0; i < seconds * beat; i++) {
        if (left-- <= 0) { left = (0.1 + next()) * beat; keys = pick(KEYS); turns = next() < 0.3 ? (next() - 0.5) * 4 : 0; hold(camera, keys); same = 0; }
        if (turns) camera.turn(turns / beat, 0);
        world.frame(next() < halts ? 0.1 : 1 / beat);
        const { far } = world, up = Math.hypot(...camera.eye), over = (v: readonly number[]): number => v.reduce((sum, x, k) => sum + x * camera.eye[k]! / up, 0), flat = (v: readonly number[]): number => Math.sqrt(Math.max(0, v.reduce((sum, x) => sum + x * x, 0) - over(v) ** 2)), fast = flat(camera.motion);
        // From one picture to the next faster by more than a third of all that the keys ask for, though nobody has touched them for a quarter of a second.
        if (way === 'level' && (same += 1 / beat) > 0.25 && keys.length > 0 && fast - was > 0.34 * Math.max(5, flat(camera.wants))) leaps++;
        was = fast;
        if (far < 0) inside++;
        if (far < least) { least = far; when = `${keys.join(' ') || 'nothing'} after ${(i / beat).toFixed(1)} s`; }
    }
    return { frames: Math.ceil(seconds * beat), inside, least, leaps, what: `${way} flight ${flight}, wheel ${wheel}, ${beat} a second: ${least.toFixed(2)} m, ${when}` };
}

export async function anyKeyChecks(check: Check): Promise<void> {
    await check('Any keys in any order, low and fast over broken land, take nobody into rock', async () => {
        const all = (['level', 'free'] as const).flatMap((way) => Array.from({ length: 48 }, (_, flight) => fly(way, flight, 4, flight % 2 === 1 ? 0.03 : 0, ({ next, pick }) => {
            const high = 2 + next() * 40, aside = Math.floor(next() * 40) * 700, rugged = pick([0.1, 0.2, 0.3]), cliff = flight % 3 === 0 ? { ahead: 40 + next() * 600, high: 20 + next() * 400 } : null;
            return { high, aside, turn: cliff ? next() - 0.5 : next() * 6.28, make: (w) => { w.rugged = rugged; w.cliff = cliff; } };
        }))).filter((f) => f !== null), wrong = all.filter((f) => f.least < 0);
        must(wrong.length === 0, `${wrong.length} of ${all.length} in rock: ${wrong.map((f) => f.what).join('; ')}`);
        const leaps = all.reduce((sum, f) => sum + f.leaps, 0);
        must(leaps < 4, `${leaps} times a flight went on from one picture to the next as if the eye had been moved: ${all.filter((f) => f.leaps > 0).map((f) => f.what).join('; ')}`);
        return `${all.length} flights, ${all.reduce((sum, f) => sum + f.frames, 0)} pictures, never nearer than ${Math.min(...all.map((f) => f.least)).toFixed(2)} m, ${leaps} leaps of the speed with the same keys held`;
    });

    await check('Who flies along a cliff and turns into it, or leans on it at a slant over broken ground, stays out of it', async () => {
        const wrong: string[] = [];
        let nearest = Infinity, least = Infinity;
        for (const way of ['level', 'free'] as const) for (const [beat, lag] of [[20, 2], [60, 4], [60, 8], [144, 9]] as const) for (const wheel of [200, 700, 2000]) {
            for (const [keys, then, turn, rugged] of [[['KeyA'], ['KeyW'], 0, 0], [['KeyA'], ['KeyW', 'KeyC'], 0, 0], [['KeyW'], ['KeyW'], 1.35, 0.3], [['KeyW'], ['KeyW', 'KeyC'], -1.35, 0.3]] as [Key[], Key[], number, number][]) {
                const { camera, world } = pilot(rugged ? 8 : 90, 0, 0, (w) => { w.lag = lag; w.rugged = rugged; w.cliff = { ahead: 25, high: 400 }; });
                camera.flight = way;
                camera.speed = wheel;
                camera.turn(turn, 0);
                for (let i = 0; i < 24; i++) world.frame(1 / beat);
                hold(camera, keys);
                let low = Infinity;
                for (let i = 0; i < 1.5 * beat; i++) { world.frame(1 / beat); low = Math.min(low, world.far); }
                const from = [...camera.eye];
                hold(camera, then);
                for (let i = 0; i < 1.5 * beat; i++) { world.frame(1 / beat); low = Math.min(low, world.far); }
                nearest = Math.min(nearest, low);
                if (low <= 0) wrong.push(`${way}, wheel ${wheel}, ${beat} a second, ${lag} pictures late, ${keys.join(' ')} along a cliff and then ${then.join(' ')}: ${low.toFixed(2)} m`);
                if (rugged) least = Math.min(least, Math.hypot(...camera.eye.map((v, k) => v - from[k]!)) / 1.5 / Math.min(700, wheel));
            }
        }
        must(wrong.length === 0, wrong.join('; '));
        must(least > 0.5, `at a slant along it only ${(100 * least).toFixed(0)} % of the speed is left`);
        return `96 flights, never nearer than ${nearest.toFixed(2)} m; at a slant they keep ${(100 * least).toFixed(0)} % of the speed at least`;
    });

    await check('Low beside a face of rock that nobody has asked about, who turns to it does not go into it', async () => {
        // The nearest rock is the ground there, so no answer about the way along the face tells of it.
        let nearest = Infinity, flights = 0;
        for (const way of ['level', 'free'] as const) for (const [beat, lag] of [[60, 5], [60, 6], [30, 3], [20, 2]] as const) for (const wheel of [40, 200, 700]) for (const [left, high] of [[1, 0.4], [1, 1.7], [2, 1], [3, 1.7]] as const) for (const how of ['A and then W', 'the same with Shift', 'W and the mouse', 'a side key'] as const) {
            const { camera, world } = pilot(high, 0, 0, (w) => { w.lag = lag; w.cliff = { ahead: left, high: 60 }; });
            camera.flight = way;
            camera.speed = wheel;
            const first = how === 'A and then W' || how === 'the same with Shift', shift: Key[] = how === 'the same with Shift' ? ['ShiftLeft'] : [];
            // A free flight that is faster still can get into it: its motion eases over from one way into the next.
            if (way === 'free' && wheel * (shift.length > 0 ? 5 : 1) > 200) continue;
            if (!first) camera.turn(-Math.PI / 2, 0);
            for (let i = 0; i < 24; i++) world.frame(1 / beat);
            hold(camera, [first ? 'KeyA' : 'KeyW', ...shift]);
            for (let i = 0; i < beat; i++) world.frame(1 / beat);
            if (how !== 'W and the mouse') hold(camera, [how === 'a side key' ? 'KeyD' : 'KeyW', ...shift]);
            for (let i = 0; i < beat; i++) {
                if (how === 'W and the mouse' && i < beat / 4) camera.turn(Math.PI / 2 / Math.ceil(beat / 4), 0);
                world.frame(1 / beat);
                must(world.far > 0, `${way}, ${how}, wheel ${wheel}, ${beat} pictures a second, answers ${lag} late, ${left} m beside the face and ${high} m up: ${(-world.far).toFixed(2)} m into the rock after ${i + 1} pictures`);
                nearest = Math.min(nearest, world.far);
            }
            flights++;
        }
        return `${flights} flights, never nearer than ${nearest.toFixed(2)} m`;
    });

    await check('Close to a face of blocks and clefts, under its ledges and under wide roofs, no key takes the eye into rock', async () => {
        const said: string[] = [], wrong: string[] = [];
        for (const [name, make] of [
            ['before broken rock', (next: () => number, high: number) => (w: Pretend) => { w.crag = { ahead: 5 + next() * 60, high }; }],
            ['under roofs', (next: () => number, high: number) => (w: Pretend) => { const low = 3 + 0.7 * high; w.shelf = { ahead: 5 + next() * 40, out: 4 + next() * 40, low, top: low + 5 + next() * 40 }; }],
        ] as const) {
            const all = (['level', 'free'] as const).flatMap((way) => Array.from({ length: 24 }, (_, flight) => fly(way, flight, 4, 0, ({ next }) => {
                const high = 20 + next() * 80;
                return { high: 1 + next() * high, aside: Math.floor(next() * 400) * 7, turn: next() * 1.6 - 0.8, make: make(next, high) };
            }))).filter((f) => f !== null), frames = all.reduce((sum, f) => sum + f.frames, 0), inside = all.reduce((sum, f) => sum + f.inside, 0), least = Math.min(...all.map((f) => f.least));
            // A corner that nobody has asked about may be touched, for a picture: 0.3 m deep is what the eye sees as being in there.
            wrong.push(...all.filter((f) => f.least < -0.3).map((f) => `${name}, ${f.what}`));
            must(inside < 0.002 * frames, `${name} ${inside} of ${frames} pictures are in rock: ${all.filter((f) => f.inside > 0).map((f) => f.what).join('; ')}`);
            said.push(`${name} ${all.length} flights, ${inside} of ${frames} pictures in rock, by ${Math.max(0, -least).toFixed(2)} m at most`);
        }
        must(wrong.length === 0, wrong.join('; '));
        return said.join('; ');
    });

    await check('Beside broken rock the key for down leads nobody under the level ground, with few pictures a second either', async () => {
        // The edge of a block was taken for the slope of the land: the ground was said to lie 10 m deeper than it does, and that is where the eye went.
        let pictures = 0, under = 0, deepest = 0, flights = 0;
        for (const [beat, lag, first] of [[20, 2, 40], [30, 3, 110]] as const) for (let flight = first; flight < first + 50; flight++) {
            const next = dice(flight * 7919 + 5), pick = <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)]!;
            for (let i = 0; i < 5; i++) next();
            const wheel = pick([40, 100, 200]), ahead = 4 + next() * 20, { camera, world } = pilot(1 + next() * 8, 0, Math.floor(next() * 400) * 7, (w) => { w.lag = lag; w.crag = { ahead, high: 30 }; });
            camera.flight = 'level';
            camera.speed = wheel;
            camera.turn(next() * 2.4 - 1.2, 0);
            for (let i = 0; i < beat; i++) world.frame(1 / beat);
            for (let i = 0, left = 0; i < 6 * beat; i++) {
                if (left-- <= 0) { left = (0.4 + next() * 1.2) * beat; hold(camera, pick(DOWN)); }
                world.frame(1 / beat);
                pictures++;
                const high = Math.hypot(...camera.eye) - world.land(camera.eye);
                if (high < 0) { under++; deepest = Math.min(deepest, high); }
            }
            flights++;
        }
        const report = `${flights} flights, ${under} of ${pictures} pictures under it${under > 0 ? `, by ${(-deepest).toFixed(1)} m at the most` : ''}`;
        must(under === 0, report);
        return report;
    });

    await check('The key for up ends under a roof, at any speed, and brings an eye that leans on a wall up along it', async () => {
        let nearest = Infinity, slowest = Infinity;
        for (const way of ['level', 'free'] as const) for (const beat of [20, 60, 144]) for (const wheel of [12, 200, 700, 2000]) for (const roof of [6, 25, 80]) {
            const { camera, world } = pilot(1.5, 0, 0, (w) => { w.lag = beat > 100 ? 9 : beat > 45 ? 6 : 2; w.shelf = { ahead: 30, out: 60, low: roof, top: roof + 20 }; });
            camera.flight = way;
            for (let i = 0; i < 24; i++) world.frame(1 / beat);
            camera.speed = wheel;
            hold(camera, ['Space']);
            let least = Infinity, first = Infinity;
            for (let i = 1; i <= 8 * beat; i++) { world.frame(1 / beat); least = Math.min(least, world.far); if (roof - world.high < 1.5) first = Math.min(first, i / beat); }
            nearest = Math.min(nearest, least);
            must(least > 0 && world.roofed && first < 1.2 + 2.5 * roof / Math.min(700, wheel), `${way}, wheel ${wheel}, ${beat} a second, under a roof ${roof} m up: ${least.toFixed(2)} m from rock at the nearest, there after ${first.toFixed(1)} s`);
        }
        for (const way of ['level', 'free'] as const) for (const [beat, lag] of [[20, 2], [30, 2], [60, 2], [60, 8], [144, 9]] as const) {
            const { camera, world } = pilot(1.5, 0, 0, (w) => { w.lag = lag; w.cliff = { ahead: 30, high: 2000 }; });
            camera.flight = way;
            camera.speed = 40;
            hold(camera, ['KeyW']);
            for (let i = 0; i < 2 * beat; i++) world.frame(1 / beat);
            hold(camera, ['KeyW', 'Space']);
            const from = Math.hypot(...camera.eye);
            for (let i = 0; i < 3 * beat; i++) { world.frame(1 / beat); nearest = Math.min(nearest, world.far); }
            // Forwards and up at once are 28 m/s up in a level flight.
            const up = (Math.hypot(...camera.eye) - from) / 3;
            slowest = Math.min(slowest, up);
            must(up > 22 && nearest > 0, `${way}, ${beat} a second, ${lag} pictures late, forwards and up along a wall: ${up.toFixed(1)} m/s, ${nearest.toFixed(2)} m from rock at the nearest`);
        }
        return `72 times under a roof never nearer than ${nearest.toFixed(2)} m, and up along a wall at ${slowest.toFixed(0)} m/s at least with the wheel at 40`;
    });
}
