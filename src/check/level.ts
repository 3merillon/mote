/**
 * WHY: level flight has to do what the keys say. Twice it did not, and each time it was a pilot who found out: "mushy", "the key for down does not respond", "behind a mountain it is terribly
 * unresponsive". So here is measured how long a key takes to be felt, at every speed, high up, over the ground and on a mountainside, and that nothing but the ground itself changes the way. The
 * ground is that of pretend.ts, so what should come out is worked out from its shape and from the keys, and not from what the walker or the camera believes. approach.ts asks the same over real ground.
 */
import type { Camera, Vec3 } from '../camera.ts';
import { along, cross, dot, unit } from '../vectors.ts';
import { RADIUS } from '../world/ground.ts';
import type { Check } from './hands.ts';
import { pilot, type Pretend } from './pretend.ts';
import { must } from './tools.ts';

const size = (a: Vec3): number => Math.hypot(...a);
const degrees = (a: Vec3, b: Vec3): number => Math.acos(Math.min(1, Math.max(-1, dot(unit(a), unit(b))))) * 180 / Math.PI;

const KEYS = { KeyW: 'W', KeyS: 'S', KeyA: 'A', KeyD: 'D', Space: 'Space', KeyC: 'C', ShiftLeft: 'Shift' } as const;
export type Key = keyof typeof KEYS;
const called = (keys: readonly Key[]): string => keys.map((k) => KEYS[k]).join(' and ') || 'nothing';

/** Which way the keys mean, as anybody would say it who looks along the gaze: length one, or none. */
export function meant(camera: Camera, keys: readonly Key[]): Vec3 {
    const up = unit(camera.eye), { ahead } = camera.view(), right = unit(cross(ahead, up));
    const ways: Partial<Record<Key, Vec3>> = { KeyW: ahead, KeyS: along(ahead, -1, up, 0), KeyD: right, KeyA: along(right, -1, up, 0), Space: up, KeyC: along(up, -1, up, 0) };
    return unit(keys.reduce<Vec3>((sum, k) => along(sum, 1, ways[k] ?? [0, 0, 0], 1), [0, 0, 0]));
}
export const hold = (camera: Camera, keys: readonly Key[]): void => { camera.held.clear(); for (const k of keys) camera.held.add(k); };

/** Metres a second that the wheel, Shift and the height give. */
export const pace = (camera: Camera, shift: boolean): number => Math.min(camera.most, camera.speed * camera.pace * (shift ? 5 : 1));

/** A level flight at a height over the ground, that has been there for a while. */
function level(high: number, wheel: number, make?: (world: Pretend) => void, hills = 0): { camera: Camera; world: Pretend } {
    const flight = pilot(high, hills, 0, make);
    flight.camera.flight = 'level';
    flight.camera.speed = wheel;
    for (let i = 0; i < 30; i++) flight.world.frame();
    return flight;
}

/** Half of the way from one motion to another is there. On a mountainside the ground may have lifted the eye already as much as it is to go up now: then nothing is left to be felt. */
export function halfway(from: Vec3, now: Vec3, wants: Vec3): boolean {
    const way = along(wants, 1, from, -1);
    return dot(along(now, 1, from, -1), way) > 0.5 * dot(way, way) || size(along(now, 1, wants, -1)) < 0.25 * size(wants);
}

/** Pictures from now until half and until nine tenths of the way from one motion to another is there, along the way it has to change. */
function felt(camera: Camera, world: Pretend, to: () => Vec3, most = 30): { half: number; most: number; off: number } {
    const from: Vec3 = [...camera.motion], found = { half: Infinity, most: Infinity, off: 0 };
    for (let i = 1; i <= most; i++) {
        const wants = to();
        world.frame();
        const way = along(wants, 1, from, -1), share = dot(along(camera.motion, 1, from, -1), way) / Math.max(1e-9, dot(way, way));
        if (halfway(from, camera.motion, wants)) found.half = Math.min(found.half, i);
        if (share > 0.9) found.most = Math.min(found.most, i);
        found.off = size(along(camera.motion, 1, wants, -1)) / Math.max(1e-9, size(wants), size(from));
    }
    return found;
}

const WHEELS = [12, 100, 700, 2000];
/** Pictures until an answer about the ground is there: as on a fast card, on a usual one, and on one that has a lot to do. */
const LAGS = [3, 6, 10];
/**
 * Pictures of sixty a second: half of what was asked is there after so many, and nine tenths after so many. On a card that answers after a sixth of a second nobody goes faster near the ground
 * than an answer has seen, and at over 1000 m/s that takes a little longer.
 */
const HALF = 2, WHOLE = 5, BUSY = 12;

export async function levelChecks(check: Check): Promise<void> {
    await check('In level flight every key is felt within two pictures and all there in a twelfth of a second, and gone as soon', async () => {
        let half = 0, whole = 0, busy = 0, off = 0, many = 0;
        const late: string[] = [];
        for (const high of [150, 3000]) for (const wheel of WHEELS) for (const shift of [false, true]) for (const lag of LAGS) for (const pitch of [0, -20]) {
            const more: Key[] = shift ? ['ShiftLeft'] : [];
            for (const key of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'KeyC'] as const) {
                const { camera, world } = level(high, wheel, (w) => { w.lag = lag; });
                camera.pitch = pitch * Math.PI / 180;
                // From nothing to a key, to nothing, to W, to W with that key, and to nothing again.
                for (const keys of [[key], [], ['KeyW'], ['KeyW', key], []] as Key[][]) {
                    // W and S are nothing together, and W twice is W. And what comes to the ground is the matter of the next check.
                    if (keys.length === 2 && (key === 'KeyW' || key === 'KeyS')) continue;
                    hold(camera, [...keys, ...more]);
                    const wants = (): Vec3 => along(meant(camera, keys), pace(camera, shift), [0, 0, 0], 0), sinks = -dot(wants(), unit(camera.eye));
                    if (world.high < sinks * 0.5 + 1) break;
                    const found = felt(camera, world, wants, 12);
                    many++;
                    half = Math.max(half, found.half);
                    if (lag < 10) { whole = Math.max(whole, found.most); off = Math.max(off, found.off); } else busy = Math.max(busy, found.most);
                    if (found.half > HALF || found.most > (lag < 10 ? WHOLE : BUSY) || found.off > (lag < 10 ? 0.02 : 0.12)) late.push(`${called(keys)} at ${wheel}${shift ? ' with Shift' : ''}, ${high} m up, ${pitch}, ${lag}: ${found.half} and ${found.most} pictures, ${(100 * found.off).toFixed(0)} % off`);
                }
            }
        }
        must(late.length === 0, `${late.length} of ${many} keys were late: ${late.slice(0, 4).join('; ')}`);
        // And who wants it soft can have that: half a second to set off and a third to stop, as it once was.
        const { camera, world } = level(3000, 100);
        camera.glide = 1;
        const soft = [['KeyW'], []].map((keys) => { hold(camera, keys as Key[]); return felt(camera, world, () => along(meant(camera, keys as Key[]), pace(camera, false), [0, 0, 0], 0), 60).most; });
        must(soft[0]! > 25 && soft[0]! < 36 && soft[1]! > 17 && soft[1]! < 25, `with Glide at its most nine tenths were there after ${soft[0]} pictures and gone after ${soft[1]}`);
        return `${many} times a key at 12 to 2000 m/s: half after ${half} pictures at most, nine tenths after ${whole} (${busy} on a busy card), and after a fifth of a second within ${(100 * off).toFixed(1)} % of what was asked. With Glide at its most ${soft[0]} pictures, and gone after ${soft[1]}`;
    });
    await check('With W and Shift held the key for down goes down at once, and on until the ground is touched, also behind a mountain', async () => {
        let first = 0, longest = 0, up = 0, least = Infinity, on = 0;
        for (const wheel of [40, 100, 700, 2000]) for (const lag of LAGS) for (const falls of [0, 0.3, 0.6, 1]) for (const hills of falls ? [0] : [0, 300]) {
            const { camera, world } = level(100, wheel, (w) => { w.lag = lag; w.falls = falls; w.crest = 600; }, hills);
            const more: Key[] = wheel < 700 ? ['ShiftLeft'] : [], steep = 1 / Math.hypot(1, falls), what = `${wheel}, ${falls ? `ground that falls by ${falls}` : `${hills} m of hills`}, ${lag} late`;
            hold(camera, ['KeyW', ...more]);
            // Until it is past the crest, and a fifth of a second longer.
            for (let i = 0; i < 600 && (i < 30 || (falls > 0 && world.high < 150)); i++) world.frame();
            hold(camera, ['KeyW', 'KeyC', ...more]);
            const begun = world.high, asks = pace(camera, more.length > 0) / Math.SQRT2;
            let felt = 0, touched = 0, far = size(camera.eye), high = begun;
            for (let i = 1; i <= 900 && !touched; i++) {
                world.frame();
                const goes = (far - size(camera.eye)) * 60, now = world.high;
                if (!felt && goes > asks / 2) felt = i;
                // Away from the sea and from the ground at once: nobody asked for that.
                up = Math.max(up, Math.min(-goes / 60, now - high));
                far = size(camera.eye);
                high = now;
                // Metres from the slope, not over it; and at speed a stone may lie between two points that were asked.
                if (now * steep < 0.5 + 0.012 * Math.min(400, size(camera.motion))) touched = i;
            }
            // Coming nearer to the ground by at least two thirds of what the key asks for, and the half second in which it takes the last metres softly.
            const due = begun / (asks * 0.65) * 60 + 30;
            must(felt > 0 && felt <= 3, `${what}: the key was felt after ${felt || 'more than 900'} pictures`);
            must(touched > 0 && touched <= due, `${what}: from ${begun.toFixed(0)} m it was at the ground after ${touched || 'more than 900'} pictures, and ${due.toFixed(0)} are due`);
            first = Math.max(first, felt);
            longest = Math.max(longest, touched / due);
            // And there it stays, for as long as both are held: over ground that is no slope to fall down it keeps its whole speed.
            for (let i = 0; i < 90; i++) { world.frame(); least = Math.min(least, world.high); if (i > 20) on = Math.max(on, world.high * steep); }
        }
        must(up < 0.01, `it went up by ${up.toFixed(2)} m in a picture`);
        must(least > 0, `it was ${(-least).toFixed(2)} m under the ground`);
        return `felt after ${first} pictures at the latest, at the ground in no more than ${(100 * longest).toFixed(0)} % of the time that is due, never up, and then between ${least.toFixed(2)} and ${on.toFixed(1)} m from it`;
    });
    await check('On the way up a mountainside every key is felt within a few pictures, and all there as soon as the ground on that side is known', async () => {
        const worst = { up: [0, 0], aside: [0, 0], steep: [0, 0] };
        let many = 0, climbs = 0;
        for (const wheel of [40, 700, 2000]) for (const lag of [3, 6]) for (const rises of [0.3, 0.6, 1]) {
            const lifted = (): { camera: Camera; world: Pretend } => {
                const flight = level(30, wheel, (w) => { w.lag = lag; w.falls = -rises; w.crest = 100; });
                hold(flight.camera, ['KeyW']);
                for (let i = 0; i < 600 && size(flight.camera.eye) < RADIUS + 400; i++) flight.world.frame();
                return flight;
            };
            for (const [what, keys, turn] of [['A', ['KeyA'], 0], ['D', ['KeyD'], 0], ['S', ['KeyS'], 0], ['Space', ['Space'], 0], ['Space with W', ['KeyW', 'Space'], 0], ['letting go', [], 0], ['the mouse, a quarter round', ['KeyW'], 90], ['the mouse, half round', ['KeyW'], 180]] as [string, Key[], number][]) {
                const { camera, world } = lifted(), up = unit(camera.eye), speed = pace(camera, false), steep = dot(camera.motion, up);
                must(steep > 0.2 * rises * speed, `${wheel}, a slope of ${rises}: it was not on its way up, ${steep.toFixed(0)} m/s`);
                climbs = Math.max(climbs, steep);
                const a = turn * Math.PI / 180, { heading } = camera;
                if (turn) camera.heading = unit(along(heading, Math.cos(a), cross(heading, up), Math.sin(a)));
                hold(camera, keys);
                const found = felt(camera, world, () => along(meant(camera, keys), pace(camera, false), [0, 0, 0], 0), 12);
                // Who brushes the ground and turns off to where nobody has asked yet goes no faster than he may, blind, for as long as an answer takes. And until W has faded the way still goes up.
                const kind = keys.includes('Space') || keys.length === 0 ? 'up' : rises < 1 ? 'aside' : 'steep', most = { up: [3, 8], aside: [lag + 3, lag + 4], steep: [lag + 4, lag + 7] }[kind];
                worst[kind] = [Math.max(worst[kind][0]!, found.half), Math.max(worst[kind][1]!, found.most)];
                many++;
                must(found.half <= most[0]! && found.most <= most[1]!, `${wheel}, a slope of ${rises}, ${lag} late: ${what} was there by half after ${found.half} pictures and nearly all after ${found.most}`);
            }
        }
        const said = ([half, whole]: number[]): string => `half after ${half} pictures at most, nine tenths after ${whole}`;
        return `${many} times, lifted by up to ${climbs.toFixed(0)} m/s: up or to a stop ${said(worst.up)}; aside and back ${said(worst.aside)}; on a slope of 45 degrees ${said(worst.steep)}`;
    });

    await check('Low over the ground every key is all there in a tenth of a second, whatever was held a fifth of a second before', async () => {
        // So soon no answer can have come: it has asked about all the ways while it stood.
        let least = Infinity, many = 0;
        const late: string[] = [];
        for (const high of [3, 20]) for (const wheel of [40, 700]) for (const lag of [3, 6]) for (const rest of [12, 60]) for (const before of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'KeyC'] as const) for (const key of ['KeyW', 'KeyS', 'KeyA', 'KeyD'] as const) {
            const { camera, world } = level(high, wheel, (w) => { w.lag = lag; });
            for (const [keys, frames] of [[[before], 12], [[], rest], [[key], 6]] as [Key[], number][]) { hold(camera, keys); for (let i = 0; i < frames; i++) world.frame(); }
            const share = size(camera.motion) / pace(camera, false);
            least = Math.min(least, share);
            many++;
            if (share < 0.8) late.push(`${called([key])} at ${wheel}, ${high} m up, ${rest} pictures after ${called([before])}, ${lag} late: ${(100 * share).toFixed(0)} %`);
        }
        must(late.length === 0, `${late.length} of ${many}: ${late.slice(0, 3).join('; ')}`);
        return `${many} times, at 40 and 700 m/s, 3 and 20 m up: at least ${(100 * least).toFixed(0)} % of the speed`;
    });

    await check('Turning off close over the ground at speed is no stumble', async () => {
        let least = Infinity, longest = 0;
        for (const wheel of [60, 200, 700]) for (const high of [6, 20]) for (const lag of [3, 6]) for (const how of ['D as well', 'the mouse, 45 degrees'] as const) {
            const { camera, world } = level(high, wheel, (w) => { w.lag = lag; w.rugged = 0.02; });
            hold(camera, ['KeyW']);
            for (let i = 0; i < 60; i++) world.frame();
            const full = size(camera.motion), keys: Key[] = how === 'D as well' ? ['KeyW', 'KeyD'] : ['KeyW'], turning = how === 'D as well' ? 0 : 6;
            hold(camera, keys);
            let there = 0;
            for (let i = 1; i <= 24; i++) {
                if (i <= turning) camera.heading = unit(along(camera.heading, Math.cos(Math.PI / 24), cross(camera.heading, unit(camera.eye)), Math.sin(Math.PI / 24)));
                world.frame();
                const share = size(camera.motion) / full, up = unit(camera.eye), level = (v: Vec3): Vec3 => along(v, 1, up, -dot(v, up));
                least = Math.min(least, share);
                if (share > 0.9 && degrees(level(camera.motion), level(meant(camera, keys))) < 5) there ||= i;
                else there = 0;
                must(share > 0.6, `${how} at ${wheel}, ${high} m up, ${lag} late: ${(100 * share).toFixed(0)} % of the speed after ${i} pictures`);
            }
            must(there > 0 && there <= turning + lag + 6, `${how} at ${wheel}, ${high} m up, ${lag} late: on the new way after ${there || 'more than 24'} pictures`);
            longest = Math.max(longest, there - turning - lag);
        }
        return `never less than ${(100 * least).toFixed(0)} % of the speed, and all of it on the new way ${longest} pictures after the answer at the latest`;
    });

    await check('Low over flat ground no turn takes the eye up, by the mouse or by a key, at any speed', async () => {
        let most = 0, flights = 0;
        for (const [wheel, shift] of [[40, true], [200, false], [700, false]] as const) for (const [beat, lag] of [[60, 5], [60, 8], [20, 3]] as const) for (const [turned, seconds] of [[5, 0.1], [15, 0.1], [30, 0.1], [115, 1], [0, 0]] as const) {
            const { camera, world } = level(4, wheel, (w) => { w.lag = lag; }), keys: Key[] = shift ? ['KeyW', 'ShiftLeft'] : ['KeyW'];
            hold(camera, keys);
            for (let i = 0; i < beat; i++) world.frame(1 / beat);
            const { high } = world, way = `wheel ${wheel}, ${beat} pictures a second, answers ${lag} late, ${turned ? `the mouse by ${turned} degrees in ${seconds} s` : 'D as well'}`;
            if (!turned) hold(camera, [...keys, 'KeyD']);
            for (let i = 0; i < 2 * beat; i++) {
                if (i < seconds * beat) camera.turn(turned * Math.PI / 180 / Math.max(1, seconds * beat), 0);
                world.frame(1 / beat);
                must(world.high < high + 0.05, `${way}: from ${high.toFixed(1)} to ${world.high.toFixed(1)} m up after ${i + 1} pictures`);
                most = Math.max(most, world.high - high);
            }
            flights++;
        }
        return `${flights} turns, ${(100 * most).toFixed(0)} cm up at the most`;
    });

    await check('Under a shelf of rock level flight comes to rest at the wall and at the roof, and enters neither', async () => {
        let least = Infinity, flights = 0;
        for (const wheel of [40, 150]) for (const lag of [3, 5, 6]) for (const [out, low, top] of [[40, 60, 100], [70, 40, 90], [40, 60, 64]] as const) for (const turned of [0, 0.5]) {
            const { camera, world } = level(12, wheel, (w) => { w.lag = lag; w.shelf = { ahead: 200, out, low, top }; });
            camera.turn(turned, 0);
            hold(camera, ['KeyW']);
            for (let i = 0; i < 900 && !(world.roofed && world.far < 12.5); i++) { world.frame(); least = Math.min(least, world.far); }
            for (let i = 0; i < 6; i++) { world.frame(); least = Math.min(least, world.far); }
            must(world.roofed, `${wheel}: it never came under the shelf`);
            hold(camera, ['Space']);
            for (let i = 0; i < 180; i++) { world.frame(); least = Math.min(least, world.far); must(least > 0, `${wheel}, ${lag} late, a shelf from ${low} to ${top} m: ${(-least).toFixed(1)} m in the rock ${i} pictures after Space`); }
            must(world.far < 1, `${wheel}, ${lag} late: it is still ${world.far.toFixed(1)} m from the roof`);
            flights++;
        }
        return `${flights} flights, up against it at up to 150 m/s: never nearer than ${least.toFixed(2)} m`;
    });

    await check('Whoever leans on a wall with a key held stays where he is, however few pictures there are', async () => {
        // An eye at rest asks only now and then. A wall that was forgotten in between let it in: at 20 pictures a second by a metre, and in free flight by sixty.
        let least = Infinity, stirs = 0, leans = 0;
        for (const flight of ['level', 'free'] as const) for (const [rate, lag] of [[60, 5], [20, 4]] as const) for (const wheel of [40, 700]) {
            const { camera, world } = level(12, wheel, (w) => { w.lag = lag; w.cliff = { ahead: 60, high: 400 }; });
            camera.flight = flight;
            hold(camera, ['KeyW']);
            for (let i = 0; i < 3 * rate; i++) world.frame(1 / rate);
            must(world.far < 10, `${flight} at ${wheel}: it never came to the wall`);
            for (let i = 0; i < 5 * rate; i++) { world.frame(1 / rate); least = Math.min(least, world.far); stirs = Math.max(stirs, size(camera.motion)); }
            leans++;
        }
        must(least > 0.2 && stirs < 0.2, `it came as near as ${least.toFixed(2)} m, and moved at up to ${stirs.toFixed(1)} m/s`);
        return `${leans} times 5 s, at 60 and at 20 pictures a second: never nearer than ${least.toFixed(2)} m, and at rest within ${stirs.toFixed(2)} m/s`;
    });

    await check('Only ground that is about to be hit changes the way of a level flight, never aside and no higher than it has to', async () => {
        let bent = 0, off = 0, aside = 0, lift = 0, least = Infinity, counted = 0, met = 0;
        for (const [wheel, shift] of [[40, false], [40, true], [700, false]] as const) for (const lag of [3, 10]) for (const [high, pitch, keys] of [[60, 0, ['KeyW']], [200, -8, ['KeyW']], [60, 0, ['KeyW', 'KeyD']], [200, -20, ['KeyW', 'KeyA']]] as [number, number, Key[]][]) for (const land of ['hills', 'rugged'] as const) {
            const { camera, world } = level(high, wheel, (w) => { w.lag = lag; if (land === 'rugged') w.rugged = 0.12; }, land === 'hills' ? 300 : 0);
            camera.pitch = pitch * Math.PI / 180;
            hold(camera, shift ? [...keys, 'ShiftLeft'] : keys);
            let free = 0;
            const lately: number[] = [];
            for (let i = 0; i < 480; i++) {
                const eye: Vec3 = [...camera.eye], wants = along(meant(camera, keys), pace(camera, shift), [0, 0, 0], 0), up = unit(eye), asked = dot(wants, up);
                // What the way that was asked for meets within 0.3 s, by the shape of the ground; and how fast it has to rise for that, with the few metres that are kept at speed.
                let room = Infinity, needs = asked;
                for (let t = 0; t <= 0.31; t += 0.02) {
                    const there = along(eye, 1, wants, t), ahead = along(there, 1, up, -asked * t);
                    room = Math.min(room, size(there) - world.land(there));
                    needs = Math.max(needs, (5 - size(ahead) + world.land(ahead)) / Math.max(t, 0.05));
                }
                world.frame();
                least = Math.min(least, world.high);
                // The first half second is about setting off, and a check of its own.
                if (i < 30) continue;
                const { motion } = camera, flat = along(motion, 1, up, -dot(motion, up)), level = along(wants, 1, up, -asked);
                aside = Math.max(aside, degrees(flat, level));
                // Over a crest it bends as quickly as a key is felt: so the ground of the last few pictures counts, too.
                lately.push(needs);
                if (lately.length > 8) lately.shift();
                lift = Math.max(lift, dot(motion, up) - Math.max(...lately));
                if (room < 6) met++;
                free = room > 6 ? free + 1 : 0;
                if (free > 8) { counted++; bent = Math.max(bent, degrees(motion, wants)); off = Math.max(off, Math.abs(1 - size(motion) / size(wants))); }
            }
        }
        const report = `${counted} pictures with nothing ahead: ${bent.toFixed(2)} degrees and ${(100 * off).toFixed(1)} % from what the keys say; ${met} with ground ahead: never more than ${aside.toFixed(2)} degrees aside, and rising by up to ${lift.toFixed(1)} m/s more than the ground needs; ${least.toFixed(2)} m from the ground at the least`;
        must(counted > 5000 && met > 2000, `too few pictures to say anything: ${report}`);
        must(bent < 1 && off < 0.03 && aside < 1 && lift < 5 && least > 0, report);
        return report;
    });

    await check('The speed of a level flight goes by the height there is: at once behind a mountain, and not in and out over ridges', async () => {
        const said: string[] = [];
        for (const wheel of [40, 700]) {
            // What the wheel gives so high over level ground, to somebody who has been there for a while.
            const alone = (high: number): number => { const { camera } = level(high, wheel); return pace(camera, false); };
            // Past the back of a mountain: a fifth of a second for the ground, and as long for the answers.
            const { camera, world } = level(20, wheel, (w) => { w.falls = 40; w.crest = 300; });
            hold(camera, ['KeyW']);
            for (let i = 0; i < 1200 && world.high < 1500; i++) world.frame();
            must(world.high > 1500, `${wheel}: it never came past the crest`);
            for (let i = 0; i < 40; i++) world.frame();
            const share = pace(camera, false) / alone(world.high);
            must(share > 0.9 && share < 1.1, `${wheel}: behind the crest, ${world.high.toFixed(0)} m up, it goes ${(100 * share).toFixed(0)} % as fast as is right there`);
            // Over ridges some kilometres apart, whose tops come within 200 m: how much of its speed it loses in a second, by the mean, only to gain it again.
            const over = level(1200, wheel, undefined, 1000);
            hold(over.camera, ['KeyW']);
            let sum = 0, seconds = 0, was = 0;
            const top = size(over.camera.eye);
            for (let i = 0; i < 60 * 60; i++) {
                over.world.frame();
                // Held at one height over the sea: what is asked here is what the ground below does to the speed.
                const k = top / size(over.camera.eye);
                for (let j = 0; j < 3; j++) over.camera.eye[j]! *= k;
                if (i % 60 || i < 300) continue;
                const now = Math.log(size(over.camera.motion));
                if (was) { sum += Math.max(0, was - now); seconds++; }
                was = now;
            }
            const swings = 100 * sum / seconds;
            must(swings < 1, `${wheel}: over ridges the speed goes in and out by ${swings.toFixed(1)} % a second`);
            said.push(`${wheel}: ${(100 * share).toFixed(0)} % of what is right 1.5 km over the foot, in and out by ${swings.toFixed(1)} % a second over ridges`);
        }
        return said.join('; ');
    });
}
