/**
 * WHY: what the hands do, proved without a card: flying with simulated keys and mouse over a ground of known shape (pretend.ts; coming down is in dives.ts), and the table of keys and
 * the settings that are kept (cockpit.ts). `node scripts/hands.ts` runs them in seconds without a browser; the full run has them too.
 */
import { Camera, type Vec3 } from '../camera.ts';
import { along, cross, dot, minus, times, unit } from '../vectors.ts';
import { LEAST } from '../world/approach.ts';
import { RADIUS } from '../world/ground.ts';
import { pilot } from './pretend.ts';
import { dice, must } from './tools.ts';

export type Check = (name: string, run: () => Promise<string>) => Promise<void>;

/** Degrees between two directions; by the sine too, for a cosine near 1 says little. */
const apart = (a: Vec3, b: Vec3): number => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b)) * 180 / Math.PI;

/** Another way to the same gaze: three axes, each turned about one of them by sine and cosine, with no quaternion in it. */
class Three {
    right: Vec3; up: Vec3; ahead: Vec3;
    constructor(v: { right: Vec3; up: Vec3; ahead: Vec3 }) { this.right = v.right; this.up = v.up; this.ahead = v.ahead; }
    private turn(a: 'right' | 'up' | 'ahead', b: 'right' | 'up' | 'ahead', angle: number): void {
        const c = Math.cos(angle), s = Math.sin(angle), was = this[a], to = this[b];
        this[a] = was.map((v, k) => v * c + to[k]! * s) as Vec3;
        this[b] = to.map((v, k) => v * c - was[k]! * s) as Vec3;
    }
    yaw(angle: number): void { this.turn('ahead', 'right', angle); }
    pitch(angle: number): void { this.turn('ahead', 'up', angle); }
    roll(angle: number): void { this.turn('up', 'right', angle); }
}

export async function handChecks(check: Check): Promise<void> {
    await check('Free flight: mouse and roll turn the camera about its own axes, however long', async () => {
        const camera = new Camera();
        camera.flight = 'free';
        camera.look([0, 0, 0], [3, -8, 2]);
        const other = new Three(camera.view()), next = dice(5);
        let off = 0, askew = 0;
        for (let i = 0; i < 20000; i++) {
            const right = (next() - 0.5) * 0.4, up = (next() - 0.5) * 0.4, roll = (next() - 0.5) * 0.3;
            camera.turn(right, up);
            camera.roll(roll);
            other.yaw(right);
            other.pitch(up);
            other.roll(roll);
            const v = camera.view();
            off = Math.max(off, apart(v.ahead, other.ahead), apart(v.up, other.up));
            askew = Math.max(askew, Math.abs(Math.hypot(...v.ahead) - 1), Math.abs(dot(v.ahead, v.up)), Math.hypot(...minus(cross(v.ahead, v.up), v.right)));
        }
        const report = `after 20,000 turns within ${off.toExponential(1)} degrees of the same turns made with sines, axes square to ${askew.toExponential(1)}`;
        must(off < 1e-8 && askew < 1e-12, report);
        // Straight down at the planet, where a level gaze can only spin: the mouse moves the picture as anywhere else.
        const { camera: over } = pilot(1e7);
        over.look(over.eye, [0, 0, 0]);
        const before = over.view().ahead;
        over.turn(0.2);
        const moved = apart(before, over.view().ahead) / 180 * Math.PI;
        over.flight = 'level';
        over.look(over.eye, [0, 0, 0]);
        const still = over.view().ahead;
        over.turn(0.2);
        must(Math.abs(moved - 0.2) < 1e-9, `looking straight down, 0.2 of mouse turned the gaze by ${moved}`);
        return `${report}; looking straight down 0.2 radians of mouse turn it by ${moved.toFixed(3)}, in level flight by ${(apart(still, over.view().ahead) / 180 * Math.PI).toFixed(3)}`;
    });

    await check('Passing between free flight, level flight and walking never jumps, and the horizon comes level', async () => {
        const said: string[] = [];
        for (const [name, up, roll, to] of [
            ['rolled, to walking', -0.3, 2.2, 'walk'], ['upside down, to level flight', 0.2, Math.PI, 'level'],
            ['straight down, to walking', -Math.PI / 2, 0.7, 'walk'], ['rolled, made level in flight', 0.5, -1.9, 'horizon'], ['rolled and level again at once', 0.1, 1, 'there and back'],
        ] as const) {
            const { camera, world } = pilot(400);
            camera.pitch = 0;
            camera.turn(0.8, up);
            camera.roll(roll);
            for (let i = 0; i < 20; i++) world.frame();
            let was = camera.view(), jump = 0, fastest = 0;
            const look = (frame: boolean): void => {
                const v = camera.view(), by = Math.max(apart(was.ahead, v.ahead), apart(was.up, v.up), apart(was.right, v.right));
                if (frame) fastest = Math.max(fastest, by * 60); else jump = Math.max(jump, by);
                was = v;
            };
            if (to === 'walk') camera.walking = true; else if (to === 'horizon') camera.straighten(); else camera.flight = 'level';
            look(false);
            for (let i = 0; i < 100; i++) {
                if (to === 'there and back' && i === 12) { camera.flight = 'free'; look(false); }
                world.frame();
                look(true);
            }
            const v = camera.view(), bank = Math.abs(90 - apart(v.right, unit(camera.eye)));
            must(jump < 1e-5, `${name}: the gaze jumped by ${jump.toFixed(4)} degrees`);
            must(fastest < 300, `${name}: the gaze turned at ${fastest.toFixed(0)} degrees a second`);
            must(to === 'there and back' ? camera.free : bank < 1e-6, `${name}: the horizon is ${bank.toFixed(3)} degrees askew`);
            said.push(`${name} ${fastest.toFixed(0)}`);
        }
        // Every pairwise transition across Walk, Level flight and Free flight (including after eye nudges) keeps position and direction exact.
        {
            const { camera } = pilot(45);
            const setMode = (m: 'walk' | 'level' | 'free'): void => {
                if (m === 'walk') camera.walking = true;
                else { if (camera.walking) camera.walking = false; camera.flight = m; }
            };
            const chain: readonly ('walk' | 'level' | 'free')[] = ['level', 'free', 'walk', 'free', 'level', 'walk', 'level'];
            setMode(chain[0]!);
            camera.turn(0.5, -0.35);
            for (const nextMode of chain.slice(1)) {
                camera.turn(0.18, 0.07);
                if (camera.free) camera.roll(0.4);
                // Simulate a small walker/stand position nudge between mode switches.
                camera.eye = [camera.eye[0] + 1.2, camera.eye[1] - 0.8, camera.eye[2] + 0.5];
                const v0 = camera.view(), e0: Vec3 = [...camera.eye];
                setMode(nextMode);
                const v1 = camera.view(), e1 = camera.eye;
                const deg = Math.max(apart(v0.ahead, v1.ahead), apart(v0.up, v1.up), apart(v0.right, v1.right));
                const moved = Math.hypot(e1[0] - e0[0], e1[1] - e0[1], e1[2] - e0[2]);
                must(deg < 1e-5 && moved < 1e-9, `switching to ${nextMode} popped angle by ${deg} deg or eye by ${moved} m`);
            }
        }
        return `no jump; at most, degrees a second: ${said.join(', ')}`;
    });

    await check('Level flight begun high up with a key held goes on at the speed there was, whatever it had at the ground', async () => {
        // At 10 km it went off at 40 times that speed: what the last level flight had for its speed, near the ground, was still the measure.
        const said: string[] = [];
        for (const begins of ['level', 'on foot'] as const) for (const km of [1, 10, 100]) {
            const { camera, world } = pilot(8);
            if (begins === 'level') camera.flight = 'level'; else camera.walking = true;
            for (let i = 0; i < 60; i++) world.frame();
            camera.walking = false;
            camera.flight = 'free';
            camera.speed = 200;
            camera.held.add('Space').add('ShiftLeft');
            for (let i = 0; i < 3600 && world.high < km * 1000; i++) world.frame();
            camera.held.clear();
            camera.speed = 40;
            camera.held.add('KeyW');
            for (let i = 0; i < 120; i++) world.frame();
            const speed = Math.hypot(...camera.motion), from = [...camera.eye] as Vec3, high = world.high;
            camera.flight = 'level';
            let fastest = 0;
            for (let i = 0; i < 30; i++) { world.frame(); fastest = Math.max(fastest, Math.hypot(...camera.motion)); }
            const share = Math.hypot(...minus(camera.eye, from)) / (speed * 0.5), report = `${begins}, then ${(high / 1000).toFixed(1)} km up at ${speed.toFixed(0)} m/s: ${(share * 100).toFixed(0)} % of the way that is due, at most ${fastest.toFixed(0)} m/s`;
            must(high > km * 900 && Math.abs(share - 1) < 0.1 && fastest < speed * 1.1, report);
            said.push(report);
        }
        return said.join('; ');
    });

    await check('Who goes on foot high in the air comes down to the ground, and not into it', async () => {
        const said: string[] = [];
        for (const from of [8, 60, 400]) {
            const { camera, world } = pilot(from, 200);
            for (let i = 0; i < 20; i++) world.frame();
            camera.walking = true;
            const high = [world.high];
            // Analytic fall from rest with quadratic drag at mean density
            // over this short drop. Heights include the hill under the feet.
            const drop = from - 1.7, height = Math.hypot(...camera.eye) - RADIUS - drop / 2;
            const terminal = 55 / (1 - 0.0065 * height / 288.15) ** (4.25588 / 2);
            const expected = terminal / 9.80665 * Math.acosh(Math.exp(drop * 9.80665 / terminal ** 2));
            for (let i = 0; i < (expected + 0.6) * 60; i++) { world.frame(); high.push(world.high); }
            const there = high.findIndex((h) => h < 1.8) / 60, end = high.at(-1)!, least = Math.min(...high);
            const fastest = Math.max(...high.slice(1).map((h, i) => 60 * (high[i]! - h)));
            const report = `from ${from} m down in ${there.toFixed(2)} s (expected ${expected.toFixed(2)}), at most ${fastest.toFixed(2)} m/s, least clearance ${least.toFixed(2)} m`;
            must(Math.abs(there - expected) < 0.05 && fastest <= terminal && Math.abs(end - 1.7) < 0.03 && least > 1.68, report);
            said.push(report);
        }
        return said.join('; ');
    });

    await check('Who walks or runs square at a cliff is stopped by it, and stays outside for as long as the key is held', async () => {
        // The ground was asked about along the walker's own motion. Before the wall that is none, the next answer knew no wall, and he went in again, up to a metre and more, every quarter of a second.
        let least = Infinity, furthest = 0, runs = 0;
        for (const [rate, lag] of [[60, 5], [60, 3], [30, 3], [20, 3]] as const) for (const shift of [false, true]) for (const aside of [0, 5]) {
            const { camera, world } = pilot(2, 0, 0, (w) => { w.cliff = { ahead: 12, high: 20 }; w.lag = lag; });
            camera.walking = true;
            camera.speed = 3;
            camera.turn(aside * Math.PI / 180);
            for (let i = 0; i < rate; i++) world.frame(1 / rate);
            camera.held.add('KeyW');
            if (shift) camera.held.add('ShiftLeft');
            let near = Infinity, far = 0;
            for (let i = 0; i < 20 * rate; i++) {
                world.frame(1 / rate);
                near = Math.min(near, world.far);
                if (i >= 5 * rate) far = Math.max(far, world.far);
            }
            const report = `${rate} pictures a second, ${lag} late${shift ? ', with Shift' : ''}${aside ? `, ${aside} degrees off` : ''}: from ${near.toFixed(2)} to ${far.toFixed(2)} m from the rock`;
            must(near > 0.1 && far < 1.5, report);
            least = Math.min(least, near);
            furthest = Math.max(furthest, far);
            runs++;
        }
        return `${runs} times at a cliff of 20 m for 20 s, at 3 and 15 m/s: never nearer than ${least.toFixed(2)} m, and there never further than ${furthest.toFixed(2)} m`;
    });

    await check('Who walks over the brink of a cliff goes over it, and not down through its edge', async () => {
        // The ground under him was a mean of four places a quarter of a metre apart: a step before a drop of 60 m that lay 15 m down, and he was let down into the rock.
        let inside = 0, pictures = 0, deepest = Infinity, lowest = Infinity, bobs = 0, fallen = 0, walks = 0;
        for (const high of [10, 60]) for (const speed of [1.5, 3]) for (const rate of [60, 20]) for (let k = 0; k < 6; k++) {
            const from = 2 + k * 0.043, { camera, world } = pilot(2, 0, 0, (w) => { w.cliff = { ahead: -from, high }; w.lag = rate > 30 ? 5 : 2; }), first = unit(camera.eye), begin = [...camera.eye] as Vec3;
            camera.walking = true;
            camera.speed = speed;
            camera.turn(Math.PI);
            const { heading } = camera, gone = (): number => dot(minus(camera.eye, begin), heading), up = (): number => dot(minus(camera.eye, begin), first);
            for (let i = 0; i < rate; i++) world.frame(1 / rate);
            const top = up(), frame = (): number => {
                world.frame(1 / rate);
                pictures++;
                if (world.far < 0) inside++;
                deepest = Math.min(deepest, world.far);
                if (gone() < from) lowest = Math.min(lowest, up() - top);
                return up();
            };
            camera.held.add('KeyW');
            for (let i = 0; i < (from / speed + 4) * rate; i++) frame();
            if (up() < top - high + 1) fallen++;
            walks++;
        }
        for (const from of [0.03, 0.08, 0.12, 0.2]) {
            const { camera, world } = pilot(2, 0, 0, (w) => { w.cliff = { ahead: -from, high: 60 }; w.lag = 5; });
            camera.walking = true;
            for (let i = 0; i < 90; i++) world.frame();
            const heights = Array.from({ length: 90 }, () => { world.frame(); return Math.hypot(...camera.eye); });
            bobs = Math.max(bobs, Math.max(...heights) - Math.min(...heights));
        }
        const report = `${walks} walks over a brink of 10 and 60 m: ${inside} of ${pictures} pictures in rock${inside > 0 ? `, by ${(-deepest).toFixed(2)} m at the most` : ''}, up to the edge at most ${(-100 * lowest).toFixed(0)} cm lower than on the way there, standing a hand's breadth before it ${(100 * bobs).toFixed(1)} cm up and down, ${fallen} at the foot 4 s later`;
        must(inside === 0 && lowest > -0.1 && bobs < 0.01 && fallen === walks, report);
        return report;
    });

    await check('Who walks or runs along a face of blocks and ledges is not lifted into the next one, and stands upright in the open', async () => {
        // At each step of the rock he was raised to his full height, into the ledge above, and nothing took him out again: one picture in seven was the inside of rock.
        let pictures = 0, inside = 0, deepest = Infinity, lowest = Infinity, back = Infinity;
        for (const [rate, lag] of [[60, 5], [30, 3]] as const) for (const speed of [3, 15]) for (const aside of [5, 25, 40]) {
            const { camera, world } = pilot(2, 0, 0, (w) => { w.crag = { ahead: 15, high: 30 }; w.lag = lag; });
            camera.walking = true;
            camera.speed = 3;
            camera.turn(aside * Math.PI / 180);
            for (let i = 0; i < rate; i++) world.frame(1 / rate);
            camera.held.add('KeyW');
            if (speed === 15) camera.held.add('ShiftLeft');
            for (let i = 0; i < 10 * rate; i++) {
                world.frame(1 / rate);
                pictures++;
                if (world.far < 0) inside++;
                deepest = Math.min(deepest, world.far);
            }
            // And nothing holds him there.
            const from = [...camera.eye] as Vec3;
            camera.held.clear();
            camera.held.add('KeyS');
            if (speed === 15) camera.held.add('ShiftLeft');
            for (let i = 0; i < 2 * rate; i++) world.frame(1 / rate);
            back = Math.min(back, Math.hypot(...minus(camera.eye, from)) / speed);
        }
        for (const speed of [3, 15]) {
            const { camera, world } = pilot(2, 0, 0, (w) => { w.rugged = 0.2; });
            camera.walking = true;
            camera.speed = 3;
            for (let i = 0; i < 60; i++) world.frame();
            camera.held.add('KeyW');
            if (speed === 15) camera.held.add('ShiftLeft');
            for (let i = 0; i < 900; i++) { world.frame(); lowest = Math.min(lowest, world.high); }
        }
        // A wake frame with `seconds = 0` beside a block or descending to the ground must never divide by zero and poison `camera.eye` to NaN.
        {
            const { camera, world } = pilot(1.7, 0, 0, (w) => { w.cliff = { ahead: 1.0, high: 20 }; w.lag = 1; });
            camera.walking = true;
            for (let i = 0; i < 10; i++) world.frame(1 / 60);
            const up = unit(camera.eye);
            for (let k = 0; k < 3; k++) camera.eye[k]! -= up[k]! * 1.6;
            world.frame(0);
            must(camera.eye.every(Number.isFinite), `walking frame(0) beside a cliff poisoned eye: ${camera.eye.join(',')}`);
            camera.walking = false;
            camera.flight = 'level';
            camera.held.add('KeyC');
            for (let i = 0; i < 10; i++) world.frame(1 / 60);
            world.frame(0);
            must(camera.eye.every(Number.isFinite) && Number.isFinite(camera.pace), `flying frame(0) poisoned eye or pace: ${camera.eye.join(',')}`);
        }
        const report = `12 walks of 10 s, ${inside} of ${pictures} pictures in rock, by ${Math.max(0, -deepest).toFixed(2)} m at the most, and with S held for 2 s he is ${back.toFixed(1)} s of his way or more from there; over open land never lower than ${lowest.toFixed(2)} m`;
        must(inside < 0.01 * pictures && deepest > -0.4 && back > 1 && lowest > 1.2, report);
        return report;
    });

    await check('Free flight goes to orbit, turns round, picks a place and comes down over it', async () => {
        const said: string[] = [];
        for (const [wheel, shift, hills] of [[40, false, 0], [40, true, 2500], [5, true, 2500]] as const) {
            const { camera, world } = pilot(2, hills);
            camera.speed = wheel;
            let seconds = 0, nearest = Infinity;
            const fly = (most: number, done: () => boolean): void => { for (let i = 0; i < most * 60 && !done(); i++) { world.frame(); seconds += 1 / 60; nearest = Math.min(nearest, world.high); } };
            const mouse = (at: Vec3): void => {
                // As a hand does it: it moves the mouse towards what it wants in the middle, a few dozen pixels a frame at most.
                const v = camera.view(), way = minus(at, camera.eye), z = dot(way, v.ahead), far = Math.hypot(...way);
                const x = Math.atan2(dot(way, v.right), z), y = Math.asin(dot(way, v.up) / far), most = 30 * 0.0021;
                camera.turn(Math.max(-most, Math.min(most, x * 0.2)), Math.max(-most, Math.min(most, y * 0.2)));
            };
            // It begins on foot, as the page does: only then the walker eases what it says about the speed.
            camera.walking = true;
            fly(1, () => false);
            camera.walking = false;
            // Up: the nose to the sky with the mouse, W, and a roll on the way for good measure.
            for (let i = 0; i < 60; i++) { mouse(times(camera.eye, 2)); fly(1 / 60, () => false); }
            camera.held.add('KeyW');
            if (shift) camera.held.add('ShiftLeft');
            fly(4, () => false);
            camera.held.add('KeyE');
            fly(1.5, () => false);
            camera.held.delete('KeyE');
            fly(120, () => world.high > 1.2e7);
            const up = seconds;
            must(world.high > 1.2e7, `after ${seconds.toFixed(0)} s only ${(world.high / 1000).toFixed(0)} km up`);
            camera.held.clear();
            fly(3, () => false);
            // Round, and a place on the planet 40 degrees from where the flight began, still on this side of it.
            const back = unit(camera.eye), side = unit(cross(back, [0, 1, 0])), goal = unit(back.map((v, k) => v * Math.cos(0.7) + side[k]! * Math.sin(0.7)) as Vec3), at = times(goal, world.land(goal));
            for (let i = 0; i < 240; i++) { mouse(at); fly(1 / 60, () => false); }
            const aimed = apart(camera.view().ahead, minus(at, camera.eye));
            must(aimed < 0.1, `the place is ${aimed.toFixed(2)} degrees from the middle of the picture`);
            camera.held.add('KeyW');
            if (shift) camera.held.add('ShiftLeft');
            nearest = Infinity;
            let last = Infinity, risen = 0, rush = 0;
            for (let i = 0; i < 90 * 60 && Math.hypot(...minus(at, camera.eye)) > 300; i++) {
                mouse(at);
                fly(1 / 60, () => false);
                risen = Math.max(risen, world.high - last);
                // How soon it would be down at this pace. A fall that runs ahead of its brakes shows here long before it hits anything.
                if (world.high > 1000) rush = Math.max(rush, Math.hypot(...camera.motion) / world.high);
                last = world.high;
            }
            camera.held.clear();
            const down = seconds - up;
            const miss = Math.hypot(...minus(at, camera.eye));
            fly(2, () => false);
            const speed = Math.hypot(...camera.motion);
            const report = `wheel ${wheel}${shift ? ' with Shift' : ''}: up in ${up.toFixed(0)} s, down in ${down.toFixed(0)} s to ${miss.toFixed(0)} m from the place, at most ${rush.toFixed(1)} times the height in a second, `
                + `2 s after the keys were let go ${speed.toFixed(2)} m/s`;
            must(miss <= 300 && risen < 1 && rush < 2.4 && nearest > 0.2 && speed < 0.5, `${report}; it rose again by ${risen.toFixed(1)} m on the way down, and was ${nearest.toFixed(1)} m from the ground`);
            said.push(report);
        }
        return said.join('; ');
    });

    await check('Near the ground the wheel alone sets the speed of a free flight, and level flight stays level', async () => {
        const { camera, world } = pilot(150, 200);
        camera.pitch = 0;
        camera.held.add('KeyW');
        for (let i = 0; i < 180; i++) world.frame();
        const first = camera.pitch;
        let least = Infinity, most = 0;
        for (let i = 0; i < 1800; i++) {
            world.frame();
            const v = Math.hypot(...camera.motion);
            least = Math.min(least, v);
            most = Math.max(most, v);
        }
        const drift = Math.abs(camera.pitch - first) * 180 / Math.PI, gone = 30 * 40 / RADIUS * 180 / Math.PI;
        const report = `${least.toFixed(1)} to ${most.toFixed(1)} m/s over hills of 200 m with the wheel at 40; after 1.2 km the gaze is ${drift.toExponential(1)} degrees from level, where the world has turned by ${gone.toFixed(3)}`;
        must(least > 36 && most < 44 && drift < 0.1 * gone, report);
        return report;
    });

    await check('Free a stuck eye from a rock crevice', async () => {
        let nearest = Infinity;
        // Escape with a stale answer, and again after the field reports the eye inside.
        for (const frames of [1, 3]) {
            const { camera, world } = pilot(2, 0, 0, w => { w.crag = { ahead: 2, high: 25 }; w.lag = 1; });
            const up = unit(camera.eye), into = along(camera.eye, 1, camera.heading, 2.5);
            for (let i = 0; i < 20; i++) world.frame();
            camera.eye = along(into, 1, up, -0.8);
            camera.held.add('KeyW');
            for (let i = 0; i < frames; i++) world.frame();
            must(world.far < 0, 'the test eye must start inside the rock');
            const moved = world.walker.unstick(camera);
            nearest = Math.min(nearest, world.far);
            // A known free eye in Walker.hear has more than half the usual margin.
            must(moved > 1 && world.high >= 1.5 && world.far > 0.5 * LEAST,
                `moved ${moved.toFixed(2)} m, ${world.high.toFixed(2)} m above ground, ${world.far.toFixed(3)} m from rock`);
            must(camera.held.size === 0 && Math.hypot(...camera.motion) === 0, 'stuck keys or motion after escape');
        }
        return `before and after readback, nearest rock ${nearest.toFixed(3)} m`;
    });
}
