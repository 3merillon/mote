/**
 * WHY: the checks of step 6. Shadows must fall where a ray to the sun says, and must neither lag behind the sun nor
 * swim or crawl while the eye moves. Points on the ground are remembered and the light on them is followed.
 */
import type { Camera, Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import { bind, computeProgram } from '../gpu/programs.ts';
import { chartHeights } from './chart.ts';
import { Day } from '../world/day.ts';
import type { Ground } from '../world/ground.ts';

export interface Tools {
    gpu: Gpu; renderer: Renderer; ground: Ground; camera: Camera;
    check(name: string, run: () => Promise<string>): Promise<void>;
    must(ok: boolean, otherwise: string): void;
    read(buffer: GPUBuffer, bytes?: number): Promise<ArrayBuffer>;
    settle(): Promise<void>;
    stand(place: Vec3, above: number, side: number, pitch: number): Promise<void>;
    idle(): Promise<unknown>;
    /** The rock that leans out, and a place below it, by direction, metres away and metres lower. */
    leaning: Vec3;
    under(turn: number, away: number, lower: number): Vec3;
}

const APART = 8;        // check-shade.wgsl
const PLACE: Vec3 = [0.2, 0.6, -0.8];

/** Points on the ground, and what they see of the sun and the sky. */
class Followed {
    private readonly t: Tools;
    private readonly points: GPUBuffer;
    private readonly answers: GPUBuffer;
    private readonly programs: Record<'remember' | 'ask' | 'march_there' | 'march_all' | 'buried', GPUComputePipeline>;

    private constructor(t: Tools, programs: Followed['programs']) {
        this.t = t;
        this.programs = programs;
        const count = Math.floor(t.renderer.width / APART) * Math.floor(t.renderer.height / APART);
        const { STORAGE, COPY_SRC } = GPUBufferUsage;
        this.points = t.gpu.device.createBuffer({ size: count * 48, usage: STORAGE });
        this.answers = t.gpu.device.createBuffer({ size: count * 16, usage: STORAGE | COPY_SRC });
    }

    static async here(t: Tools): Promise<Followed> {
        const make = (entry: string): Promise<GPUComputePipeline> => computeProgram(t.gpu, 'check-shade', { entry });
        const [remember, ask, march_there, march_all, buried] = await Promise.all([make('remember'), make('ask'), make('march_there'), make('march_all'), make('buried')]);
        const f = new Followed(t, { remember, ask, march_there, march_all, buried });
        const { renderer } = t;
        f.run('remember', [renderer.uniform, ...Array<null>(9).fill(null), renderer.smoothed!.createView(), renderer.offsets!.createView(), f.points],
            Math.ceil(renderer.width / APART / 8), Math.ceil(renderer.height / APART / 8));
        return f;
    }

    private run(name: keyof Followed['programs'], things: (GPUBuffer | GPUTextureView | GPUSampler | null)[], x: number, y = 1): void {
        const { gpu } = this.t;
        const encoder = gpu.device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(this.programs[name]);
        pass.setBindGroup(0, bind(gpu, this.programs[name], ...things));
        pass.dispatchWorkgroups(x, y);
        pass.end();
        gpu.device.queue.submit([encoder.finish()]);
    }

    /** Four numbers a point: how much of the sun is free, the same by a ray, the share of sky, the same by rays. -1: no ground. */
    async ask(ray = false): Promise<Float32Array> {
        const { renderer, ground, read } = this.t;
        const { nodes, field } = ground.ground!;
        const size = Math.ceil(this.points.size / 48 / 64);
        this.run('ask', [renderer.uniform, null, null, ...renderer.charts.looks, null, null, this.points, this.answers], size);
        if (ray) this.run('march_there', [renderer.uniform, nodes, field, ...Array<null>(9).fill(null), this.points, this.answers], size);
        return new Float32Array(await read(this.answers));
    }

    /** Share of sky by charts and by rays, for one point in eight. */
    async sky(): Promise<[number, number][]> {
        const { gpu, renderer, ground, idle } = this.t;
        const { nodes, field } = ground.ground!;
        const part = gpu.device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        for (let k = 0; k < 6; k++) {       // in parts, or the whole computer would wait for one long pass
            gpu.device.queue.writeBuffer(part, 0, new Uint32Array([k, 0, 0, 0]));
            this.run('march_all', [renderer.uniform, nodes, field, ...Array<null>(9).fill(null), this.points, this.answers, part], Math.ceil(this.points.size / 48 / 512));
            await idle();
        }
        const a = await this.ask();
        const pairs: [number, number][] = [];
        for (let i = 0; i < a.length; i += 32) if (a[i]! >= 0) pairs.push([a[i + 2]!, a[i + 3]!]);
        return pairs;
    }

    /** Four numbers a point: how buried the sky light took it to be, how many texels the chart's own top round it stands
     *  over it, that chart's level, the share of sky. -1: no ground. */
    async buried(): Promise<Float32Array> {
        const { renderer, read } = this.t;
        this.run('buried', [renderer.uniform, null, null, ...renderer.charts.looks, null, null, this.points, this.answers], Math.ceil(this.points.size / 48 / 64));
        return new Float32Array(await read(this.answers));
    }

    destroy(): void { this.points.destroy(); this.answers.destroy(); }
}

/** Differences of one of the numbers, sorted. */
function apart(a: Float32Array, b: Float32Array, k: number): number[] {
    const d: number[] = [];
    for (let i = 0; i < a.length; i += 4) if (a[i]! >= 0 && b[i]! >= 0) d.push(Math.abs(a[i + k]! - b[i + k]!));
    return d.sort((x, y) => x - y);
}
const at = (sorted: number[], share: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? NaN;
const percent = (v: number, digits = 1): string => `${(100 * v).toFixed(digits)} %`;

export async function lightChecks(t: Tools): Promise<void> {
    const { renderer, camera, check, must, settle, stand, idle } = t;
    const { look } = renderer;
    const before = { plain: look.plain, sun: look.sun };
    look.plain = false;
    const frames = async (n: number, each?: (i: number) => void): Promise<void> => {
        for (let i = 0; i < n; i++) { each?.(i); renderer.frame(camera.view(), null); await idle(); }
    };
    /** Every chart anew, for the sun and the eye as they are now. */
    const afresh = async (): Promise<void> => { renderer.charts.hurry = 99; await frames(8); renderer.charts.hurry = 0; };

    await check('Chart batches keep the highest splat inside and outside the shared square', () => chartHeights(t));
    await check('A sunlit roof casts no bounce on the wall below', async () => {
        const { device } = t.gpu;
        const program = await computeProgram(t.gpu, 'check-shade', { entry: 'bounce' });
        const patch = new Float32Array(32 * 32 * 4);
        // Three pairs of ground samples, one pair missing. A roof covers one sunny
        // sample, another sunny sample is itself high, and a roof alone has no glow.
        patch.set([0, 1, 1, -0.5], (15 * 32 + 18) * 4);
        patch.set([0, 1, 1, 0.25], (16 * 32 + 18) * 4);
        patch.set([0, 0, 0, 0.25], (15 * 32 + 13) * 4);
        patch.set([0, 1, 0, -0.5, 0, 1, 0.5, -0.5], (18 * 32 + 15) * 4);
        patch.set([0.25, 1, 1, -0.5, 0, 1, 0.25, -0.5], (13 * 32 + 15) * 4);
        const top = device.createTexture({ size: [32, 32], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
        const out = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        try {
            device.queue.writeTexture({ texture: top }, patch, { bytesPerRow: 32 * 16 }, [32, 32]);
            const encoder = device.createCommandEncoder();
            const pass = encoder.beginComputePass();
            const skip = Array<null>(6).fill(null);
            pass.setPipeline(program);
            pass.setBindGroup(0, bind(t.gpu, program, ...skip, top.createView({ dimension: '2d-array' }), ...skip, out));
            pass.dispatchWorkgroups(1);
            pass.end();
            device.queue.submit([encoder.finish()]);
            const got = new Float32Array(await t.read(out));
            // Each of the eight samples has equal weight. Four contribute below, six above.
            const expected = [1.75, 4, 3.75, 6];
            must(expected.every((n, i) => got[i]! * 8 === n), `glow and weight below and above were ${got}`);
            return 'four of eight samples below, six above';
        } finally {
            top.destroy();
            out.destroy();
        }
    });

    for (const [name, above, hours, pitch] of [['mountains in the evening', 700, 17.6, -0.2], ['hills in the evening', 60, 17.7, -0.25], ['a range from far up', 12000, 17.5, -0.6]] as const) {
        await check(`Shadows fall where rays to the sun say, ${name}`, async () => {
            renderer.resize(1600, 900);
            camera.heading = [0, 0, 1];   // stand turns from here, even after another check has turned the eye
            await stand(PLACE, above, 0.5, pitch);
            look.sun = new Day(PLACE, hours).sun;
            await settle();
            await frames(30);
            const f = await Followed.here(t);
            const a = await f.ask(true);
            f.destroy();
            let all = 0, shade = 0, soft = 0, lit = 0, dark = 0;
            for (let i = 0; i < a.length; i += 4) {
                if (a[i]! < 0) continue;
                all++;
                if (a[i + 1] === 0) shade++;
                if (a[i]! > 0.05 && a[i]! < 0.95) { soft++; continue; }
                if (a[i]! >= 0.95 && a[i + 1] === 0) lit++;
                if (a[i]! <= 0.05 && a[i + 1] === 1) dark++;
            }
            const report = `${all} points, ${percent(shade / all)} in shade, ${percent(soft / all)} at an edge; lit though a ray is blocked ${percent(lit / all, 2)}, dark though it is free ${percent(dark / all, 2)}`;
            // The march knows no loose stones, and near the ground in the evening those throw long shadows.
            must(all > 5000 && shade > 0.08 * all && shade < 0.95 * all && lit < 0.01 * all && dark < (above < 100 ? 0.06 : 0.02) * all, report);
            return report;
        });
    }

    for (const [name, look_at] of [
        ['standing among stones', () => stand(PLACE, 1.7, 0.5, -0.3)], ['a valley from 300 m up', () => stand([0.2, 0.6, -0.8], 300, 2.5, -0.4)],
        ['under the leaning rock, looking down', async () => { renderer.deep = 20; camera.look(t.under(0, 70, 45), t.under(0, 20, 80)); }],
        ['under the leaning rock', async () => { renderer.deep = 20; camera.look(t.under(5.5, 60, 50), t.leaning); }],
    ] as const) {
        await check(`Sky light matches rays in all directions, ${name}`, async () => {
            renderer.resize(1600, 900);
            // Each way the eye looks shows other stones, and the charts miss more of some than of others: among stones
            // one way alone was 1.0 to 3.0 points off. So the place is judged from four, never from whichever way the
            // check before happened to leave the eye looking.
            const ways: Vec3[] = name === 'standing among stones' ? [[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0]] : [[0, 0, 1]];
            const pairs: [number, number][] = [];
            for (const way of ways) {
                camera.heading = way;
                await look_at();
                await settle();
                await frames(60);
                const f = await Followed.here(t);
                pairs.push(...await f.sky());
                f.destroy();
            }
            const off = pairs.map(([a, b]) => Math.abs(a - b)).sort((x, y) => x - y);
            const mean = (k: 0 | 1): number => pairs.reduce((s, p) => s + p[k], 0) / pairs.length;
            const report = `${pairs.length} points; share of sky ${percent(mean(0))}, by rays ${percent(mean(1))}; off by ${percent(at(off, 0.5))} for the middle point, ${percent(at(off, 0.9))} for all but a tenth`;
            // Among stones at step 6 the charts matched the rays within half a point from all four ways. The quality pass after
            // it (coarse charts keep the upper surface across a rim, roofs are passed down, charts overlap less) ended light
            // bleeding into shade and cost about two points of sky among stones: 2.0 from the four together.
            const most = name.startsWith('under') ? 0.08 : name === 'standing among stones' ? 0.03 : 0.02;
            must(pairs.length > 500 && Math.abs(mean(0) - mean(1)) < most && at(off, 0.5) < (name.startsWith('under') ? 0.12 : 0.04), report);
            return report;
        });
    }

    // The owner's view of 2026-12-19: a boulder on snow in the afternoon, a few metres off. Each chart from above keeps a
    // boulder's top across every texel the boulder touches. Passed down to the next smaller chart as a roof, that roofed the
    // open snow beside it in the larger chart's squares, the sky light took the place for buried under the rock, and its
    // shade had a band of other light that ended in steps.
    await check('The shade of a boulder has no steps', async () => {
        renderer.resize(1600, 900);
        const eye: Vec3 = [3351607.084441035, 3249949.6645677104, -4341352.98141288];
        const heading: Vec3 = [0.7886880880841857, 0.007829883252727547, 0.6147436804411741];
        const up = Math.hypot(...eye), pitch = -0.5135;
        camera.look(eye, eye.map((v, k) => v + heading[k]! * Math.cos(pitch) + eye[k]! / up * Math.sin(pitch)) as Vec3);
        renderer.deep = 0.8;
        look.sun = [0.984286778758981, 0.17364817766693033, -0.0320288550095511];
        await settle();
        // A roof comes down one chart a frame. Drawn at the page's pace, how far it had come depended on the check before.
        await afresh();
        await frames(10);
        const f = await Followed.here(t);
        const a = await f.buried();
        f.destroy();
        let all = 0, buried = 0, open = 0;
        for (let i = 0; i < a.length; i += 4) {
            if (a[i]! < 0) continue;
            all++;
            if (a[i]! < 0.5) continue;
            buried++;
            if (a[i + 1]! < 3) open++;
        }
        const report = `${all} points, ${buried} taken for buried under a rock, ${open} of them with nothing over them in the chart from above`;
        must(all > 5000 && buried > 20 && open <= 0.02 * buried, report);
        return report;
    });

    const cases = [['walking', 1.7, 1.5, 16.5, 0.5], ['walking into the sun', 1.7, 1.5, 16.5, 3.5], ['flying low', 40, 40, 17, 0.5], ['flying high', 1500, 400, 17.5, 0.5]] as const;
    for (const [name, above, speed, hours, side] of cases) {
        await check(`Shadows stay put while the eye moves, ${name}`, async () => {
            renderer.resize(2560, 1440);
            camera.heading = [0, 0, 1];
            await stand(PLACE, above, side, -0.25);
            look.sun = new Day(PLACE, hours).sun;
            await settle();
            await frames(40);
            const f = await Followed.here(t);
            const steps: { sun: number[]; sky: number[] }[] = [];
            const first = await f.ask();
            let last = first;
            const path = new Float32Array(first.length);      // all the changes of a point, added up
            // The ground is held as it is. While it changes, stones slide in and new ones throw new shadows: that is the pop
            // meter's business. Here only what the light does itself is judged.
            const { prepare } = t.ground;
            t.ground.prepare = undefined;
            for (let i = 0; i < 120; i++) {
                camera.eye = camera.eye.map((v, k) => v + camera.heading[k]! * speed / 60) as Vec3;
                await frames(1);
                const now = await f.ask();
                steps.push({ sun: apart(last, now, 0), sky: apart(last, now, 2) });
                for (let k = 0; k < now.length; k += 4) for (const c of [0, 2]) path[k + c]! += Math.abs(now[k + c]! - last[k + c]!);
                last = now;
            }
            t.ground.prepare = prepare;
            f.destroy();
            const worst = (k: 'sun' | 'sky', share: number): number => Math.max(...steps.map((s) => at(s[k], share)));
            const whole = apart(first, last, 0), sky = apart(first, last, 2);
            // What is left when the way there is taken off: trembling. It is what the eye sees as crawling.
            const tremble = (c: 0 | 2): number[] => {
                const d: number[] = [];
                for (let k = 0; k < path.length; k += 4) if (first[k]! >= 0) d.push(path[k + c]! - Math.abs(last[k + c]! - first[k + c]!));
                return d.sort((x, y) => x - y);
            };
            const back = tremble(0), backSky = tremble(2);
            const report = `back and forth in 2 seconds: the mean point ${percent(back.reduce((x, y) => x + y, 0) / back.length, 2)}, 99 % under ${percent(at(back, 0.99))}, sky ${percent(backSky.reduce((x, y) => x + y, 0) / backSky.length, 2)} and ${percent(at(backSky, 0.99))}; in one frame the sun on 99 % of points changes by at most ${percent(worst('sun', 0.99))}, on 99.9 % by ${percent(worst('sun', 0.999))}, the sky by ${percent(worst('sky', 0.999))}; `
                + `after 2 seconds the mean point has changed by ${percent(whole.reduce((x, y) => x + y, 0) / whole.length, 2)} and ${percent(sky.reduce((x, y) => x + y, 0) / sky.length, 2)}`;
            // What is left is mostly the sky's change of detail: a stone that goes from one chart into the next, coarser one.
            const mean = (d: number[]): number => d.reduce((x, y) => x + y, 0) / d.length;
            must(whole.length > 10000 && mean(back) < 0.01 && at(back, 0.99) < 0.12 && mean(backSky) < 0.015 && at(backSky, 0.99) < 0.12, report);
            return report;
        });
    }

    // The ground is live here, as in the page: turning shows ground that was not made finely yet, and its stones come
    // with their shadows, which in the evening are long. They must grow in with the stones, not come all at once a few
    // seconds later. That new ground changes the light in all is the pop meter's business; here the steps are judged.
    await check('Shadows hold while the eye turns', async () => {
        renderer.resize(2560, 1440);          // the real size: in a small picture everything fits in the store
        camera.heading = [0, 0, 1];
        await stand(PLACE, 1.7, 0.5, -0.25);
        look.sun = new Day(PLACE, 17.5).sun;
        await settle();
        // Settled with the eye still, the store fills on for seconds once it moves: until it stops, the ground changes
        // whichever way the eye looks.
        for (let i = 0, full = -1; i < 40; i++) {
            await frames(30);
            if (t.ground.stats.waiting === 0 && t.ground.stats.full - full < 0.005) break;
            full = t.ground.stats.full;
        }
        const f = await Followed.here(t);
        const first = await f.ask();
        let last = first, worst = 0, worstAt = 0;
        const path = new Float32Array(first.length);
        // A look over the shoulder: half round in half a second, a moment there, back, and a second to settle.
        const turns = [...Array<number>(30).fill(Math.PI / 30), ...Array<number>(10).fill(0), ...Array<number>(30).fill(-Math.PI / 30), ...Array<number>(60).fill(0)];
        for (const [i, angle] of turns.entries()) {
            camera.turn(angle);
            await frames(1);
            const now = await f.ask();
            const step = at(apart(last, now, 0), 0.999);
            if (step > worst) { worst = step; worstAt = i; }
            for (let k = 0; k < now.length; k += 4) path[k]! += Math.abs(now[k]! - last[k]!);
            last = now;
        }
        f.destroy();
        const whole = apart(first, last, 0);
        const moved: number[] = [];
        for (let k = 0; k < path.length; k += 4) if (first[k]! >= 0) moved.push(path[k]!);
        moved.sort((x, y) => x - y);
        const mean = (d: number[]): number => d.reduce((x, y) => x + y, 0) / d.length;
        const report = `in one frame the sun on 99.9 % of points changes by at most ${percent(worst)} (frame ${worstAt}); all its changes added up: the mean point ${percent(mean(moved), 2)}, 99 % under ${percent(at(moved, 0.99))}; back where it was, the mean point is off by ${percent(mean(whole), 2)}, 99 % under ${percent(at(whole, 0.99))}`;
        // Before the charts were drawn anew while new ground came, 4.1 %.
        must(whole.length > 10000 && worst < 0.035, report);
        return report;
    });

    await check('Shadows keep up with the sun', async () => {
        renderer.resize(2560, 1440);
        const said: string[] = [];
        // Name, metres up, hours a second, from what time, for how many frames. A quick sweep of the mouse is six hours in a second.
        for (const [name, above, perSecond, start, count] of [['a day of 24 minutes', 1.7, 1 / 60, 16, 90], ['a day of 24 minutes, from 700 m', 700, 1 / 60, 16, 90], ['an hour dragged by in a second', 1.7, 1, 16, 90], ['six hours dragged by in a second', 1.7, 6, 9.5, 60]] as const) {
            camera.heading = [0, 0, 1];
            await stand(PLACE, above, 0.5, -0.25);
            const day = new Day(PLACE, start);
            look.sun = day.sun;
            await settle();
            await afresh();
            const f = await Followed.here(t);
            await frames(count, () => { day.set(day.hours + perSecond / 60); look.sun = day.sun; });
            const now = await f.ask();
            await afresh();
            const truth = await f.ask();
            // The truth drawn twice, nothing moved: charts that left bricks out (a batch list too short for the store)
            // disagreed with themselves on 0.6 to 2.4 % of points, which is what made this check pass or fail at random.
            await afresh();
            const again = await f.ask();
            f.destroy();
            const off = apart(now, truth, 0), twice = apart(truth, again, 0);
            const wrong = off.filter((v) => v > 0.25).length / off.length, mean = off.reduce((x, y) => x + y, 0) / off.length;
            const unsure = twice.filter((v) => v > 0.25).length / twice.length;
            said.push(`${name}: ${percent(wrong, 2)} of points are off by more than a quarter, the mean by ${percent(mean, 2)}, the truth with itself ${percent(unsure, 2)}`);
            must(wrong < 0.02 && mean < 0.025 && unsure < 0.001, said.join('; '));
        }
        return said.join('; ');
    });
    await check('Idle light charts take turns', async () => {
        renderer.resize(800, 450);
        camera.heading = [0, 0, 1];
        await stand(PLACE, 1.7, 0.5, -0.25);
        look.sun = new Day(PLACE, 15.5).sun;
        await settle();
        // Hold the ground still through a complete round. A cap per frame alone
        // would pass if the charts stopped refreshing, or all came in a row.
        const { prepare } = t.ground;
        t.ground.prepare = undefined;
        try {
            await frames(300);
            let sun = 0, top = 0, last = -200, gap = 200;
            for (let i = 0; i < 200; i++) {
                await frames(1);
                const due = renderer.charts.due;
                sun += due.sun;
                top += due.top;
                if (due.sun + due.top > 0) {
                    gap = Math.min(gap, due.sun + due.top > 1 ? 0 : i - last);
                    last = i;
                }
            }
            const report = `${sun} sun and ${top} top charts in 200 frames, at least ${gap} frames apart`;
            must(sun === 20 && top === 18 && gap >= 5, report);
            return report;
        } finally {
            t.ground.prepare = prepare;
        }
    });
    Object.assign(look, before);
    renderer.resize(800, 450);
}
