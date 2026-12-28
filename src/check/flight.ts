/**
 * WHY: the whole way the page does it, keys, camera and walker: fast flight leaves no holes and is even, nobody goes into the rock or is thrown on top of
 * it, whether they fly or walk.
 */
import type { Vec3 } from '../camera.ts';
import { unit } from '../vectors.ts';
import { Behind } from './behind.ts';
import { compare, truthAt } from './exact.ts';
import type { Tools } from './light.ts';
import { dice } from './tools.ts';

/** `towards`: the way to the mountain range. `only`: what was asked for by name, for one of these takes five minutes. */
export async function flightChecks({ gpu, renderer, ground, camera, check, must, stand, under, leaning, settle, idle }: Tools, { towards, only }: { towards: Vec3; only: string | undefined }): Promise<void> {
    // The whole way the page does it: keys, camera, walker. The answers about the ground come five frames late,
    // as they do on a busy card, and a few pictures are compared with the exact ones.
    const flights: [string, string[], number, number, number, number][] = [     // name, keys, metres up, wheel, pitch, frames
        ['falling from orbit at full speed', ['KeyW', 'ShiftLeft'], 2e6, 2000, -1.5, 540],        // 2,000 km in seven seconds, and two for the last kilometre
        ['100 m up at 1 km/s and then a hard stop', ['KeyW'], 100, 1000, 0, 300],
        ['low over the ground at full speed', ['KeyW', 'ShiftLeft'], 12, 2000, -0.3, 240],
        ['low over the ground at 60 m/s', ['KeyW'], 3, 60, -0.3, 240],
        ['running', ['KeyW', 'ShiftLeft'], 1.7, 3, -0.4, 180],
    ];
    for (const [name, keys, above, wheel, pitch, frames] of flights) {
        await check(`Fast flight, ${name}`, async () => {
            await stand([0.2, 0.6, -0.8], above, 0.7, pitch);
            renderer.resize(2560, 1440);        // in a small picture nothing ever has to wait
            await settle();
            const walker = new Behind();
            let lowest = Infinity, fastest = 0, holes = 0, solid = 0, most = 0, at = 0, pictures = 0, late = 0, drawn = 0, worst = 0;
            renderer.onFeet = (from, heights, probes) => {
                walker.hear(from, heights, probes);
                lowest = Math.min(lowest, probes[3]!);       // the first probe is where the eye was: how far from any rock
            };
            camera.guide = (_, wish, seconds) => walker.guide(camera, wish, seconds);
                camera.halt = () => walker.halt(camera);
            camera.walking = name === 'running';
            camera.speed = wheel;
            for (const key of keys) camera.held.add(key);
            try {
                for (let i = 0; i < frames; i++) {
                    if (name.includes('hard stop') && i === 200) camera.held.clear();
                    camera.step(1 / 60);
                    walker.step(camera, renderer, 1 / 60);
                    fastest = Math.max(fastest, Math.hypot(...camera.motion));
                    renderer.frame(camera.view(), null);
                    await idle();
                    late += renderer.drawn.late;
                    drawn += renderer.drawn.pages;
                    worst = Math.max(worst, renderer.drawn.worst);
                    if (i % 30 !== 12) continue;
                    const m = await compare(gpu, renderer, ground, camera);
                    if (m.holes > m.solid * 0.002) m.keep(`${name} frame ${i}`);
                    if (m.holes / Math.max(1, m.solid) > most) { most = m.holes / m.solid; at = i; }
                    holes += m.holes;
                    solid += m.solid;
                    pictures++;
                }
            } finally {
                camera.held.clear();
                camera.guide = camera.halt = null;
                camera.walking = false;
                camera.look(camera.eye, [0, 0, 0]);
                renderer.feet = null;
                renderer.onFeet = null;
                renderer.soon = null;
                renderer.speed = [0, 0, 0];
                renderer.resize(800, 450);
            }
            const report = `${holes} holes in ${solid.toLocaleString('en-GB')} ground pixels of ${pictures} pictures (most in one: ${(100 * most).toFixed(2)} %, frame ${at}), `
                + `up to ${Math.round(fastest)} m/s, never closer to rock than ${lowest.toFixed(2)} m, ${(100 * late / drawn).toFixed(1)} % of bricks late, the worst ${worst.toFixed(1)} times too coarse`;
            must(lowest > 0, report);
            must(solid > pictures * 500_000, report);
            must(!name.startsWith('falling') || lowest < 30, `${report}: it never came down`);
            must(holes <= solid * 1e-4 && most < 0.002, report);
            return report;
        });
    }
    // With the same keys held the speed must not swing with the land below, nor depend on how long frames take.
    await check('Fast flight, as smooth as it is fast', async () => {
        const said: string[] = [];
        const roll = dice(3);
        for (const [name, above, wheel] of [['60 m up', 60, 60], ['400 m up', 400, 120], ['low', 12, 40]] as const) {
            const went: number[] = [];
            let swing = 0, jerk = 0;
            for (const beat of ['60 a second', '120 a second', 'uneven'] as const) {
                await stand([0.2, 0.6, -0.8], above, 0.5, 0);
                camera.look(camera.eye, camera.eye.map((v, k) => v + towards[k]!) as Vec3);
                const walker = new Behind();
                renderer.onFeet = (from, heights, probes) => walker.hear(from, heights, probes);
                camera.walking = false;
                camera.speed = wheel;
                camera.guide = (_, wish, seconds) => walker.guide(camera, wish, seconds);
                camera.halt = () => walker.halt(camera);
                for (let i = 0; i < 12; i++) { walker.step(camera, renderer, 1 / 60); renderer.frame(camera.view(), null); await idle(); }
                camera.held.add('KeyW');
                const speeds: number[] = [];
                let time = 0, way = 0;
                while (time < 9) {
                    const seconds = beat === '60 a second' ? 1 / 60 : beat === '120 a second' ? 1 / 120 : (1 + Math.floor(roll() * 3)) / 120;
                    const was = [...camera.eye] as Vec3;
                    camera.step(seconds);
                    walker.step(camera, renderer, seconds);
                    time += seconds;
                    const metres = Math.hypot(...camera.eye.map((v, k) => v - was[k]!));
                    way += metres;
                    if (time > 1) speeds.push(metres / seconds);
                    renderer.frame(camera.view(), null);
                    await idle();
                }
                camera.held.clear();
                camera.guide = camera.halt = null;
                renderer.soon = null;
                renderer.speed = [0, 0, 0];
                went.push(way);
                const sorted = [...speeds].sort((a, b) => a - b);
                const middle = sorted[sorted.length >> 1]!;
                swing = Math.max(swing, (sorted.at(-1)! - sorted[0]!) / middle);
                for (let i = 12; i < speeds.length; i++) jerk = Math.max(jerk, Math.abs(speeds[i]! - speeds[i - 12]!) / middle);
            }
            const apart = (Math.max(...went) - Math.min(...went)) / Math.min(...went);
            said.push(`${name}: ${(went[0]! / 9).toFixed(0)} m/s, swings by ${(100 * swing).toFixed(0)} %, at most ${(100 * jerk).toFixed(0)} % within 12 frames, way apart by ${(100 * apart).toFixed(1)} % between frame rates`);
        }
        renderer.feet = null;
        renderer.onFeet = null;
        must(said.every((t) => Number(/swings by (\d+)/.exec(t)![1]) <= 25 && Number(/most (\d+)/.exec(t)![1]) <= 12 && Number(/apart by ([\d.]+)/.exec(t)![1]) <= 3), said.join('; '));
        return said.join('; ');
    });
    // Under the rock that leans out, from all sides and at three speeds. An eye that takes the ground to be always
    // below is thrown on top of it: that is a jump, further in one frame than its speed allows.
    await check('Fast flight, under an overhang from all sides', async () => {
        const up = unit(leaning);
        const aim = leaning.map((v, k) => v - up[k]! * 62) as Vec3;
        let flights_ = 0, ceiling = 0, closest = Infinity, jump = 0, jumpAt = '', beneath = 0, frames = 0;
        for (let side = 0; side < 8; side++) {
            for (const speed of [8, 40, 150].filter((_, i) => i !== side % 3)) {
                const walker = new Behind();
                renderer.onFeet = (from, heights, probes) => {
                    walker.hear(from, heights, probes);
                    closest = Math.min(closest, frames > 0 ? probes[3]! : Infinity);
                };
                frames = 0;
                camera.walking = false;
                camera.look(under(side * Math.PI / 4, Math.min(190, 30 + speed * 2.5), 50), aim);
                renderer.deep = 20;
                await settle();
                // Some of the sides are hillside. Start where there is air: higher, as often as it takes.
                for (let tries = 0; tries < 9; tries++) {
                    for (let i = 0; i < 12; i++) { walker.step(camera, renderer, 1 / 60); renderer.frame(camera.view(), null); await idle(); }
                    if (walker.nearest > 4) break;
                    camera.eye = camera.eye.map((v, k) => v + up[k]! * 12) as Vec3;
                    walker.forget();
                }
                await settle();
                camera.look(camera.eye, aim);
                camera.guide = (_, wish, seconds) => walker.guide(camera, wish, seconds);
                camera.halt = () => walker.halt(camera);
                camera.held.add('KeyW');
                flights_++;
                for (let i = 0; i < 460; i++) {
                    camera.speed = speed / Math.max(1, camera.pace);
                    const was = [...camera.eye] as Vec3;
                    camera.step(1 / 60);
                    const allowed = Math.hypot(...camera.motion) / 60;
                    walker.step(camera, renderer, 1 / 60);
                    frames++;
                    const went = Math.hypot(...camera.eye.map((v, k) => v - was[k]!)) - allowed;
                    if (went > jump) { jump = went; jumpAt = `side ${side}, ${speed} m/s, frame ${i}`; }
                    const rel = camera.eye.map((v, k) => v - leaning[k]!) as Vec3;
                    const high = rel[0] * up[0] + rel[1] * up[1] + rel[2] * up[2];
                    if (high < 0 && Math.hypot(...rel) < 90) beneath++;
                    // Once below it, up against the ceiling: the old fault began two metres under it.
                    if (high < -5 && Math.hypot(...up.map((v, k) => v * -high + rel[k]!)) < 35) {
                        camera.held.add('Space');
                        camera.held.delete('KeyW');
                    }
                    ceiling = Math.max(ceiling, camera.held.has('Space') && high < 0 ? 1 / Math.max(0.01, walker.nearest) : 0);
                    renderer.frame(camera.view(), null);
                    await idle();
                }
                camera.held.clear();
                camera.guide = camera.halt = null;
                renderer.soon = null;
                renderer.speed = [0, 0, 0];
            }
        }
        renderer.feet = null;
        renderer.onFeet = null;
        renderer.soon = null;
        renderer.speed = [0, 0, 0];
        const report = `${flights_} flights, ${beneath} frames under the rock, up to ${(1 / ceiling).toFixed(2)} m from its ceiling, never closer to rock than ${closest.toFixed(2)} m, `
            + `largest jump beyond its speed ${jump.toFixed(2)} m${jump > 0.2 ? ` (${jumpAt})` : ''}`;
        must(beneath > 300 && ceiling > 0.6 && closest > 0 && jump < 0.3, report);
        return report;
    });
    // Fast into the rock, measured against the ground as it is drawn: the walker's own answers come from the parent's
    // field, a guess at the distance, so they cannot tell whether the eye went in. Every frame near rock asks the
    // bricks as drawn, made again with their stones, how far the eye is from them. Five minutes, so it runs only
    // when named: `npm run check -- "fast flight"`.
    if (only?.includes('fast flight')) await check('Fast flight into the rock never goes in', async () => {
        const up = unit(leaning);
        const roll = dice(7);
        const deep = new Map<number, number>();
        let flights_ = 0, asked = 0, inside = 0, unknown = 0, least = Infinity, leastAt = '', stuck = 0, stuckAt = '', frames = 0;
        const said: string[] = [];
        try {
            for (let n = 0; n < 24; n++) {
                const turn = roll() * 2 * Math.PI, away = 20 + roll() * 120, high = -40 + roll() * 80;
                const speed = [30, 120, 500][n % 3]!;
                const target = leaning.map((v, k) => v - up[k]! * (20 + roll() * 60)) as Vec3;
                const walker = new Behind();
                renderer.onFeet = (from, heights, probes) => walker.hear(from, heights, probes);
                camera.walking = false;
                camera.look(under(turn, away, -high), target);
                renderer.deep = 20;
                await settle();
                for (let tries = 0; tries < 9; tries++) {
                    for (let i = 0; i < 12; i++) { walker.step(camera, renderer, 1 / 60); renderer.frame(camera.view(), null); await idle(); }
                    if (walker.nearest > 4) break;
                    camera.eye = camera.eye.map((v, k) => v + up[k]! * 12) as Vec3;
                    walker.forget();
                }
                await settle();
                camera.look(camera.eye, target);
                camera.guide = (_, wish, seconds) => walker.guide(camera, wish, seconds);
                camera.halt = () => walker.halt(camera);
                camera.held.add('KeyW');
                // Some flights slide along the rock as well, and some turn while they go.
                const side = n % 4 === 1 ? 'KeyA' : n % 4 === 2 ? 'KeyD' : null;
                if (side) camera.held.add(side);
                const swing = n % 4 === 3 ? (roll() - 0.5) * 0.06 : 0;
                flights_++;
                let still = 0;
                for (let i = 0; i < 300; i++) {
                    camera.speed = speed / Math.max(1, camera.pace);
                    if (swing) camera.turn(swing);
                    const was = [...camera.eye] as Vec3;
                    camera.step(1 / 60);
                    walker.step(camera, renderer, 1 / 60);
                    frames++;
                    renderer.frame(camera.view(), null);
                    await idle();
                    // Held against rock the eye may stop; it is stuck if it cannot go back the way it came either.
                    const went = Math.hypot(...camera.eye.map((v, k) => v - was[k]!));
                    still = went < 0.001 ? still + 1 : 0;
                    if (still === 60) {
                        camera.held.clear();
                        camera.held.add('KeyS');
                        let back = 0;
                        for (let j = 0; j < 60; j++) {
                            const from = [...camera.eye] as Vec3;
                            camera.step(1 / 60);
                            walker.step(camera, renderer, 1 / 60);
                            renderer.frame(camera.view(), null);
                            await idle();
                            back += Math.hypot(...camera.eye.map((v, k) => v - from[k]!));
                        }
                        if (back < 0.5) { stuck++; stuckAt = `flight ${n}, frame ${i}`; }
                        break;
                    }
                    if (!(walker.nearest < 8)) continue;
                    const [t] = await truthAt(gpu, renderer, ground, [[0, 0, 0]]);
                    asked++;
                    if (!t!.known) { unknown++; continue; }
                    if (t!.metres < least) { least = t!.metres; leastAt = `flight ${n} (${speed} m/s), frame ${i}`; }
                    if (t!.metres < 0.03) { inside++; deep.set(n, Math.min(t!.metres, deep.get(n) ?? 0)); }
                }
                camera.held.clear();
                camera.guide = camera.halt = null;
                renderer.soon = null;
                renderer.speed = [0, 0, 0];
            }
        } finally {
            camera.held.clear();
            camera.guide = camera.halt = null;
            renderer.feet = null;
            renderer.onFeet = null;
            renderer.soon = null;
            renderer.speed = [0, 0, 0];
        }
        said.push(`${flights_} flights, ${frames} frames, ${asked} of them near rock asked against the ground as drawn (${unknown} where its brick was not made again)`,
            `the eye went in or within 3 cm of it in ${inside}${inside ? ` (${[...deep].map(([n, m]) => `flight ${n}: ${m.toFixed(2)} m`).join(', ')})` : ''}`, `the nearest it came: ${least.toFixed(3)} m (${leastAt})`, `stuck ${stuck} times${stuck ? ` (${stuckAt})` : ''}`);
        must(asked > 300 && inside === 0 && stuck === 0 && unknown < asked * 0.05, said.join('; '));
        return said.join('; ');
    });
    // On foot into the same rock, from all sides, until it is against the head or in the way. Then some of the rays
    // down start in rock and know nothing. One of those, a twentieth part of the mix for the ground under the eye,
    // once put that ground fifty thousand kilometres up, and the eye went with it.
    await check('Walking into the rock that leans out, from all sides', async () => {
        const up = unit(leaning);
        const aim = leaning.map((v, k) => v - up[k]! * 62) as Vec3;
        let walks = 0, blind = 0, rise = 0, riseAt = '';
        try {
            for (let side = 0; side < 8; side++) {
                const walker = new Behind();
                let walking = false;
                renderer.onFeet = (from, heights, probes) => {
                    walker.hear(from, heights, probes);
                    const lost = heights.filter((h) => h > 1e8).length;
                    if (walking && lost > 0 && lost < heights.length) blind++;
                };
                camera.walking = false;
                camera.look(under(side * Math.PI / 4, 45, 50), aim);
                renderer.deep = 20;
                await settle();
                // Some of the sides are hillside. Start where there is air, then come down onto the ground.
                for (let tries = 0; tries < 9; tries++) {
                    for (let i = 0; i < 12; i++) { walker.step(camera, renderer, 1 / 60); renderer.frame(camera.view(), null); await idle(); }
                    if (walker.nearest > 4) break;
                    camera.eye = camera.eye.map((v, k) => v + up[k]! * 12) as Vec3;
                    walker.forget();
                }
                camera.walking = true;
                camera.speed = 4;
                camera.guide = (_, wish, seconds) => walker.guide(camera, wish, seconds);
                camera.halt = () => walker.halt(camera);
                for (let i = 0; i < 30; i++) { camera.step(1 / 60); walker.step(camera, renderer, 1 / 60); renderer.frame(camera.view(), null); await idle(); }
                await settle();
                camera.look(camera.eye, aim);
                camera.held.add('KeyW');
                walking = true;
                walks++;
                for (let i = 0; i < 720; i++) {
                    const was = Math.hypot(...camera.eye);
                    camera.step(1 / 60);
                    walker.step(camera, renderer, 1 / 60);
                    const went = Math.hypot(...camera.eye) - was;
                    if (went > rise) { rise = went; riseAt = `side ${side}, frame ${i}`; }
                    renderer.frame(camera.view(), null);
                    await idle();
                }
                camera.held.clear();
            }
        } finally {
            camera.held.clear();
            camera.walking = false;
            camera.guide = camera.halt = null;
            renderer.feet = null;
            renderer.onFeet = null;
            renderer.soon = null;
            renderer.speed = [0, 0, 0];
        }
        const report = `${walks} walks, ${blind} answers with some rays down started in rock, the eye rose at most `
            + `${rise < 1000 ? rise.toFixed(2) : Math.round(rise).toLocaleString('en-GB')} m in a frame (${riseAt})`;
        // A walker climbs, but never a metre in a sixtieth of a second.
        must(blind > 30 && rise < 1, report);
        return report;
    });
}
