/**
 * Exercise approach, landing and release of the movement keys. The terrain
 * in pretend.ts supplies independent reference heights for each frame.
 * Check that Up and Down keep to the vertical in level flight, and to the
 * camera's own up in free flight, whatever the roll or the wheel speed.
 */
import { Camera, type Vec3 } from '../camera.ts';
import { HIGHEST_LAND, RADIUS } from '../world/ground.ts';
import { gaze, PLACES } from '../world/places.ts';
import type { Check } from './hands.ts';
import { pilot, type Pretend } from './pretend.ts';
import { dice, must } from './tools.ts';
import { along, dot, minus, unit } from '../vectors.ts';


/** Metres from the line through the middle of the world and the place it began, along the ground. */
const asideOf = (eye: Vec3, first: Vec3): number => {
    const far = Math.hypot(...eye), a = eye.map((v) => v / far), l = Math.hypot(...first);
    return Math.hypot(...a.map((v, k) => v - first[k]! / l)) * RADIUS;
};
const WHEELS = [40, 200, 680, 2000].flatMap((wheel) => [[wheel, false], [wheel, true]] as const);
const named = (wheel: number, shift: boolean, beat: number): string => `wheel ${wheel}${shift ? ' with Shift' : ''}, ${beat} pictures a second`;

const ROUGH: readonly [string, number, (world: Pretend) => void][] = [
    ['boulders up to 6 m high, and bricks that load finer', 0, (w) => { w.boulders = 5; w.late = 0.03; }],
    ['rough mountains', 2500, (w) => { w.rugged = 0.3; w.rough = 25; }],
    ['the brink of a cliff', 0, (w) => { w.cliff = { ahead: 0.3, high: -60 }; w.boulders = 3; w.late = 0.02; }],
    ['the foot of a cliff', 0, (w) => { w.cliff = { ahead: 0.6, high: 60 }; w.late = 0.02; }],
];

export async function landingChecks(check: Check): Promise<void> {
    await check('At a low wheel speed Up and Down follow the forward pace in both flights', async () => {
        let worst = 0, fastest = 0;
        for (const flight of ['free', 'level'] as const) for (const high of [10, 50, 200, 1000]) {
            for (const wheel of [0.5, 3, 10]) for (const key of ['Space', 'KeyC']) for (const fast of [false, true]) {
                if (high < wheel * (fast ? 5 : 1)) continue;   // stay away from the landing brakes
                const { camera, world } = pilot(high);
                const forward = new Camera();
                camera.flight = forward.flight = flight;
                camera.speed = forward.speed = wheel;
                camera.pitch = -0.6;
                camera.roll(1.4);
                for (let i = 0; i < 60; i++) world.frame();
                const start = [...camera.eye] as Vec3, own = flight === 'free' ? camera.view().up : unit(start);
                camera.held.add(key);
                forward.held.add('KeyW');
                if (fast) { camera.held.add('ShiftLeft'); forward.held.add('ShiftLeft'); }
                for (let i = 0; i < 12; i++) {
                    // Ask for W at the same height. At 200 m/s the climb itself already changes the pace.
                    forward.pace = camera.pace;
                    forward.step(1 / 60);
                    world.frame();
                }
                const pace = Math.hypot(...forward.wants);
                const went = minus(camera.eye, start), rise = dot(went, own) * (key === 'Space' ? 1 : -1), aside = Math.hypot(...along(went, 1, own, -dot(went, own)));
                const speed = Math.hypot(...camera.motion), off = Math.abs(speed / pace - 1);
                must(rise > 0 && off < 0.04 && aside < 0.001 + 0.002 * rise,
                    `${flight}, ${high} m up, wheel ${wheel}, ${key}${fast ? ' + Shift' : ''} gave ${speed.toFixed(2)} m/s for a pace of ${pace.toFixed(2)}, ${rise.toFixed(3)} m its way and ${aside.toFixed(4)} m aside`);
                worst = Math.max(worst, off);
                fastest = Math.max(fastest, speed);
            }
        }
        return `wheel 0.5 to 10, with and without Shift, up to ${fastest.toFixed(1)} m/s, within ${(100 * worst).toFixed(1)} % of pace after 0.2 s`;
    });

    await check('The key for down goes straight down until the ground and rests there, the key for up straight up', async () => {
        const all = { aside: 0, up: 0, slowest: 0, quickest: Infinity, rest: [Infinity, 0], after: 0 };
        let flights = 0;
        for (const [ground, hills, make] of ROUGH) for (const [wheel, shift] of WHEELS) {
            const beat = flights % 3 === 0 ? 30 : 60;
            const { camera, world } = pilot(1000, hills, 7 + flights * 3.7, make);
            // Looking level, in a free flight too: there these keys go the camera's own way.
            camera.turn(flights * 0.7);
            for (let i = 0; i < 12; i++) world.frame(1 / beat);
            camera.speed = wheel;
            camera.held.add('KeyC');
            if (shift) camera.held.add('ShiftLeft');
            const first = [...camera.eye] as Vec3, name = `${ground}, ${named(wheel, shift, beat)}`;
            let far = Math.hypot(...first), down = NaN, up = 0, aside = 0, least = Infinity;
            for (let i = 0; i < 10 * beat; i++) {
                world.frame(1 / beat);
                const now = Math.hypot(...camera.eye);
                up = Math.max(up, now - far);
                far = now;
                aside = Math.max(aside, asideOf(camera.eye, first));
                least = Math.min(least, world.far);
                if (Number.isNaN(down) && world.high < 1.5) down = (i + 1) / beat;
            }
            const rest = world.high, speed = Math.hypot(...camera.motion), report = `${name}: ${aside.toFixed(4)} m aside, up by ${up.toFixed(4)} m in a frame at most, down after ${down.toFixed(1)} s, `
                + `then ${rest.toFixed(2)} m up, moving at ${speed.toFixed(4)} m/s, never nearer to rock than ${least.toFixed(2)} m`;
            must(aside < 0.001 && up < 0.002 && down < 9 && rest < 1.5 && speed < 0.01 && least > 0.2, report);
            // And up again, from where it stands.
            camera.held.delete('KeyC');
            camera.held.add('Space');
            for (let i = 0; i < 4 * beat; i++) { world.frame(1 / beat); aside = Math.max(aside, asideOf(camera.eye, first)); }
            must(aside < 0.001 && world.high > 100, `${report}; then up: ${aside.toFixed(4)} m aside, ${world.high.toFixed(0)} m up after 4 s`);
            all.aside = Math.max(all.aside, aside);
            all.up = Math.max(all.up, up);
            all.slowest = Math.max(all.slowest, down);
            all.quickest = Math.min(all.quickest, down);
            all.rest = [Math.min(all.rest[0]!, rest), Math.max(all.rest[1]!, rest)];
            flights++;
        }
        return `${flights} times from 1 km over boulders, mountains, and the brink and the foot of a cliff, at 40 m/s to 2000 with Shift, 60 and 30 pictures a second, looking level: at most ${all.aside.toFixed(5)} m aside, `
            + `never up by more than ${all.up.toFixed(5)} m, down in ${all.quickest.toFixed(1)} to ${all.slowest.toFixed(1)} s, then at rest ${all.rest[0]!.toFixed(2)} to ${all.rest[1]!.toFixed(2)} m up`;
    });

    await check('Flying at rough ground at any speed comes down to it, and nothing throws the eye up', async () => {
        const said: string[] = [];
        let flights = 0;
        for (const [name, pitch, from, most] of [['steeply', -1.2, 300, 0.5], ['at 46 degrees', -0.8, 300, 0.8], ['at 20 degrees', -0.35, 300, 0.8], ['level, from the ground', 0, 1.5, 1.2]] as const) {
            const all = { up: 0, least: Infinity, high: 0, slowest: Infinity };
            for (const [ground, hills, make] of [ROUGH[0]!, ['a cliff of 60 m ahead', 0, (w) => { w.cliff = { ahead: 300, high: 60 }; w.boulders = 3; w.late = 0.02; }] as (typeof ROUGH)[number]]) for (const [wheel, shift] of WHEELS) {
                const beat = ++flights % 3 === 0 ? 30 : 60, { camera, world } = pilot(from, hills, 7, make);
                camera.pitch = pitch;
                for (let i = 0; i < 12; i++) world.frame(1 / beat);
                camera.speed = wheel;
                camera.held.add('KeyW');
                if (shift) camera.held.add('ShiftLeft');
                let far = Math.hypot(...camera.eye), up = 0, least = Infinity, slow = Infinity;
                const seconds = Math.min(30, from / Math.max(0.2, -Math.sin(pitch)) / Math.min(700, wheel * (shift ? 5 : 1)) + 6);
                for (let i = 0; i < seconds * beat; i++) {
                    world.frame(1 / beat);
                    const now = Math.hypot(...camera.eye);
                    up = Math.max(up, (now - far) * beat / 60);
                    far = now;
                    least = Math.min(least, world.far);
                    if (i > (seconds - 2) * beat) slow = Math.min(slow, Math.hypot(...camera.motion));
                }
                const share = slow / Math.min(700, wheel * (shift ? 5 : 1)), report = `${ground}, ${name}, ${named(wheel, shift, beat)}: up by ${up.toFixed(2)} m in a sixtieth of a second at most, ${world.high.toFixed(1)} m up in the end, `
                    + `with ${(share * 100).toFixed(0)} % of the speed, never nearer to rock than ${least.toFixed(2)} m`;
                must(up < most && least > 0 && world.high < (pitch < -1 ? 1.5 : 16), report);
                if (hills === 0 && !ground.includes('cliff') && pitch > -0.5) must(share > 0.85, `${report}; it lost its speed`);
                all.up = Math.max(all.up, up);
                all.least = Math.min(all.least, least);
                all.high = Math.max(all.high, world.high);
                if (!ground.includes('cliff')) all.slowest = Math.min(all.slowest, share);
            }
            said.push(`${name} up by ${all.up.toFixed(2)} m in a sixtieth of a second at most, in the end at most ${all.high.toFixed(1)} m up, over boulders with ${(all.slowest * 100).toFixed(0)} % of its speed, never nearer to rock than ${all.least.toFixed(2)} m`);
        }
        // Off from the ground at once: nothing is known of the way until the first answer comes, and then a stone may be close.
        for (const [name, hills, make] of [ROUGH[0]!, ['rough mountains', 2500, (w) => { w.rugged = 0.3; }] as (typeof ROUGH)[number]]) {
            let least = Infinity, up = 0, inside = 0;
            for (let place = 0; place < 30; place++) {
                const { camera, world } = pilot(1.5, hills, 7 + place * 61.3, make);
                camera.pitch = -0.05;
                for (let i = 0; i < 12; i++) world.frame();
                camera.speed = 680;
                camera.held.add('KeyW');
                let far = Math.hypot(...camera.eye);
                for (let i = 0; i < 60; i++) {
                    world.frame();
                    const now = Math.hypot(...camera.eye);
                    up = Math.max(up, now - far);
                    far = now;
                    least = Math.min(least, world.far);
                    if (world.far < 0) inside++;
                }
            }
            const report = `off from the ground at 680 m/s in 30 places, ${name}: up by ${up.toFixed(2)} m in a frame at most, ${inside} of 1800 frames inside a stone, by ${Math.max(0, -least).toFixed(2)} m at most`;
            must(least > -0.8 && up < 1.3 && inside < 15, report);
            said.push(report);
        }
        return said.join('; ');
    });

    await check('Pictures that take a tenth of a second among quick ones take nobody into the ground', async () => {
        // The way that is left to the ground was closed in 0.08 s, so a picture of 0.1 s went a quarter of it too far. No check had one: they all fly at one beat.
        let least = Infinity, flights = 0, pictures = 0;
        for (const way of ['level', 'free'] as const) for (const keys of [['KeyC'], ['KeyW', 'KeyC']]) for (const wheel of [100, 700, 2000]) for (let k = 0; k < 6; k++) {
            const { camera, world } = pilot(150 + 80 * k, k % 2 ? 300 : 0, k * 311);
            camera.flight = way;
            for (let i = 0; i < 12; i++) world.frame();
            camera.speed = wheel;
            for (const key of keys) camera.held.add(key);
            // One in ten, at no even distance from each other.
            for (let i = 0; i < 480; i++) {
                world.frame((i + k) * 0.6180339887 % 1 < 0.1 ? 0.1 : 1 / 60);
                must(world.far > 0.05, `${way} flight, ${keys.join(' and ')} at wheel ${wheel}, from ${150 + 80 * k} m: ${world.far.toFixed(2)} m from the ground`);
                least = Math.min(least, world.far);
                pictures++;
            }
            flights++;
        }
        return `${flights} flights down to the ground and along it, wheel 100 to 2000, ${pictures} pictures, one in ten of them 0.1 s long: never nearer than ${least.toFixed(2)} m`;
    });

    await check('Whoever slides along the wall of a pit stays out of it, however it bends', async () => {
        const said: string[] = [];
        for (const [speed, wide] of [[30, 60], [60, 60], [120, 150], [500, 800]] as const) {
            let least = Infinity, far = 0;
            for (const [aside, more] of [[0.5, false], [0.6, true], [0.8, false], [0.9, false], [0.9, true]] as const) for (const turned of [0, 0.2]) {
                const { camera, world } = pilot(20, 0, wide * aside, (w) => { w.cliff = { ahead: wide, high: 200, round: true }; });
                camera.turn(turned, 0);
                for (let i = 0; i < 12; i++) world.frame();
                camera.speed = speed;
                camera.held.add('KeyW');
                if (more) camera.held.add('KeyD');
                for (let i = 0; i < 480; i++) { world.frame(); least = Math.min(least, world.far); far += Math.hypot(...camera.motion) / 60; }
            }
            const report = `${speed} m/s in a pit of ${2 * wide} m: ${(far / 10).toFixed(0)} m on, never nearer to the wall than ${least.toFixed(2)} m`;
            // The keys go on pressing it into the wall while that turns away under them: what stays of the way is the part along it.
            must(least > 0.15 && far / 10 > wide * 0.5, report);
            said.push(report);
        }
        return said.join('; ');
    });

    await check('A wall is a wall however late the answers are: rising along it, sliding along it, and with the gaze up', async () => {
        // Pictures a second, and how many pictures late: quick cards and slow ones.
        const late = [[20, 2], [20, 4], [30, 2], [30, 5], [60, 2], [60, 5], [60, 8], [120, 8]] as const, said: string[] = [];
        const fly = (beat: number, lag: number, wheel: number, shift: boolean, wall: { ahead: number; high: number; lean?: number }, from: number, gaze: readonly [number, number], parts: readonly (readonly [number, string])[]): { least: number; share: number; high: number } => {
            const { camera, world } = pilot(from, 0, 0, (w) => { w.cliff = wall; w.lag = lag; });
            camera.turn(gaze[0], 0);
            camera.pitch = gaze[1];
            for (let i = 0; i < 12; i++) world.frame(1 / beat);
            camera.speed = wheel;
            let least = Infinity;
            for (const [seconds, keys] of parts) {
                camera.held.clear();
                for (const key of [...keys.split(' '), ...(shift ? ['ShiftLeft'] : [])]) camera.held.add(key);
                for (let i = 0; i < seconds * beat; i++) { world.frame(1 / beat); least = Math.min(least, world.far); }
            }
            return { least, share: Math.hypot(...camera.motion) / Math.min(700, wheel * (shift ? 5 : 1)), high: Math.hypot(...camera.eye) - RADIUS };
        };
        const all = { rising: Infinity, up: Infinity, gaze: Infinity, sliding: Infinity, share: Infinity, leaning: Infinity };
        for (const [beat, lag] of late) {
            const when = `${beat} pictures a second, ${lag} late`;
            for (const [wheel, shift] of [[40, false], [40, true], [680, false], [2000, true]] as const) {
                const r = fly(beat, lag, wheel, shift, { ahead: 30, high: 2000 }, 1.5, [0, 0], [[2, 'KeyW'], [3, 'KeyW Space']]);
                must(r.least >= 0 && r.high > 80, `forwards against a wall and then up, wheel ${wheel}${shift ? ' with Shift' : ''}, ${when}: never nearer to it than ${r.least.toFixed(2)} m, ${r.high.toFixed(0)} m up`);
                all.rising = Math.min(all.rising, r.least);
                all.up = Math.min(all.up, r.high);
            }
            for (const [wheel, pitch] of [[200, 0.6], [680, 0.2], [2000, 1]] as const) {
                const r = fly(beat, lag, wheel, false, { ahead: 300, high: 2000 }, 30, [0, pitch], [[5, 'KeyW']]);
                must(r.least >= 0, `at a wall with the gaze ${(pitch * 57.3).toFixed(0)} degrees up, wheel ${wheel}, ${when}: never nearer to it than ${r.least.toFixed(2)} m`);
                all.gaze = Math.min(all.gaze, r.least);
            }
            for (const wheel of [40, 200, 680, 2000]) for (const [turn, keys] of [[0, 'KeyW KeyD'], [0.4, 'KeyW'], [-1.1, 'KeyW']] as const) {
                const r = fly(beat, lag, wheel, false, { ahead: 100, high: 200 }, 30, [turn, 0], [[wheel === 40 ? 8 : 4, keys]]), part = keys === 'KeyW' ? Math.sin(Math.abs(turn)) : Math.SQRT1_2;
                must(r.least > 0.2, `along a straight cliff, wheel ${wheel}, ${keys}, turned by ${turn}, ${when}: never nearer to it than ${r.least.toFixed(2)} m`);
                all.sliding = Math.min(all.sliding, r.least);
                if (part > 0.7) all.share = Math.min(all.share, r.share / part);
            }
            // A face that leans out by a little is climbed, and holds nobody.
            if (beat === 60) for (const lean of [4, 10]) {
                const r = fly(beat, lag, 40, false, { ahead: 40, high: 600, lean }, 1.5, [0, 0], [[3, 'KeyW'], [4, 'KeyW Space']]);
                must(r.least >= 0 && r.high > 100, `up a face that leans out by ${lean} degrees, ${when}: ${r.high.toFixed(1)} m up after 4 s, never nearer to it than ${r.least.toFixed(2)} m`);
                all.leaning = Math.min(all.leaning, r.high);
            }
        }
        must(all.share > 0.65, `along a straight cliff only ${(all.share * 100).toFixed(0)} % of the speed along it was left`);
        said.push(`20 to 120 pictures a second, 2 to 8 late, wheel 40 to 2000 with Shift: rising along a wall never nearer than ${all.rising.toFixed(2)} m, at least ${all.up.toFixed(0)} m up after 3 s; with the gaze up ${all.gaze.toFixed(2)} m; `
            + `along a cliff ${all.sliding.toFixed(2)} m, with at least ${(all.share * 100).toFixed(0)} % of the speed along it; up faces that lean out by 4 and 10 degrees at least ${all.leaning.toFixed(0)} m in 4 s`);
        return said.join('; ');
    });

    await check('Home lands above the mountain even when the first rays see only sea level', async () => {
        const { camera, world } = pilot(15000);
        camera.walking = true;
        world.lag = 2;
        // Let the coarse answer reach the eye, then put the final mountain around it.
        for (let i = 0; i < 60 && world.high >= 1300; i++) world.frame(1 / 60, true);
        const first = world.high;
        must(first > 2 && first < 1300, `the first descent reached ${first.toFixed(1)} m`);
        world.surface = () => 1300;
        for (let i = 0; i < 30; i++) world.frame(1 / 60, true);
        must(Math.abs(world.high - 1.7) < 0.01 && Math.abs(world.walker.clearance - world.high) < 0.01,
            `the eye is ${world.high.toFixed(2)} m above ground but reports ${world.walker.clearance.toFixed(2)} m`);
        return `a mountain rising through the eye left it ${world.high.toFixed(2)} m above ground`;
    });

    await check('Put somewhere else, the eye does not go by answers from where it was, and it looks at the land there', async () => {
        let lowest = Infinity;
        for (const lag of [2, 5, 8]) {
            const { camera, world } = pilot(1e7, 3000);
            world.lag = lag;
            for (let i = 0; i < 30; i++) world.frame();
            const place = camera.eye.map((v, k) => v / Math.hypot(...camera.eye) + [0.01, -0.004, 0.006][k]!) as Vec3, far = Math.hypot(...place), eye = place.map((v) => v / far * (RADIUS + HIGHEST_LAND)) as Vec3;
            camera.look(eye, eye.map((v, k) => v + gaze({ at: place })[k]!) as Vec3);
            camera.walking = true;
            camera.speed = 3;
            world.walker.forget();
            // Match stage-ground's relocation. Walking alone never teleports an eye out of orbit.
            for (let i = 0; i < 60; i++) { world.frame(1 / 60, true); lowest = Math.min(lowest, world.high); }
            must(lowest > 1 && world.high < 2, `from orbit to a place on hills of 3 km, answers ${lag} pictures late: ${lowest.toFixed(1)} m over the ground at the lowest, ${world.high.toFixed(2)} m after a second`);
        }
        let steepest = 0;
        const pitch = (at: Vec3): number => {
            const camera = new Camera(), eye = at.map((v) => v / Math.hypot(...at) * RADIUS) as Vec3;
            camera.round = true;
            camera.look(eye, eye.map((v, k) => v + gaze({ at })[k]!) as Vec3);
            return camera.pitch * 180 / Math.PI;
        };
        const usual = pitch(PLACES.start.at as unknown as Vec3);
        for (const at of [[0.8, 0.2, 0.5], [-0.8, -0.2, -0.5], [1, 0, 0], [0, 0, -1], [0, 1, 0], [0, -3, 0], [30, 8, 20], [-0.3, 0.4, 0.1]] as Vec3[]) steepest = Math.max(steepest, Math.abs(pitch(at) - usual));
        must(steepest < 0.01 && usual < 0 && usual > -12, `the gaze at places given as numbers is up to ${steepest.toFixed(1)} degrees off the ${usual.toFixed(1)} of the start`);
        return `from orbit onto hills of 3 km with answers 2, 5 and 8 pictures late never lower than ${lowest.toFixed(2)} m; at eight places given as numbers, the poles too, it looks ${(-usual).toFixed(1)} degrees down as at the start`;
    });

    await check('After the key for down was used, letting go at the end of a dive is a stop as ever', async () => {
        const said: string[] = [];
        for (const [degrees, wheel, shift] of [[-20, 680, false], [-45, 2000, true]] as const) {
            const { camera, world } = pilot(200);
            const go = (seconds: number, ...keys: string[]): void => { camera.held.clear(); for (const key of keys) camera.held.add(key); for (let i = 0; i < seconds * 60; i++) world.frame(); };
            go(0.2);
            go(0.1, 'KeyC');
            go(10);
            camera.pitch = degrees * Math.PI / 180;
            camera.speed = wheel;
            go(5, 'KeyW', ...(shift ? ['ShiftLeft'] : []));
            const before = world.high;
            go(2);
            const report = `at ${-degrees} degrees, wheel ${wheel}${shift ? ' with Shift' : ''}, it glides at ${before.toFixed(2)} m and is at ${world.high.toFixed(2)} m two seconds after the keys were let go`;
            must(before - world.high < 0.2, report);
            said.push(report);
        }
        return said.join('; ');
    });

    await check('Forwards and down held together goes on forwards and sinks, and a dive at the foot of a cliff does not end inside it', async () => {
        const all = { aside: 0, least: Infinity, high: 0, share: Infinity, dip: Infinity, up: 0 };
        for (const [wheel, shift] of [[40, false], [40, true], [100, true], [2000, false]] as const) for (let place = 0; place < 4; place++) {
            const { camera, world } = pilot(200, 0, 7 + place * 5.3, (w) => { w.boulders = 5; w.late = 0.03; });
            for (let i = 0; i < 12; i++) world.frame();
            const first = [...camera.eye] as Vec3, a = camera.view().ahead, side = [first[1] * a[2] - first[2] * a[1], first[2] * a[0] - first[0] * a[2], first[0] * a[1] - first[1] * a[0]], wide = Math.hypot(...side);
            camera.speed = wheel;
            for (const key of ['KeyW', 'KeyC', ...(shift ? ['ShiftLeft'] : [])]) camera.held.add(key);
            const heights: number[] = [], shares: number[] = [];
            let far = Math.hypot(...first), run = 0;
            for (let i = 0; i < 12 * 60; i++) {
                world.frame();
                const now = Math.hypot(...camera.eye);
                run = now > far ? run + now - far : 0;
                far = now;
                all.up = Math.max(all.up, run);
                all.aside = Math.max(all.aside, Math.abs(camera.eye.reduce((sum, v, k) => sum + v * side[k]!, 0)) / wide);
                all.least = Math.min(all.least, world.far);
                if (i < 7 * 60) continue;
                heights.push(world.high);
                shares.push(Math.hypot(...camera.motion) / Math.min(700, wheel * (shift ? 5 : 1)));
            }
            // One point in the belly of a stone far ahead looks like a roof, and for a picture or two the way is taken to be closed.
            shares.sort((p, q) => p - q);
            all.share = Math.min(all.share, shares[Math.floor(shares.length / 50)]!);
            all.dip = Math.min(all.dip, shares[0]!);
            all.high = Math.max(all.high, heights.sort((p, q) => p - q)[heights.length >> 1]!);
        }
        const report = `16 flights from 200 m over boulders up to 6 m high, 40 to 700 m/s: ${all.aside.toFixed(4)} m aside in 0.4 to 7 km, after 7 s mostly at most ${all.high.toFixed(1)} m up, with ${(all.share * 100).toFixed(0)} % of the speed and never less than ${(all.dip * 100).toFixed(0)} %, `
            + `at most ${all.up.toFixed(1)} m up in one go, never nearer to rock than ${all.least.toFixed(2)} m`;
        must(all.aside < 0.5 && all.high < 10 && all.share > 0.95 && all.dip > 0.8 && all.up < 7 && all.least > 0, report);
        // Sinking as fast as it goes forwards, it knew the wall only by points far below its height, and by the time it was down there only by points above.
        let deepest = Infinity, dives = 0;
        for (const [pitch, from, wheel] of [[-0.8, 300, 40], [-0.6, 200, 40], [-0.6, 200, 100]] as const) for (let place = 0; place < 10; place++) {
            const { camera, world } = pilot(from, 0, 7 + place, (w) => { w.cliff = { ahead: 220 + place * 14, high: 60 }; w.boulders = 3; w.late = 0.02; });
            camera.pitch = pitch;
            for (let i = 0; i < 12; i++) world.frame();
            camera.speed = wheel;
            camera.held.add('KeyW');
            camera.held.add('ShiftLeft');
            let least = Infinity;
            for (let i = 0; i < 7 * 60; i++) { world.frame(); least = Math.min(least, world.far); }
            must(least > 0, `${report}; a dive at ${(pitch * -57.3).toFixed(0)} degrees with ${wheel * 5} m/s, a cliff ${220 + place * 14} m ahead: never nearer to rock than ${least.toFixed(1)} m`);
            deepest = Math.min(deepest, least);
            dives++;
        }
        return `${report}; ${dives} dives at and about the foot of a cliff of 60 m: never nearer than ${deepest.toFixed(2)} m`;
    });

    await check('Who comes down onto broken rock with the key for down held comes to rest on it', async () => {
        // At the corner of a block two rules disagreed: out of the rock beside, and down to the ground 0.6 m below. The eye trembled for as long as the key was held, and partly in the rock.
        let landings = 0, moved = 0, least = Infinity, inside = 0, worst = '';
        const chance = dice(7);
        for (const flight of ['level', 'free'] as const) for (const wheel of [40, 200]) for (let k = 0; k < 24; k++) {
            const ahead = 0.4 + 2.4 * chance(), high = 10 + 60 * chance(), from = high + 5 + 60 * chance(), aside = 2000 * chance(), what = `${flight}, wheel ${wheel}, ${ahead.toFixed(2)} m before the face`;
            const { camera, world } = pilot(from, 0, aside, (w) => { w.crag = { ahead, high }; w.lag = 5; });
            camera.flight = flight;
            camera.speed = wheel;
            for (let i = 0; i < 12; i++) world.frame();
            camera.held.add('KeyC');
            for (let i = 0; i < 6 * 60; i++) { world.frame(); if (world.far < 0) inside++; }
            for (let i = 0; i < 2 * 60; i++) {
                const from = [...camera.eye];
                world.frame();
                const way = Math.hypot(...camera.eye.map((v, k) => v - from[k]!));
                if (way > moved) { moved = way; worst = what; }
                least = Math.min(least, world.far);
                if (world.far < 0) inside++;
            }
            landings++;
        }
        const report = `${landings} landings on and before a face of blocks, C held for 8 s: in the last two of them at most ${(1000 * moved).toFixed(1)} mm from one picture to the next (${worst}), ${least.toFixed(2)} m from the rock or more, ${inside} pictures in it`;
        must(moved < 0.002 && least > 0.2 && inside < 5, report);
        return report;
    });

    // Sinking only as fast as over level ground, and no faster than it flew, a flight down a mountainside hung over it, and the key for down seemed dead: 43 m up at 200 m/s, 130 m at
    // 500, and behind a mountain of 45 degrees it never came down. And it took a third of a second to act at all.
    await check('Forwards, faster and then down acts at once and goes down behind a mountain, too, however steeply that falls', async () => {
        const said: string[] = [];
        for (const falls of [0, 0.5, 1]) for (const [wheel, most] of [[40, 6], [100, 15]] as const) {
            const { camera, world } = pilot(150, 0, 7, (w) => { w.falls = falls; w.boulders = 1; w.late = 0.02; });
            camera.speed = wheel;
            for (const key of ['KeyW', 'ShiftLeft']) { camera.held.add(key); for (let i = 0; i < 20; i++) world.frame(); }
            const before = world.high, rises = (): number => camera.motion.reduce((sum, v, k) => sum + v * camera.up[k]!, 0), sinks: number[] = [];
            camera.held.add('KeyC');
            for (let i = 0; i < 60; i++) { world.frame(); sinks.push(-rises()); }
            const acts = sinks.findIndex((v) => v > 0.8 * Math.max(...sinks)) / 60;
            const soon = world.high, heights: number[] = [];
            let least = Infinity;
            for (let i = 0; i < 8 * 60; i++) { world.frame(); least = Math.min(least, world.far); if (i > 60 && i < 180) heights.push(world.high); }
            const high = heights.sort((a, b) => a - b)[Math.floor(heights.length * 0.9)]!, speed = Math.hypot(...camera.motion);
            const report = `${wheel * 5} m/s, ground that falls by ${falls} m a metre: from ${before.toFixed(0)} m to ${soon.toFixed(0)} m in a second, four fifths of the speed down after ${acts.toFixed(2)} s, then at most ${high.toFixed(1)} m up`;
            must(acts < 0.1 && soon < 0.3 * before && high < most && least > 0 && speed > 0.95 * wheel * 5, `${report}, never nearer to rock than ${least.toFixed(2)} m, at ${speed.toFixed(0)} m/s`);
            said.push(report);
        }
        return said.join('; ');
    });
}
