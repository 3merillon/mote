/**
 * WHY: the air has to hold for a world in any state (docs/air-plan.md), and nobody can fly through all of them by hand. How it is worked out is held against the slow way (check-air.wgsl), along flights from space
 * through the middle and out again: an error that is small everywhere is also a step that nobody sees. And how much land is left, which all of it hangs on, against holes whose size is known.
 */
import { GasShade } from '../gpu/gas-shade.ts';
import { Air, HAZE, airBox, exposureFor, hazeRange } from '../gpu/air.ts';
import type { Gpu } from '../gpu/device.ts';
import { Records, constant, structLayout } from '../gpu/layout.ts';
import { COMMON, bind, computeProgram, shaderText } from '../gpu/programs.ts';
import type { Vec3 } from '../camera.ts';
import { cross, dot, plus, times, unit } from '../vectors.ts';
import { Settling, WHOLE, gasOf, holdOf, type Gas } from '../world/gas.ts';
import { greatOnes } from '../world/great.ts';
import { LitGas } from '../world/lit-gas.ts';
import { packed, type Edit } from '../world/shapes.ts';
import { WRECKS, wreckPlace } from '../world/wrecks.ts';
import type { Check } from './hands.ts';
import { must, percent, read } from './tools.ts';

const text = shaderText('check-air'), PLACES = constant(text, 'PLACES'), WAYS = constant(text, 'WAYS');
/** Shares of the land that are missing. */
const STATES = [0, 0.02, 0.2, 0.6, 0.98, 1];

/** The largest and the middle one of all but one in fifty. */
const spread = (list: number[]): [number, number, number] => { list.sort((a, b) => a - b); return [list[list.length >> 1]!, list[Math.floor(0.98 * (list.length - 1))]!, list.at(-1)!]; };

export async function airHolds(gpu: Gpu): Promise<string> {
    const { device } = gpu, record = new Records(structLayout(COMMON, 'Frame'));
    const frame = device.createBuffer({ size: record.bytes.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const told = device.createBuffer({ size: 32 * PLACES * WAYS, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }), smooth = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const [suns, ...looks] = await Promise.all(['suns', 'flights', 'crossings'].map((entry) => computeProgram(gpu, 'check-air', { entry })));
    const said: string[] = [];
    let good = true;
    for (const gone of STATES) {
        const air = new Air(gpu);
        const open = gpu.device.createTexture({ label: 'no probes', size: [1, 1, 1], dimension: '3d', format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });     // the frame has no VOLUME_SKY, so nobody asks them
        await air.load(frame, open.createView());
        air.follow(holdOf(gone), 0);
        for (const [name, value] of Object.entries(air.settling.gas)) record.set(name, value as number);
        record.set('haze', 1); record.set('great_count', 1); record.set('sun', unit([0.35, 0.9, 0.25])); record.set('middle', [0, -2e7, 0]); record.set('high', 13629);
        device.queue.writeBuffer(frame, 0, record.bytes);
        const answers = async (program: GPUComputePipeline, x: number, y: number): Promise<Float32Array> => {
            const encoder = device.createCommandEncoder();
            air.draw(encoder, frame, 'check', [0, 2e7, 0], 13629, [0.35, 0.9, 0.25], true, null, (label) => ({ label }));
            const pass = encoder.beginComputePass();
            pass.setPipeline(program);
            pass.setBindGroup(0, bind(gpu, program, frame, told, air.looks[0]!, smooth));
            pass.dispatchWorkgroups(x, y);
            pass.end();
            device.queue.submit([encoder.finish()]);
            return new Float32Array(await read(gpu, told));
        };
        const sun: number[] = [];
        const all = await answers(suns!, PLACES * WAYS / 8, 1);
        for (let k = 0; k < PLACES * WAYS; k++) sun.push(Math.max(...[0, 1, 2].map((c) => Math.abs(all[8 * k + c]! - all[8 * k + 4 + c]!))));
        const s = spread(sun);
        good &&= s[1] < LIMITS.sun;
        said.push(`${percent(gone, 0)} of the land gone: sun ${s.map((v) => percent(v)).join(' ')}`);
        for (const [k, name] of ['far', 'through the sea'].entries()) {
            const { light, left, jumps } = compared(await answers(looks[k]!, PLACES / 8, WAYS)), l = spread(light), t = spread(left), j = spread(jumps);
            good &&= light.length > PLACES && l[1] < LIMITS.light && t[1] < LIMITS.left && j[1] < LIMITS.jump;
            said.push(`${name}: light ${l.map((v) => percent(v)).join(' ')}, left ${t.map((v) => percent(v)).join(' ')}, from one place to the next ${j.map((v) => percent(v, 2)).join(' ')}`);
        }
    }
    frame.destroy(); told.destroy();
    const report = `off by, in the middle, for all but one in fifty and at most: ${said.join('; ')}`;
    must(good, report);
    return report;
}
/** The haze over open land at noon for an eye that no probe is asked for, for one that sees the whole sky, and for one that sees none: the same, and nothing at all (air-shelter.wgsl). */
export async function airSheltered(gpu: Gpu): Promise<string> {
    const { device } = gpu, record = new Records(structLayout(COMMON, 'Frame')), high = 0.4, [near, far] = hazeRange(high), [wide, tall, steps] = HAZE;
    const frame = device.createBuffer({ size: record.bytes.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }), told = device.createBuffer({ size: 16 * wide * steps, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const program = await computeProgram(gpu, 'check-air', { entry: 'hazed' });
    for (const [name, value] of Object.entries(gasOf(WHOLE))) record.set(name, value as number);
    for (const [name, value] of Object.entries({ haze: 1, high, haze_near: near, haze_far: far, width: 16 * wide, height: 16 * tall, focal: 12 * wide, near: 0.1, right: [1, 0, 0], up: [0, 1, 0], ahead: [0, 0, 1], sun: unit([0.3, 0.8, 0.5]), middle: [0, -WORLD - 1000 * high, 0] })) record.set(name, value);
    const light = async (flags: number, open: number): Promise<Float32Array> => {
        const probes = device.createTexture({ label: 'probes that agree', size: [1, 1, 1], dimension: '3d', format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
        device.queue.writeTexture({ texture: probes }, new Uint8Array(4).fill(open), {}, [1, 1, 1]);
        const air = new Air(gpu);
        await air.load(frame, probes.createView());
        record.set('flags', flags);
        device.queue.writeBuffer(frame, 0, record.bytes);
        const encoder = device.createCommandEncoder();
        air.draw(encoder, frame, 'check', [0, WORLD + 1000 * high, 0], high, [0.3, 0.8, 0.5], true, null, (label) => ({ label }));
        const pass = encoder.beginComputePass();
        pass.setPipeline(program);
        pass.setBindGroup(0, bind(gpu, program, null, told, null, null, air.looks[3]!));
        pass.dispatchWorkgroups(wide / 8, steps / 8);
        pass.end();
        device.queue.submit([encoder.finish()]);
        return new Float32Array(await read(gpu, told));
    };
    const asks = constant(COMMON, 'VOLUME_SKY'), plain = await light(0, 0), open = await light(asks, 255), shut = await light(asks, 0);
    // So far no light may come in at all; behind that the probes stand too far apart, and the air is as it always is.
    const blind = 0.6 * constant(shaderText('air-shelter'), 'SHELTER_FAR') / KM;
    let other = 0, most = 0, left = 0, there = 0, beyond = 0;
    for (let k = 0; k < steps; k++) for (let x = 0; x < wide; x++) for (let c = 0; c < 3; c++) {
        const i = 4 * (k * wide + x) + c, away = near + (far - near) * ((k + 1) / steps) ** 2;
        other = Math.max(other, Math.abs(open[i]! - plain[i]!));
        most = Math.max(most, plain[i]!);
        if (away < blind) { left = Math.max(left, shut[i]!); there = Math.max(there, plain[i]!); }
        if (k === steps - 1) beyond = Math.max(beyond, shut[i]!);
    }
    frame.destroy(); told.destroy();
    const report = `under the whole sky off by ${other.toFixed(6)} of ${most.toFixed(3)}; where no sky is seen ${left.toFixed(6)} of ${there.toFixed(3)} on the first ${blind} km, and ${beyond.toFixed(3)} with all behind them`;
    must(other === 0 && there > 0.05 && left === 0 && beyond > 0.05 && beyond < most, report);
    return report;
}
/** How far the few steps are off for each look, against the light of the slow sum, and how much that changes from one place on a flight to the next: that is what one would see as a jump. */
function compared(all: Float32Array): { light: number[]; left: number[]; jumps: number[] } {
    const light: number[] = [], left: number[] = [], jumps: number[] = [];
    for (let way = 0; way < WAYS; way++) {
        let before: number | null = null;
        for (let k = 0; k < PLACES; k++) {
            const at = 8 * (way * PLACES + k), of = (c: number): number => (all[at + c]! - all[at + 4 + c]!) / (Math.max(all[at + 4]!, all[at + 5]!, all[at + 6]!) + 0.01);
            if (all[at + 7] === 0) { before = null; continue; }
            light.push(Math.max(...[0, 1, 2].map((c) => Math.abs(of(c)))));
            left.push(Math.abs(all[at + 3]! - all[at + 7]!));
            if (before !== null) jumps.push(Math.abs(of(1) - before));
            before = of(1);
        }
    }
    return { light, left, jumps };
}
/** For all but one in fifty. */
const LIMITS = { sun: 0.005, light: 0.03, left: 0.012, jump: 0.003 };

const KM = 1000, WORLD = 6371 * KM;
/** The volume that two balls share, whose middles are `d` apart. */
const lens = (r: number, s: number, d: number): number => (d >= r + s ? 0 : d <= Math.abs(r - s) ? 4 / 3 * Math.PI * Math.min(r, s) ** 3
    : Math.PI * (r + s - d) ** 2 * (d * d + 2 * d * (r + s) - 3 * (r - s) ** 2) / (12 * d));
const gone = (...edits: Edit[]): number => 1 - greatOnes(packed(edits), edits.length).hold.land;
const hole = (far: number, radius: number, more: Partial<Edit> = {}): Edit => ({ at: [far * KM, 0, 0], radius: radius * KM, passing: true, ...more });

export async function airChecks(check: Check): Promise<void> {
    await check('The air of a whole world is what it was, and changes by and by', async () => {
        const whole = gasOf(WHOLE), was = { air_tall: 1, air_much: 1, air_sag: 14, air_out: 6371, air_top: 100, air_land: 1 };
        for (const [name, value] of Object.entries(was)) must(Math.abs(whole[name as keyof Gas] - value) < 1e-9, `${name} is ${whole[name as keyof Gas]} and not ${value}`);
        const air = new Settling();
        air.follow(WHOLE, 0.016);
        must(air.version === 0, 'a whole world makes its tables twice');
        // All land goes at once, and comes back.
        let most = 0, frames = 0;
        for (const to of [holdOf(1), WHOLE]) {
            for (let on = true; on && frames < 2000; frames++) {
                const before = air.gas;
                on = air.follow(to, 1 / 60);
                most = Math.max(most, Math.abs(Math.log(air.gas.air_tall / before.air_tall)), Math.abs(air.gas.air_ball - before.air_ball));
            }
            must(JSON.stringify(air.gas) === JSON.stringify(gasOf(to)), 'it never comes to its end');
        }
        must(most < 0.06, `it grows by ${percent(most)} from one frame to the next`);
        return `all land goes and comes back in ${(frames / 60).toFixed(1)} s, by ${percent(most)} in a frame at most, in ${air.version} steps`;
    });
    await check('The air knows how much of a world is left', async () => {
        const of = (volume: number): number => volume / (4 / 3 * Math.PI * WORLD ** 3), said: string[] = [];
        const cases: [string, number, number][] = [
            ['nothing dug', gone(hole(6371, 1)), 0],
            ['a hole 200 km wide', gone(hole(6371, 100)), of(lens(WORLD, 100 * KM, WORLD))],
            ['the same twice', gone(hole(6371, 100), hole(6371, 100)), of(lens(WORLD, 100 * KM, WORLD))],
            ['filled again', gone(hole(6371, 100), hole(6371, 120, { ground: true })), 0],
            ['a crater 2,000 km wide', gone(hole(6371, 1000)), of(lens(WORLD, 1000 * KM, WORLD))],
            ['a crater 6,400 km wide', gone(hole(6900, 3200)), of(lens(WORLD, 3200 * KM, 6900 * KM))],
            ['all of it', gone(...WRECKS.nothing.shapes()), 1],
        ];
        let good = true;
        for (const [what, found, truth] of cases) {
            good &&= Math.abs(found - truth) <= Math.max(0.06 * truth, truth > 0.02 && truth < 1 ? 0.004 : 1e-12);
            said.push(`${what} ${found.toPrecision(3)} of ${truth.toPrecision(3)}`);
        }
        must(good, said.join(', '));
        return said.join(', ');
    });
    await check('The shade in the gas is made anew when land or sun has changed, and rests when nothing does', async () => {
        const gas = new GasShade(), sun: Vec3 = unit([0.3, 0.8, 0.5]);
        const made = (frames: number, lights: (k: number) => { sun?: Vec3; made?: number; dug?: number }): number[] => {
            const all: number[] = [];
            for (let k = 0; k < frames; k++) { gas.follow({ sun, made: 0, dug: 0, ...lights(k) }, 1 / 60); if (gas.due) all.push(k); gas.due = false; }
            return all;
        };
        const said: string[] = [], holds = (what: string, found: number[], good: boolean): void => { said.push(`${what}: ${found.length} times${good ? '' : `, in frames ${found.join(' ')}`}`); must(good, said.join('; ')); };
        const first = made(200, () => ({}));
        holds('200 frames of a new world', first, first.length === 1 && gas.shade === 1 && gas.turn === 1);
        const dug = made(200, (k) => ({ dug: 1, made: Math.min(k, 25) }));
        holds('somebody digs, and ground comes in for 25 frames', dug, dug[0] === 0 && dug.length === 4 && dug.at(-1)! >= 25 && gas.turn === 1);
        const flies = made(400, (k) => ({ dug: 1, made: 26 + k }));
        holds('400 frames of flight over new ground', flies, flies.length === 10);
        const day = made(600, (k) => ({ dug: 1, made: 425, sun: unit(plus(sun, k * 1e-4, [1, 0, 0])) }));
        holds('the sun turns by 0.06', day, day.length > 15 && day.length < 40);
        gas.follow({ sun: [1, 0, 0], made: 425, dug: 1 }, 1 / 60);
        const [right, up, ahead] = [0, 4, 8].map((k) => Array.from(gas.sides.slice(k, k + 3)) as unknown as Vec3) as [Vec3, Vec3, Vec3];
        must(gas.due && gas.was < 0 && gas.turn === 1, 'after a leap of the sun the old shade is still seen');
        must(Math.abs(dot(right, up)) + Math.abs(dot(right, ahead)) + Math.abs(dot(up, ahead)) < 1e-18 && ahead[0] > 0 && Math.abs(Math.hypot(...right) - Math.hypot(...up)) < 1e-12, 'its axes do not stand square to each other');
        gas.follow(null, 1 / 60);
        must(gas.shade === 0 && !gas.due, 'a whole world still has some');
        return said.join('; ');
    });
    await check('The picture of what rock lets in holds all of the air on the screen', async () => {
        let places = 0, least = 1, seed = 5;
        const some = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; }, way = (): Vec3 => unit([some(), some(), some()]);
        for (let k = 0; k < 400; k++) {
            const away = WORLD * (0.2 + 12 * Math.abs(some()) ** 2), eye = times(way(), away), ahead = unit(plus(times(eye, -1 / away), 0.7, way())), right = unit(cross(ahead, way())), up = cross(right, ahead);
            const size = [1920, 1080] as const, focal = 1300, shift = [0.4, -0.3], top = 100 + 250 * (1 + some()), [x, y, wide, tall] = airBox(eye, { right, up, ahead }, focal, size, shift, top) as [number, number, number, number];
            least = Math.min(least, wide * tall);
            for (let i = 0; i < 300; i++) {
                const p = plus(times(way(), WORLD + top * KM), -1, eye), z = dot(p, ahead);
                if (z <= 0) continue;
                const u = (size[0] / 2 + shift[0]! + focal * dot(p, right) / z) / size[0], v = (size[1] / 2 + shift[1]! - focal * dot(p, up) / z) / size[1];
                if (u < 0 || u > 1 || v < 0 || v > 1) continue;
                places++;
                must(u >= x - 1e-9 && u <= x + wide + 1e-9 && v >= y - 1e-9 && v <= y + tall + 1e-9, `air at ${u.toFixed(3)} ${v.toFixed(3)} lies outside ${[x, y, wide, tall].map((n) => n.toFixed(3))}`);
            }
        }
        must(places > 10000 && least < 0.1, `${places} places, the smallest part of a screen ${least}`);
        return `${places} places, from the whole screen down to ${percent(least)} of it`;
    });
    await check('The eye gets used to sun that comes through a broken world, and to no other', async () => {
        const at = (edits: Edit[], eye: Vec3, sun: Vec3): number => greatOnes(packed(edits), edits.length).sunAt(eye, unit(sun)), front = (km: number): Vec3 => wreckPlace([km, 0, 0]);
        const far = [hole(6371, 60)], cases: [string, number, number][] = [
            ['dusk, and one hole on the other side of the world', at(far, [-6420 * KM, 0, 0], [0, 1, 0]), 0],
            ['noon there', at(far, [-6420 * KM, 0, 0], [-1, 0, 0]), 0],
            ['midnight there', at(far, [-6420 * KM, 0, 0], [1, 0, 0]), 0],
            ['nothing left, dusk', at(WRECKS.nothing.shapes(), [-6420 * KM, 0, 0], [0, 1, 0]), 1],
            ['nothing left, midnight', at(WRECKS.nothing.shapes(), [-6420 * KM, 0, 0], [1, 0, 0]), 1],
            ['the middle of a shaft, the sun along it', at(WRECKS.shaft.shapes(), [0, 0, 0], front(1)), 1],
            ['and across it', at(WRECKS.shaft.shapes(), [0, 0, 0], wreckPlace([0, 1, 0])), 0],
            ['in a shell, the sun in its window', at(WRECKS.shell.shapes(), front(-2000), front(1)), 1],
            ['and behind it', at(WRECKS.shell.shapes(), front(-2000), front(-1)), 0],
        ], said = cases.map(([what, found, truth]) => `${what} ${found.toFixed(2)} of ${truth}`);
        must(cases.every(([, found, truth]) => found === truth), said.join(', '));
        return said.join(', ');
    });
    await check('At night the eye goes by the lit gas it sees, and is as it was where there is none', async () => {
        const crater = WRECKS.crater.shapes(), rim = wreckPlace([5642.7, 2975.1, 0]), high = Math.hypot(...rim) / 1000 - 6371, up = unit(rim), night = unit(wreckPlace([-0.5951, -1.4442, 0.6]));
        const open = (edits: Edit[], eye: Vec3, sun: Vec3): { gas: number; again: number; exposure: number } => {
            const greats = greatOnes(packed(edits), edits.length), lit = new LitGas(), gas = lit.whole(greats, eye, sun);
            return { gas, again: lit.whole(greats, eye, sun), exposure: exposureFor(dot(unit(eye), sun), high, 0, gas) };
        };
        const over = open(crater, rim, night), midnight = open(crater, times(up, -Math.hypot(...rim)), up), whole = open([], rim, night), plain = exposureFor(dot(up, night), high);
        const said = `day behind a crater, from its rim at night: gas ${over.gas.toFixed(3)}, exposure ${over.exposure.toFixed(1)}, where a whole world has ${plain.toFixed(1)}; asked again ${over.again.toFixed(3)}; with land under the eye all round: gas ${midnight.gas.toFixed(3)}, exposure ${midnight.exposure.toFixed(1)}; whole world: gas ${whole.gas.toFixed(3)}`;
        must(over.exposure > 4 && over.exposure < 12 && over.again === over.gas && midnight.gas === 0 && whole.gas === 0 && Math.abs(whole.exposure - plain) < 1e-6 && plain > 29, said);
        return said;
    });
}
