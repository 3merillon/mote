/**
 * WHY: the checks of step 6. Shadows must fall where a ray to the sun says, and must neither lag behind the sun nor
 * swim or crawl while the eye moves. Points on the ground are remembered and the light on them is followed.
 */
import type { Camera, Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import { constant } from '../gpu/layout.ts';
import { bind, computeProgram, shaderText } from '../gpu/programs.ts';
import { along, cross, gap } from '../vectors.ts';
import { Day } from '../world/day.ts';
import { PLACES } from '../world/places.ts';
import { SNOW } from '../world/snow.ts';
import { Weather } from '../world/weather.ts';
import type { Ground } from '../world/ground.ts';
import { wholeNodes } from './again.ts';
import { skyIsWhole } from './open-sky.ts';
import { percent } from './tools.ts';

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

const APART = constant(shaderText('check-shade'), 'APART');
export const PLACE: Vec3 = [0.2, 0.6, -0.8];

/** Points on the ground, and what they see of the sun and the sky. */
export class Followed {
    private readonly t: Tools;
    private readonly points: GPUBuffer;
    private readonly answers: GPUBuffer;
    private readonly programs: Record<'remember' | 'ask' | 'march_there' | 'march_all' | 'buried' | 'known' | 'lit_at' | 'bounce_at' | 'specks', GPUComputePipeline>;


    private constructor(t: Tools, programs: Followed['programs']) {
        this.t = t;
        this.programs = programs;
        const count = Math.floor(t.renderer.width / APART) * Math.floor(t.renderer.height / APART);
        const { STORAGE, COPY_SRC, COPY_DST } = GPUBufferUsage;
        this.points = t.gpu.device.createBuffer({ size: count * 48, usage: STORAGE | COPY_SRC | COPY_DST });
        this.answers = t.gpu.device.createBuffer({ size: count * 16, usage: STORAGE | COPY_SRC | COPY_DST });
    }

    static async here(t: Tools, patch?: readonly [number, number]): Promise<Followed> {
        const make = (entry: string): Promise<GPUComputePipeline> => computeProgram(t.gpu, 'check-shade', { entry });
        const [remember, ask, march_there, march_all, buried, known, lit_at, bounce_at, specks] = await Promise.all([
            patch ? computeProgram(t.gpu, 'check-shade', {
                entry: 'remember', constants: { step_px: 1, left_px: patch[0], top_px: patch[1] },
            }) : make('remember'),
            make('ask'), make('march_there'), make('march_all'), make('buried'), make('known'), make('lit_at'), make('bounce_at'), make('specks'),
        ]);
        const f = new Followed(t, { remember, ask, march_there, march_all, buried, known, lit_at, bounce_at, specks });
        f.remember();
        return f;
    }

    /** Takes the points from the picture as it is now. */
    remember(): void {
        const { renderer } = this.t;
        this.run('remember', [renderer.uniform, ...Array<null>(9).fill(null), renderer.smoothed!.createView(), renderer.offsets!.createView(), this.points],
            Math.ceil(renderer.width / APART / 8), Math.ceil(renderer.height / APART / 8));
    }

    private run(name: keyof Followed['programs'] | GPUComputePipeline, things: (GPUBuffer | GPUTextureView | GPUSampler | null)[], x: number, y = 1): void {
        const { gpu } = this.t;
        const encoder = gpu.device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        const program = typeof name === 'string' ? this.programs[name] : name;
        pass.setPipeline(program);
        pass.setBindGroup(0, bind(gpu, program, ...things));
        pass.dispatchWorkgroups(x, y);
        pass.end();
        gpu.device.queue.submit([encoder.finish()]);
    }

    /** Four numbers a point: how much of the sun is free, the same by a ray, the share of sky, the same by rays. -1: no ground. */
    async ask(ray = false): Promise<Float32Array> {
        const { gpu, renderer, ground, read } = this.t;
        const size = Math.ceil(this.points.size / 48 / 64);
        this.run('ask', [renderer.uniform, null, null, ...renderer.charts.looks, null, null, this.points, this.answers, null, renderer.charts.rows], size);
        if (ray) {
            const nodes = await wholeNodes(gpu, ground);
            this.run('march_there', [renderer.uniform, nodes, ground.ground!.field, ...Array<null>(9).fill(null), this.points, this.answers], size);
            nodes.destroy();
        }
        return new Float32Array(await read(this.answers));
    }

    /** Where the points are, metres from the middle of the world; `unit`: metres in a step of the ground's. */
    async spots(unit: number): Promise<Vec3[]> {
        const data = await this.t.read(this.points), i = new Int32Array(data), f = new Float32Array(data);
        return Array.from({ length: i.length / 12 }, (_, k) => [0, 1, 2].map((c) => i[12 * k + c]! * unit + f[12 * k + 4 + c]!) as Vec3);
    }

    /** Where the points lie, metres from the middle of the world, and how large the ground's cells are there; null where there is no ground. */
    async places(): Promise<(readonly [Vec3, number] | null)[]> {
        const raw = await this.t.read(this.points);
        const whole = new Int32Array(raw), f32 = new Float32Array(raw), unit = this.t.ground.unit;
        return Array.from({ length: raw.byteLength / 48 }, (_, k) => {
            const b = k * 12;
            return whole[b + 3] ? [[0, 1, 2].map((j) => whole[b + j]! * unit + f32[b + 4 + j]!) as Vec3, f32[b + 7]!] as const : null;
        });
    }

    /** Share of sky by charts and by rays, for one point in each group of `stride`. */
    async sky(stride = 8): Promise<[number, number][]> {
        const { gpu, renderer, ground, idle } = this.t;
        const nodes = await wholeNodes(gpu, ground), { field } = ground.ground!;
        const part = gpu.device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        for (let k = 0; k < 6; k++) {       // in parts, or the whole computer would wait for one long pass
            gpu.device.queue.writeBuffer(part, 0, new Uint32Array([k, stride, 0, 0]));
            this.run('march_all', [renderer.uniform, nodes, field, ...Array<null>(9).fill(null), this.points, this.answers, part], Math.ceil(this.points.size / 48 / (64 * stride)));
            await idle();
        }
        part.destroy();
        nodes.destroy();
        const a = await this.ask();
        const pairs: [number, number][] = [];
        for (let i = 0; i < a.length; i += 4 * stride) if (a[i]! >= 0) pairs.push([a[i + 2]!, a[i + 3]!]);
        return pairs;
    }

    /** Four numbers a point: how buried the sky light took it to be, how many texels the chart's own top round it stands
     *  over it, how far the ground there faces up, the share of sky. -1: no ground. */
    async buried(): Promise<Float32Array> {
        const { renderer, read } = this.t;
        this.run('buried', [renderer.uniform, null, null, ...renderer.charts.looks, null, null, this.points, this.answers, null, renderer.charts.rows],
            Math.ceil(this.points.size / 48 / 64));
        return new Float32Array(await read(this.answers));
    }

    /** Four numbers a point: how much ground the chart from above has there that knows least of it, and which level that is. -1: no ground. */
    async known(): Promise<Float32Array> {
        const { renderer, read } = this.t;
        const [charts, , , tops, , level] = renderer.charts.looks;
        this.run('known', [renderer.uniform, null, null, charts!, null, null, tops!, null, level!, null, null, null, this.points, this.answers], Math.ceil(this.points.size / 48 / 64));
        return new Float32Array(await read(this.answers));
    }

    /** Four numbers a point: `glow_around` sun bounce, `dot(n, up)`, `h.under`, and the bounce weighted by the lit ground in view. -1: no ground. */
    async bounceAt(): Promise<Float32Array> {
        const { renderer, read } = this.t;
        this.run('bounce_at', [renderer.uniform, null, null, ...renderer.charts.looks, null, null, this.points, this.answers, null, renderer.charts.rows],
            Math.ceil(this.points.size / 48 / 64));
        return new Float32Array(await read(this.answers));
    }

    /** Four numbers a point: sun free, r + g + b, r, and b in the drawn picture. -1: no ground. */
    async litAt(): Promise<Float32Array> {
        const { renderer, read } = this.t;
        const [, shades, lands, , , level] = renderer.charts.looks;
        this.run('lit_at', [renderer.uniform, null, null, null, shades!, lands!, null, null, level!, null, renderer.smoothed!.createView(), null, this.points, this.answers, null, renderer.charts.rows],
            Math.ceil(this.points.size / 48 / 64));
        return new Float32Array(await read(this.answers));
    }

    /** How many tiles of 4 x 4 pixels inside `box` (`x0, y0, x1, y1`) hold a speck of sun in the midst of the shade, where a ray says none arrives; and how many more
     *  do at the edge of a shadow, or in clefts and under lips so narrow that the rays begin inside their other side. */
    async specks(box?: [number, number, number, number]): Promise<[number, number]> {
        const { gpu, renderer, ground, read } = this.t;
        const nodes = await wholeNodes(gpu, ground), { field } = ground.ground!;
        const rect = box ?? [20, 20, Math.floor(renderer.width * 0.88), renderer.height - 20];
        const part = gpu.device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        gpu.device.queue.writeBuffer(part, 0, new Uint32Array(rect));
        const encoder = gpu.device.createCommandEncoder();
        encoder.clearBuffer(this.answers);
        gpu.device.queue.submit([encoder.finish()]);
        const [, shades, lands, , , level] = renderer.charts.looks;
        this.run('specks', [renderer.uniform, nodes, field, null, shades!, lands!, null, null, level!, null, renderer.smoothed!.createView(), renderer.offsets!.createView(), null, this.answers, part, renderer.charts.rows],
            Math.ceil((rect[2]! - rect[0]!) / 8), Math.ceil((rect[3]! - rect[1]!) / 8));
        const a = new Float32Array(await read(this.answers));
        part.destroy();
        nodes.destroy();
        let count = 0, narrow = 0;
        for (let i = 0; i < a.length; i += 4) if (a[i]! > 0.5) count++; else if (a[i + 1]! > 0.5) narrow++;
        return [count, narrow];
    }

    /** How far each point faces the sun, or -1 where there is none. */
    async facing(sun: Vec3): Promise<Float32Array> {
        const raw = await this.t.read(this.points);
        const u32 = new Uint32Array(raw), f32 = new Float32Array(raw);
        const out = new Float32Array(raw.byteLength / 48);
        for (let k = 0; k < out.length; k++) {
            const b = k * 12;       // check-shade.wgsl `Point`: there at word 3, the normal at words 8 to 10
            out[k] = u32[b + 3] ? f32[b + 8]! * sun[0] + f32[b + 9]! * sun[1] + f32[b + 10]! * sun[2] : -1;
        }
        return out;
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

export async function lightChecks(t: Tools): Promise<void> {
    const { renderer, camera, check, must, settle, stand, idle } = t;
    const { look } = renderer;
    const before = { plain: look.plain, sun: look.sun };
    const wasMoving = renderer.moving;
    renderer.moving = true;
    look.plain = false;
    const frames = async (n: number, each?: (i: number) => void): Promise<void> => {
        for (let i = 0; i < n; i++) { each?.(i); renderer.frame(camera.view(), null); await idle(); }
    };
    /** Every chart anew, for the sun and the eye as they are now. */
    const afresh = async (): Promise<void> => { renderer.charts.hurry = 99; await frames(8); renderer.charts.hurry = 0; };

    // Some checks hold the light against rays, and those go through the ground as it was made, which has no snow on it. High in the mountains that lies metres deep, over
    // whole boulders and over an eye beside one. So there it is a hand's breadth, white and without a depth of its own.
    const onPaintedSnow = (run: () => Promise<string>) => async (): Promise<string> => {
        const { falls } = renderer.snow;
        renderer.snow.falls = 0.01;
        try { return await run(); } finally { Object.assign(renderer.snow, { falls }); }
    };

    /** What `look_` finds with every chart drawn anew. */
    const anew = async <T>(look_: (f: Followed) => Promise<T>): Promise<T> => {
        await afresh();
        const f = await Followed.here(t);
        const found = await look_(f);
        f.destroy();
        return found;
    };

    await check('Pits and slopes get the light of the sky they see', async () => {
        await frames(2);
        return skyIsWhole(t.gpu, renderer);
    });

    for (const [name, above, hours, pitch] of [['mountains in the evening', 700, 17.6, -0.2], ['hills in the evening', 60, 17.7, -0.25], ['a range from far up', 12000, 17.5, -0.6]] as const) {
        await check(`Shadows fall where rays to the sun say, ${name}`, onPaintedSnow(async () => {
            renderer.resize(1600, 900);
            await stand(PLACE, above, 0.5, pitch);
            look.sun = new Day(PLACE, hours).sun;
            await settle();
            await frames(30);
            let all = 0, shade = 0, soft = 0, lit = 0, dark = 0, stray = 0;
            const row = Math.floor(renderer.width / APART), beside = [-2, -1, 0, 1, 2].flatMap((y) => [-2, -1, 0, 1, 2].map((x) => 4 * (y * row + x) + 1));
            const each: string[] = [];
            for (const way of [[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0]] as Vec3[]) {
                camera.heading = way;
                await stand(PLACE, above, 0.5, pitch);
                look.sun = new Day(PLACE, hours).sun;
                await settle();
                await frames(30);
                const f = await Followed.here(t);
                const a = await f.ask(true), before = { all, dark };
                f.destroy();
                for (let i = 0; i < a.length; i += 4) {
                    if (a[i]! < 0) continue;
                    all++;
                    if (a[i + 1] === 0) shade++;
                    if (a[i]! > 0.05 && a[i]! < 0.95) { soft++; continue; }
                    if (a[i]! >= 0.95 && a[i + 1] === 0) lit++;
                    if (a[i]! <= 0.05 && a[i + 1] === 1) {
                        dark++;
                        if (!beside.some((d) => a[i + d] === 0)) stray++;
                    }
                }
                each.push(percent((dark - before.dark) / (all - before.all), 2));
            }
            const report = `${all} points, ${percent(shade / all)} in shade, ${percent(soft / all)} at an edge; lit though a ray is blocked ${percent(lit / all, 2)}, dark though it is free ${percent(dark / all, 2)}, with no shade by rays beside it ${percent(stray / all, 2)}`;
            // The march begins three cells up and passes over what throws shade from close by, so by it the shadows are shorter. And it knows no loose stones, which
            // near the ground in the evening throw long ones. What counts is that the dark lies where shade is by rays as well.
            must(all > 5000 && shade > 0.08 * all && shade < 0.95 * all && lit < 0.01 * all && dark < (above < 100 ? 0.08 : 0.045) * all && stray < 0.004 * all, report);
            return report;
        }));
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
            // Rock with a real shape has ledges and slabs finer than a chart from above can hold: the middle point went from under 12 % to 12.6.
            must(pairs.length > 500 && Math.abs(mean(0) - mean(1)) < most && at(off, 0.5) < (name.startsWith('under') ? 0.135 : 0.04), report);
            return report;
        });
    }

    // The owner's view of 2026-12-19: a boulder on snow in the afternoon, a few metres off. Each chart from above keeps a
    // boulder's top across every texel the boulder touches. Passed down to the next smaller chart as a roof, that roofed the
    // open snow beside it in the larger chart's squares, the sky light took the place for buried under the rock, and its
    // shade had a band of other light that ended in steps.
    await check('The shade of a boulder has no steps', onPaintedSnow(async () => {
        renderer.resize(1600, 900);
        // From the side of the boulder that hangs over, since the stones are of kinds and it has another shape. With roofs passed down
        // again whatever the smaller chart had seen, 41 of 188 points are roofed by nothing here.
        camera.look([3351608.452, 3249950.645, -4341351.557], [3351607.337, 3249949.471, -4341351.757]);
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
    }));

    // Close to the same boulder's shadow on snow. Steep splats on the stone's side must leave no pinholes in the sun chart
    // that leak bright specks into the shade, and the rock's shaded back must not throw direct sun back onto the snow beside
    // or under it and make that snow brighter than the shade further out.
    //
    // Only level snow is compared with level snow. Where it is banked up against the stone it faces the sunny ground around, and is lighter for a
    // good reason. A little of the stone's own colour lies on it too: near the rock it is 1.2 times as red as further out, and 1.9
    // times with shaded backs that throw sunlight.
    await check('The shade of a boulder has no specks and darkens towards the rock', onPaintedSnow(async () => {
        renderer.resize(1920, 1080);
        camera.look([3351607.27, 3249950.483, -4341352.086], [3351607.145, 3249949.756, -4341351.691]);
        renderer.deep = 0.3;
        look.sun = [0.984286778758981, 0.17364817766693033, -0.0320288550095511];
        await settle();
        await afresh();
        await afresh();
        await frames(10);
        const f = await Followed.here(t);
        // Both snow bands cover few pixels. Sample four times as many, keeping the same sky bins.
        await f.sky(2);
        const sky = await f.ask();
        const lit = await f.litAt(), lies = await f.buried();
        f.destroy();
        const [specks, narrow] = await anew((f) => f.specks());
        let nearN = 0, nearSum = 0, nearRed = 0, farN = 0, farSum = 0, farRed = 0;
        for (let i = 0; i < sky.length; i += 8) {
            if (sky[i]! < 0 || lit[i]! > 0.01 || lit[i + 3]! < 0.032 || lies[i + 2]! < 0.9) continue;
            const raySky = sky[i + 3]!;
            if (raySky >= 0.42 && raySky <= 0.62) {
                nearN++; nearSum += lit[i + 1]!; nearRed += lit[i + 2]!;
            } else if (raySky >= 0.72 && raySky <= 0.88) {
                farN++; farSum += lit[i + 1]!; farRed += lit[i + 2]!;
            }
        }
        const nearMean = nearSum / Math.max(nearN, 1), farMean = farSum / Math.max(farN, 1);
        const nearR = nearRed / Math.max(nearN, 1), farR = farRed / Math.max(farN, 1);

        renderer.snow.falls = SNOW.falls;
        // High above a layered cliff butte at 1440 lines (`charts_from = 9`), where fine cliff bricks
        // are thinned onto charts of middling size: neither steep rock beds nor thinned splats may leak sun pinholes.
        renderer.resize(2560, 1440);
        const eEye: Vec3 = [1245647.9383769166, 3807066.022520222, -4958518.714782269];
        const eHeading: Vec3 = [-0.9804039580355407, 0.09881716735723306, -0.17042079246306321];
        const eUp = Math.hypot(...eEye), ePitch = -0.49760611828507506;
        camera.look(eEye, eEye.map((v, k) => v + eHeading[k]! * Math.cos(ePitch) + eEye[k]! / eUp * Math.sin(ePitch)) as Vec3);
        renderer.deep = 143;
        look.sun = [-0.5113078386358879, 0.17364817766693033, -0.8416713162169962];
        await settle();
        const [cliffSpecks, cliffNarrow] = await anew((f) => f.specks([920, 840, 1600, 1020]));

        const report = `speck tiles at the boulder ${specks} (and ${narrow} at edges and in clefts), at the cliff ${cliffSpecks} (${cliffNarrow}); shaded snow near the rock (${nearN} points) light ${nearMean.toFixed(4)} (red ${nearR.toFixed(4)}), further out (${farN} points) ${farMean.toFixed(4)} (red ${farR.toFixed(4)})`;
        // Since rock has clefts and lips of its own, a texel or two of the chart wide, edges are rough and the sun reaches a little way down the far side of a cleft: 200 tiles of
        // 130 000. They have a limit too, or light that creeps along the foot of a stone would go unseen. From a metre off a few crests of broken rock in the shade keep one as well.
        must(specks <= 30 && cliffSpecks <= 3 && narrow <= 350 && cliffNarrow <= 30 && nearN > 15 && farN > 15 && nearMean <= farMean * 1.02 && nearR <= farR * 1.35, report);
        return report;
    }));

    // Under a boulder's overhang and under a flying mote in the evening, the chart chosen for the overhang's rim and the
    // valley beyond must come from the world-space roof height rather than camera distance, and a higher coarse top must not
    // turn the horizon beside a flying mote into a dark wall.
    await check('Sky light under a rock and a flying mote stays put while the eye moves', onPaintedSnow(async () => {
        renderer.resize(1600, 900);
        const p1Eye: Vec3 = [3351607.084441035, 3249949.6645677104, -4341352.98141288];
        const p1Heading: Vec3 = [0.7886880880841857, 0.007829883252727547, 0.6147436804411741];
        const lookFrom = (eye: Vec3, heading: Vec3, pitch: number): void => {
            const up = Math.hypot(...eye);
            camera.look(eye, eye.map((v, k) => v + heading[k]! * Math.cos(pitch) + eye[k]! / up * Math.sin(pitch)) as Vec3);
        };
        lookFrom(p1Eye, p1Heading, -0.5135);
        renderer.deep = 0.6;
        look.sun = [0.984286778758981, 0.17364817766693033, -0.0320288550095511];
        await settle();
        await afresh();
        await afresh();
        await frames(10);
        const fb = await Followed.here(t);
        const bFirst = await fb.ask();
        let bLast = bFirst, bStep = 0;
        const { prepare } = t.ground;
        t.ground.prepare = undefined;
        const bAhead = camera.view().ahead;
        for (let i = 0; i < 40; i++) {
            camera.eye = camera.eye.map((v, k) => v + bAhead[k]! * 0.015) as Vec3;
            await frames(1);
            const now = await fb.ask();
            bStep = Math.max(bStep, at(apart(bLast, now, 2), 0.999));
            bLast = now;
        }
        t.ground.prepare = prepare;
        const bWhole = at(apart(bFirst, bLast, 2), 0.995);
        fb.destroy();

        const p4Eye: Vec3 = [2969647.6632263158, 3434286.980505652, -4474184.366682757];
        const p4Heading: Vec3 = [0.12333682758302116, -0.8250529780951563, -0.5514305126650768];
        lookFrom(p4Eye, p4Heading, -0.20990611828507394);
        renderer.deep = 100;
        look.sun = [0.6575835469514006, 0.17364817766693033, 0.7330963027950484];
        await settle();
        await afresh();
        await afresh();
        await frames(12);
        const fm = await Followed.here(t);
        const pairs = await fm.sky();
        const off = pairs.map(([a, b]) => Math.abs(a - b)).sort((x, y) => x - y);
        const mFirst = await fm.ask();
        // Follow the valley and hillock ground below the flying mote (rows below the top third, which holds the mote itself).
        const groundFrom = Math.floor(renderer.height * 0.35 / APART) * Math.floor(renderer.width / APART) * 4;
        let mLast = mFirst, mStep = 0;
        const mPath = new Float32Array(mFirst.length);
        t.ground.prepare = undefined;
        const mAhead = camera.view().ahead;
        for (let i = 0; i < 60; i++) {
            camera.eye = camera.eye.map((v, k) => v + mAhead[k]! * (40 / 60)) as Vec3;
            await frames(1);
            const now = await fm.ask();
            const step: number[] = [];
            for (let k = groundFrom; k < now.length; k += 4) {
                if (mLast[k]! >= 0 && now[k]! >= 0) {
                    const dv = Math.abs(now[k + 2]! - mLast[k + 2]!);
                    step.push(dv);
                    mPath[k + 2]! += dv;
                }
            }
            step.sort((x, y) => x - y);
            mStep = Math.max(mStep, at(step, 0.99));
            mLast = now;
        }
        t.ground.prepare = prepare;
        const mBack: number[] = [];
        for (let k = groundFrom; k < mPath.length; k += 4) {
            if (mFirst[k]! >= 0 && mLast[k]! >= 0) mBack.push(mPath[k + 2]! - Math.abs(mLast[k + 2]! - mFirst[k + 2]!));
        }
        mBack.sort((x, y) => x - y);
        fm.destroy();
        const report = `boulder step ${percent(bStep)} (whole 99.5 % ${percent(bWhole)}); flying mote vs rays 95 % under ${percent(at(off, 0.95))}, ground step 99 % ${percent(mStep)} (tremble 99 % ${percent(at(mBack, 0.99))})`;
        // Against rays 0.22 was the limit before rock had ledges and slabs of its own, which the charts are too coarse for: 23.0 % since. The steps are held as tightly as ever.
        must(pairs.length > 500 && bStep < 0.04 && bWhole < 0.08 && at(off, 0.95) < 0.24 && mStep < 0.035 && at(mBack, 0.99) < 0.08, report);
        return report;
    }));

    // Flying fast into a large shaded mountain face: lagging top charts and bricks still coarse for small top charts must
    // hand over smoothly to larger ones rather than showing empty skylines in jagged bands or ringing square blocks.
    await check('Sky light holds across a shaded slope while flying fast', async () => {
        renderer.resize(1600, 900);
        const sEye: Vec3 = [3351565.0, 3249935.0, -4341385.0];
        const sHeading: Vec3 = [0.7886880880841857, 0.007829883252727547, 0.6147436804411741];
        const up = Math.hypot(...sEye), pitch = -0.32;
        const lookSlope = (eye: Vec3): void => {
            camera.look(eye, eye.map((v, k) => v + sHeading[k]! * Math.cos(pitch) + eye[k]! / up * Math.sin(pitch)) as Vec3);
        };
        lookSlope(sEye);
        look.sun = new Day(sEye, 18.15).sun;
        const ahead = camera.view().ahead;
        const endEye = sEye.map((v, k) => v + ahead[k]! * (36 * 5.5)) as Vec3;
        lookSlope(endEye);
        renderer.deep = 12;
        await settle();
        const { prepare } = t.ground;
        t.ground.prepare = undefined;
        lookSlope(sEye);
        renderer.deep = 110;
        await afresh();
        await frames(10);
        for (let i = 0; i < 36; i++) {
            camera.eye = camera.eye.map((v, k) => v + ahead[k]! * 5.5) as Vec3;
            renderer.deep = 110 - (98 * (i + 1)) / 36;
            await frames(1);
        }
        const f = await Followed.here(t);
        const now = await f.ask();
        await afresh();
        await frames(12);
        const truth = await f.ask();
        t.ground.prepare = prepare;
        f.destroy();
        const d: number[] = [];
        for (let i = 0; i < now.length; i += 4) if (now[i]! >= 0 && truth[i]! >= 0 && truth[i]! <= 0.02) d.push(Math.abs(now[i + 2]! - truth[i + 2]!));
        d.sort((x, y) => x - y);
        const mean = d.reduce((x, y) => x + y, 0) / Math.max(d.length, 1);
        const report = `${d.length} shaded points at 330 m/s; sky off settled charts by ${percent(mean, 2)} on the mean, 99.5 % under ${percent(at(d, 0.995))}`;
        // The slope has ledges now: one point in two hundred is off by 10.5 %, the mean by 0.7 % as before.
        must(d.length > 5000 && mean < 0.02 && at(d, 0.995) < 0.12, report);
        return report;
    });

    // Close to a boulder wall, across boulders on a steep shaded sunset slope, and flying towards a valley shadow edge:
    // vertical rock sides must not take small bumps above them for a roof, snow at a boulder's foot must not glow warmer
    // than open shaded snow or leak sunward sky through the rock, rock undersides must keep their horizon sky, and bricks
    // splitting across a sun chart's hole must not cycle distant shadow edges.
    await check('Rocks on a shaded slope have no bright rings, wall spikes, or cycling far shadows', onPaintedSnow(async () => {
        renderer.resize(1600, 900);
        const lookFrom = (eye: Vec3, heading: Vec3, pitch: number): void => {
            const up = Math.hypot(...eye);
            camera.look(eye, eye.map((v, k) => v + heading[k]! * Math.cos(pitch) + eye[k]! / up * Math.sin(pitch)) as Vec3);
        };
        const sun: Vec3 = [0.984286778758981, 0.17364817766693033, -0.0320288550095511];
        look.sun = sun;

        // 1. Close vertical rock face and rock-to-snow crease; then the hollow under a slab that leans. A chart from above knows nothing of
        // an underside, and with every one taken to be as low as a boulder's belly a third of the sky was missing there (`HOLLOW_UNDER`).
        // On the upright one a few places close to its foot see less sky by the charts than there is: 0.5 % of its wall.
        let wallN = 0, wallSpikes = 0, wallDark = 0, steepN = 0;
        const crease = async (deep: number): Promise<{ n: number; bias: number }> => {
            renderer.deep = deep;
            await settle();
            await afresh();
            await frames(10);
            const f = await Followed.here(t);
            await f.sky();
            const sky = await f.ask(), lies = await f.buried();
            f.destroy();
            let n = 0, bias = 0;
            for (let i = 0; i < lies.length; i += 4) {
                if (lies[i]! < 0) continue;
                if (lies[i + 2]! < 0.04) {
                    wallN++;
                    if (lies[i]! > 0.25) wallSpikes++;
                }
                if (Math.abs(lies[i + 2]!) < 0.25) {
                    steepN++;
                    if (lies[i + 3]! < 0.22) wallDark++;
                }
                if (i % 32 === 0 && lies[i]! > 0.5 && lies[i + 2]! > 0.45) {
                    n++;
                    bias += sky[i + 2]! - sky[i + 3]!;
                }
            }
            return { n, bias: bias / Math.max(n, 1) };
        };
        camera.look([3351608.511, 3249948.975, -4341351.877], [3351607.337, 3249949.471, -4341351.757]);
        const upright = await crease(0.45);
        const darkHere = wallDark / Math.max(steepN, 1);
        lookFrom([-572876.1762585228, 6076183.612344341, -1835910.863797801],
            [0.6834675501176679, 0.26942850122374534, 0.6784396735631543], -0.2825);
        const leaning = await crease(0.33);

        // 2. Boulders on a shaded hillside at 5 deg sunset: undersides and snow collars.
        const aEye: Vec3 = [-618381.8792918472, 6081704.177479148, -1800263.9729855924];
        const aHeading: Vec3 = [0.9930907348952018, 0.11166055328942091, 0.03609311713344362];
        lookFrom(aEye, aHeading, -0.1187);
        renderer.deep = 6.9;
        await settle();
        await afresh();
        await frames(10);
        const fa = await Followed.here(t);
        await fa.sky();
        const skyA = await fa.ask();
        const burA = await fa.buried();
        const litA = await fa.litAt();
        fa.destroy();
        let bellyN = 0, bellyErr = 0, ringN = 0, ringRed = 0, openN = 0, openRed = 0;
        for (let i = 0; i < burA.length; i += 4) {
            if (burA[i]! < 0 || litA[i]! > 0.01) continue;
            const nUp = burA[i + 2]!;
            if (i % 32 === 0 && nUp < -0.25) {
                bellyN++;
                bellyErr += Math.abs(skyA[i + 2]! - skyA[i + 3]!);
            }
            if (nUp > 0.65 && litA[i + 3]! > 0.008) {
                if (burA[i]! > 0.35) { ringN++; ringRed += litA[i + 2]!; }
                else if (burA[i]! < 0.05) { openN++; openRed += litA[i + 2]!; }
            }
        }
        const meanBelly = bellyErr / Math.max(bellyN, 1);
        const rRing = ringRed / Math.max(ringN, 1), rOpen = openRed / Math.max(openN, 1);

        // 3. Far shadow edges while flying on, from charts drawn afresh, in three views of the slope that show many. A point
        // cycles if its light goes back and forth: by more, on the way, than from the first frame to the last.
        const up = Math.hypot(...aEye);
        const lookOver = async (above: number, turn: number): Promise<void> => {
            lookFrom(aEye.map((v) => v + (v / up) * above) as Vec3, aHeading, -0.1187);
            camera.turn(turn);
            renderer.deep = 8 + above;
            await settle();

            await afresh();
            await frames(20);
        };
        let followed = 0, cycling = 0;
        for (const [above, turn] of [[100, 2.6], [300, 1.57], [300, 2.6]] as const) {
            await lookOver(above, turn);
            const fs = await Followed.here(t);
            const first = await fs.ask();
            let last = first;
            const path = new Float32Array(first.length);
            const ahead = camera.view().ahead;
            for (let i = 0; i < 40; i++) {
                camera.eye = camera.eye.map((v, k) => v + ahead[k]! * (above / 25)) as Vec3;
                await frames(1);
                const now = await fs.ask();
                for (let k = 0; k < now.length; k += 4) if (last[k]! >= 0 && now[k]! >= 0) path[k]! += Math.abs(now[k]! - last[k]!);
                last = now;
            }
            fs.destroy();
            for (let k = 0; k < path.length; k += 4) {
                if (first[k]! < 0 || last[k]! < 0) continue;
                followed++;
                if (path[k]! - Math.abs(last[k]! - first[k]!) > 0.05) cycling++;
            }
        }

        // The same slope from 200 m up, where two charts meet: bricks that split across the hole in the larger one shade
        // ground there that lies open to the sun. Open: the rays of a point and of all eight round it get through.
        await lookOver(200, 1.57);
        const row = Math.floor(renderer.width / APART), around = [-row - 1, -row, -row + 1, -1, 0, 1, row - 1, row, row + 1];
        let sunny = 0, shaded = 0;
        const open = await anew((f) => f.ask(true));
        for (let i = 0; i < open.length / 4; i++) {
            if (i % row === 0 || i % row === row - 1 || open[i * 4]! < 0 || !around.every((d) => open[(i + d) * 4 + 1] === 1)) continue;
            sunny++;
            if (open[i * 4]! < 0.97) shaded++;
        }

        // 4. Close craggy boulder wall while zooming out: no dark self-wall gashes or chart-level pops.
        camera.look([-571137.729, 6076231.473, -1834910.06], [-571137.171, 6076231.44, -1834910.484]);
        renderer.deep = 0.35;
        await settle();
        await afresh();
        await frames(10);
        const fc = await Followed.here(t);
        const cFirst = await fc.ask();
        const burC = await fc.buried();
        let wallGashes = 0;
        for (let i = 0; i < burC.length; i += 4) {
            if (burC[i]! >= 0 && Math.abs(burC[i + 2]!) < 0.25 && burC[i + 3]! < 0.22) wallGashes++;
        }
        const { prepare } = t.ground;
        t.ground.prepare = undefined;
        let cLast = cFirst, wallStep = 0;
        const cAhead = camera.view().ahead;
        for (let i = 0; i < 24; i++) {
            camera.eye = camera.eye.map((v, k) => v - cAhead[k]! * 0.15) as Vec3;
            renderer.deep = 0.35 + (1.1 * (i + 1)) / 24;
            await frames(1);
            const now = await fc.ask();
            const step: number[] = [];
            for (let k = 0; k < now.length; k += 4) {
                if (cLast[k]! >= 0 && now[k]! >= 0 && Math.abs(burC[k + 2]!) < 0.35) step.push(Math.abs(now[k + 2]! - cLast[k + 2]!));
            }
            step.sort((x, y) => x - y);
            wallStep = Math.max(wallStep, at(step, 0.99));
            cLast = now;
        }
        t.ground.prepare = prepare;
        const wallWhole: number[] = [];
        for (let k = 0; k < cFirst.length; k += 4) {
            if (cFirst[k]! >= 0 && cLast[k]! >= 0 && Math.abs(burC[k + 2]!) < 0.35) wallWhole.push(Math.abs(cLast[k + 2]! - cFirst[k + 2]!));
        }
        wallWhole.sort((x, y) => x - y);
        const wallSwing = at(wallWhole, 0.99);
        fc.destroy();

        // 5. Boulder lower lip and flank while zooming out across top-chart levels: no stepped dark-lip growth.
        const dEye: Vec3 = [-618375.6327062151, 6081688.651118076, -1800339.3478666334];
        const dHeading: Vec3 = [0.9951542391201127, 0.09756076914912651, -0.012244863588468083];
        lookFrom(dEye, dHeading, -0.1901);
        renderer.deep = 4.4;
        await settle();
        await afresh();
        await frames(10);
        const fd = await Followed.here(t);
        const dFirst = await fd.ask();
        const burD = await fd.buried();
        t.ground.prepare = undefined;
        let dLast = dFirst, lipStep = 0;
        const dAhead = camera.view().ahead;
        for (let i = 0; i < 30; i++) {
            camera.eye = camera.eye.map((v, k) => v - dAhead[k]! * (25 / 30)) as Vec3;
            renderer.deep = 4.4 + (6.2 * (i + 1)) / 30;
            await frames(1);
            const now = await fd.ask();
            const step: number[] = [];
            for (let k = 0; k < now.length; k += 4) {
                if (dLast[k]! >= 0 && now[k]! >= 0 && burD[k + 2]! < 0.55) step.push(Math.abs(now[k + 2]! - dLast[k + 2]!));
            }
            step.sort((x, y) => x - y);
            lipStep = Math.max(lipStep, at(step, 0.99));
            dLast = now;
        }
        t.ground.prepare = prepare;
        const lipWhole: number[] = [];
        for (let k = 0; k < dFirst.length; k += 4) {
            if (dFirst[k]! >= 0 && dLast[k]! >= 0 && burD[k + 2]! < 0.55) lipWhole.push(Math.abs(dLast[k + 2]! - dFirst[k + 2]!));
        }
        lipWhole.sort((x, y) => x - y);
        const lipSwing = at(lipWhole, 0.99);
        fd.destroy();

        const report = `wall spikes ${wallSpikes} of ${wallN}, gashes ${wallGashes} and ${percent(darkHere)} of a wall, wall zoom swing 99 % ${percent(wallSwing)} (step ${percent(wallStep)}), crease bias ${percent(upright.bias)}, under a leaning slab ${percent(leaning.bias)}; rock belly off rays by ${percent(meanBelly)}, collar red ${rRing.toFixed(4)} vs open snow ${rOpen.toFixed(4)}, boulder lip zoom swing 99 % ${percent(lipSwing)} (step ${percent(lipStep)}); shadows cycle in flight at ${percent(cycling / followed, 2)} of ${followed} points, ${percent(shaded / sunny)} of ${sunny} points open to the sun shaded`;
        must(wallN > 500 && wallSpikes === 0 && wallGashes === 0 && darkHere < 0.015 && wallWhole.length > 500 && wallSwing < 0.04 && wallStep < 0.015
            && upright.n > 5 && Math.abs(upright.bias) < 0.08 && leaning.n > 5 && Math.abs(leaning.bias) < 0.2 && bellyN > 5 && meanBelly < 0.10
            && ringN > 5 && openN > 100 && rRing <= rOpen * 0.95 && lipWhole.length > 500 && lipSwing < 0.12 && lipStep < 0.02
            && followed > 30000 && cycling < 0.0095 * followed && sunny > 2000 && shaded < 0.115 * sunny, report);
        return report;
    }));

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

    // A shadow that comes and goes again while the eye moves on: the sun on a point goes one way by `FLASH` or more and
    // comes back within a quarter of a second. Charts are drawn anew while the eye moves, and each comes in over a few
    // frames, so what one changes may come in, never come and go. The ground is held, so only the light is judged (with
    // the ground live the points remembered at the start lie on coarser ground than the one being made). Weighed as the
    // eye sees it: the sun is multiplied by how far the ground faces it, and only points that face it by `SEEN` count.
    // A place that flies by at 60 m/s comes twice as near and goes again within that time, and finer charts answer for it
    // while it is near: that is detail and no flash. So it must come back while the place is about as far off as before.
    // Before, a chart drawn anew spoke for places at its rim, where it holds only the bricks that fit in it whole: 33 such
    // points flashed flying fast; see `sure` in sun.wgsl.
    {
        const FLASH = 0.3, WINDOW = 15, FRAMES = 240, SEEN = 0.25, MOST = 8, AS_FAR = 0.15;      // doublings of the distance
        const flashCases = [['walking', 1.7, 4, 16.5, 0.5], ['flying low', 6, 12, 17, 0.5], ['flying fast', 25, 60, 17, 0.5],
            ['into the sun', 6, 12, 17, 3.5], ['flying high', 300, 150, 17, 0.5]] as const;
        await check('Shadows do not flash while the eye moves', async () => {
            renderer.resize(2560, 1440);
            const said: string[] = [];
            let worst = 0;
            for (const [name, above, speed, hours, side] of flashCases) {
                camera.heading = [0, 0, 1];
                await stand(PLACE, above, side, -0.25);
                look.sun = new Day(PLACE, hours).sun;
                await settle();
                await frames(40);
                const f = await Followed.here(t);
                const nl = await f.facing(look.sun), spots = await f.spots(t.ground.unit), eyes: Vec3[] = [];
                const { prepare } = t.ground;
                t.ground.prepare = undefined;
                const series: Float32Array[] = [];
                for (let i = 0; i < FRAMES; i++) {
                    camera.eye = camera.eye.map((v, k) => v + camera.heading[k]! * speed / 60) as Vec3;
                    await frames(1);
                    const a = await f.ask();
                    const s = new Float32Array(a.length / 4);
                    for (let k = 0; k < s.length; k++) s[k] = a[k * 4]!;
                    series.push(s);
                    eyes.push([...camera.eye]);
                }
                t.ground.prepare = prepare;
                f.destroy();
                let followed = 0, lit = 0, dark = 0;
                for (let k = 0; k < nl.length; k++) {
                    if (nl[k]! < SEEN || series.some((s) => s[k]! < 0)) continue;
                    followed++;
                    const far = eyes.map((e) => Math.log2(Math.hypot(e[0] - spots[k]![0], e[1] - spots[k]![1], e[2] - spots[k]![2])));
                    for (let i = 1; i < FRAMES - 1; i++) {
                        let loB = 1, loA = 1, hiB = 0, hiA = 0, first = i, last = i;
                        while (first > 0 && i - first < WINDOW && Math.abs(far[first - 1]! - far[i]!) < AS_FAR) first--;
                        while (last < FRAMES - 1 && last - i < WINDOW && Math.abs(far[last + 1]! - far[i]!) < AS_FAR) last++;
                        for (let j = first; j <= i; j++) { loB = Math.min(loB, series[j]![k]!); hiB = Math.max(hiB, series[j]![k]!); }
                        for (let j = i; j <= last; j++) { loA = Math.min(loA, series[j]![k]!); hiA = Math.max(hiA, series[j]![k]!); }
                        const v = series[i]![k]!;
                        if (v - Math.max(loB, loA) >= FLASH) { lit++; break; }
                        if (Math.min(hiB, hiA) - v >= FLASH) { dark++; break; }
                    }
                }
                worst = Math.max(worst, lit + dark);
                said.push(`${name}: ${lit + dark} of ${followed} points (${lit} lit, ${dark} dark)`);
                must(followed > 10000, `${name}: only ${followed} points face the sun, the check proves nothing`);
            }
            const report = `shadows that come and go within a quarter of a second, ${said.join('; ')}`;
            must(worst <= MOST, report);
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

    // Spots of light inside a shadow, and shadows that part from what throws them, came at one distance or another with every way of looking a shadow up. So here every distance is asked, from where a person
    // stands to where whole ranges are seen, with the sun low: point by point against a ray that goes through the ground itself.
    await check('Shadows lie where the land hides the sun, from a step away up to orbit', onPaintedSnow(async () => {
        renderer.resize(1920, 1080);
        const said: string[] = [];
        for (const [name, place, above, pitch, hour] of [
            ['standing', PLACES.start.at, 1.7, -0.14, 16.8], ['over boulders and hills', PLACES.start.at, 700, -0.2, 17.6], ['in the mountains', PLACES.alps.at, 1.7, -0.17, 16.8], ['over a sea of peaks', PLACES.gneiss.at, 12000, -0.52, 17],
            ['at the foot of a wall', PLACES.cliff.at, 1.7, -0.14, 16.8], ['over ranges', PLACES.alps.at, 40000, -0.61, 17], ['from orbit', PLACES.valley.at, 150000, -0.79, 17],
            // What hides the sun here stands far beyond the edge of the charts that are asked: without what they hear from the larger ones, this ground lies in the sun.
            ['in the shade of far mountains', PLACES.gneiss.at, 1.7, -0.2, 16.4], ['and early in the day', PLACES.limestone.at, 1.7, -0.2, 6.8],
        ] as [string, Vec3, number, number, number][]) {
            camera.heading = [0, 0, 1];
            await stand(place, above, 0.5, pitch);
            look.sun = new Day(place, hour).sun;
            await settle();
            await afresh();
            const f = await Followed.here(t), a = await f.ask(true);
            f.destroy();
            let points = 0, light = 0, dark = 0, shaded = 0;
            for (let i = 0; i < a.length; i += 4) {
                if (a[i]! < 0) continue;
                points++;
                if (a[i + 1] === 0) shaded++;
                if (a[i + 1] === 0 && a[i]! >= 0.5) light++;            // hidden from the sun, and lit
                if (a[i + 1] === 1 && a[i]! <= 0.05) dark++;            // in the sun, and black. More of these is right: the sun has a width, a ray has none, and the edge of a shadow is soft
            }
            said.push(`${name}: of ${points} points ${percent(shaded / points)} hidden, ${percent(light / points, 2)} lit all the same, ${percent(dark / points, 2)} dark in the sun`);
            must(points > 5000 && light < 0.008 * points && dark < 0.06 * points, said.join('; '));
        }
        return said.join('; ');
    }));

    // What rises far off each chart of the sky has from the next larger one. Drawn in the wrong order, what the largest saw while the ground was still coarse came down through all the others, one in 200 frames: the
    // shade of a mountain was right at first, a third darker 8 seconds later, and right again after 12.
    await check('The shade is as light right after a leap as when all has come to rest', async () => {
        renderer.resize(1280, 720);
        const eye: Vec3 = [1330778.41, 4498929.49, 4316584.24], at: Vec3 = [1330751.58, 4498847.41, 4316634.68], far = Math.hypot(...eye.map((v, k) => at[k]! - v));
        const back = eye.map((v, k) => v + (v - at[k]!) * 300 / far) as Vec3;         // over a mountain that lies in its own shade in the afternoon
        camera.look([-2293392, 2447183, -5417136], [-2293292, 2447174, -5417138]);
        look.sun = new Day(eye, 15.5).sun;
        await settle();
        await frames(100);
        camera.look(back, back.map((v, k) => v + at[k]! - eye[k]!) as Vec3);
        await settle();
        const f = await Followed.here(t), seen: Float32Array[] = [];
        for (let k = 0; k < 16; k++) { seen.push(await f.ask()); await frames(90); }
        renderer.charts.hurry = 99; await frames(60); renderer.charts.hurry = 0;
        const last = await f.ask();
        f.destroy();
        const off = seen.map((a) => { let sum = 0, all = 0, wide = 0; for (let i = 0; i < a.length; i += 4) if (a[i]! >= 0 && last[i]! >= 0) { const d = a[i + 2]! - last[i + 2]!; all++; sum += d; if (Math.abs(d) > 0.05) wide++; } return { mean: sum / all, wide: wide / all, all }; });
        const said = `${off[0]!.all} points, the share of sky off by ${off.map((o) => (100 * o.mean).toFixed(1)).join(' ')} %, by more than 5 % for ${off.map((o) => (100 * o.wide).toFixed(0)).join(' ')} % of them`;
        must(off[0]!.all > 5000 && off.every((o, k) => k < 1 || (Math.abs(o.mean) < 0.004 && o.wide < 0.01)), said);
        return said;
    });

    // A shelf about 190 m above this slope crossed the snow in squares.
    // Compare neighbours of much the same slope, clear of boulder edges.
    // A smooth lighting gradient can be steep. Look for a kink across three
    // samples, where the gradient suddenly changes at a cell boundary.
    // A separate strip faces the sun and used to show a straight grey line.
    await check('The snow below a high shelf has no grid or stripe', async () => {
        const eye: Vec3 = [1269293.200447963, 3765094.1202491093, -4983347.734294326];
        const ahead: Vec3 = [0.396353087202, -0.862333628421, -0.315095134141];
        const up: Vec3 = [0.309718825162, 0.448673181405, -0.838311771138];
        const was = { falls: renderer.snow.falls, winter: renderer.snow.winter };
        renderer.resize(1868, 1038);
        camera.look(eye, along(eye, 1, ahead, 100));
        const view = { ...camera.view(), ahead, up, right: cross(ahead, up) };
        look.sun = new Day(PLACES.valley.at, 15.67627701).sun;
        renderer.deep = 10.095;
        const cols = Math.floor(renderer.width / APART);
        try {
            Object.assign(renderer.snow, { falls: 0.4, winter: 0.72 });
            for (let j = 0; j < 112; j++) {
                renderer.charts.hurry = j >= 84 && j < 92 ? 99 : 0;
                renderer.frame(view, null);
                await idle();
            }
            const f = await Followed.here(t);
            try {
                const faces = await f.facing(look.sun), light = await f.ask(true), roof = await f.bounceAt();
                const sky: number[] = [], cover: number[] = [], stripe: number[] = [];
                const similar = (a: number, b: number): boolean =>
                    Math.abs(faces[a]! - faces[b]!) <= 0.018 && Math.abs(roof[4 * a + 1]! - roof[4 * b + 1]!) <= 0.025;
                for (let k = 0; k < faces.length; k++) {
                    const x = (k % cols + 0.5) * APART, y = (Math.floor(k / cols) + 0.5) * APART, i = k * 4;
                    if (x >= 480 && x < 712 && y >= 560 && y < 768 && faces[k]! >= 0.38 && faces[k]! <= 0.51 && light[i + 1] === 1) {
                        stripe.push(1 - light[i]!);
                    }
                    if (y < 692 || y >= 1000 || x < 640 || x >= 1180 || faces[k]! < 0.22) continue;
                    for (const stride of [1, cols]) {
                        const next = k + stride, prev = k - stride;
                        if (!similar(k, next) || !similar(k, prev)) continue;
                        sky.push(Math.abs(2 * light[i + 2]! - light[4 * next + 2]! - light[4 * prev + 2]!));
                        cover.push(Math.abs(2 * roof[i + 2]! - roof[4 * next + 2]! - roof[4 * prev + 2]!));
                    }
                }
                const upper = (a: number[], q: number): number => at(a.sort((x, y) => x - y), q);
                const line = upper(stripe, 0.95), step = upper(sky, 0.995), square = upper(cover, 0.995);
                const report = stripe.length + ' ray-lit points, shade at 95% ' + percent(line, 2) +
                    ', ' + sky.length + ' triples, change in gradient at 99.5% in sky ' + percent(step, 2) + ', in roof ' + percent(square, 2);
                must(stripe.length > 480 && sky.length > 900 && line < 0.045 && step < 0.10 && square < 0.035, report);
                return report;
            } finally { f.destroy(); }
        } finally { renderer.charts.hurry = 0; Object.assign(renderer.snow, was); }
    });

    // A whole-view grid misses the sawteeth between samples. Follow adjacent
    // pixels on one distant cast shadow and one local cut in the rock. Keep both
    // sides of the edge in the patch so erasing or blurring it cannot pass.
    await check('Sunset shadow edges stay round while the day runs', async () => {
        const scenes: { name: string; eye: Vec3; ahead: Vec3; up: Vec3; at: [number, number]; deep: number; hour: number; snow: number; slope: number }[] = [
            {
                name: 'ridge', eye: [1264559.9653, 3725217.0622, -5014280.3223],
                ahead: [-0.58350030, -0.81189613, 0.01876388], up: [0.04805593, -0.05758332, -0.99718343],
                at: [470, 499], deep: 49, hour: 17.08704414, snow: 0.5, slope: 0.035,
            },
            {
                name: 'lip', eye: [1260664.9913, 3726270.5770, -5015673.2014],
                ahead: [-0.77703712, 0.62272296, -0.09181191], up: [0.42528058, 0.41184441, -0.80592842],
                at: [780, 387], deep: 3.89, hour: 17.12718589, snow: 0, slope: 0.05,
            },
        ];
        const was = { falls: renderer.snow.falls, winter: renderer.snow.winter };
        const said: string[] = [];
        let smooth = true;
        renderer.resize(1868, 1038);
        const cols = Math.floor(renderer.width / APART), rows = Math.floor(renderer.height / APART);
        try {
            for (const s of scenes) {
                const day = new Day(PLACES.valley.at, s.hour);
                look.sun = day.sun;
                renderer.deep = s.deep;
                Object.assign(renderer.snow, { falls: s.snow, winter: 0.72 });
                camera.look(s.eye, along(s.eye, 1, s.ahead, 100));
                const view = { ...camera.view(), ahead: s.ahead, up: s.up, right: cross(s.ahead, s.up) };
                const draw = async (n: number): Promise<void> => {
                    for (let i = 0; i < n; i++) { renderer.frame(view, null); await idle(); }
                };
                await draw(84);
                renderer.charts.hurry = 99;
                await draw(8);
                renderer.charts.hurry = 0;
                await draw(20);
                const f = await Followed.here(t, s.at);
                try {
                    const facing = await f.facing(day.sun), ids: number[] = [], slopes: number[] = [];
                    let last = await f.ask(), dark = 0, bright = 0;
                    for (let y = 1; y < rows - 1; y++) for (let x = 1; x < cols - 1; x++) {
                        const k = cols * y + x, i = k * 4;
                        if (![0, -1, 1, -cols, cols].every(d => facing[k + d]! > 0.1)) continue;
                        ids.push(i);
                        if (last[i]! <= 0.05) dark++;
                        else if (last[i]! >= 0.95) bright++;
                        else slopes.push(0.5 * Math.hypot(last[i + 4]! - last[i - 4]!, last[i + 4 * cols]! - last[i - 4 * cols]!));
                    }
                    day.running = true;
                    const travel = new Float32Array(last.length), squares = travel.slice(), peak = travel.slice();
                    for (let j = 0; j < 96; j++) {
                        day.step(1 / 60);
                        look.sun = day.sun;
                        renderer.charts.forecast = day.forecast;
                        await draw(1);
                        const now = await f.ask();
                        for (const i of ids) {
                            const step = Math.abs(now[i]! - last[i]!);
                            travel[i]! += step;
                            squares[i]! += step * step;
                            peak[i] = Math.max(peak[i]!, step);
                        }
                        last = now;
                    }
                    // Weight by the change itself so a step followed by a long
                    // pause cannot look as smooth as continuous motion.
                    const moved = ids.filter(i => travel[i]! > 0.05);
                    const step = at(moved.map(i => squares[i]! / travel[i]!).sort((a, b) => a - b), 0.95);
                    const jump = at(moved.map(i => peak[i]!).sort((a, b) => a - b), 0.95);
                    const slope = at(slopes.sort((a, b) => a - b), 0.5);
                    said.push(s.name + ', ' + slopes.length + ' edge samples, median slope ' + percent(slope, 2) +
                        ' per pixel, ' + moved.length + ' moving, 95th percentile weighted step ' + percent(step, 2) + ', peak ' + percent(jump, 2));
                    smooth &&= dark > 2000 && bright > 3000 && slopes.length > 1500 && moved.length > 1000 &&
                        slope < s.slope && step < 0.026 && jump < 0.085;
                } finally { f.destroy(); renderer.charts.forecast = null; }
            }
        } finally { renderer.charts.hurry = 0; Object.assign(renderer.snow, was); }
        must(smooth, said.join('; '));
        return said.join('; ');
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
            day.running = perSecond === 1 / 60;
            try {
                await frames(count, () => {
                    if (day.running) day.step(1 / 60);
                    else day.set(day.hours + perSecond / 60);
                    look.sun = day.sun;
                    renderer.charts.forecast = day.forecast;
                });
            } finally { renderer.charts.forecast = null; }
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
    await check('Coloured bounce reflects terrain colour and keeps boulder contact shade dark', onPaintedSnow(async () => {
        // Where the boulder's specks are looked for, further up: from nearer by, no level snow beside the rock is in the picture.
        renderer.resize(1920, 1080);
        camera.look([3351607.27, 3249950.483, -4341352.086], [3351607.145, 3249949.756, -4341351.691]);
        renderer.deep = 0.3;
        look.sun = [0.984286778758981, 0.17364817766693033, -0.0320288550095511];
        const prevBounce = look.colouredBounce;
        look.colouredBounce = false;
        await settle();
        await afresh();
        await afresh();
        await frames(10);
        const f = await Followed.here(t);
        await f.sky();
        const sky = await f.ask();
        const offLit = await f.litAt();
        look.colouredBounce = true;
        await frames(4);
        const onLit = await f.litAt(), lies = await f.buried();
        f.destroy();
        look.colouredBounce = prevBounce;
        let nearN = 0, nearSum = 0, nearRed = 0, farN = 0, farSum = 0, farRed = 0, offFar = 0, changed = 0;
        for (let i = 0; i < sky.length; i += 32) {
            if (sky[i]! < 0 || onLit[i]! > 0.01 || onLit[i + 3]! < 0.032 || lies[i + 2]! < 0.9) continue;      // level snow with level snow, as there
            const raySky = sky[i + 3]!;
            if (Math.abs(onLit[i + 1]! - offLit[i + 1]!) > 1e-4) changed++;
            if (raySky >= 0.42 && raySky <= 0.62) {
                nearN++; nearSum += onLit[i + 1]!; nearRed += onLit[i + 2]!;
            } else if (raySky >= 0.72 && raySky <= 0.88) {
                farN++; farSum += onLit[i + 1]!; farRed += onLit[i + 2]!; offFar += offLit[i + 1]!;
            }
        }
        const nearMean = nearSum / Math.max(nearN, 1), farMean = farSum / Math.max(farN, 1);
        const nearR = nearRed / Math.max(nearN, 1), farR = farRed / Math.max(farN, 1);
        const baseFar = offFar / Math.max(farN, 1);
        const ratio = farMean / Math.max(baseFar, 1e-4);
        const report = `near rock (${nearN} pts) ${nearMean.toFixed(4)} (red ${nearR.toFixed(4)}), further out (${farN} pts) ${farMean.toFixed(4)} vs off ${baseFar.toFixed(4)} (${(ratio * 100).toFixed(1)} %), ${changed} shaded points shifted`;
        must(nearN > 15 && farN > 40 && changed > 20 && nearMean <= farMean * 1.02 && nearR <= farR * 1.15 && ratio > 0.90 && ratio < 1.20, report);
        return report;
    }));
    await check('Rain makes ground darker, and it dries again', async () => {
        // Soil, turf and stones in the evening, for rain changes nothing about snow. Shaded points: in the sun a wet face may well shine. Looked down upon, and along
        // the ground, where the film mirrors the sky.
        renderer.resize(1920, 1080);
        look.sun = new Day(PLACE, 17.5).sun;
        const was = look.wet, shares: number[] = [];
        let points = Infinity, other = 0;
        for (const pitch of [-1, -0.25]) {
            camera.heading = [0, 0, 1];
            await stand(PLACE, 1.7, 0.5, pitch);
            await settle();
            await afresh();
            await frames(10);
            const f = await Followed.here(t);
            const lit = async (wet: number | null): Promise<Float32Array> => { look.wet = wet; await frames(4); return f.litAt(); };
            const dry = await lit(0), wet = await lit(1), again = await lit(null);
            f.destroy();
            look.wet = was;
            let n = 0, before_ = 0, after = 0;
            for (let i = 0; i < dry.length; i += 4) {
                if (dry[i]! < 0 || dry[i]! > 0.01) continue;
                n++; before_ += dry[i + 1]!; after += wet[i + 1]!;
                if (Math.abs(again[i + 1]! - dry[i + 1]!) > 0.02 * dry[i + 1]!) other++;
            }
            points = Math.min(points, n); shares.push(after / before_);
        }
        const weather = new Weather(), up: Vec3 = [0, 7e6, 0];
        const after_ = (seconds: number): number => { for (let i = 0; i < seconds * 4; i++) weather.at(now += 0.25, up); return weather.wet; };
        let now = 1;
        weather.at(now, up);
        weather.set('storm');
        const soaked = after_(20);
        weather.set('own');
        const later = after_(30), dried = after_(180);
        const said = `at least ${points} shaded points, wet ground is ${shares.map((v) => (100 * v).toFixed(0)).join(' and ')} % as bright, seen from above and along it; ${other} of them differ with no rain; a storm wets it to ${soaked.toFixed(2)} in 20 s, then ${later.toFixed(2)} after 30 s and ${dried.toFixed(2)} after 210 s`;
        must(points > 60 && shares[0]! > 0.4 && shares[0]! < 0.8 && shares[1]! < 0.92 && other < 0.05 * points && soaked === 1 && later > 0.6 && later < 0.95 && dried === 0, said);
        return said;
    });

    const unitVec = (v: Vec3): Vec3 => {
        const len = Math.hypot(...v) || 1;
        return [v[0] / len, v[1] / len, v[2] / len];
    };

    const cliffEye: Vec3 = [1258718.84023, 3735876.92647, -5007926.96768];
    const cliffWall: Vec3 = [1258386.67, 3735749.81, -5007912.11];
    const cliffView: Vec3 = [-0.8952728, -0.4318004, -0.1097042];
    // The sun shines through two gaps here. The near floor lies in the open, the far wall is
    // itself under a roof. Looking only for leaks passes even when both are completely black.
    await check('Sunlight through the cliff reaches the floor and wall while flying in', onPaintedSnow(async () => {
        renderer.resize(1000, 750);
        const eye = cliffEye, wall = cliffWall;
        const floor: Vec3 = [1258434.57, 3735768.74, -5007841.06];
        camera.look(eye, along(eye, 1, cliffView, 100));
        look.sun = new Day(PLACES.valley.at, 15.5).sun;
        renderer.deep = 80;
        await settle();
        await afresh();
        const f = await Followed.here(t);
        try {
            const points = await f.spots(t.ground.unit), nl = await f.facing(look.sun);
            const first = await f.ask(true);
            const near = (p: Vec3, r: number): number[] => points.flatMap((q, k) =>
                nl[k]! > 0.2 && first[4 * k]! >= 0 && gap(p, q) < r ? [4 * k] : []);
            const inside = near(wall, 38), outside = near(floor, 43);
            const lit = (area: number[]): number[] => area.filter(i => first[i + 1] === 1);
            const sunlit = lit(inside), open = lit(outside), dark = inside.filter(i => first[i + 1] === 0);
            const mean = (ids: number[], a: Float32Array, channel = 0): number =>
                ids.reduce((sum, i) => sum + a[i + channel]!, 0) / Math.max(1, ids.length);
            const sky = mean(dark, first, 2);
            let least = mean(sunlit, first), most = mean(dark, first), drift = 0, jump = 0;
            let previous = first;
            for (let j = 1; j <= 96; j++) {
                const ratio = 2 ** (-j / 20);
                camera.eye = along(eye, ratio, wall, 1 - ratio);
                renderer.deep = 80 * ratio;
                await frames(1);
                const now = await f.ask();
                least = Math.min(least, mean(sunlit, now));
                most = Math.max(most, mean(dark, now));
                drift = Math.max(drift, Math.abs(mean(dark, now, 2) - sky));
                jump = Math.max(jump, inside.reduce((sum, i) => sum + Math.abs(now[i]! - previous[i]!), 0) / Math.max(1, inside.length));
                previous = now;
            }
            const report = open.length + ' lit floor points receive ' + percent(mean(open, first)) +
                ' of the sun, ' + sunlit.length + ' on the wall at least ' + percent(least) +
                ', ' + dark.length + ' in shade at most ' + percent(most) + ', sky changes by ' + percent(drift) +
                ', largest mean change in one frame ' + percent(jump, 2);
            must(open.length > 100 && sunlit.length > 40 && dark.length > 40 && mean(open, first) > 0.82 &&
                least > 0.76 && most < 0.12 && drift < 0.10 && jump < 0.04, report);
            return report;
        } finally { f.destroy(); }
    }));

    // The nearest roof is a few metres up, but the highest is hundreds up.
    // Keep the receivers fixed while the eye traverses the 662 m approach.
    // Direct sun alone misses the orange flash reflected from the upper storey.
    await check('Light in a stacked cave holds on approach and after stopping', onPaintedSnow(async () => {
        renderer.resize(1200, 664);
        const outside: Vec3 = [1269584.3943, 3764777.8588, -4983676.3773];
        const inside: Vec3 = [1269268.6295, 3765246.3817, -4983331.5164];
        const ahead: Vec3 = [-0.48507153, 0.71835509, 0.49866981];
        const wall = along(inside, 1, ahead, 100);
        camera.look(inside, wall);
        look.sun = new Day(PLACES.valley.at, 15.5).sun;
        renderer.deep = 14;
        await settle();
        await afresh();
        const f = await Followed.here(t);
        try {
            await f.sky(2);
            const rays = await f.ask(true);
            const points = await f.spots(t.ground.unit);
            const ids: number[] = [];
            const cols = Math.floor(renderer.width / APART), rows = Math.floor(renderer.height / APART);
            for (let k = 0; k < points.length; k += 2) {
                const x = (k % cols) / cols, y = Math.floor(k / cols) / rows;
                if (x < 0.30 || x > 0.72 || y < 0.19 || y > 0.70 || gap(inside, points[k]!) > 55) continue;
                if (rays[4 * k + 1] === 0 && rays[4 * k + 3]! >= 0) ids.push(4 * k);
            }
            const mean = (a: Float32Array, channel: number): number => ids.reduce((s, i) => s + a[i + channel]!, 0) / ids.length;
            const truth = mean(rays, 3);
            camera.look(outside, wall);
            renderer.deep = 214;
            await frames(12);
            let skyError = 0, warm = 0, jump = 0, last: Float32Array | null = null;
            for (let frame = 1; frame <= 200; frame++) {
                const u = Math.min(1, frame / 100);
                camera.eye = along(outside, 1 - u, inside, u);
                renderer.deep = 14 + 200 * (1 - u) ** 2;
                await frames(1);
                if (frame % 4 !== 0) continue;
                const a = await f.ask(), b = await f.bounceAt();
                skyError = Math.max(skyError, Math.abs(mean(a, 2) - truth));
                warm = Math.max(warm, mean(b, 3));
                if (last) jump = Math.max(jump, ids.reduce((s, i) => s + Math.abs(b[i + 3]! - last![i + 3]!), 0) / ids.length);
                last = b;
            }
            const said = ids.length + ' shaded points, sky by rays ' + percent(truth, 2) + ', largest sky error ' + percent(skyError, 2)
                + ', peak sun bounce ' + percent(warm, 2) + ', change over four frames ' + percent(jump, 2);
            must(ids.length > 700 && skyError < 0.075 && warm < 0.006 && jump < 0.003, said);
            return said;
        } finally { f.destroy(); }
    }));

    // Overhangs, deep alcoves and planetary terminators must hold their direct shadows and cave sky occlusion from kilometres
    // away right down to close quarters, without waiting for the finest charts to arrive.
    await check('Caves, overhangs and the planet keep their shade from afar to close by', onPaintedSnow(async () => {
        // Measure the same rock on every level. From 1.8 km the old view of the leaning
        // rock saw the intervening hillside. Take the reference rays once at the cliff,
        // then move the eye and ask the new charts about those exact world coordinates.
        renderer.resize(1000, 750);
        const said: string[] = [];
        const distance = gap(cliffEye, cliffWall);
        camera.look(cliffEye, along(cliffEye, 1, cliffView, 100));
        look.sun = new Day(PLACES.valley.at, 15.5).sun;
        renderer.deep = 80;
        await settle();
        await afresh();
        const cave = await Followed.here(t);
        try {
            await cave.sky(2);
            const truth = await cave.ask(true);
            const nl = await cave.facing(look.sun);
            const points = await cave.spots(t.ground.unit);
            for (const away of [1800, 500, 130, 38]) {
                renderer.deep = Math.max(10, away * 0.23);
                camera.look(along(cliffEye, away / distance, cliffWall, 1 - away / distance), cliffWall);
                await settle();
                await afresh();
                await frames(6);
                const a = await cave.ask();
                let shaded = 0, leaked = 0, caveSkyN = 0, caveSkyBias = 0;
                for (let k = 0; k < nl.length; k++) {
                    const i = k * 4;
                    if (a[i]! < 0 || gap(points[k]!, cliffWall) > 120) continue;
                    if (nl[k]! > 0.2 && truth[i + 1] === 0) {
                        shaded++;
                        if (a[i]! >= 0.5) leaked++;
                    }
                    if (k % 2 === 0 && truth[i + 3]! >= 0 && truth[i + 3]! < 0.35) {
                        caveSkyN++;
                        caveSkyBias += a[i + 2]! - truth[i + 3]!;
                    }
                }
                const leakShare = leaked / Math.max(shaded, 1);
                const skyBias = caveSkyBias / Math.max(caveSkyN, 1);
                said.push(away + ' m, ' + shaded + ' shaded (' + percent(leakShare, 2) + ' lit), ' + caveSkyN + ' cave sky bias ' + percent(skyBias, 1));
                must(shaded > 400 && leakShare < 0.05 && caveSkyN > 100 && Math.abs(skyBias) < 0.14, said.join('; '));
            }
        } finally { cave.destroy(); }
        renderer.resize(1600, 900);

        // High-altitude and orbital twilight terminator across Earth's curved limb.
        for (const [label, high, pitch, hour] of [['high limb', 180000, -0.72, 18.05], ['orbital terminator', 3200000, -1.25, 18.2]] as const) {
            camera.heading = [0, 0, 1];
            await stand(PLACES.alps.at, high, 0.5, pitch);
            look.sun = new Day(PLACES.alps.at, hour).sun;
            await settle();
            await afresh();
            const f = await Followed.here(t);
            const a = await f.ask(true);
            f.destroy();
            let shaded = 0, leaked = 0;
            for (let i = 0; i < a.length; i += 4) {
                if (a[i]! < 0 || a[i + 1] !== 0) continue;
                shaded++;
                if (a[i]! >= 0.5) leaked++;
            }
            said.push(`${label}: ${shaded} shaded (${percent(leaked / Math.max(shaded, 1), 2)} lit)`);
            must(shaded > 400 && leaked < 0.015 * shaded, said.join('; '));
        }
        return said.join('; ');
    }));

    // Downward-facing undersides beneath sunlit overhangs and ledges must reject the sunlit top surface (`(Q - P) . n <= 0`)
    // and unseen rooftop snow tint when the floor below is in shadow, yet receive warm upward bounce when low sun lights the floor below.
    await check('Thin sunlit ledges do not bleed warm light onto their shaded undersides', async () => {
        renderer.resize(1600, 900);
        const prevBounce = look.colouredBounce, prevMore = renderer.snow.more, prevFalls = renderer.snow.falls;
        look.colouredBounce = true;
        renderer.snow.falls = 0.01;
        renderer.snow.more = 0;
        const upL = unitVec(t.leaning);
        const refEye = t.under(5.5, 60, 52);
        const diff: Vec3 = [refEye[0] - t.leaning[0], refEye[1] - t.leaning[1], refEye[2] - t.leaning[2]];
        const upDot = diff[0] * upL[0] + diff[1] * upL[1] + diff[2] * upL[2];
        const outward = unitVec([diff[0] - upL[0] * upDot, diff[1] - upL[1] * upDot, diff[2] - upL[2] * upDot]);
        // High sun behind the overhang lights the top brightly while shading both the ceiling and the floor beneath it;
        // low grazing sun from the open side shines straight under the roof onto the floor while ceilings still face down (`dot(n, sun) <= 0`).
        const sunTopOnly: Vec3 = unitVec([
            -outward[0] * Math.cos(1.15) + upL[0] * Math.sin(1.15),
            -outward[1] * Math.cos(1.15) + upL[1] * Math.sin(1.15),
            -outward[2] * Math.cos(1.15) + upL[2] * Math.sin(1.15),
        ]);
        const sunFloorLit: Vec3 = unitVec([
            outward[0] * Math.cos(0.32) + upL[0] * Math.sin(0.32),
            outward[1] * Math.cos(0.32) + upL[1] * Math.sin(0.32),
            outward[2] * Math.cos(0.32) + upL[2] * Math.sin(0.32),
        ]);
        const said: string[] = [];
        try {
            for (const [away, lower, deep] of [[48, 52, 15], [180, 58, 55]] as const) {
                renderer.snow.more = 0;
                renderer.deep = deep;
                camera.look(t.under(5.5, away, lower), t.under(5.5, 16, 48));
                look.sun = sunTopOnly;
                await settle();
                await afresh();
                await afresh();
                await frames(6);
                const f = await Followed.here(t);
                const aTop = await f.ask(true);
                const bTop = await f.bounceAt();
                const litBare = await f.litAt();
                const rock = await f.spots(t.ground.unit);

                // Lay bright snow on the unseen rooftop above: shaded ceilings underneath must not brighten with top-snow bleed.
                renderer.snow.more = 0.65;
                await afresh();
                await afresh();
                await frames(6);
                const litSnowTop = await f.litAt();
                const snowy = await Followed.here(t);
                const covered = await snowy.spots(t.ground.unit);
                snowy.destroy();

                // Now shine low sun onto the floor beneath the overhang while keeping the same ceiling points (`dot(n, sunFloorLit) <= 0`).
                renderer.snow.more = 0;
                look.sun = sunFloorLit;
                await afresh();
                await afresh();
                await frames(6);
                const nlLow = await f.facing(sunFloorLit);
                const bLow = await f.bounceAt();
                f.destroy();

                let n = 0, sumTop = 0, sumLow = 0, sumBare = 0, sumSnow = 0;
                for (let k = 0; k < nlLow.length; k++) {
                    const i = k * 4;
                    if (aTop[i]! < 0 || aTop[i + 1] !== 0 || bTop[i + 1]! > -0.25 || nlLow[k]! > 0) continue;
                    // Only the ledge beside the floor facing the sun. Beyond it are sunlit
                    // valleys, and a pixel may even change cliffs when snow moves the surface.
                    if (gap(rock[k]!, t.leaning) > 100 || gap(rock[k]!, covered[k]!) > 0.15) continue;
                    n++;
                    sumTop += bTop[i]!;
                    sumLow += bLow[i]!;
                    sumBare += litBare[i + 1]!;
                    sumSnow += litSnowTop[i + 1]!;
                }
                const meanTop = sumTop / Math.max(n, 1), meanLow = sumLow / Math.max(n, 1);
                const snowRatio = (sumSnow / Math.max(n, 1)) / Math.max(sumBare / Math.max(n, 1), 1e-5);
                said.push(`${away} m (${n} ceiling pts): shaded-floor bounce ${percent(meanTop, 1)}, sunlit-floor bounce ${percent(meanLow, 1)}, top-snow ratio ${snowRatio.toFixed(2)}`);
                must(n > 25 && meanTop < 0.06 && meanLow > Math.max(0.08, meanTop * 2.5) && snowRatio < 1.12, said.join('; '));
            }
        } finally {
            look.colouredBounce = prevBounce;
            renderer.snow.more = prevMore;
            renderer.snow.falls = prevFalls;
        }
        return said.join('; ');
    });

    // Fast flight with live ground refinement and Time of day drags that reverse direction must leave shadows converged without holes.
    await check('Shadows stay steady in fast flight and when a sun drag turns back', async () => {
        renderer.resize(1920, 1080);
        camera.heading = [0, 0, 1];
        await stand(PLACE, 95, 0.5, -0.28);
        look.sun = new Day(PLACE, 16.8).sun;
        await settle();
        await afresh();
        const ahead = camera.view().ahead;
        for (let i = 0; i < 36; i++) {
            camera.eye = camera.eye.map((v, k) => v + ahead[k]! * 6.0) as Vec3;     // 360 m/s
            renderer.deep = Math.max(16, 95 - 2.1 * (i + 1));
            await frames(1);
        }
        const fFlight = await Followed.here(t);
        const flightNow = await fFlight.ask();
        await afresh();
        const flightTruth = await fFlight.ask();
        fFlight.destroy();
        const flightOff = apart(flightNow, flightTruth, 0);
        const flightWrong = flightOff.filter((v) => v > 0.25).length / Math.max(flightOff.length, 1);
        const flightMean = flightOff.reduce((x, y) => x + y, 0) / Math.max(flightOff.length, 1);

        await stand(PLACE, 1.7, 0.5, -0.25);
        const day = new Day(PLACE, 15.2);
        look.sun = day.sun;
        await settle();
        await afresh();
        const fRev = await Followed.here(t);
        await frames(30, () => { day.set(day.hours + 0.06); look.sun = day.sun; });
        await frames(20, () => { day.set(day.hours - 0.06); look.sun = day.sun; });
        const revNow = await fRev.ask();
        await afresh();
        const revTruth = await fRev.ask();
        fRev.destroy();
        const revOff = apart(revNow, revTruth, 0);
        const revWrong = revOff.filter((v) => v > 0.25).length / Math.max(revOff.length, 1);
        const revMean = revOff.reduce((x, y) => x + y, 0) / Math.max(revOff.length, 1);

        const report = `360 m/s flight: ${percent(flightWrong, 2)} off > 25 % (mean ${percent(flightMean, 2)}); reversed sun drag: ${percent(revWrong, 2)} off > 25 % (mean ${percent(revMean, 2)})`;
        must(flightOff.length > 5000 && flightWrong < 0.03 && flightMean < 0.03 && revOff.length > 5000 && revWrong < 0.025 && revMean < 0.025, report);
        return report;
    });

    Object.assign(look, before);
    renderer.moving = wasMoving;
    renderer.resize(800, 450);
}
