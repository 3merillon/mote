/**
 * WHY: what the hands do, proved without a card: flying with simulated keys and mouse over a ground of known shape (pretend.ts; coming down is in dives.ts), and the table of keys and
 * the settings that are kept (cockpit.ts). `node scripts/hands.ts` runs them in seconds without a browser; the full run has them too.
 */
import { Camera, type Vec3 } from '../camera.ts';
import { RADIUS } from '../world/ground.ts';
import { pilot } from './pretend.ts';

export type Check = (name: string, run: () => Promise<string>) => Promise<void>;
const must = (ok: boolean, otherwise: string): void => { if (!ok) throw new Error(otherwise); };

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const times = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const less = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** Degrees between two directions; by the sine too, for a cosine near 1 says little. */
const apart = (a: Vec3, b: Vec3): number => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b)) * 180 / Math.PI;

function dice(seed: number): () => number {
    let s = seed >>> 0;
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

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
            askew = Math.max(askew, Math.abs(Math.hypot(...v.ahead) - 1), Math.abs(dot(v.ahead, v.up)), Math.hypot(...less(cross(v.ahead, v.up), v.right)));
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
        return `no jump; at most, degrees a second: ${said.join(', ')}`;
    });

    await check('Who goes on foot high in the air sinks to the ground softly, and not into it', async () => {
        const said: string[] = [];
        for (const from of [8, 60, 400]) {
            const { camera, world } = pilot(from, 200);
            for (let i = 0; i < 20; i++) world.frame();
            camera.walking = true;
            const high = [world.high];
            for (let i = 0; i < 240; i++) { world.frame(); high.push(world.high); }
            // The share of the way left that goes in a tenth of a second: in the first one, and at the most while it is still in the air.
            const gone = (i: number): number => 1 - (high[i + 6]! - 1.7) / (high[i]! - 1.7), first = gone(0);
            let most = 0;
            for (let i = 0; high[i]! > 6; i++) most = Math.max(most, gone(i));
            const there = high.findIndex((h) => h < 1.8) / 60, end = high.at(-1)!, least = Math.min(...high);
            const report = `from ${from} m on the ground after ${there.toFixed(1)} s, ${(100 * first).toFixed(0)} % of the way in the first tenth of a second, at most ${(100 * most).toFixed(0)} % of what is left in any, then ${end.toFixed(2)} m up, least ${least.toFixed(2)}`;
            must(there > 0.5 && there < 4 && first < 0.1 && most < 0.45 && Math.abs(end - 1.7) < 0.03 && least > 1.5, report);
            said.push(report);
        }
        return said.join('; ');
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
                const v = camera.view(), way = less(at, camera.eye), z = dot(way, v.ahead), far = Math.hypot(...way);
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
            const aimed = apart(camera.view().ahead, less(at, camera.eye));
            must(aimed < 0.1, `the place is ${aimed.toFixed(2)} degrees from the middle of the picture`);
            camera.held.add('KeyW');
            if (shift) camera.held.add('ShiftLeft');
            nearest = Infinity;
            let last = Infinity, risen = 0, rush = 0;
            for (let i = 0; i < 90 * 60 && Math.hypot(...less(at, camera.eye)) > 300; i++) {
                mouse(at);
                fly(1 / 60, () => false);
                risen = Math.max(risen, world.high - last);
                // How soon it would be down at this pace. A fall that runs ahead of its brakes shows here long before it hits anything.
                if (world.high > 1000) rush = Math.max(rush, Math.hypot(...camera.motion) / world.high);
                last = world.high;
            }
            camera.held.clear();
            const down = seconds - up;
            const miss = Math.hypot(...less(at, camera.eye));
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
}
