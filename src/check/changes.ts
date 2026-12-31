/**
 * WHY: what changes the world, as far as it can be asked without a card: shapes as they are written down (shapes.ts), rock that falls (tumble.ts), and what a hand or a foot feels of it (piece-feel.ts). Each is
 * asked of forms whose answer is known by other means: balls, and a plane.
 */
import { Camera, type Vec3 } from '../camera.ts';
import { fromHalf, halfOf } from '../gpu/half.ts';
import { constant, structLayout } from '../gpu/layout.ts';
import { MIDDLE, type Aim, type Feet } from '../gpu/look.ts';
import { shaderText } from '../gpu/programs.ts';
import { dot, gap, minus, plus, unit } from '../vectors.ts';
import { RADIUS } from '../world/ground.ts';
import { feel, hit, type Rock } from '../world/piece-feel.ts';
import { anyLasting, lasting, lent } from '../world/lasting.ts';
import { LEAST_RADIUS, LONGEST, MOST_RADIUS, SHAPE_BYTES, ballRound, firstOf, holdOf, inPieces, layersOf, LEVELS_IN, packed, read, sound, WORLD_ENDS, type Edit } from '../world/shapes.ts';
import type { Edits } from '../world/edits.ts';
import { fossil } from '../world/fossil.ts';
import { Rise } from '../world/rise.ts';
import { ROCKS } from '../world/rocks.ts';
import { deepIn, meets, placeRuins, sparing } from '../world/ruins.ts';
import type { Pieces } from '../world/pieces.ts';
import { Spade, TAKES } from '../world/spade.ts';
import type { Walker } from '../world/walker.ts';
import { CUBE, Cube, Tumble, weigh } from '../world/tumble.ts';
import type { Check } from './hands.ts';
import { dice, must } from './tools.ts';

const SHADERS = import.meta.glob<string>('../shaders/*.wgsl', { query: '?raw', import: 'default', eager: true });

/** The distances round a form, as the card gives them. */
function cubeOf(middle: Vec3, half: number, far: (p: Vec3) => number): Cube {
    const step = 2 * half / (CUBE - 1), low = plus(middle, -half, [1, 1, 1]), all = new Float32Array(CUBE ** 3);
    for (let o = 0; o < all.length; o++) all[o] = far([low[0] + step * (o % CUBE), low[1] + step * (Math.floor(o / CUBE) % CUBE), low[2] + step * Math.floor(o / CUBE ** 2)]);
    return new Cube(low, step, all);
}

export async function changeChecks(check: Check): Promise<void> {
    await check('A shape comes back from the card\'s own writing as it was given', async () => {
        const next = dice(11);
        let most = 0, long = 0;
        for (let k = 0; k < 3000; k++) {
            const radius = LEAST_RADIUS * (MOST_RADIUS / LEAST_RADIUS) ** next(), way = unit([next() - 0.5, next() - 0.5, next() - 0.5]), at = way.map((v) => v * (RADIUS + (next() - 0.5) * 9000)) as unknown as Vec3;
            const reach = next() < 0.5 ? 0 : Math.min(1.5e6, radius * 40 * next()), to = unit([next() - 0.5, next() - 0.5, next() - 0.5]).map((v) => v * reach) as unknown as Vec3;
            const given: Edit = { at, radius, end: Math.min(MOST_RADIUS, Math.max(LEAST_RADIUS, radius * (0.4 + next()))), ground: next() < 0.5, passing: next() < 0.5, rough: 0.5 * next(), deep: (next() - 0.2) * 3000, seed: k, ...(reach > 0 ? { to } : {}) };
            const bytes = packed([given]), count = bytes.byteLength / SHAPE_BYTES, first = read(bytes, 0), last = read(bytes, count - 1);
            long = Math.max(long, count);
            const ends = plus(last.at, 1, last.to), given_ = plus(at, 1, reach > 0 ? to : [0, 0, 0]);
            most = Math.max(most, gap(first.at, at), gap(ends, given_) - 1e-6 * reach);
            must(first.ground === given.ground && first.passing === given.passing, 'another kind of shape came back');
            must(Math.abs(first.rough - given.rough!) < 0.004, `roughness ${given.rough} came back as ${first.rough}`);
            must(Math.abs(first.deep - given.deep!) < 0.002 * Math.abs(given.deep!) + 0.001, `depth ${given.deep} came back as ${first.deep}`);
            for (let n = 0; n < count; n++) {
                const s = read(bytes, n);
                must(sound(bytes, n), 'a shape of ours counts as broken');
                must(Math.hypot(...s.to) <= 1.01 * LONGEST * Math.max(s.radius, s.end), 'a stroke is too long for the table');
                if (n > 0) { const b = read(bytes, n - 1); must(gap(plus(b.at, 1, b.to), s.at) < 0.02 + 1e-6 * reach, 'the pieces of a stroke do not touch'); }
            }
            const { middle, reach: round } = ballRound(bytes, 0, count);
            must(gap(middle, at) + radius <= round * 1.0001 + 0.01 && gap(middle, given_) + given.end! <= round * 1.0001 + 0.01, 'a shape sticks out of the ball round it');
        }
        must(most < 0.02, `a shape lies ${most.toFixed(3)} m beside its place`);
        const torn = packed([{ at: [RADIUS, 0, 0], radius: 5 }]);
        new Float32Array(torn).fill(NaN);
        must(!sound(torn, 0), 'a torn shape counts as good');
        return `${most.toFixed(4)} m off at most, up to ${long} pieces for a stroke`;
    });
    await check('A heap is as large as somebody wants it wherever he builds, up to the end of the world', async () => {
        const spade = new Spade({ worked: () => ({ edits: { ruins: [] }, deep: () => 0 }) } as unknown as Pieces), sizes: number[] = [];
        spade.inHand = true;
        spade.press('build');
        for (const high of [RADIUS, 0.99 * WORLD_ENDS, WORLD_ENDS]) {
            spade.aim = { at: [high, 0, 0], ahead: [-1, 0, 0], away: 1000, version: 0, piece: 0, on: MIDDLE, eye: [high + 1000, 0, 0], normal: [1, 0, 0] } satisfies Aim;
            const { radius, at } = spade.mark([high + 1000, 0, 0], [-1, 0, 0])!;
            must(Math.abs(at[0] - high - 0.3 * radius) < 0.01, `its middle lies ${(at[0] - high).toFixed(1)} m over the ground`);
            sizes.push(radius);
        }
        must(sizes.every((r) => r === spade.share * 1000), `heaps of ${sizes.map((r) => r.toFixed(1)).join(', ')} m for ${spade.share * 1000}`);
        return `${sizes[0]} m at the sea and at the end of the world`;
    });
    await check('Who clicks faster than ground can be made digs as one who holds the button', async () => {
        const SLOW = 20, LAG = 3, HOLE = 0.7;       // frames that a change takes, frames until the card says where the hand points, and how much deeper a bite goes, in its radius
        /** A world of depths: `rate` clicks a second at `places` places by turns, or a button that is held for 0. The hand looks straight down from 10 m. */
        const digs = (rate: number, seconds: number, places = 1): { shapes: number; strokes: number; deep: number; after: number } => {
            type Bite = { place: number; at: number; radius: number };
            const wanted: Bite[][] = [], deep = new Float64Array(places), seen: Aim[] = [];
            let going: Bite[] = [], left = 0, version = 0, shapes = 0, strokes = 0, clock = 0, clicks = 0, place = 0, after = 0;
            const edits = {
                get busy() { return left > 0 || wanted.length > 0; }, get queued() { return wanted.length; },
                add: (some: Edit[], on: number) => { shapes += some.length; if (!on) strokes++; wanted.push(some.map((e) => ({ place: Math.round(e.at[1] / 100), at: e.at[0], radius: e.radius }))); return Math.max(1, strokes); },
            };
            const worked = { edits, into: (p: Vec3) => p, way: (v: Vec3) => v, deep: () => 0 };
            const spade = new Spade({ worked: () => worked, get state() { return version; } } as unknown as Pieces, () => clock);
            spade.inHand = true;
            if (rate === 0) spade.press('dig');
            for (let frame = 0; frame < 60 * seconds + 600; frame++) {
                const on = frame < 60 * seconds;
                clock = frame * 1000 / 60;
                if (!on && spade.pressed) spade.release();
                for (; on && clicks < Math.floor(rate * clock / 1000); clicks++) {
                    place = clicks % places;
                    // It moves there with the hand held still for as long as the card needs.
                    if (places > 1) spade.hear(aimAt(place));
                    spade.press('dig');
                    spade.release();
                }
                spade.step();
                if (left === 0 && wanted.length > 0) { going = wanted.splice(0).flat(); left = SLOW; }
                if (left > 0 && --left === 0) { for (const b of going) if (b.at - b.radius < RADIUS - deep[b.place]!) deep[b.place] = RADIUS - b.at + HOLE * b.radius; version++; }
                seen.push(aimAt(place));
                if (seen.length > LAG) spade.hear(seen.shift()!);
                if (!on && edits.busy) after = frame - 60 * seconds;
            }
            function aimAt(k: number): Aim { return { at: [RADIUS - deep[k]!, 100 * k, 0], ahead: [-1, 0, 0], away: 10 + deep[k]!, version, piece: 0, on: MIDDLE, eye: [RADIUS + 10, 100 * k, 0], normal: [1, 0, 0] }; }
            return { shapes, strokes, deep: deep[0]!, after };
        };
        const held = digs(0, 10), said: string[] = [];
        must(held.shapes > 20 && held.strokes === 1, `held, it bites ${held.shapes} times in ${held.strokes} strokes`);
        for (const rate of [20, 100, 1000]) {
            const many = digs(rate, 10);
            must(many.shapes <= held.shapes + 2 && many.shapes >= 0.8 * held.shapes, `${rate} clicks a second leave ${many.shapes} shapes, and a held button ${held.shapes}`);
            must(many.deep > 0.7 * held.deep, `${rate} clicks a second dig ${many.deep.toFixed(1)} m deep, and a held button ${held.deep.toFixed(1)} m`);
            must(many.strokes <= 1, `${rate} clicks a second are ${many.strokes} strokes`);
            must(many.after < 3 * SLOW + 10, `it goes on for ${many.after} frames after the last of ${rate} clicks a second`);
            said.push(`${many.shapes} at ${rate} a second`);
        }
        // A hand that clicks loses nothing: each of its clicks is a bite and a stroke, also when the second one comes before the first can be seen, and at another place each time.
        for (const [rate, places] of [[2, 1], [5, 5], [12, 12]] as const) {
            const some = digs(rate, 4, places), clicks = 4 * rate - 1;
            must(some.shapes === clicks && some.strokes === clicks, `of ${clicks} clicks at ${places} places ${some.shapes} bit, in ${some.strokes} strokes`);
        }
        return `${held.shapes} bites in 10 s for a held button, ${said.join(', ')}`;
    });
    await check('What waits for a loose rock goes with it, and a spade that was put away forgets where it pointed', async () => {
        const world = { queued: 0, busy: false, had: 0, add(some: Edit[]) { this.had += some.length; return 1; } }, rock = { ...world, queued: 1, had: 0 }, pieces = { state: 0, worked: (k: number) => ({ edits: k > 0 ? rock : world, into: (p: Vec3) => p, way: (v: Vec3) => v, deep: () => 0 }), free: () => { freed++; } };
        const aim = (piece: number, version: number): Aim => ({ at: [RADIUS, clock, 0], ahead: [-1, 0, 0], away: 10, version, piece, on: MIDDLE, eye: [RADIUS + 10, clock, 0], normal: [1, 0, 0] });
        let clock = 0, freed = 0;
        const spade = new Spade(pieces as unknown as Pieces, () => clock);
        const click = (piece: number): void => { clock += 1000; spade.hear(aim(piece, ++pieces.state)); spade.press('dig'); spade.release(); for (let k = 0; k < 3; k++) { spade.hear(aim(piece, ++pieces.state)); spade.step(); } };
        spade.inHand = true;
        click(1);
        click(0);
        must(world.had === 0, 'the world was dug before the rock');
        (pieces as unknown as Pieces).onGone!(rock as unknown as Edits);
        click(0);
        must(world.had === 2 && rock.had === 0, `the world has ${world.had} of 2 bites, the rock that is gone ${rock.had}`);
        spade.inHand = false;
        spade.step();
        spade.inHand = true;
        clock += 1000;
        spade.press('dig');
        spade.step();
        must(world.had === 2, 'it bit where it had pointed before it was put away');
        spade.release();
        spade.loosen();
        for (let k = 0; k < 60; k++) spade.hear(null);
        spade.hear(aim(0, ++pieces.state));
        must(freed === 0, 'a piece broke out long after somebody asked for it over the sky');
        return 'bites that wait for it are dropped, those for the world come';
    });
    await check('Whoever is in a hole that closes goes up, and may leave for another place on the way', async () => {
        const deep = 5e4, closing = (eye: Vec3): number => eye[0] > 0 ? Math.max(0, RADIUS + 2 - Math.hypot(...eye)) : 0;
        const edits = { busy: true, version: 1, waits: () => false, closing }, walker = { depth: 0, forget: () => undefined }, camera = new Camera();
        const rise = new Rise(edits as unknown as Edits, walker as unknown as Walker), high = (): number => Math.hypot(...camera.eye) - RADIUS;
        camera.look([RADIUS - deep, 0, 0], [RADIUS, 0, 0]);
        let frames = 0;
        while (rise.step(camera, 1 / 60) && edits.waits() && frames < 600) frames++;
        must(frames > 5 && frames < 240 && Math.abs(high() - 2) < 0.1, `after ${frames} frames he is ${high().toFixed(1)} m high`);
        camera.look([RADIUS - deep, 0, 0], [RADIUS, 0, 0]);
        for (let k = 0; k < 5; k++) rise.step(camera, 1 / 60);
        const there: Vec3 = [-RADIUS - 500, 0, 0];
        camera.look(there, [0, 0, 0]);
        must(!rise.step(camera, 1 / 60) && !edits.waits() && gap(camera.eye, there) === 0, 'who went somewhere else was brought back');
        return `${deep / 1000} km up in ${frames} frames, and who leaves is not held`;
    });
    await check('A shape begins at a level that has cells for it, and pieces of a stroke at the same', async () => {
        for (let r = LEAST_RADIUS; r < MOST_RADIUS; r *= 1.07) must(firstOf(r) >= firstOf(r * 1.07), `a larger shape than ${r} m begins later`);
        const parts = inPieces({ at: [RADIUS, 0, 0], to: [0, 400, 0], radius: 2 });
        must(parts.length === Math.ceil(400 / (2 * LONGEST)), `${parts.length} pieces`);
        // Right where one level ends: the card has the radius in fewer places, and what is written down has to be let in again at the next visit.
        for (let level = 1; level < 22; level++) for (const off of [-1e-6, -1e-8, -1e-10, 0, 1e-10, 1e-8, 1e-6]) {
            const radius = Math.min(MOST_RADIUS, 262144 * 2.5 / 2 ** level) * (1 + off), bytes = packed([{ at: [RADIUS, 0, 0], radius }, { at: [RADIUS, 0, 0], to: [radius, 0, 0], radius: 0.5 * radius, end: radius }]);
            for (let n = 0; n < bytes.byteLength / SHAPE_BYTES; n++) { const s = read(bytes, n); must(sound(bytes, n) && s.first === firstOf(Math.max(s.radius, s.end)), `one of ${radius} m is not let in again`); }
        }
        // Older worlds have some whose level was reckoned from the longer number. They are let in, and what is broken is not.
        const old = packed([{ at: [RADIUS, 0, 0], radius: 2.5 }]), word = structLayout(shaderText('edits'), 'Edit').fields['first']!.offset / 4;
        for (const [more, good] of [[0, true], [1, true], [1, false]] as const) { new Uint32Array(old)[word]! += more; must(sound(old, 0) === good, `a shape of 2.5 m that begins at level ${read(old, 0).first} is ${good ? 'not ' : ''}let in`); }
        return `levels ${firstOf(MOST_RADIUS)} to ${firstOf(LEAST_RADIUS)}`;
    });
    await check('What a show does to the world leaves what somebody made of it as it was', async () => {
        const at = (x: number, y = 0): Vec3 => [RADIUS, x, y], mine: Edit[] = [{ at: at(0), radius: 1, ground: true, seed: 1 }, { at: at(400), radius: 2, seed: 2 }, { at: at(5000), radius: 30, seed: 3 }], crater: Edit = { at: at(10), radius: 12, seed: 9, passing: true };
        const seeds = (bytes: ArrayBuffer): string => Array.from({ length: bytes.byteLength / SHAPE_BYTES }, (_, n) => read(bytes, n).seed).join(' ');
        // Written down is only what is a hand's own, wherever a show has come in between.
        for (const [name, some, is] of [['alone', mine, '1 2 3'], ['before', [crater, ...mine], '1 2 3'], ['between', [mine[0]!, crater, crater, mine[1]!, crater, mine[2]!], '1 2 3'], ['after', [...mine, crater], '1 2 3'], ['nothing else', [crater], '']] as [string, Edit[], string][]) {
            const all = packed(some), much = new ArrayBuffer(4 * all.byteLength);
            new Uint8Array(much).set(new Uint8Array(all));
            must(seeds(lasting(much, some.length)) === is, `a show ${name}: ${seeds(lasting(much, some.length))} is written down`);
            must(anyLasting(much, some.length) === (is !== ''), `a show ${name}: nobody knows whether anything is a hand's own`);
        }
        // Nobody holds any of them any more. What lies near the crater stays all the same, whichever came first, and the rest goes.
        for (const [all, stay] of [[[...mine, crater], [0]], [[crater, ...mine], [1]], [mine, []]] as [Edit[], number[]][]) {
            const stays = lent(packed(all), all.length, all.length, new Uint32Array(1)), found = all.flatMap((_, n) => (stays(n) ? [n] : []));
            must(found.join() === stay.join(), `${found.join()} stay, not ${stay.join()}`);
        }
        return 'five lists, and three that are gone through for what may be forgotten';
    });
    await check('The finer bricks of a hole are made as far as its face can still move', async () => {
        const text = shaderText('edits'), of = (name: string): number => constant(text, name), SLIDE = constant(shaderText('common'), 'SLIDE');
        /** Of the lumps that a level does not show yet: how high they are, for a radius of so many cells and a roughness of 1. As `outside` has it. */
        const left = (cells: number): number => {
            let wave = of('LUMPS') * cells, share = of('LUMPS_FIRST'), sum = 0;
            for (let k = 0; k < 3; k++) { sum += share * (1 - Math.min(1, Math.max(0, Math.log2(wave / of('LUMPS_SHOW'))))); wave /= of('LUMPS_FINER'); share *= of('LUMPS_LESS'); }
            return sum * cells;
        };
        let most = 0, step = 0;
        for (let r = LEAST_RADIUS; r < MOST_RADIUS; r *= 1.013) {
            const first = firstOf(r), done = Math.max(first + LEVELS_IN, constant(shaderText('field'), 'LIFTED')), cells = (level: number): number => r / (constant(shaderText('field'), 'ROOT_CELL') / 2 ** level);
            const spare = (level: number): number => level >= done ? 0 : level + 1 === done ? of('SPARES') / 2 : of('SPARES');
            for (let level = first; level < done; level++) {
                const now = left(cells(level)), next = level + 1 < done ? left(cells(level + 1)) / 2 : 0;
                most = Math.max(most, now);
                // That of all lumps at once is met nowhere. So for the slide, which fails softly, those of 999 places in 1000, with the roughness of a spade.
                step = Math.max(step, spare(level) - spare(level + 1) / 2 + (of('LUMPS_REACH') + 0.84) * 0.2 * (now - next));
            }
        }
        // And what hard ground keeps: as `kept_back` has it, firm.wgsl, for a hold of 1. A layer that a level does not show yet counts as hard, and all of it may turn out soft.
        const firm = shaderText('firm'), [shows, whole, thinnest] = ['LAYER_SHOWS', 'LAYER_WHOLE', 'THINNEST'].map((name) => constant(firm, name)) as [number, number, number], ledges = /LEDGES_OF = vec2f\(([\d.]+), ([\d.]+)\)/.exec(firm)!.slice(1).map(Number);
        const beds = /array<f32, 5>\(([^)]+)\)\[k\]/.exec(shaderText('field'))![1]!.split(',').map(Number), thick = (j: number): number => (j > 0 ? beds[0]! * of('LAYERS_BY') ** j : beds[-j]!);
        const hidden = (r: number, cells: number): number => ledges.reduce((sum, share, i) => sum + holdOf(share, r) * (1 - Math.min(1, Math.max(0, (Math.log2(thick(Math.max(layersOf(r) - i, thinnest)) / r * cells) - shows) / (whole - shows)))), 0) * cells;
        let kept = 0, given = 0;
        for (let r = LEAST_RADIUS; r < MOST_RADIUS; r *= 1.013) {
            const first = firstOf(r), done = Math.max(first + LEVELS_IN, constant(shaderText('field'), 'LIFTED')), cells = (level: number): number => r / (constant(shaderText('field'), 'ROOT_CELL') / 2 ** level);
            for (let level = first; level < done; level++) { const now = hidden(r, cells(level)); kept = Math.max(kept, now); given = Math.max(given, now - hidden(r, cells(level + 1)) / 2); }
            must(hidden(r, cells(done)) < 1e-6, `a shape of ${r.toFixed(1)} m is done before all of its layers show`);
        }
        must(Math.abs(ledges[0]! + ledges[1]! - 1) < 1e-6, 'the two sizes of layer do not make up the whole');
        must(kept <= of('LAYERS_LEFT'), `a level leaves out ${kept.toFixed(2)} cells of what hard ground keeps, and the bricks reckon with ${of('LAYERS_LEFT')}`);
        must(2 * TAKES.ground * given <= SLIDE, `in one level hard ground gives up ${(2 * TAKES.ground * given).toFixed(2)} cells of the finer one, and a splat slides ${SLIDE}`);
        must(most <= of('LUMPS_LEFT'), `a level leaves out lumps of ${most.toFixed(2)} cells, and the bricks reckon with ${of('LUMPS_LEFT')}`);
        must(2 * step <= SLIDE, `in one level a face moves ${(2 * step).toFixed(2)} cells of the finer one, and a splat slides ${SLIDE}`);
        return `${most.toFixed(2)} cells of lumps left out at most, a step of ${(2 * step).toFixed(2)}; of layers ${kept.toFixed(2)}, and ${(2 * TAKES.ground * given).toFixed(2)}, or ${(2 * TAKES.soft * given).toFixed(2)} for soft ground alone`;
    });
    await check('No shader takes a place for metres before it has taken a near one from it', async () => {
        // A float is half a metre off out there. Bricks that were counted so were never told of a bite that just reached them, and stood in the hole. Only `metres` may do it, for what needs no better.
        const lines = Object.entries(SHADERS).flatMap(([file, text]) => text.split('\n').map((line, n) => ({ line, where: `${file.replace('../shaders/', '')}:${n + 1}` })));
        const far = lines.filter(({ line }) => /vec3f\(\s*(\w+\.)*at\s*\)\s*\*\s*STEP/.test(line)), wrong = far.filter(({ line }) => !line.startsWith('fn metres('));
        must(far.length > 0, 'not even `metres` was found, so the check looks for the wrong words');
        must(wrong.length === 0, `half a metre off at ${wrong.map(({ where }) => where).join(', ')}`);
        return `${lines.length} lines looked at`;
    });
    await check('Numbers of 16 bits are those of the shaders', async () => {
        for (let h = 0; h < 0x7c00; h++) for (const sign of [0, 0x8000]) must(halfOf(fromHalf(h | sign)) === (h | sign) || h === 0, `${h | sign} comes back as ${halfOf(fromHalf(h | sign))}`);
        return 'all 63,488 of them';
    });

    for (const size of [1, 40, 900]) await check(`Rock of ${size} m falls, never gains by it, and comes to rest on the ground`, async () => {
        const middle: Vec3 = [RADIUS, 0, 0], ball = weigh(cubeOf(middle, 1.12 * size, (p) => Math.max(gap(p, middle) - size, p[0] - RADIUS - 0.5 * size)))!;
        // A ball that lacks a cap of half its radius in height.
        const whole = Math.PI * size ** 3 * (4 / 3 - 0.25 * (3 - 0.5) / 3), off = ball.weight / whole - 1;
        must(Math.abs(off) < 0.02, `it weighs ${(100 * off).toFixed(1)} % more than it should`);
        must(ball.middle[0] < RADIUS && Math.abs(ball.middle[1]) < 0.02 * size && Math.abs(ball.middle[2]) < 0.02 * size, 'its middle is not where its weight is');
        const land = { at: (x: number, y: number) => x - RADIUS + size - 0.2 * y, out: (): Vec3 => unit([1, -0.2, 0]) }, pull = 9.81;
        const up = Math.sqrt(2 * pull * size), rock = new Tumble(ball, [up, 0.3 * up, 0], [0.2 * up / size, 0, -0.6 * up / size], pull);
        const [xx, yy, zz] = [ball.turns[0]!, ball.turns[4]!, ball.turns[8]!].map((v) => 1 / v) as Vec3;
        const force = (): number => 0.5 * ball.weight * dot(rock.speed, rock.speed) + ball.weight * pull * (Math.hypot(...rock.at) - RADIUS) + 0.5 * Math.min(xx, yy, zz) * dot(rock.spin, rock.spin);
        let least = force(), gained = 0, frames = 0;
        // All that falls does so by the root of its size.
        for (const most = 60 * (10 + 45 * Math.sqrt(size / pull)); frames < most && !rock.rests; frames++) {
            rock.step(1 / 60, land);
            const now = force();
            gained = Math.max(gained, (now - least) / (ball.weight * pull * size));
            least = Math.min(least, now);
        }
        must(rock.rests, 'it never comes to rest');
        must(gained < 0.12, `it has gained ${gained.toFixed(2)} of its own height from nothing`);
        const high = land.at(rock.at[0], rock.at[1]) / Math.hypot(1, 0.2) / size;
        must(high > 0.2 && high < 1.05, `it lies with its middle ${high.toFixed(2)} of its radius over the ground`);
        return `rests after ${rock.age.toFixed(1)} s, its middle ${high.toFixed(2)} of its radius over the ground`;
    });

    await check('A hall that the World Tree has grown round opens once, for whoever digs into it', async () => {
        const { skeleton } = fossil(ROCKS), all = placeRuins(skeleton), none = new ArrayBuffer(0), long = (s: Edit): number => Math.hypot(...s.to!);
        must(all.length > 20 && JSON.stringify(all) === JSON.stringify(placeRuins(skeleton)), `${all.length} halls, or they are not where they were`);
        let least = Infinity;
        for (const ruin of all) {
            const { radius, seed, to } = ruin, middle = plus(ruin.at, 0.5, to), side = unit([to[1], -to[0], 0]), beside = (far: number): Vec3 => plus(middle, far, side), woken = (s: Edit, kept = none, coming: ArrayBuffer[] = []): number[] => meets(all, [s], kept, kept.byteLength / SHAPE_BYTES, coming).opens.map((r) => r.seed ?? -1);
            least = Math.min(least, ruin.deep - radius);
            must(woken({ at: beside(1.4 * radius), radius: 0.4 * radius }).join() === `${seed}`, `whoever digs through the wall of hall ${seed} does not open it alone`);
            must(woken({ at: beside(1.9 * radius), radius: 0.4 * radius }).length === 0, `hall ${seed} opens for whoever digs beside it`);
            must(woken({ at: middle, radius: 2 * (long(ruin) + radius) }).every((n) => n !== seed), `hall ${seed} opens though all of it goes`);
            must(woken({ at: middle, radius: 0.3 * radius, ground: true }).length === 0, `hall ${seed} opens for a heap`);
            const bite: Edit = { at: middle, radius: 0.3 * radius }, both = packed([ruin, bite]);
            must(both.byteLength === 2 * SHAPE_BYTES && read(both, 0).ruin === true && read(both, 0).seed === seed && !read(both, 1).ruin, `hall ${seed} is not written down as one`);
            must(woken(bite, both).length === 0 && woken(bite, none, [both]).length === 0, `hall ${seed} opens twice`);
            const shown = packed([{ ...ruin, passing: true }]), again = meets(all, [bite], shown, 1, []).opens;
            must(again.length === 1 && !again[0]!.passing && woken({ ...bite, passing: true }, shown).length === 0, `hall ${seed} is closed at the next visit though somebody dug into it, for a show had opened it`);
            must(woken(bite, packed([{ at: middle, radius: 2 * (long(ruin) + radius) }])).every((n) => n !== seed), `hall ${seed} comes back though somebody has taken it away`);
            // Who takes only what gives way leaves its stones, and who takes everything does not, nor who takes the whole tree.
            const spade = { ...bite, hold: 0.35 }, whole: Edit = { at: middle, radius: 2 * (long(ruin) + radius) }, told = (s: Edit): boolean => sparing([ruin], s).halls === true;
            must(told(spade) && !told(bite) && !told({ ...spade, ground: true }) && !told({ ...spade, at: beside(1.9 * radius) }), `not every spade leaves the stones of hall ${seed}, or one does that should not`);
            must(!told({ ...spade, radius: 3 * radius }) && !woken({ ...whole, hold: 0.35 }).includes(seed), `hall ${seed} is left hanging in the air where a whole land goes`);
            must(read(packed([sparing([ruin], spade)]), 0).halls === true, `what a spade leaves of hall ${seed} is not written down`);
            must(!meets(all, [spade], packed([ruin, whole]), 2, []).stand.some((r) => r.seed === seed), `hall ${seed} comes back in what somebody puts there after it was taken away`);
            must(meets(all, [spade], both, 2, []).stand.some((r) => r.seed === seed), `hall ${seed} counts as gone though it was only opened`);
            must(woken(bite, packed([bite])).join() === `${seed}`, `hall ${seed} stays closed once its first opening was taken back`);
        }
        must(least > 0, 'a hall comes out of the wood');
        must(deepIn(skeleton, [500, 0, 0]) < 0, 'there is wood far from the tree');
        return `${all.length} halls, ${Math.round(least)} m of wood round each at least`;
    });
    await check('Who stands on a loose rock or walks up to it feels it where it is', async () => {
        const eye: Vec3 = [RADIUS + 8, 0.4, 0.2], down: Vec3 = [-1, 0, 0], next = dice(3);
        let rays = 0, points = 0, worst = 0;
        for (let turn = 0; turn < 60; turn++) {
            const size = 1 + 5 * next(), middle: Vec3 = [RADIUS + 2 * next(), 4 * (next() - 0.5), 4 * (next() - 0.5)], cube = cubeOf(middle, 1.1 * size, (p) => gap(p, middle) - size);
            const rock: Rock = { middle, reach: 1.03 * size, step: cube.step, far: (p) => cube.at(...p), out: (p) => cube.out(...p) };
            const from: Feet = { at: eye, down }, heights = new Float32Array(26).fill(-8), probes = new Float32Array(39 * 5), where = Array.from({ length: 39 }, (): Vec3 => [RADIUS + 9 * next(), 14 * (next() - 0.5), 14 * (next() - 0.5)]);
            heights[25] = 1e9;
            where.forEach((p, k) => { probes.set([1, 0, 0, p[0] - RADIUS], k * 4); probes[39 * 4 + k] = RADIUS - p[0]; });
            feel([rock], from, eye, where, heights, probes);
            for (let i = 0; i < 25; i++) {
                const a = 0.25 * (i % 5 - 2), b = 0.25 * (Math.floor(i / 5) - 2);
                // The sides of the grid lie along two axes of the world here, but which way round is feet.wgsl's to say: the ball decides by its distance only, so the best of the eight fits.
                const tops = [[a, b], [-a, b], [a, -b], [-a, -b], [b, a], [-b, a], [b, -a], [-b, -a]].map(([u, v]) => { const d = size ** 2 - (eye[1] + u! - middle[1]) ** 2 - (eye[2] + v! - middle[2]) ** 2; return Math.max(-8, d > 0 ? middle[0] + Math.sqrt(d) - eye[0] : -8); });
                const off = Math.min(...tops.map((top) => Math.abs(top - heights[i]!)));
                must(gap(eye, middle) < size || off < 0.6 * cube.step, `the ground is felt ${off.toFixed(2)} m beside the rock`);
                rays++;
            }
            where.forEach((p, k) => {
                const ball = gap(p, middle) - size, far = Math.min(ball, p[0] - RADIUS), told = probes[k * 4 + 3]!;
                must(told < far + 0.3 * cube.step && told > far - 0.12 * size, `${told.toFixed(2)} m to the nearest rock, and it is ${far.toFixed(2)} m`);
                worst = Math.max(worst, Math.abs(told - far));
                if (told < 0.8 * cube.step && ball < p[0] - RADIUS - 0.2) must(dot([probes[k * 4]!, probes[k * 4 + 1]!, probes[k * 4 + 2]!], unit(minus(p, middle))) > 0.97 || gap(p, middle) < 0.5 * size, 'the way out of the rock is another');
                points++;
            });
        }
        must(!Number.isFinite(hit({ middle: [0, 0, 0], reach: 1, step: 0.1, far: () => 1, out: () => null }, [5, 3, 0], [-1, 0, 0], 99)), 'a rock was hit beside which the way leads');
        return `${rays} rays and ${points} places, ${worst.toFixed(2)} m off at most`;
    });
}
