/**
 * WHY: a stone from the sky has to come down on the ground that is there, wherever that is, and its rim has to lie on that ground. Rims stood in the air over valleys and lay buried in hills while their height was guessed.
 * First on lands that anybody can draw, without a card, and then in the mountains.
 */
import type { Vec3 } from '../camera.ts';
import type { Met, Strike } from '../gpu/strikes.ts';
import { RADIUS } from '../world/ground.ts';
import { crater, farOf, widthOf, type Land, type Stone } from '../world/impacts.ts';
import { howFar, openHoles } from '../world/old-holes.ts';
import { VISITS, placeOf } from '../world/places.ts';
import { packed, read, type Edit } from '../world/shapes.ts';
import { Shower, rain } from '../world/shower.ts';
import { cross, dot, minus, plus, square, times, unit } from '../vectors.ts';
import type { Check } from './hands.ts';
import { picture } from './exact.ts';
import { Followed, type Tools } from './light.ts';
import { dice, must } from './tools.ts';

/** Lands of one's own: how high, by where one stands, in radii of the crater that comes. */
const LANDS: Record<string, (x: number, y: number) => number> = {
    level: () => 0, slope: (x) => 0.5 * x, knob: (x, y) => 0.5 * Math.exp(-3 * (x * x + y * y)) - 0.5, valley: (_x, y) => Math.min(1.2, y * y), cliff: (x) => (x > 0.3 ? 1.5 : 0),
    // It falls into the side of an old hole, of its own size and of one three times as large.
    hole: (x, y) => -0.5 * Math.max(0, 1 - ((x - 0.8) ** 2 + y * y)), 'great hole': (x, y) => -1.4 * Math.max(0, 1 - ((x - 2.4) ** 2 + y * y) / 9),
};
const WAYS: Record<string, { way: Vec3; pace: number }> = { 'straight down': { way: [-1, 0, 0], pace: 1 }, slanting: { way: unit([-1, 1.2, 0]), pace: 1 }, grazing: { way: unit([-0.2, 1, 0]), pace: 1.4 } };

/** How much higher the ground is in the end than it was, `x` and `y` radii of the crater away from its middle, in radii: `high` is the land, and up is the first axis. */
function grown({ at, up, side, wide }: Land, high: (x: number, y: number) => number, shapes: readonly Edit[], x: number, y: number): number {
    const was = wide * (high(x, y) - high(0, 0)), other = cross(up, side), into = (s: Edit, p: Vec3): boolean => howFar({ at: s.at, to: s.to ?? [0, 0, 0], radius: s.radius, end: s.end ?? s.radius }, p) < 1;
    let top = -9 * wide;
    for (let h = was - 2.5 * wide; h < was + 1.2 * wide; h += 0.01 * wide) {
        const p = plus(plus(plus(at, h, up), x * wide, side), y * wide, other);
        let solid = h < was;
        for (const s of shapes) if (into(s, p)) solid = s.ground === true;
        if (solid) top = h;
    }
    return (top - was) / wide;
}
/** A stone that comes down on such a land: where it does, and the land as the card would tell it. */
function lands(stone: Stone, high: (x: number, y: number) => number): Land {
    const at: Vec3 = [RADIUS, 0, 0], up: Vec3 = [1, 0, 0], side = square([0, 1, 0], up), wide = widthOf(stone, up), far = farOf(stone, up);
    return { at, up, side, wide, far, heights: [1, far / wide].flatMap((out) => Array.from({ length: 8 }, (_, k) => wide * (high(out * Math.cos(k * Math.PI / 4), out * Math.sin(k * Math.PI / 4)) - high(0, 0)))) };
}

export async function impactHands(check: Check): Promise<void> {
    await check('A crater lies on the land that a stone meets, and its rim is higher where it was thrown', async () => {
        const said: string[] = [];
        for (const [land, high] of Object.entries(LANDS)) for (const [how, { way, pace }] of Object.entries(WAYS)) {
            const stone: Stone = { way, pace, size: 5 }, land_ = lands(stone, high), shapes = crater(stone, land_, () => 1);
            const line = Array.from({ length: 121 }, (_, k) => (k - 60) / 12), on = line.map((x) => grown(land_, high, shapes, x, 0)), across = line.map((y) => grown(land_, high, shapes, 0, y)), most = Math.max(...on, ...across), least = Math.min(...on, ...across);
            const behind = Math.max(...on.slice(0, 60)), ahead = Math.max(...on.slice(61)), name = `${land}, ${how}`;
            must(least < -0.2 && least > -2.2, `${name}: it is ${(-least).toFixed(2)} of its radius deep`);
            must(most < (land === 'level' ? 0.3 : land === 'slope' ? 0.36 : 0.55), `${name}: the ground stands ${most.toFixed(2)} of its radius higher than it did`);
            if (land === 'level') {
                must((behind > 0.03 || how === 'grazing') && ahead > 0.05, `${name}: the rim is ${behind.toFixed(2)} and ${ahead.toFixed(2)} high`);
                must(how === 'straight down' ? Math.abs(ahead - behind) < 0.04 : ahead > 1.3 * behind, `${name}: ${behind.toFixed(2)} behind and ${ahead.toFixed(2)} ahead`);
                const long = on.filter((v) => v < -0.02).length, broad = across.filter((v) => v < -0.02).length;
                must(how === 'grazing' ? long > 1.4 * broad : Math.abs(long - broad) < 4, `${name}: ${long} long, ${broad} broad`);
                said.push(`${how} ${behind.toFixed(2)} and ${ahead.toFixed(2)} high, ${(-least).toFixed(2)} deep`);
            }
        }
        return said.join('; ');
    });
    await check('An old hole beside a new crater stays open, and one in which something was heaped up is not dug again', async () => {
        const stone: Stone = { way: [-1, 0, 0], pace: 1, size: 5 }, level = lands(stone, () => 0), { at, up, side, wide } = level, said: string[] = [];
        /** One as large as that in times of the new one, and so far off, made by a stone too. */
        const hole = (size: number, off: number): Edit => ({ at: plus(plus(at, 0.8 * size * wide, up), off * wide, side), radius: 1.25 * size * wide, deep: -0.8 * size * wide, seed: 7 });
        const heap: Edit = { at: plus(plus(at, -0.3 * wide, up), 1.5 * wide, side), radius: 0.4 * wide, ground: true, seed: 8 };
        for (const [name, size, off, more, again] of [['beside', 1, 1.5, [], 1], ['larger', 2, 2.6, [], 1], ['small', 0.2, 1.3, [], 0], ['filled', 1, 1.5, [heap], 0], ['twice', 1, 1.5, [hole(1, 1.5)], 1], ['far off', 1, 4, [], 0]] as [string, number, number, Edit[], number][]) {
            const old = hole(size, off), land = (x: number, y: number): number => { const r2 = (1.25 * size) ** 2 - (x - off) ** 2 - y * y; return r2 > 0 ? Math.min(0, 0.8 * size - Math.sqrt(r2)) : 0; };
            const bytes = packed([old, ...more]), near = openHoles(Array.from({ length: 1 + more.length }, (_, k) => read(bytes, k)), up), found = lands(stone, land), shapes = crater(stone, found, () => 1, near), dug = shapes.filter((s) => s.seed === 7);
            must(dug.length === again, `${name}: it is dug again ${dug.length} times`);
            must(shapes.every((s) => s.passing === true), `${name}: some of what the stone does counts as a hand's own`);
            // On its floor and its walls nothing is left of the rim, and on the other side that is as high as on level land.
            const inside = Array.from({ length: 60 }, (_, k) => off + size * 0.9 * (k / 30 - 1)).filter((x) => x > 1), most = Math.max(...inside.map((x) => grown(found, land, shapes, x, 0))), rim = Math.max(...Array.from({ length: 24 }, (_, k) => grown(found, land, shapes, -1 - k / 24, 0)));
            if (again === 1) must(most < 0.03, `${name}: ${most.toFixed(2)} of a radius of ground lies in it`);
            must(rim > 0.08 && rim < 0.15, `${name}: the rim on the other side is ${rim.toFixed(2)} high`);
            said.push(`${name} ${most.toFixed(2)}, ${rim.toFixed(2)}`);
        }
        // On the floor of a large one the stone finds rock, and all of its colours go on from there.
        const floor = crater(stone, { ...level, at: plus(at, -0.45 * 3 * wide, up) }, () => 1, [read(packed([hole(3, 0)]), 0)]);
        must(floor.length === 2 && floor[0]!.stuff === 2 && Math.abs(floor[1]!.deep! - (0.45 * 3 - 0.8) * wide) < 0.02 * wide, `on the floor of a large one: ${JSON.stringify(floor)}`);
        return `what lies in it at most, and the rim on the other side: ${said.join('; ')}`;
    });
}

const HIGH = 60000, RAYS = 512;     // metres: from so far off they come
const MANY = 24, AWAY = 900;        // metres. The stones are twice as large as they would be there, or the smallest craters are finer than what is seen from so far
export async function impactChecks(tools: Tools): Promise<void> {
    const { gpu, renderer, ground, camera, check, settle, stand, idle } = tools, { edits } = ground;
    const asked = async (strikes: Strike[]): Promise<Met[]> => {
        let met: readonly Met[] | null = null;
        must(renderer.strikes.ask(strikes, (all) => { met = all; }), 'an answer is still to come');
        for (let k = 0; k < 2000 && !met; k++) { renderer.frame(camera.view(), null); await idle(); }
        return [...met ?? []];
    };
    try {
        // Some stones hit something in the air, up to hundreds of metres over the ground: the bricks up there are as large as that, and what is known of them is too coarse.
        await check('A ray from the sky meets the ground that is drawn, and nothing on its way', async () => {
            await stand(unit(placeOf('alps')!.at), 500, 0, -0.45);
            const from = camera.view().eye, over = unit(from), first = square([0, 1, 0], over);
            let all = 0, whole = 0, inFront = 0, never = 0, most = 0;
            for (let look = 0; look < 4; look++) {
                const angle = 2 * Math.PI * Math.max(0, look - 1) / 3, heading = plus(times(first, Math.cos(angle)), Math.sin(angle), cross(over, first));
                camera.look(from, plus(plus(from, 1, heading), -0.45, over));
                await settle();
                const places = async (): Promise<(readonly [Vec3, number])[]> => (await (await Followed.here(tools)).places()).filter((p) => p !== null);
                // Then with craters all over it: only then there was ground in the air, for large bricks up there were made again.
                if (look === 1) {
                    const there = await places(), next = dice(5);
                    for (let k = 0; k < 3; k++) edits.add(Array.from({ length: 20 }, () => {
                        const at = there[Math.floor(next() * there.length)]![0], up = unit(at), stone: Stone = { way: times(up, -1), size: 2 + 5 * next(), pace: 1 };
                        return crater(stone, { at, up, side: square([0, 1, 0], up), wide: widthOf(stone, up), far: farOf(stone, up), heights: new Float32Array(16) });
                    }).flat(), k > 0);
                    for (let k = 0; k < 4000 && edits.busy; k++) { renderer.frame(camera.view(), null); await idle(); }
                    await settle();
                }
                const drawn = await places(), some = Array.from({ length: RAYS }, (_, k) => drawn[Math.floor((k + 0.5) / RAYS * drawn.length)]![0]);
                const seen = await picture(gpu, renderer.smoothed!), { eye, ahead, right, up: top, fov } = camera.view(), focal = 0.5 * seen.height / Math.tan(fov / 2);
                for (let k = 0; k < some.length; k += 64) {
                    const lot = some.slice(k, k + 64).map((at, i): Strike => {
                        const up = unit(at), side = square([0, 1, 0], up), turn = 2.4 * (k + i), sky = unit(plus(plus(up, 0.7 * Math.cos(turn), side), 0.7 * Math.sin(turn), cross(up, side)));
                        return { from: plus(at, HIGH, sky), way: times(sky, -1), last: 1.5 * HIGH, wide: 1, far: 2, up, side };
                    });
                    (await asked(lot)).forEach(({ away }, i) => {
                        all++;
                        if (away < 0) { never++; return; }
                        if (Math.abs(away - HIGH) < 40) { whole++; return; }
                        // It ended somewhere else. There may be land in the way, but where one sees through that place there is none.
                        const off = minus(plus(lot[i]!.from, away, lot[i]!.way), eye), far = dot(off, ahead), x = Math.floor(seen.width / 2 + focal * dot(off, right) / far), y = Math.floor(seen.height / 2 - focal * dot(off, top) / far);
                        if (far < 10 || x < 0 || y < 0 || x >= seen.width || y >= seen.height) return;
                        const shown = renderer.deep / seen.light[(y * seen.width + x) * 4 + 3]!;
                        if (shown > 1.05 * far + 20) { inFront++; most = Math.max(most, shown - far); }
                    });
                }
            }
            const said = `of ${all} rays to places in the picture ${whole} end there, ${never} nowhere and ${inFront} in the air in front of it, by ${most.toFixed(0)} m at most`;
            must(whole > 0.8 * all && never + inFront === 0, said);
            return said;
        });
        await check('Every stone of a rain comes down on the ground that is there', async () => {
            const next = dice(11), up = unit(VISITS.alps.at);
            await stand(up, 700, 0, -0.9);
            const ahead = camera.view().ahead, flat = unit(plus(ahead, -dot(ahead, up), up)), side = cross(up, flat), eye = camera.view().eye;
            const place = (): Vec3 => plus(plus(eye, 0.9 * AWAY * (next() - 0.5), side), AWAY * (0.1 + 0.8 * next()), flat);
            const shower = new Shower(rain(MANY, 2 * AWAY, unit(plus(up, 0.7, side)), place, next), AWAY), fell: { at: Vec3; wide: number }[] = [];
            const before = new Map<number, number>();
            for (let k = 0; k < 6000 && !shower.over; k++) {
                const some = shower.step(1 / 60, edits.busy, renderer.strikes, (middle, reach) => edits.near(middle, reach));
                if (some.length > 0) edits.add(some, true);
                for (const m of shower.down.slice(fell.length)) { fell.push(m); before.set(fell.length - 1, m.high); }
                renderer.lines.all = shower.lines(eye);
                renderer.frame(camera.view(), null);
                await idle();
            }
            renderer.lines.all = [];
            await settle();
            must(fell.length >= 0.8 * MANY, `${fell.length} of ${MANY} stones came down`);
            // Those that nothing hit later: how deep their middle is, and how much higher the land round about.
            const alone = fell.map((f, k) => ({ ...f, k })).filter(({ at, wide, k }) => fell.every((o, i) => i <= k || Math.hypot(...minus(o.at, at)) > 2 * (o.wide + wide)));
            const looks = alone.map(({ at, wide }): Strike => { const off = unit(at); return { from: plus(at, 3 * wide, off), way: times(off, -1), last: 6 * wide, wide, far: 2 * wide, up: off, side: square([0, 1, 0], off) }; }), now = await asked(looks);
            const deep = now.map((m, i) => (m.away - 3 * alone[i]!.wide) / alone[i]!.wide), high = now.map((m, i) => (m.heights.subarray(0, 8).reduce((s, v) => s + v, 0) / 8 - (m.away - 3 * alone[i]!.wide) - before.get(alone[i]!.k)!) / alone[i]!.wide);
            const said = `${fell.length} of ${MANY} came down, ${alone.length} alone: ${Math.min(...deep).toFixed(2)} to ${Math.max(...deep).toFixed(2)} of their radius deep, the land round them ${Math.min(...high).toFixed(2)} to ${Math.max(...high).toFixed(2)} of it higher than it was`;
            must(alone.length > 5 && Math.min(...deep) > 0.15 && Math.max(...deep) < 0.9, said);
            must(Math.min(...high) > -0.25 && Math.max(...high) < 0.3, said);
            return said;
        });
    } finally {
        renderer.lines.all = [];
        ground.shaped(new ArrayBuffer(0));
        await settle();
    }
}
