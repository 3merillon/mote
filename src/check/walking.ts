/**
 * WHY: a clear eye alone cannot tell a fall from being pulled straight down to the next
 * shelf. Follow it over known ground with the same keys and delayed answers as the page.
 */
import { along, cross, dot, minus, times, unit } from '../vectors.ts';
import type { Vec3 } from '../camera.ts';
import { flightSection } from '../sections.ts';
import { fall } from '../world/foot.ts';
import type { Check } from './hands.ts';
import { pilot, type Pretend } from './pretend.ts';
import { must } from './tools.ts';

function approach(make?: (world: Pretend) => void, height = 1.7) {
    const { camera, world } = pilot(height, 0, 0, make);
    const eye: Vec3 = [...camera.eye], forward = camera.heading, right = cross(forward, unit(eye));
    world.lag = 5;
    camera.walking = true;
    camera.speed = 3;
    const ahead = () => dot(minus(camera.eye, eye), forward), side = () => dot(minus(camera.eye, eye), right);
    // Measure the rendered path, including the space between successive eyes.
    const frame = (dt = 1 / 60): number => {
        const start: Vec3 = [...camera.eye];
        world.frame(dt);
        const step = minus(camera.eye, start), count = Math.max(1, Math.ceil(Math.hypot(...step) / 0.01));
        let least = Infinity;
        for (let i = 1; i <= count; i++) least = Math.min(least, world.over(along(start, 1, step, i / count)));
        return least;
    };
    return { camera, world, ahead, side, frame };
}

export async function walkingChecks(check: Check): Promise<void> {
    await check('On foot, turn a crouched sprint into the side of a large rock', async () => {
        let least = Infinity;
        for (const [square, side, turn] of [[true, 3.18, 25], [true, 3.18, 29], [true, 3.5, 29], [false, 3.5, 29]] as const) {
            // A steep bank beside a flat floor. The vertical field still
            // says 35 cm until the corner, even centimetres from the wall.
            const gap = (x: number, y: number) => {
                const p = Math.abs(x - 7), q = Math.abs(y - side);
                return (square ? Math.max(p, q) : Math.hypot(p, q)) - 3;
            };
            const { camera, world, frame, ahead } = approach(w => {
                w.surface = (x, y) => Math.min(4, Math.max(0, -30 * gap(x, y)));
            });
            world.lag = 7;
            const start: Vec3 = [...camera.eye], forward = camera.heading, right = cross(forward, unit(start));
            const keys = camera.held;
            for (let i = 0; i < 24; i++) frame();
            keys.add('KeyC');
            for (let i = 0; i < 25; i++) frame();
            keys.add('ShiftLeft');
            keys.add('KeyW');
            let back = 0;
            for (let i = 0; i < 165; i++) {
                if (i === turn) camera.turn(0.45);
                if (i === 65) {
                    back = ahead();
                    keys.clear();
                    keys.add('KeyC');
                    keys.add('KeyS');
                }
                const was: Vec3 = [...camera.eye];
                const clear = frame(i === turn ? 0.095 : 1 / 60);
                // Measure the actual footprint independently of the sampled
                // field and its normals, along the whole displayed segment.
                const step = minus(camera.eye, was), n = Math.max(1, Math.ceil(Math.hypot(...step) / 0.01));
                for (let j = 1; j <= n; j++) {
                    const off = minus(along(was, 1, step, j / n), start);
                    least = Math.min(least, gap(dot(off, forward), dot(off, right)));
                }
                must(clear > 0 && least > 0.14, `${square ? 'square' : 'round'} rock, turn ${turn}, frame ${i}, gap ${least} m`);
            }
            must(back > 4 && ahead() < back - 1, `could not slide and retreat at ${back} m`);
        }
        return `seven frames late, 95 ms turn, at least ${least.toFixed(3)} m outside the footprint`;
    });

    await check('Flight clearance through a turn at the lip of a rock shelf', async () => {
        let least = Infinity;
        for (const mode of ['level', 'free'] as const) {
            const { camera, frame, ahead } = approach(w => {
                w.shelf = { ahead: 10, out: 7, low: 2.9, top: 10 };
            }, 2);
            camera.walking = false;
            camera.flight = mode;
            camera.speed = 500;
            camera.turn(0.4);
            for (let i = 0; i < 22; i++) frame();
            const keys = camera.held;
            keys.add('KeyW');
            for (let i = 0; i < 21; i++) least = Math.min(least, frame());
            must(ahead() > 1, `${mode} did not approach the shelf`);
            camera.turn(1.6);
            keys.add('KeyD');
            keys.add('Space');
            keys.add('ShiftLeft');
            for (let i = 0; i < 14; i++) {
                if (i === 4) { keys.delete('Space'); keys.add('KeyC'); }
                least = Math.min(least, frame(i === 0 ? 0.1 : 1 / 60));
            }
            const at: Vec3 = [...camera.eye];
            keys.clear();
            keys.add('KeyS');
            for (let i = 0; i < 40; i++) least = Math.min(least, frame());
            must(least > 0.18 && Math.hypot(...minus(camera.eye, at)) > 5, `${mode} caught on shelf, clearance ${least} m`);
        }
        return `both flights, 500 m/s setting, 100 ms turn, nearest rock ${least.toFixed(3)} m`;
    });

    await check('On foot, crouch, stand and back out between converging walls under a roof', async () => {
        let least = Infinity;
        for (const slope of [0.22, 0.32, 0.44]) {
            const { camera, world, frame, ahead } = approach(w => {
                w.shelf = { ahead: 7, out: 3.5, low: 1.45, top: 8 };
            });
            const eye: Vec3 = [...camera.eye], forward = camera.heading, right = cross(forward, unit(eye));
            const shelf = world.over.bind(world);
            // Wedge with its point 6.5 m ahead. Both the simulated probes and
            // the independent path samples see the closer of the two sides.
            world.over = p => {
                const off = minus(p, eye);
                const gap = (6.5 - dot(off, forward)) * slope - Math.abs(dot(off, right));
                return Math.min(shelf(p), gap / Math.hypot(1, slope));
            };
            for (let i = 0; i < 26; i++) frame();
            const keys = camera.held;
            keys.add('KeyW');
            camera.turn(0.06);
            for (let i = 0; i < 245; i++) {
                if (i === 12 || i === 134) keys.add('KeyC');
                if (i === 32) keys.add('ShiftLeft');
                if (i === 53) camera.turn(-0.12);
                if (i === 62 || i === 220) keys.delete('KeyC');
                if (i === 68) keys.add('Space');
                if (i === 77) { keys.delete('Space'); keys.add('KeyC'); }
                if (i === 96) { camera.turn(0.06); keys.delete('KeyC'); keys.delete('ShiftLeft'); }
                if (i === 119) {
                    must(ahead() > 4.5 && world.roofed, 'never reached the narrowing under the roof');
                    keys.clear();
                    keys.add('KeyS');
                }
                least = Math.min(least, frame(i === 42 || i === 62 || i === 70 || i === 116 ? 0.09 : 1 / 60));
            }
            must(least > 0.15, `wall slope ${slope}, only ${least} m clear`);
            must(ahead() < 3 && world.high > 1.6, `could not back out and stand at ${ahead()} m`);
        }
        return `three gaps, five frames late, 90 ms hitches, nearest rock ${least.toFixed(3)} m`;
    });

    await check('A level flight waits for the first terrain reading after moving to a new place', async () => {
        const { camera, world } = pilot(12, 0, 0);
        world.lag = 5;
        camera.flight = 'level';
        camera.speed = 2000;
        camera.held.add('KeyW');
        camera.held.add('ShiftLeft');
        const start: Vec3 = [...camera.eye];
        for (let n = 0; n < 4; n++) world.frame();
        must(Math.hypot(...minus(camera.eye, start)) < 0.01, 'moved before the ground was known');
        for (let n = 0; n < 20; n++) world.frame();
        must(dot(minus(camera.eye, start), camera.heading) > 1, 'still waiting after the ground arrived');
        return 'held at 12 m, then set off';
    });

    await check('On foot, maximum wheel and Shift stay bounded at repeated contacts', async () => {
        // Exercise the wheel's full range above terrain. At low altitude a new level
        // flight must first wait for the ground rather than spending that speed.
        const { camera } = approach(undefined, 30000);
        const panel = flightSection(camera, { home() {}, list() {}, keep() {}, walk(on) { camera.walking = on; } });
        const slider = panel.items.find(item => item.label === 'Speed (wheel)');
        if (slider?.kind !== 'slider') throw new Error('missing speed slider');
        camera.walking = false;
        slider.set(slider.most);
        must(camera.speed === 2000, 'flight lost its wheel range');
        for (const flight of ['level', 'free'] as const) {
            camera.flight = flight;
            camera.pace = 1000;
            camera.held.add('KeyW');
            camera.held.add('ShiftLeft');
            camera.step(1 / 60);
            must(Math.hypot(...camera.motion) > 15, 'flight was limited to a sprint');
            camera.walking = true;
            must(camera.pace === 1 && camera.speed === 3, 'inherited flight wheel or altitude multiplier');
            slider.set(slider.most - slider.step);
            must(camera.speed > 5.9 && camera.speed < 6, 'dead range at the end of the walking slider');
            slider.set(slider.most);
            must(camera.speed === 6 && slider.value() === slider.most, 'walking slider stopped short');
            camera.speed = 3;
            camera.walking = false;
            must(camera.speed === 2000, 'walking changed the flight wheel');
        }
        const run = approach(w => { w.cliff = { ahead: 20, high: 25 }; });
        const c = run.camera;
        for (let i = 0; i < 30; i++) run.frame();
        c.held.add('KeyW');
        let near = Infinity, fastest = 0;
        for (let i = 0; i < 300; i++) {
            if (i === 60) c.held.add('ShiftLeft');
            if (i === 210) c.held.add('KeyD');
            if (i === 250) { c.held.clear(); c.held.add('KeyS'); }
            c.speed = Number.MAX_VALUE;
            c.pace = 1000;
            const dt = i === 65 ? 0.1 : 1 / 60, before: Vec3 = [...c.eye];
            near = Math.min(near, run.frame(dt));
            const speed = Math.hypot(...minus(c.eye, before)) / dt;
            fastest = Math.max(fastest, speed);
            must(c.speed === 6 && Math.hypot(...c.wants) <= (c.does('fast') ? 15.001 : 6.001) && speed <= 15.001, `excess speed on frame ${i}`);
            if (i === 59) must(speed > 5.9 && speed < 6.001, 'wheel did not reach walking speed');
            if (i > 185 && i < 210) must(run.ahead() > 19.6 && speed < 0.05, 'kept bouncing against the wall');
        }
        must(fastest > 14.9 && near > 0.2 && run.side() > 2 && run.ahead() < 17, 'stuck at maximum speed');
        return `6 m/s wheel, 15 m/s sprint, nearest rock ${near.toFixed(3)} m, slid and backed away`;
    });

    await check('On foot, gravity and drag converge to human terminal speed in dense air', async () => {
        // At a fixed density, a vertical fall from rest has an analytic solution.
        for (const rate of [30, 60, 120]) {
            let rise = 0, drop = 0, high = 0;
            for (let i = 0; i < 20 * rate; i++) {
                const air = fall(0, rise, 0, 1 / rate);
                rise = air.rise;
                drop -= air.lift;
                high = fall(10000, high, 0, 1 / rate).rise;
            }
            const expected = 55 ** 2 / 9.80665 * Math.log(Math.cosh(20 * 9.80665 / 55));
            must(Math.abs(drop - expected) < 0.02 && Math.abs(rise + 55) < 0.15 && high < -90 && high > -96,
                `${rate} Hz, dropped ${drop} m, vertical speeds ${rise} and ${high} m/s`);
        }
        return '30, 60 and 120 Hz, about 55 m/s at sea level and over 90 m/s in the air at 10 km';
    });

    await check('On foot, cutting flight carries the actual velocity into a fall with drag', async () => {
        let fastest = 0, nearest = Infinity;
        for (const [mode, wheel, high, pitch, wall] of [
            ['level', 40, 18, 0, 0], ['free', 55, 56, 0.39, 0], ['level', 180, 280, -0.56, 0],
            ['level', 700, 5, 0, 0], ['level', 110, 12, 0, 144], ['free', 40, 29000000, -0.17, 0],
            ['level', 85, 1.7, 0, 0],
        ] as const) {
            const { camera, world } = pilot(high, 0, 0, w => {
                w.lag = 5;
                if (wall) w.cliff = { ahead: wall, high: 60 };
            });
            camera.flight = mode;
            camera.speed = wheel;
            camera.turn(0, pitch);
            for (let i = 0; i < 20; i++) world.frame();
            camera.held.add('KeyW');
            for (let i = 0; i < 60; i++) world.frame();
            const start: Vec3 = [...camera.eye], { heading } = camera, up = unit(start);
            const speed = dot(camera.motion, heading), rise = dot(camera.motion, up);
            const orbit = high > 1e6;
            // Constant-density drag alone gives a close horizontal reference
            // over the first half second, even after a very fast cut.
            const loss = 9.80665 / 55 ** 2 * (1 - 0.0065 * Math.min(11000, world.high) / 288.15) ** 4.25588 * Math.hypot(speed, rise);
            const coast = (seconds: number) => orbit ? seconds : Math.log1p(seconds * loss) / loss;
            if (pitch === 0) camera.releaseKeys();
            else camera.held.add('ShiftLeft');
            camera.walking = true;
            camera.speed = 6;
            must(Math.abs(world.walker.movingAt(camera) - Math.hypot(speed, rise)) < Math.max(0.01, speed * 0.001), 'lost the vertical speed in the readout');
            for (let i = 1; i <= (orbit ? 3 : pitch ? 30 : 160); i++) {
                world.frame();
                const step = minus(camera.eye, start), went = dot(step, heading), gained = dot(step, up);
                nearest = Math.min(nearest, world.far);
                if (i === 1 && high === 1.7) {
                    must(!camera.coasting && went * 60 <= 15.001, 'coasted through the first step on the ground');
                } else if (i === 1 && !wall) {
                    must(Math.abs(60 * went - speed * 60 * coast(1 / 60)) < Math.max(0.1, speed * 0.005), `${mode} cut from ${speed} to ${60 * went} m/s`);
                    must(Math.abs(60 * gained - rise) < Math.max(0.15, Math.abs(rise) * 0.02), `${mode} lost vertical momentum at ${rise} m/s`);
                }
                if (i === 30 && !wall) {
                    must(Math.abs(went - speed * coast(0.5)) < 0.15, `coast at ${speed} m/s travelled ${went} m in half a second`);
                    const drop = rise * coast(0.5) - gained;
                    must(drop > 0.8 && drop < 1.4, `unexpected drop of ${drop} m beneath the initial course`);
                    fastest = Math.max(fastest, speed);
                }
                if (!camera.coasting) {
                    must(Math.hypot(...camera.motion) <= 15.001, 'carried flight speed onto the ground');
                    break;
                }
            }
            if (pitch || orbit) continue;
            must(!camera.coasting && Math.abs(world.high - 1.7) < 0.2, 'missed the landing');
            const landed: Vec3 = [...camera.eye];
            camera.held.add('KeyS');
            for (let i = 0; i < 45; i++) world.frame();
            must(dot(minus(landed, camera.eye), heading) > 2, 'could not walk back after landing');
        }
        must(fastest > 699 && nearest > 0.19, `coast reached ${fastest} m/s, nearest rock ${nearest} m`);
        return `both flights, a low 700 m/s pass, wall, orbit and landing, nearest rock ${nearest.toFixed(3)} m`;
    });

    await check('On foot, one jump per press, a shorter hop on release and room under a roof', async () => {
        const peaks: number[] = [];
        for (const rate of [30, 60, 120]) for (const how of ['full', 'tap', 'roof', 'buffer']) {
            const { camera, world } = pilot(1.7);
            const up: Vec3 = rate === 30 ? [0, 1, 0] : rate === 60 ? unit(camera.eye) : [-1, 0, 0];
            if (how === 'roof') world.shelf = { ahead: 10, out: 12, low: 2.25, top: 4 };
            else {
                const eye = times(up, world.land(up) + 1.7);
                camera.look(eye, along(eye, 1, [0, 0, 1], 1));
            }
            camera.walking = true;
            world.lag = 5;
            const frame = (): void => world.frame(1 / rate);
            for (let i = 0; i < 20; i++) frame();
            camera.keys.give('up', 0, 'KeyP');
            camera.held.add('KeyP');
            let peak = 0, first = 0, again = 0, least = Infinity;
            for (let i = 0; i < 2.3 * rate; i++) {
                if (how === 'tap' && i === 1 || how === 'buffer' && i === Math.round(rate * 0.6)) camera.held.clear();
                if (how === 'buffer' && i === Math.round(rate * 0.9)) camera.held.add('KeyP');
                frame();
                const high = world.high - 1.7, t = (i + 1) / rate;
                peak = Math.max(peak, high);
                least = Math.min(least, world.far);
                if (!first && high < 0.09 && t > 0.3) first = t;
                if (t > 1.1) again = Math.max(again, high);
                must(high > -0.001, 'dipped below standing height on landing');
            }
            const report = `${how} at ${rate} Hz peaked at ${peak.toFixed(3)} m, back after ${first.toFixed(3)} s, then ${again.toFixed(3)} m`;
            if (how === 'full') {
                must(Math.abs(peak - 1.148) < 0.005 && Math.abs(first - 0.97) <= 1 / rate + 0.01, report);
                peaks.push(peak);
            }
            if (how === 'tap') must(peak > 0.4 && peak < 0.65, report);
            if (how === 'roof') must(peak > 0.22 && least > 0.24 && first < 0.38, report);
            must((how === 'buffer' ? again > 1.14 : again < 0.01) && Math.abs(world.high - 1.7) < 0.001, report);
        }
        return `30, 60 and 120 Hz, five pictures late, full jumps ${peaks.map(p => p.toFixed(3)).join(', ')} m`;
    });

    await check('On foot, low rock stays clear through crouch, jump and flight changes', async () => {
        let least = Infinity;
        for (const how of ['stand', 'jump', 'crouched jump', 'switch at lip', 'switch at wall']) {
            const { camera, world, ahead, frame: move } = approach(), keys = camera.held;
            world.lag = 6;
            const swap = how.startsWith('switch'), wall = how === 'switch at wall';
            const frame = (dt = 1 / 60): void => {
                least = Math.min(least, move(dt));
                must(least > 0.17, `${how} left ${least.toFixed(3)} m to rock`);
            };
            camera.flight = wall ? 'free' : 'level';
            world.shelf = { ahead: 5, out: 3, low: 0.9, top: 5 };
            for (let i = 0; i < 24; i++) frame();
            keys.add('KeyC');
            for (let i = 0; i < 30; i++) frame();
            keys.add('KeyW');
            const target = wall ? 4.3 : swap ? 2.01 : 2.05;
            for (let i = 0; i < 110 && ahead() < target; i++) frame();
            must(ahead() >= target, `${how} stopped short at ${ahead().toFixed(2)} m`);
            if (how !== 'crouched jump' && !swap) keys.delete('KeyC');
            if (how === 'jump' || how === 'crouched jump') keys.add('Space');
            if (swap) keys.add('ShiftLeft');
            for (let i = 0; i < 32; i++) {
                if (swap && (i === 0 || i === 10 || i === 14 || i === 26)) {
                    camera.walking = !camera.walking;
                    camera.speed = camera.walking ? 3 : 40;
                }
                if (swap && (i === 3 || i === 18 || i === 22)) {
                    keys.delete('KeyC');
                    keys.add('Space');
                    camera.flight = camera.free ? 'level' : 'free';
                }
                frame(i === 0 || swap && (i === 18 || i === 26) ? 0.1 : 1 / 60);
            }
            keys.clear();
            keys.add('KeyS');
            keys.add('KeyC');
            for (let i = 0; i < 90; i++) frame();
            keys.clear();
            for (let i = 0; i < 45; i++) frame();
            must(ahead() < 1.5 && Math.abs(world.high - 1.7) < 0.01, `${how} could not retreat and stand`);
        }
        // Reproduce the captured eye 2.107 m inside a slope. All 25 rays start in rock.
        const { camera, world } = approach(), slope = Math.hypot(1, 0.42);
        world.lag = 6;
        camera.held.add('KeyC');
        for (let i = 0; i < 45; i++) world.frame();
        world.surface = x => 0.35 + 2.107 * slope + 0.42 * x;
        for (let i = 0; i < 45; i++) {
            world.frame();
            if (i > world.lag) must(world.high / slope > 0.24, 'returned to the old footing inside the slope');
        }
        must(Math.abs(world.high - 0.35) < 0.01, 'never found the new ground');
        return `six pictures late with 100 ms hitches, nearest rock ${least.toFixed(3)} m, recovered on the slope`;
    });

    await check('On foot, crouch release rises smoothly at rest, walking and sprinting', async () => {
        let largest = 0;
        for (const how of ['still', 'walk', 'sprint']) {
            const { camera, world, ahead } = approach();
            for (let i = 0; i < 24; i++) world.frame();
            camera.held.add('KeyC');
            if (how !== 'still') camera.held.add('KeyW');
            if (how === 'sprint') camera.held.add('ShiftLeft');
            for (let i = 0; i < 36; i++) world.frame();
            must(Math.abs(world.high - 0.35) < 0.01, `${how} did not crouch`);
            camera.held.delete('KeyC');
            const from = ahead();
            for (let i = 0; i < 30; i++) {
                const before = world.high;
                world.frame();
                const rise = world.high - before;
                largest = Math.max(largest, rise);
                must(rise < 0.21 && (before > 1.65 || rise > 0.005), `${how} rose ${rise.toFixed(3)} m on frame ${i}`);
            }
            must(world.high > 1.69 && ahead() - from >= (how === 'still' ? -0.01 : how === 'walk' ? 1.4 : 7), `${how} stalled`);
        }
        return `60 Hz, five frames late, largest rise ${largest.toFixed(3)} m`;
    });

    await check('On foot, sprint into rock, slide, stand and retreat', async () => {
        let least = Infinity;
        for (const how of ['upright', 'wall', 'grade', 'oblique', 'lean', 'crag']) {
            const { camera, world, ahead, side, frame } = approach(), keys = camera.held;
            const grade = how === 'grade' ? 0.6 : 0;
            if (grade) world.surface = x => grade * x;
            if (how === 'crag') world.crag = { ahead: 6, high: 18 };
            else world.cliff = { ahead: 5, high: 10, lean: how === 'lean' ? 30 : 0 };
            if (how === 'oblique') camera.turn(0.4);
            const move = (dt?: number) => {
                const start: Vec3 = [...camera.eye];
                least = Math.min(least, frame(dt) / Math.hypot(1, grade));
                must(least > 0.17, `${how} left ${least.toFixed(3)} m on the eye path`);
                must(Math.abs(dot(minus(camera.eye, start), unit(start))) < 0.22 || grade > 0, `${how} snapped vertically`);
            };
            for (let i = 0; i < 24; i++) move();
            if (how !== 'upright') {
                keys.add('KeyC');
                for (let i = 0; i < 32; i++) move();
                keys.add('ShiftLeft');
            }
            keys.add('KeyW');
            for (let i = 0; i < 110; i++) move(i === 17 && how === 'lean' ? 0.085 : undefined);
            must(ahead() > 4, `${how} stuck before reaching the rock`);
            keys.delete('ShiftLeft');
            keys.add('KeyD');
            const from = side();
            for (let i = 0; i < 60; i++) move();
            const flat = how === 'wall' || how === 'upright';
            if (flat) must(side() - from > 1.7, `${how} caught while sliding`);
            keys.clear();
            keys.add('KeyD');
            for (let i = 0; i < 30; i++) move();
            if (flat) must(world.high > 1.69, 'could not stand beside a wall');
            const before = ahead();
            keys.clear();
            keys.add('KeyS');
            for (let i = 0; i < 65; i++) move();
            must(before - ahead() > 1 && Math.abs(world.high - 1.7) < 0.05, `${how} could not back away and stand`);
        }
        return `minimum clearance ${least.toFixed(3)} m at centimetre intervals`;
    });

    await check('On foot, broken rock while walking, crouching, sprinting and stopping', async () => {
        let least = Infinity, change = 0;
        for (const how of ['walk', 'crouch', 'sprint', 'steps', 'changing detail']) {
            const steps = how === 'steps', fast = steps || how === 'sprint', detail = how === 'changing detail';
            const { camera, ahead, frame } = approach(world => {
                world.late = detail ? 0.08 : 0;
                world.surface = (x, z) => {
                    // Alternating steep facets, then a run of 30 cm risers on the same grade.
                    const p = 2 * Math.PI / (detail ? 1.1 : 0.8);
                    const rough = steps ? Number(Math.sin(p * x) > 0) : Math.sin(p * x) * Math.cos(z * p * 0.7) + 0.45 * Math.sin(p * 2.3 * x);
                    return (detail ? 0.3 : 0.25) * x + (steps ? 0.3 : detail ? 0.125 : 0.075) * rough + 0.04 * Math.sin(8 * x) * Math.cos(7 * z);
                };
            });
            const up = unit(camera.eye);
            for (let i = 0; i < 24; i++) frame();
            if (how !== 'walk') camera.held.add('KeyC');
            for (let i = 0; i < 36; i++) frame();
            if (fast) camera.held.add('ShiftLeft');
            camera.held.add('KeyW');
            let previous = 0;
            for (let i = 0; i < 240; i++) {
                if (i === 120) camera.held.delete('KeyW');
                const start: Vec3 = [...camera.eye];
                least = Math.min(least, frame());
                const move = minus(camera.eye, start), rise = dot(move, up), turn = Math.abs(rise - previous);
                must(least > 0.17, `${how} left ${least.toFixed(3)} m to the ground on frame ${i}`);
                must(turn < (steps ? 0.2 : 0.08), `${how} changed vertical step by ${turn.toFixed(3)} m on frame ${i}`);
                if (!steps) change = Math.max(change, turn);
                if (i >= 210) must(Math.hypot(...move) < 0.001, `${how} still moving after stopping`);
                previous = rise;
            }
            must(ahead() > (how === 'sprint' ? 20 : 4), `${how} stuck at ${ahead().toFixed(2)} m`);
        }
        return `five frames late, least ground clearance ${least.toFixed(3)} m, largest change in vertical step over facets ${change.toFixed(3)} m`;
    });

    await check('On foot, crouching beside a stone stays still as ground detail changes', async () => {
        // The height near this stone straddles a change of detail in the ground sampler.
        const { camera, world, ahead, frame } = approach();
        world.surface = x => x > 0.14 ? 0.30 : 0;
        world.late = 0.08;
        for (let i = 0; i < 24; i++) frame();
        camera.held.add('KeyC');
        for (let i = 0; i < 120; i++) frame();
        const rest: Vec3 = [...camera.eye];
        for (let i = 0; i < 120; i++) {
            frame();
            const edge = Math.hypot(0.14 - ahead(), Math.max(0, world.high - 0.30));
            must(edge > 0.2, `only ${edge.toFixed(3)} m to the corner of the stone`);
            must(Math.hypot(...minus(camera.eye, rest)) < 0.001, 'the stationary view kept rocking between two heights');
        }
        return 'movement below 1 mm for two seconds';
    });

    await check('On foot, step up a low ledge and stop at a high one', async () => {
        let least = Infinity;
        for (const high of [0.23, 0.45, 0.57]) for (const crouch of [true, false]) {
            const { camera, world, ahead, frame } = approach();
            world.cliff = { ahead: 3, high };
            for (let i = 0; i < 24; i++) frame();
            if (crouch) {
                camera.held.add('KeyC');
                for (let i = 0; i < 32; i++) frame();
                camera.held.add('ShiftLeft');
            }
            camera.held.add('KeyW');
            for (let i = 0; i < 100; i++) least = Math.min(least, frame());
            const reached = high <= 0.45 ? ahead() > 4 : ahead() > 2 && ahead() < 2.95;
            must(reached && least > 0.2 && Math.abs(world.high - (crouch ? 0.35 : 1.7)) < 0.02,
                `${high} m ledge, crouched ${crouch}, reached ${ahead().toFixed(2)} m with ${least.toFixed(3)} m to rock`);
        }
        return `walk and crouched sprint, nearest rock ${least.toFixed(3)} m`;
    });

    await check('On foot, the view stays steady over pebbles and follows a grade', async () => {
        const results: number[] = [];
        for (const rate of [30, 60, 120]) for (const grade of [0, 0.28, -0.28]) {
            const { camera, world } = pilot(1.7);
            const start = [...camera.eye] as Vec3, forward = camera.heading, y = Math.hypot(...start);
            world.lag = rate === 30 ? 3 : 5;
            world.surface = grade ? x => grade * x : (x, z) =>
                0.09 * Math.max(0, Math.cos(x * 13 + z * 4)) ** 4 * Math.max(0, Math.cos(z * 8 - x * 1.2)) ** 2
                + 0.043 * Math.max(0, Math.sin(x * 9 - z * 13)) ** 6;
            camera.walking = true;
            camera.speed = 3;
            for (let i = 0; i < rate; i++) world.frame(1 / rate);
            camera.held.add('KeyW');
            let before = 0, speed = 0, sum = 0, count = 0, worst = 0;
            for (let i = 0; i < rate * 2.8; i++) {
                const dt = i === rate && rate === 60 ? 0.1 : 1 / rate;
                world.frame(dt);
                const high = Math.hypot(...camera.eye) - y, next = (high - before) / dt;
                if (i > rate * 0.5) {
                    sum += ((next - speed) / dt) ** 2;
                    count++;
                    worst = Math.max(worst, Math.abs(world.high - 1.7));
                }
                before = high;
                speed = next;
            }
            const rms = Math.sqrt(sum / count);
            must(rms < 3 && worst < (grade ? 0.04 : 0.14) && dot(minus(camera.eye, start), forward) > 7.9,
                `${rate} Hz, grade ${grade}, acceleration ${rms.toFixed(2)} m/s², height off by ${worst.toFixed(3)} m`);
            if (!grade) results.push(rms);
        }
        return `3 m/s at 30, 60 (with a hitch) and 120 Hz, vertical acceleration ${results.map(p => p.toFixed(2)).join(', ')} m/s² RMS`;
    });

    await check('On foot, climb a continuous incline and jump from it', async () => {
        let peak = Infinity;
        for (const grade of [2, 5, 20]) {
            const { camera, world, ahead } = approach();
            world.surface = x => Math.max(0, x - 1.5) * grade;
            const start: Vec3 = [...camera.eye], up = unit(start), rise = () => dot(minus(camera.eye, start), up);
            for (let i = 0; i < 64; i++) world.frame();
            camera.held.add('KeyW');
            for (let i = 0; i < 120; i++) {
                world.frame();
                const gap = (1.7 + rise() - (ahead() - 1.5) * grade) / Math.hypot(1, grade);
                must(gap > 0.2, `grade ${grade}, only ${gap.toFixed(3)} m from rock`);
            }
            must(rise() > 1.2, `grade ${grade}, gained only ${rise().toFixed(2)} m`);
            camera.held.clear();
            for (let i = 0; i < 25; i++) world.frame();
            const at = rise();
            camera.held.add('Space');
            let highest = 0;
            for (let i = 0; i < 55; i++) {
                world.frame();
                highest = Math.max(highest, rise() - at);
            }
            must(highest > 0.8, `grade ${grade}, jump rose ${highest.toFixed(2)} m`);
            peak = Math.min(peak, highest);
        }
        return `63°, 79° and 87° from level, smallest jump ${peak.toFixed(2)} m`;
    });

    await check('On foot, a narrow hole and a delayed change of ground both leave Space working', async () => {
        for (const radius of [0.12, 0.55]) {
            const { camera, world } = approach();
            for (let i = 0; i < 20; i++) world.frame();
            const start: Vec3 = [...camera.eye], up = unit(start), rise = () => dot(minus(camera.eye, start), up);
            world.surface = (x, z) => Math.abs(x) < radius && Math.abs(z) < radius ? -1.2 : 0;
            let lowest = 0;
            for (let i = 0; i < 72; i++) {
                if (i === 19) world.surface = () => 0;
                world.frame();
                lowest = Math.min(lowest, rise());
            }
            must(radius < 0.2 ? lowest > -0.05 : lowest < -0.2, `half width ${radius} m, dropped ${-lowest} m`);
            must(Math.abs(rise()) < 0.02, 'lost contact after the ground changed');
            camera.held.add('Space');
            for (let i = 0; i < 23; i++) world.frame();
            must(rise() > 0.9, 'Space did not lift the eye after the hollow');
        }
        return 'stepped over a 24 cm hole and regained footing in a 1.1 m hollow';
    });

    await check('On foot, limited steering during a fall even after turning with Shift', async () => {
        const { camera, world } = approach(w => { w.cliff = { ahead: -10, high: 10 }; });
        camera.turn(Math.PI);
        const start: Vec3 = [...camera.eye], { heading } = camera, up = unit(start);
        for (let i = 0; i < 24; i++) world.frame();
        camera.held.add('KeyW');
        for (let i = 0; i < 260 && dot(minus(camera.eye, start), up) > -0.25; i++) world.frame();
        must(dot(minus(camera.eye, start), up) < -0.2, 'never fell off the edge');
        const before = dot(camera.motion, heading);
        camera.turn(Math.PI);
        camera.held.add('ShiftLeft');
        for (let i = 0; i < 18; i++) world.frame();
        const after = dot(camera.motion, heading);
        must(after > 1.9 && before - after > 0.7 && before - after < 0.95,
            `turned in midair at ${before.toFixed(2)} m/s, now ${after.toFixed(2)} m/s`);
        return `still travelling forwards at ${after.toFixed(2)} m/s after 0.3 s of reverse input`;
    });

    await check('On foot, momentum at a brink, late jumps and no midair second jump', async () => {
        let least = Infinity;
        for (const speed of [3, 15]) for (const delay of [0.06, 0.22]) {
            const { camera, world } = pilot(1.7, 0, 0, w => { w.cliff = { ahead: -10, high: 10 }; w.lag = 6; });
            camera.walking = true;
            camera.speed = 3;
            camera.turn(Math.PI);
            const start = [...camera.eye] as Vec3, { heading } = camera, up = unit(start);
            for (let i = 0; i < 24; i++) world.frame();
            camera.held.add('KeyW');
            if (speed === 15) camera.held.add('ShiftLeft');
            const gone = (): number => dot(minus(camera.eye, start), heading) - 10;
            for (let i = 0; i < 300 && gone() < 0; i++) world.frame();
            must(gone() >= 0, 'never reached the edge');
            let highest = -Infinity;
            for (let i = 0; i < 70; i++) {
                if (i === Math.round(delay * 60)) camera.held.add('Space');
                if (i === 21) camera.held.delete('Space');
                if (i === 24) camera.held.add('Space');
                if (i === 15) camera.held.delete('KeyW');
                world.frame(i === 30 ? 0.1 : 1 / 60);
                highest = Math.max(highest, dot(minus(camera.eye, start), up));
                if (i === 30) least = Math.min(least, gone() / speed);
            }
            must(delay < 0.1 ? highest > 0.93 && highest < 1.16 : highest < 0.01,
                `pressed ${delay} s after brink at ${speed} m/s, rose ${highest.toFixed(2)} m`);
        }
        must(least > 0.53, `lost horizontal speed, only ${least.toFixed(2)} seconds past the brink`);
        return '3 and 15 m/s over a 10 m drop, six pictures late and a 100 ms hitch';
    });

    await check('On foot, stand up under a low roof', async () => {
        const low = pilot(0.5, 0, 0, w => { w.shelf = { ahead: 6, out: 10, low: 1.2, top: 4 }; });
        low.camera.walking = true;
        low.camera.held.add('KeyC');
        for (let i = 0; i < 50; i++) low.world.frame();
        must(Math.abs(low.world.high - 0.35) < 0.01, 'did not kneel');
        low.camera.held.clear();
        for (let i = 0; i < 60; i++) { low.world.frame(); must(low.world.far > 0.22, 'stood into the roof'); }
        return `rose from kneeling to ${low.world.high.toFixed(2)} m beneath a 1.2 m roof`;
    });
}
