/**
 * WHY: shadows must fall where the sun does not reach, in a world of any shape: with a shaft through the middle, hollow, broken into bits. So here the test worlds are made one after the other and places all over the
 * picture asked how much of the sun they see, once from the sun's view as the picture does it and once by 32 rays to its disc, through the ground itself. And while the eye goes on or the sun moves, no place may flicker:
 * its light may change, but not to and fro.
 */
import type { Vec3 } from '../camera.ts';
import { cross, dot, gap, minus, plus, times, unit } from '../vectors.ts';
import { WORLDS, sunOver, type WorldName } from '../world/broken.ts';
import { RADIUS } from '../world/ground.ts';
import type { Edit } from '../world/shapes.ts';
import { SUN_WIDTH } from '../gpu/sun-map.ts';
import { Followed, type Tools } from './light.ts';
import { pause, percent } from './tools.ts';

type Looked = readonly (readonly [WorldName, readonly number[]])[];
/** Which worlds, and seen from which of their places. For the rays only what is near: far off the ground is stored so coarsely that they find rock where there is none. */
const LOOKED: Looked = [['shaft', [0, 2]], ['bits', [0]], ['stones', [0, 1]], ['tree', [0, 1]]];
/** And where it is reckoned from the shapes, from pebbles to moons. */
const BITS: Looked = [['bits', [0, 1, 2, 3]], ['stones', [0, 1, 2]]];
/** Cells: what stands closer the stored ground cannot tell from the place itself. */
const TOO_CLOSE = 6;
/** So many places are visited at the most to see whether the rays are right. */
const DOUBTS = 16;

/**
 * Does the sun reach a place in a world that is balls taken out of a ball? Reckoned from the shapes alone: the stored ground is too coarse for windows a world's breadth away, and rays find them shut. 1: it does, 0: it does not,
 * null: that hangs on how rough an edge is, or on the wall the place is on.
 */
function reaches(shapes: readonly Edit[], from: Vec3, sun: Vec3): 0 | 1 | null {
    const rock = (p: Vec3, wide: number): number => shapes.reduce((d, { at, radius, rough }) => Math.max(d, radius * (rough ? wide : 1) - gap(p, at)), Math.hypot(...p) - RADIUS);
    const shut = (wide: number): number => { for (let t = 4e4; t < 1.4e7;) { const d = rock(plus(from, t, sun), wide); if (d < 0) return t; t += Math.max(d, 5e3); } return Infinity; };
    const narrow = shut(0.62), broad = narrow === Infinity ? Infinity : shut(1.4);
    return narrow === Infinity ? 1 : broad < 3e5 ? null : broad < Infinity ? 0 : null;
}

/**
 * What the other bits of a world leave of the sun at a place, by their shapes alone. 1: all of it, 0: nothing, null: that hangs on an edge or on how rough a bit is. `wide`: of the sun, seen from a distance of 1. Of the bit
 * the place is on nothing is said, for it shades itself with its own humps.
 */
function behind(bits: readonly Edit[], from: Vec3, sun: Vec3, wide: number): 0 | 1 | null {
    const off = bits.map(({ at, radius }) => Math.abs(gap(from, at) / radius - 1)), least = Math.min(...off), own = least < 0.5 ? off.indexOf(least) : -1;
    let left: 0 | 1 | null = 1;
    for (const [k, { at, radius, rough = 0 }] of bits.entries()) {
        const to = minus(at, from), along = dot(to, sun), soft = wide * along;
        if (k === own || along <= 0) continue;
        const beside = gap(to, times(sun, along));
        if (beside + soft < radius * (1 - rough)) return 0;
        if (beside - soft < radius * (1 + rough) && radius > 0.1 * soft) left = null;
    }
    return left;
}

/**
 * How much of the sun a small bit far off takes away, by its ball alone: a share, where the bit looks at most so many times as wide as the sun, and no other is near it. 0: it passes close by. null: none is there, or more than
 * that. Such a shadow has no dark middle, or hardly one, so `behind` says nothing of it.
 */
const SMALL = 1.5;
function veiled(bits: readonly Edit[], from: Vec3, sun: Vec3, wide: number): number | null {
    const off = bits.map(({ at, radius }) => Math.abs(gap(from, at) / radius - 1)), least = Math.min(...off), own = least < 0.5 ? off.indexOf(least) : -1;
    let share: number | null = null;
    for (const [k, { at, radius }] of bits.entries()) {
        const to = minus(at, from), along = dot(to, sun), soft = wide * along, beside = gap(to, times(sun, along));
        if (k === own || along <= 0 || beside > radius + 1.6 * soft) continue;
        if (share !== null || radius > SMALL * soft || radius < 0.3 * soft) return null;
        share = beside >= radius + soft ? 0 : common(radius / soft, beside / soft);
    }
    return share;
}
/** How much of a disc of radius 1 another of radius r covers, their middles d apart. */
function common(r: number, d: number): number {
    if (d <= Math.abs(1 - r)) return Math.min(1, r * r);
    const a = Math.acos((d * d + 1 - r * r) / (2 * d)), b = Math.acos((d * d + r * r - 1) / (2 * d * r));
    return (a - Math.sin(2 * a) / 2 + r * r * (b - Math.sin(2 * b) / 2)) / Math.PI;
}

export async function brokenChecks(t: Tools): Promise<void> {
    const { ground, renderer, camera, check, must, settle, idle } = t, { edits } = ground, { look } = renderer;
    const had = { plain: look.plain, sun: look.sun, deep: renderer.deep, moving: renderer.moving, falls: renderer.snow.falls };
    const draw = async (n: number): Promise<void> => { for (let k = 0; k < n; k++) { renderer.frame(camera.view(), null); await idle(); } };
    const make = async (name: WorldName): Promise<void> => {
        ground.shaped(new ArrayBuffer(0));
        await settle();
        const shapes = WORLDS[name]().edits;
        for (let k = 0; k < shapes.length; k += 64) {
            edits.add(shapes.slice(k, k + 64), k > 0);
            for (let frames = 0; edits.busy; frames++) { if (frames > 3000) throw new Error(`${name} never came into the picture`); await draw(1); await pause(frames < 200 ? 4 : 1); }
        }
    };
    const stand = async (name: WorldName, from: number): Promise<void> => {
        const { eye, to, hours } = WORLDS[name]().sights[from]!;
        camera.look(eye, to);
        look.sun = sunOver(hours);
        // Places are read from the picture, which holds how near they are in half precision: of the size of what is in it.
        renderer.deep = Math.max(2, Math.abs(Math.hypot(...eye) - RADIUS));
        await settle();
        await draw(4);
    };
    /** How much of the sun somebody sees who goes to a place and looks: the ground is as fine there as anybody ever sees it, and the shadows are drawn from the same splats. */
    const looked = async (at: Vec3, cell: number): Promise<number> => {
        const { width, height } = renderer, wide = Math.floor(width / 8), tall = Math.floor(height / 8), sun = look.sun as Vec3, eye = plus(at, 3 * cell, sun);
        camera.look(eye, plus(eye, 1e6, sun));
        await settle();
        await draw(4);
        const f = await Followed.here(t, [(width - wide) >> 1, (height - tall) >> 1]), spots = await f.spots(ground.unit), across = 2 * SUN_WIDTH * look.softness * height / 2 / Math.tan(camera.view().fov / 2);
        f.destroy();
        const disc = spots.filter((_, k) => Math.hypot(k % wide - wide / 2, Math.floor(k / wide) - tall / 2) < across);
        return disc.filter((p) => Math.hypot(...p) < 1).length / disc.length;
    };
    try {
        look.plain = false;
        renderer.moving = false;
        // The rays know nothing of snow.
        renderer.snow.falls = 0;
        renderer.resize(1600, 900);
        for (const [name, froms] of LOOKED) {
            await check(`Shadows fall where the sun does not reach: ${name}`, async () => {
                await make(name);
                const said: string[] = [];
                for (const from of froms) {
                    await stand(name, from);
                    const f = await Followed.here(t), all = await f.disc(), spots = await f.spots(ground.unit);
                    f.destroy();
                    let sum = 0, light = 0, glow = 0, dark = 0, shaded = 0, count = 0;
                    const lit: (typeof all)[number][] = [];
                    for (const place of all) {
                        const [free, exact, near] = place;
                        if (near < TOO_CLOSE) continue;
                        count++;
                        sum += Math.abs(free - exact);
                        if (exact < 0.5) shaded++;
                        if (exact < 0.02 && free > 0.3) light++;
                        if (exact < 0.02 && free > 0.1) glow++;
                        if (exact > 0.98 && free < 0.7) dark++;
                        if (free - exact > 0.3) lit.push(place);
                    }
                    // Rays go by the stored field, and that is coarse. Where they find rock too often, somebody goes to some of these places and looks.
                    let doubts = '';
                    if (lit.length > 0.005 * count) {
                        const some = Math.min(DOUBTS, lit.length), rays = light / count;
                        let false_ = 0;
                        for (let i = 0; i < some; i++) { const [free, , , cell, k] = lit[Math.floor((i + 0.5) / some * lit.length)]!; if (free - await looked(spots[k]!, cell) > 0.3) false_++; }
                        light *= false_ / some;
                        glow *= false_ / some;
                        sum -= (1 - false_ / some) * lit.reduce((all_, [free, exact]) => all_ + free - exact, 0);
                        doubts = `; the rays say ${percent(rays, 2)}, but of ${some} such places only ${false_} see no sun when one goes there`;
                    }
                    said.push(`${WORLDS[name]().sights[from]!.name}: ${count} places of ${all.length}, ${percent(shaded / count)} in the shade; off by ${percent(sum / count, 2)} of the sun on average, ${percent(light / count, 2)} lit in the shade (${percent(glow / count, 2)} a little), ${percent(dark / count, 2)} dark in the sun${doubts}`);
                    // More of the dark ones is right: rays know nothing of the loose stones that lie about, and those throw shadows too.
                    must(count > 500 && sum < 0.03 * count && light < 0.01 * count && dark < 0.03 * count, said.join('; '));
                }
                return said.join('; ');
            });
        }
        await check('Every bit of a broken world throws its shadow on the others, near and far, as their shapes say', async () => {
            const said: string[] = [], all = { lit: 0, shaded: 0 }, veil = { places: 0, should: 0, does: 0 };
            for (const [name, froms] of BITS) {
                await make(name);
                const { edits: shapes, sights } = WORLDS[name](), bits = shapes.filter((e) => e.ground);
                for (const from of froms) {
                    await stand(name, from);
                    const f = await Followed.here(t), free = await f.ask(), facing = await f.facing(look.sun), spots = await f.spots(ground.unit);
                    f.destroy();
                    let lit = 0, shaded = 0, missing = 0, dark = 0, shade = 0;
                    const soft: (readonly [number, number])[] = [];
                    for (let k = 0; k < spots.length; k++) {
                        if (facing[k]! < 0.4 || free[4 * k]! < 0) continue;
                        // Two suns wide, for the bright air round it, and a little more.
                        const truth = behind(bits, spots[k]!, look.sun, 2.5 * SUN_WIDTH * look.softness);
                        if (truth === 0) { shaded++; if (free[4 * k]! > 0.1) missing++; }
                        if (truth === 1) { lit++; shade += 1 - free[4 * k]!; if (free[4 * k]! < 0.5) dark++; }
                        const share = veiled(bits, spots[k]!, look.sun, 2 * SUN_WIDTH * look.softness);
                        if (share !== null) soft.push([share, 1 - free[4 * k]!]);
                    }
                    // Of what is missing there some was always missing, for the ground has humps.
                    for (const [should, does] of soft) { veil.places++; veil.should += should; veil.does += does - shade / Math.max(1, lit); }
                    all.lit += lit; all.shaded += shaded;
                    said.push(`${name}, ${sights[from]!.name}: of ${shaded} places behind another bit ${missing} see the sun, of ${lit} with none before them ${dark} do not`);
                    // Dark ones are right for the most part: humps of the same bit, and stones that lie about.
                    must(missing <= 1 + 0.005 * shaded && dark < 0.1 * lit + 5, said.join('; '));
                }
            }
            // However softly it lies there, it is as much shadow as the bit is large: none may get lost on the way. The bits themselves are drawn smaller from so far, by a third of what the sun sees of them
            // (`put_from`, edits.wgsl). While a level of the sun's view had no rock that the world has not on a level as coarse, it was 23 %.
            said.push(`the soft shadows of small ones far off, at ${veil.places} places, have ${percent(veil.does / veil.should)} of the shade they should`);
            must(all.shaded > 500 && all.lit > 5000 && veil.should > 30 && veil.does > 0.45 * veil.should && veil.does < 1.1 * veil.should, said.join('; '));
            return said.join('; ');
        });
        await check('A bit that is taken away takes its shadow with it, from however far off that fell', async () => {
            const said: string[] = [], bits = WORLDS.bits().edits.filter((e) => e.ground);
            let places = 0;
            await make('bits');
            // Five stand before the sun of the second one, each further off. The shadow of the last has no hard edge at all.
            await stand('bits', 3);
            const f = await Followed.here(t), spots = await f.spots(ground.unit), facing = await f.facing(look.sun);
            for (const k of [2, 5, 6]) {
                const was = await f.ask(), gone = bits[k]!, without = bits.filter((b) => b !== gone);
                edits.add([{ at: gone.at, radius: 1.5 * gone.radius, rough: 0, hold: 0, passing: true }]);
                for (let frames = 0; edits.busy; frames++) { if (frames > 3000) throw new Error('it never went'); await draw(1); await pause(2); }
                await draw(1);
                const now = await f.ask();
                let shaded = 0, left = 0;
                for (let i = 0; i < spots.length; i++) {
                    if (facing[i]! < 0.4 || was[4 * i]! < 0 || was[4 * i]! > 0.8 || behind(bits, spots[i]!, look.sun, 2 * SUN_WIDTH * look.softness) === 1) continue;
                    if (behind(without, spots[i]!, look.sun, 2.5 * SUN_WIDTH * look.softness) !== 1) continue;
                    shaded++;
                    if (now[4 * i]! < 0.9) left++;
                }
                bits.splice(k, 1, { ...gone, radius: 1e-3 });
                said.push(`${(gone.radius / 1000).toFixed(1)} km, ${(dot(minus(gone.at, bits[1]!.at), look.sun) / 1000).toFixed(0)} km off: of ${shaded} places in its shadow ${left} still are`);
                places += shaded;
                must(shaded > 0 && left <= 0.1 * shaded, said.join('; '));
            }
            f.destroy();
            must(places > 40, said.join('; '));
            return said.join('; ');
        });
        await check('Shadows hold still while somebody digs, and what he heaps up throws its own at once', async () => {
            const said: string[] = [];
            await make('stones');
            for (const [from, radius] of [[0, 0.4], [1, 8]] as const) {
                await stand('stones', from);
                const f = await Followed.here(t), spots = await f.spots(ground.unit), facing = await f.facing(look.sun), first = await f.ask(), sun = look.sun as Vec3, soft = 2 * SUN_WIDTH * look.softness;
                const path = new Float32Array(spots.length), touched = new Uint8Array(spots.length), lit = [...spots.keys()].filter((i) => first[4 * i]! > 0.98 && facing[i]! > 0.4 && gap(spots[i]!, camera.eye) > 5 * radius && gap(spots[i]!, camera.eye) < 100 * radius);     // further off a ball is too small for the picture
                let last = first, heaps = 0, late = 0;
                for (let k = 0; k < 12; k++) {
                    // A hole into the ground, and then a ball that hangs before the sun of a place that saw all of it.
                    const place = lit[Math.floor((0.1 + 0.07 * k) * lit.length)]!, heap = k % 2 === 1, at = heap ? plus(spots[place]!, 4 * radius, sun) : spots[place]!;
                    for (let i = 0; i < spots.length; i++) {
                        const to = minus(at, spots[i]!), along = dot(to, sun), beside = gap(to, times(sun, along));
                        // The last share is for ground that is made anew round it.
                        if (Math.hypot(...to) < 4 * radius || (along > 0 && beside < 1.6 * radius + 2 * soft * along)) touched[i] = 1;
                    }
                    edits.add([{ at, radius, rough: 0, hold: 0, ...(heap ? { ground: true, passing: true } : {}) }]);
                    for (let frames = 0, more = 6; more > 0; frames++) {
                        if (frames > 3000) throw new Error('it never came');
                        const waits = edits.busy;
                        await draw(1);
                        await pause(1);
                        const now = await f.ask();
                        for (let i = 0; i < path.length; i++) if (now[4 * i]! >= 0 && last[4 * i]! >= 0) path[i]! += Math.abs(now[4 * i]! - last[4 * i]!);
                        last = now;
                        if (edits.busy) continue;
                        // Only of what the picture shows is there a shadow, and the ball itself may hide the place.
                        const before = unit(minus(spots[place]!, camera.eye)), off = minus(at, camera.eye);
                        if (waits && heap && gap(off, times(before, dot(off, before))) > 1.5 * radius) { heaps++; await draw(1); if ((await f.ask())[4 * place]! > 0.1) late++; }
                        more--;
                    }
                }
                f.destroy();
                let count = 0, moved = 0, back = 0, much = 0;
                for (let i = 0; i < path.length; i++) {
                    if (touched[i] || first[4 * i]! < 0 || facing[i]! <= 0) continue;
                    count++;
                    const off = Math.abs(last[4 * i]! - first[4 * i]!), fro = path[i]! - off;
                    if (off > 0.1) moved++;
                    back += fro;
                    if (fro > 0.25) much++;
                }
                said.push(`${WORLDS.stones().sights[from]!.name}, 12 times ${radius} m: of ${count} places away from it ${percent(moved / count, 2)} have another light now, it went to and fro by ${percent(back / count, 3)} of the sun, by more than a quarter at ${percent(much / count, 2)}; of ${heaps} heaps ${late} had no shadow in the next frame`);
                must(count > 3000 && moved < 0.005 * count && much < 0.005 * count && back < 0.005 * count && heaps > 2 && late === 0, said.join('; '));
            }
            return said.join('; ');
        });
        await check('Light falls through the windows of a hollow world where its shapes say so', async () => {
            await make('shell');
            const { edits: shapes, sights } = WORLDS.shell(), said: string[] = [];
            for (const from of [0, 1]) {
                await stand('shell', from);
                const f = await Followed.here(t), free = await f.ask(), facing = await f.facing(look.sun), spots = await f.spots(ground.unit);
                f.destroy();
                let lit = 0, shaded = 0, wrong = 0;
                for (let k = 0; k < spots.length; k++) {
                    if (facing[k]! < 0.25 || free[4 * k]! < 0) continue;
                    const truth = reaches(shapes, spots[k]!, look.sun);
                    if (truth === null) continue;
                    if (truth) lit++; else shaded++;
                    if (Math.abs(free[4 * k]! - truth) > 0.1) wrong++;
                }
                said.push(`${sights[from]!.name}: ${lit} places in the sun and ${shaded} in the shade, ${wrong} of them otherwise`);
                must(lit > 30 && shaded > 1000 && wrong < 0.002 * (lit + shaded), said.join('; '));
            }
            return said.join('; ');
        });
        await check('No shadow flickers while the eye goes on or the sun moves, in a world of bits', async () => {
            const said: string[] = [];
            for (const [name, from, metres, turn] of [['bits', 1, 0.0004, 0], ['bits', 0, 0, 7e-5], ['stones', 0, 0, 7e-5], ['stones', 1, 0.05, 0]] as const) {
                if (said.length === 0 || said.length === 2) await make(name);
                await stand(name, from);
                const f = await Followed.here(t), way = unit(cross(camera.view().ahead, camera.view().up)), far = name === 'bits' ? Math.hypot(...camera.eye) : 1;
                let last = await f.ask();
                const first = last, path = new Float32Array(first.length / 4);
                for (let k = 0; k < 60; k++) {
                    if (metres > 0) { camera.eye = plus(camera.eye, metres * far, way); }
                    if (turn > 0) { const s = look.sun as Vec3; look.sun = unit([s[0] - turn * s[2], s[1], s[2] + turn * s[0]]); }
                    await draw(1);
                    const now = await f.ask();
                    for (let i = 0; i < path.length; i++) if (now[4 * i]! >= 0 && last[4 * i]! >= 0) path[i]! += Math.abs(now[4 * i]! - last[4 * i]!);
                    last = now;
                }
                f.destroy();
                let back = 0, much = 0, count = 0;
                for (let i = 0; i < path.length; i++) { if (first[4 * i]! < 0) continue; count++; const b = path[i]! - Math.abs(last[4 * i]! - first[4 * i]!); back += b; if (b > 0.5) much++; }
                said.push(`${name}:${from} ${metres > 0 ? 'moving' : 'with the sun going round'}: light went to and fro by ${percent(back / count, 2)} of the sun in 60 frames on average, by more than half of it at ${percent(much / count, 2)} of ${count} places`);
                must(count > 2000 && back < 0.02 * count && much < 0.01 * count, said.join('; '));
            }
            return said.join('; ');
        });
    } finally {
        ground.shaped(new ArrayBuffer(0));
        Object.assign(look, { plain: had.plain, sun: had.sun });
        Object.assign(renderer, { deep: had.deep, moving: had.moving });
        renderer.snow.falls = had.falls;
        renderer.resize(800, 450);
        await settle();
    }
}
