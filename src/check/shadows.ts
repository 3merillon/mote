/**
 * WHY: what must not happen to shadows while the eye or the sun moves. Each of these was seen in the running engine first: shadows jumped while the eye flew from inside one out to orbit, swayed to and fro while the day
 * went by, and had spots of light in them.
 */
import type { Vec3 } from '../camera.ts';
import { Day } from '../world/day.ts';
import { Followed, PLACE } from './light.ts';
import type { Tools } from './light.ts';
import { percent } from './tools.ts';

const CLIFF: Vec3 = [1245647.9, 3807066, -4958518.7];

export async function shadowChecks(t: Tools): Promise<void> {
    const { renderer, ground, camera, check, must, settle, stand, idle } = t;
    const { look } = renderer;
    const before = { plain: look.plain, sun: look.sun, deep: renderer.deep };
    look.plain = false;
    const frames = async (n: number): Promise<void> => { for (let i = 0; i < n; i++) { renderer.frame(camera.view(), null); await idle(); } };
    /** Every tile of the sun's view anew. */
    const afresh = async (): Promise<void> => { renderer.sunMap.forget(); await frames(3); };

    // The eye flies out as with S and Shift held: 8 % of its height further in each frame, so that a place goes from one level of the
    // sun's view to the next every eighth. In each frame places are taken from the picture and asked for their sun, and asked again a frame later. The places stand still, so all that changes is what is
    // made of them.
    const UNDER_WAY = 40;       // metres up: until then the least speed there is makes more than 8 % of the height
    await check('Shadows do not jump while the eye flies out to orbit', async () => {
        renderer.resize(1600, 900);
        const said: string[] = [];
        // From where, metres up, towards where and how far down the eye looks, the sun, and how many of a million places may jump on the way.
        const flights: [string, Vec3, number, Vec3, number, Vec3, number][] = [
            ['from hills in the evening', PLACE, 1.7, [0.4, 0, 0.9], -0.6, new Day(PLACE, 17.6).sun, 160],
            ['from the shade of a cliff', CLIFF, 143, [-0.98, 0.099, -0.17], -0.6, [-0.5113, 0.1736, -0.8417], 160],
            ['from a slope in the shade', [-618381.9, 6081704.2, -1800264], 6.9, [0.993, 0.112, 0.036], -0.3, [0.9843, 0.1736, -0.032], 380],
        ];
        for (const [name, place, above, heading, pitch, sun, most] of flights) {
            await stand(place, above, 0, 0);
            const from: Vec3 = [...camera.eye];
            const far = Math.hypot(...from);
            const level = far - above;
            camera.look(from, from.map((v, k) => v + heading[k]! * Math.cos(pitch) + v / far * Math.sin(pitch)) as Vec3);
            look.sun = sun;
            await settle();
            await afresh();
            const f = await Followed.here(t);
            let ease = 0, asked = 0, quarter = 0, half = 0, later = 0, count = 0;
            for (let high = above; high < 1e7; count++) {
                const facing = await f.facing(sun);
                const was = await f.ask();
                ease += (1 - ease) * 0.09;
                const { ahead } = camera.view();
                camera.eye = camera.eye.map((v, k) => v - ahead[k]! * (600 + 5 * high) * ease / 60) as Vec3;
                high = Math.hypot(...camera.eye) - level;
                renderer.deep = high;
                await frames(1);
                const now = await f.ask();
                for (let k = 0; k < facing.length; k++) {
                    if (was[k * 4]! < 0 || facing[k]! <= 0) continue;
                    asked++;
                    // Weighed by how much of the sun such ground takes in.
                    const by = Math.abs(now[k * 4]! - was[k * 4]!) * Math.min(1, 2 * facing[k]!);
                    if (by > 0.25) { quarter++; if (high > UNDER_WAY) later++; }
                    if (by > 0.5) half++;
                }
                f.remember();
            }
            f.destroy();
            said.push(`${name}: ${count} frames, of a million places ${(1e6 * quarter / asked).toFixed(0)} jumped by more than a quarter of the sun, ${(1e6 * half / asked).toFixed(0)} by more than half; from ${UNDER_WAY} m up ${(1e6 * later / asked).toFixed(0)}`);
            must(asked > 1e6, `${name}: only ${asked} places were asked`);
            // Measured: 485 and 43 over hills in the evening, most of them in the first ten frames, in which the eye goes up from 2 m to 40 and pebbles go out of the picture with their shadows. The old charts, whose
            // texels were twice as wide there, had 188 and 10 in all. From 40 m on it is 114, and 118 beside the cliff. Over the slope, where the light comes in at ten degrees, ground is still being made while the eye is
            // on its way at 3 km/s. The old charts did not go by it, and there nothing jumped. Here the shadows go along with the ground as it slides in, and 275 places jump.
            must(quarter < 600e-6 * asked && half < 100e-6 * asked && later < most * 1e-6 * asked, said.join('; '));
        }
        return said.join('; ');
    });

    await check('Sky access stabilizes after a fast descent', async () => {
        renderer.resize(1600, 900);
        const said: string[] = [];
        camera.heading = [0, 0, 1];
        await stand(PLACE, 1.7, 0, -0.5);
        const feet: Vec3 = [...camera.eye];
        const up = Math.hypot(...feet);
        const { ahead } = camera.view();
        const rise = (high: number): void => {
            const eye = feet.map((v) => v * (1 + (high - 1.7) / up)) as Vec3;
            camera.look(eye, eye.map((v, k) => v + ahead[k]!) as Vec3);
            renderer.deep = high;
        };
        for (const [name, from, each] of [['at once', 400, 0], ['in half a second', 400, 0.83], ['from far up', 60000, 0.9]] as const) {
            rise(from);
            await settle();
            await frames(60);
            for (let high = from * each; high > 1.7; high *= each) { rise(high); await frames(1); }
            rise(1.7);
            await settle();
            await frames(12);
            const f = await Followed.here(t), a = await f.ask();
            await frames(12);
            const b = await f.ask();
            f.destroy();
            let all = 0, changed = 0;
            for (let i = 2; i < a.length; i += 4) {
                if (a[i]! < 0) continue;
                all++;
                if (!(Math.abs(a[i]! - b[i]!) < 0.01 && b[i]! >= 0 && b[i]! <= 1.001)) changed++;
            }
            said.push(`${name}: ${percent(changed / all, 2)} of ${all} sky samples changed by a point`);
            must(all > 5000 && changed < 0.002 * all, said.join('; '));
        }
        return said.join('; ');
    });

    // Drawn for another sun, the edges of small shadows are cut into other texels. Where a new drawing took the place of the one before at a stroke, the light on the mean place went to and fro by 4.7 % of the sun in two
    // seconds; where the texels did not keep to the ground either, by 9 %. Now the picture goes over from one to the other (sun-pace.ts), and it is 0.8 to 1.0 %.
    await check('Shadows do not sway while the day goes by', async () => {
        renderer.resize(2560, 1440);
        const said: string[] = [];
        for (const [name, hours] of [['in the afternoon', 16], ['in the evening', 17.5]] as const) {
            camera.heading = [0, 0, 1];
            await stand(PLACE, 1.7, 0.5, -0.25);
            const day = new Day(PLACE, hours);
            look.sun = day.sun;
            await settle();
            await afresh();
            const f = await Followed.here(t);
            const { prepare } = ground;
            ground.prepare = undefined;         // new stones throw new shadows, and here only the light is judged
            const first = await f.ask();
            const path = new Float32Array(first.length / 4);
            let last = first;
            for (let i = 0; i < 120; i++) {
                day.set(day.hours + 1 / 3600);  // a day of 24 minutes
                look.sun = day.sun;
                await frames(1);
                const now = await f.ask();
                for (let k = 0; k < path.length; k++) path[k]! += Math.abs(now[k * 4]! - last[k * 4]!);
                last = now;
            }
            ground.prepare = prepare;
            f.destroy();
            let back = 0, net = 0, count = 0;
            for (let k = 0; k < path.length; k++) {
                if (first[k * 4]! < 0) continue;
                const went = Math.abs(last[k * 4]! - first[k * 4]!);
                back += path[k]! - went;
                net += went;
                count++;
            }
            said.push(`${name}: in 2 seconds the light on the mean of ${count} places went to and fro by ${percent(back / count)} of the sun, to end up ${percent(net / count)} from where it was`);
            must(count > 30000 && back / count < 0.02, said.join('; '));
        }
        return said.join('; ');
    });

    look.plain = before.plain;
    look.sun = before.sun;
    renderer.deep = before.deep;
    renderer.resize(800, 450);
}
