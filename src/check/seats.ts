/**
 * WHY: that no stone hovers. Each is set on the ground as it was one level before the stone's own, and the ground goes on changing after that: a block of rock that lay back under a stone, or a joint that
 * opened there, left it 30 cm up in the air with its shadow apart from it. The older check looks at small stones that have a shape of their own still. This one takes every stone from a few centimetres to a
 * few metres round the eye, long after most of them became ground, and marches the finished ground as it is drawn from under its foot downwards. See check-seats.wgsl. And that what lies on the ground, the sand, does not lie on
 * the stones as well.
 */
import type { Vec3 } from '../camera.ts';
import { constant } from '../gpu/layout.ts';
import { bind, computeProgram, shaderText } from '../gpu/programs.ts';
import { unit } from '../vectors.ts';
import { PLACES } from '../world/places.ts';
import type { Tools } from './light.ts';


const EACH = constant(shaderText('check-seats'), 'PLACES'), SEAT = 8 + 4 * EACH, MOST = 6000;
const FAR = 30, LEAST = 0.04;       // metres: from the eye, and how small a stone counts
const DOWN = [0.15, 0.3, 0.6, 1.2, 2.4];
const LARGE = 0.25, SET_BEFORE = 20;        // metres: a boulder; and the last class that is set down before sand has any waves
const SANDY: Vec3 = [0.5128429532051086, 0.5354831218719482, -0.6710063815116882];       // boulders in the open sand; `desert` of the places is mostly rock
interface Seat { middle: Vec3; r: number; up: Vec3; size: number; around: Vec3[] }
interface Hovering { stones: number; hover: number; widest: number; most: string }

export async function seatChecks(t: Tools & { truthAt(places: Vec3[]): Promise<{ metres: number; known: boolean; level: number }[]> }): Promise<void> {
    const { gpu, renderer, ground, check, must, read, stand, settle, truthAt } = t, { device } = gpu;
    const seats = async (lift: number, upper = false): Promise<Seat[]> => {
        const { STORAGE, COPY_SRC, COPY_DST, UNIFORM } = GPUBufferUsage, program = await computeProgram(gpu, 'check-seats');
        const asked = device.createBuffer({ size: 16, usage: UNIFORM | COPY_DST }), told = device.createBuffer({ size: 16 + MOST * SEAT * 4, usage: STORAGE | COPY_SRC });
        device.queue.writeBuffer(asked, 0, new Float32Array([FAR, lift, upper ? LARGE : LEAST, upper ? 1 : 0]));
        const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
        pass.setPipeline(program);
        pass.setBindGroup(0, bind(gpu, program, renderer.uniform, ground.ground!.nodes, ground.ground!.stock, ground.rockFigures, asked, told));
        pass.dispatchWorkgroups(Math.ceil(ground.pageCount / 8 / 64));
        pass.end();
        device.queue.submit([encoder.finish()]);
        const bytes = await read(told), count = new Uint32Array(bytes)[0]!, f = new Float32Array(bytes);
        asked.destroy(); told.destroy();
        const three = (o: number): Vec3 => [f[o]!, f[o + 1]!, f[o + 2]!];
        return Array.from({ length: Math.min(count, MOST) }, (_, i) => {
            const o = 4 + i * SEAT;
            return { middle: three(o), r: f[o + 3]!, up: three(o + 4), size: f[o + 7]!, around: Array.from({ length: EACH }, (_, k) => three(o + 8 + 4 * k)) };
        });
    };
    const look = async (lift: number): Promise<Hovering> => {
        const all = await seats(lift);
        const below = (s: Seat, by: number): Vec3 => s.around[0]!.map((v, k) => v - s.up[k]! * by * s.r) as Vec3;
        const places = all.flatMap((s) => [s.middle, ...s.around, ...DOWN.map((by) => below(s, by))]), step = 1 + EACH + DOWN.length;
        const off = places.length ? await truthAt(places) : [], r: Hovering = { stones: 0, hover: 0, widest: 0, most: '' };
        all.forEach((s, i) => {
            const own = off.slice(i * step, (i + 1) * step);
            // Drawn at all, and finer than itself: some are left out for lying in a larger one. A lifted one is none of the ground's, so for those only the places count.
            if (!own.every((v) => v.known) || own[0]!.level < s.size + 1 || (lift === 0 && own[0]!.metres > -0.2 * s.r)) return;
            r.stones++;
            if (Math.min(...own.slice(1, 1 + EACH).map((v) => v.metres)) < 0.04 * s.r) return;
            r.hover++;
            const under = own.slice(1 + EACH).findIndex((v) => v.metres < 0), gap = (under < 0 ? 9 : DOWN[under]!) * s.r;
            if (gap > r.widest) { r.widest = gap; r.most = `one of ${(200 * s.r).toFixed(0)} cm, ${Math.hypot(...s.middle).toFixed(0)} m away, ${gap.toFixed(2)} m over the ground`; }
        });
        return r;
    };
    await check('Every stone sits on the finished ground', async () => {
        const said: string[] = [];
        let stones = 0, hover = 0, lifted = 1;
        try {
            renderer.resize(1600, 900);
            for (const place of ['limestone', 'granite', 'gneiss', 'slate', 'cliff'] as (keyof typeof PLACES)[]) {
                await stand(PLACES[place].at as Vec3, 1.7, 0.4, -0.3);
                await settle();
                const seen = await look(0);
                stones += seen.stones; hover += seen.hover;
                said.push(`${place}: ${seen.hover} of ${seen.stones} hover${seen.hover ? `, the worst ${seen.most}` : ''}`);
                if (place === 'limestone') { const up = await look(2.5); lifted = up.hover / Math.max(up.stones, 1); }
            }
        } finally { renderer.resize(800, 450); }
        const text = `${said.join('; ')}; lifted by more than themselves ${(100 * lifted).toFixed(0)} % do`;
        // One in two hundred may stand on the rim of a cleft that is wider than it is.
        must(stones > 500 && hover <= 0.005 * stones && lifted > 0.6, text);
        return text;
    });

    // Sand lies on the ground and not on what sticks out of it. The parent of a brick has boulders in it as ground, so what is drawn on ground was drawn on them too: ripples ran up their sides and over
    // the top. The same places on them are asked with the wind's ripples and without; and places on the sand between, where they must make a difference.
    await check('The ripples of the sand end at the stones', async () => {
        const rule = ground.rocks(), said: string[] = [];
        const most = (all: number[], part: number): number => all.sort((a, b) => a - b)[Math.floor(part * (all.length - 1))] ?? NaN;
        const up = unit(SANDY), east = unit([up[2], 0, -up[0]]), north: Vec3 = [up[1] * east[2] - up[2] * east[1], up[2] * east[0] - up[0] * east[2], up[0] * east[1] - up[1] * east[0]];
        try {
            renderer.resize(1600, 900);
            await stand(SANDY, 1.7, 1.75, -0.3);
            ground.rocks({ ripples: 0 });
            await settle();
            const stones = (await seats(0, true)).filter((s) => s.size <= SET_BEFORE), on = stones.flatMap((s) => s.around.slice(0, 7));
            // The sand: down to it from the height of the eye.
            let sand = Array.from({ length: 900 }, (_, i) => { const a = 0.4 * (i % 30 - 14.5), b = 0.4 * (Math.floor(i / 30) - 14.5); return up.map((v, k) => -1.2 * v + a * east[k]! + b * north[k]!) as Vec3; });
            for (let k = 0; k < 12; k++) { const off = await truthAt(sand); sand = sand.map((p, i) => p.map((v, c) => v - 0.9 * off[i]!.metres * up[c]!) as Vec3); }
            const was = await truthAt([...on, ...sand]);
            ground.rocks({ ripples: 1 });
            await settle();
            const is = await truthAt([...on, ...sand]);
            const moved = (from: number, to: number): number[] => was.slice(from, to).map((w, i) => ({ w, v: is[from + i]! })).filter(({ w, v }) => w.known && v.known && Math.min(w.level, v.level) >= 24 && Math.abs(w.metres) < 0.03).map(({ w, v }) => Math.abs(w.metres - v.metres));
            const a = moved(0, on.length), b = moved(on.length, was.length), stone = most(a, 0.95), between = most(b, 0.75);
            said.push(`${stones.length} boulders, ${a.length} places on them: the ripples move 19 in 20 of those by less than ${(1000 * stone).toFixed(1)} mm; ${b.length} on the sand, one in four by more than ${(1000 * between).toFixed(1)} mm`);
            must(a.length > 40 && b.length > 200 && stone < 0.0015 && between > 0.004, said.join('; '));
        } finally { ground.rocks(rule); renderer.resize(800, 450); }
        return said.join('; ');
    });
}
