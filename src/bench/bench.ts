/**
 * WHY: says what the passes cost, the same way every time. Frames run back to back, so the card keeps
 * its full speed. Times are medians unless marked p95 (the 95th percentile).
 */
import { Camera, type Vec3 } from '../camera.ts';
import { openGpu, type Gpu } from '../gpu/device.ts';
import { DEFAULT_LOOK, Renderer } from '../gpu/frame.ts';
import { bind, computeProgram } from '../gpu/programs.ts';
import { parseWarmup, warmShadePipeline, type WarmupReport } from '../gpu/warmup.ts';
import { drapery } from '../world/drapery.ts';
import { Meadow } from '../gpu/meadow.ts';
import { Water } from '../gpu/water.ts';
import { sandMap } from '../gpu/sand.ts';
import { BAY, beach, meadow, shore } from '../world/coast.ts';
import { PassTimer } from '../gpu/timing.ts';
import { buildMarbles, marbleField } from '../scene/marbles.ts';
import { Day } from '../world/day.ts';
import { RADIUS, buildGround } from '../world/ground.ts';
import { lookingSoon } from '../world/looking.ts';
import { shadeBurst } from './burst.ts';
import { groundsBench } from './grounds.ts';

export interface Row { name: string; splats: number; cut: number; splat: number; shade: number }
export interface RayRow { name: string; rays: number; ms: number }
export interface GroundRow { name: string; splats: number; bricks: number; boxes: number; ms: Record<string, number> }
/** A 4K screen, drawn whole or with fewer lines and the upscaler (step 7). `whole`: first pass to last, ms. */
export interface UpscaleRow { name: string; drawn: string; bricks: number; boxes: number; splats: number; whole: number; ms: Record<string, number> }
export interface Report { burst?: ReturnType<typeof shadeBurst>; warmup?: WarmupReport; card: string; size: string; rows: Row[]; ground: GroundRow[]; upscale: UpscaleRow[]; rays: RayRow[]; errors: string[] }

const history = new URLSearchParams(location.search).has('history');
const spikes = new URLSearchParams(location.search).has('spikes');
const warmupPlan = parseWarmup(location.search);
const emission = !spikes && new URLSearchParams(location.search).has('emission');

const cloth = new URLSearchParams(location.search).has('cloth');
const kelp = new URLSearchParams(location.search).has('kelp');
const raster = new URLSearchParams(location.search).has('raster');
const ocean = new URLSearchParams(location.search).has('ocean');
const surface = new URLSearchParams(location.search).has('surface');
const particles = kelp || raster || new URLSearchParams(location.search).has('particles');
const grass = new URLSearchParams(location.search).has('meadow');
const biomes = new URLSearchParams(location.search).has('grounds');
const coast = grass || cloth || ocean || surface || particles || new URLSearchParams(location.search).has('water');

const median = (values: number[]): number => values.sort((a, b) => a - b)[values.length >> 1] ?? NaN;

async function drawFrames(gpu: Gpu, renderer: Renderer, camera: Camera, count: number, each?: () => void, screen?: GPUTexture): Promise<void> {
    for (let i = 0; i < count; i++) {
        each?.();
        renderer.frame(camera.view(), screen?.createView() ?? null);
        if (i % 4 === 3) await gpu.device.queue.onSubmittedWorkDone();
    }
    await gpu.device.queue.onSubmittedWorkDone();
    await new Promise((done) => { setTimeout(done, 50); });
}

/** `each` runs before every frame. With a screen, the upscaler and presentation run as on the page. */
async function frames(gpu: Gpu, renderer: Renderer, camera: Camera, count: number, each?: () => void, screen?: GPUTexture): Promise<Map<string, number>> {
    const times = new Map<string, number[]>();
    const whole: number[] = [];
    renderer.timer.onWhole = (ms) => { whole.push(ms); };
    renderer.timer.onFrame = (passes) => {
        // Total each frame before taking medians. Roots share a pass with surf.
        if (passes.has('canopy') && passes.has('roots')) {
            const garden = times.get('garden') ?? [];
            garden.push(passes.get('canopy')! + passes.get('roots')!);
            times.set('garden', garden);
        }
        if (passes.has('ocean transport')) {
            const solve = times.get('ocean solve') ?? [];
            solve.push((passes.get('ocean transport') ?? 0) + (passes.get('ocean divergence') ?? 0)
                + (passes.get('ocean relax') ?? 0) + (passes.get('ocean project') ?? 0));
            times.set('ocean solve', solve);
        }
        if (passes.has('water trace') && passes.has('water shade')) {
            const render = times.get('water render') ?? [];
            render.push(passes.get('water trace')! + (passes.get('water sun') ?? 0) + (passes.get('water caustic') ?? 0) + passes.get('water shade')!);
            times.set('water render', render);
        }
        for (const [name, ms] of passes) times.set(name, [...(times.get(name) ?? []), ms]);
    };
    await drawFrames(gpu, renderer, camera, count, each, screen);
    renderer.timer.onFrame = null;
    renderer.timer.onWhole = null;
    times.set('whole', whole);
    // A short run of slow frames can disappear in a median.
    const result = new Map<string, number>();
    for (const [name, samples] of times) {
        result.set(name, median(samples));   // leaves the samples in order
        if ((name === 'garden' || name === 'canopy' || name === 'particles' || name === 'whole' || name === 'upscale'
            || name === 'splat' || name === 'shade' || name === 'cloth' || name === 'water' || name === 'meadow'
            || name === 'ocean solve' || name === 'ocean transport' || name === 'ocean divergence'
            || name === 'ocean relax' || name === 'ocean project' || name === 'water render') && samples.length) {
            result.set(name + ' samples', samples.length);
            result.set(name + ' p95', samples[Math.ceil(samples.length * 0.95) - 1]!);
        }
    }
    return result;
}

// A handful of slow frames can fall outside even p99. Keep the slowest run of 16 as well
// as the single worst reading. Do this before sorting the samples for the percentiles.
function spread(name: string, ms: number[]): Record<string, number> {
    let sum = 0, worst = 0, end = 0;
    for (let i = 0; i < ms.length; i++) {
        sum += ms[i]! - (ms[i - 16] ?? 0);
        if (i >= 15 && sum > worst) { worst = sum; end = i + 1; }
    }
    const middle = median(ms);   // sorts in place
    return {
        [name]: middle,
        [name + ' p95']: ms[Math.ceil(ms.length * 0.95) - 1] ?? NaN,
        [name + ' p99']: ms[Math.ceil(ms.length * 0.99) - 1] ?? NaN,
        [name + ' max']: ms.at(-1) ?? NaN,
        [name + ' worst 16']: end ? worst / 16 : NaN,
        [name + ' ending at']: end || NaN,
    };
}

async function rays(gpu: Gpu): Promise<RayRow[]> {
    const { device } = gpu;
    const volume = device.createTexture({
        label: 'distance', size: [256, 256, 256], dimension: '3d', format: 'r16float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    const answers = device.createBuffer({ size: 65536 * 64 * 4, usage: GPUBufferUsage.STORAGE });
    const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const fill = await computeProgram(gpu, 'bench-rays', { entry: 'fill' });
    const kinds = [
        ['sun, through a distance volume', await computeProgram(gpu, 'bench-rays', { entry: 'march', constants: { CANOPY: 0 } })],
        ['canopy, 32 fixed steps', await computeProgram(gpu, 'bench-rays', { entry: 'march', constants: { CANOPY: 1 } })],
    ] as const;
    const first = device.createCommandEncoder();
    const pass = first.beginComputePass();
    pass.setPipeline(fill);
    pass.setBindGroup(0, bind(gpu, fill, volume.createView()));
    pass.dispatchWorkgroups(64, 64, 64);
    pass.end();
    device.queue.submit([first.finish()]);

    const rows: RayRow[] = [];
    for (const [name, program] of kinds) {
        const group = bind(gpu, program, null, volume.createView(), sampler, answers);
        for (const pages of [16384, 65536]) {
            const timer = new PassTimer(gpu, 1);
            const times: number[] = [];
            timer.onFrame = (t) => { times.push(t.get('rays')!); };
            for (let i = 0; i < 40; i++) {
                const encoder = device.createCommandEncoder();
                timer.begin(true);
                const march = encoder.beginComputePass(timer.pass('rays'));
                march.setPipeline(program);
                march.setBindGroup(0, group);
                march.dispatchWorkgroups(256, pages / 256);
                march.end();
                timer.end(encoder);
                device.queue.submit([encoder.finish()]);
                timer.collect();
                if (i % 4 === 3) await device.queue.onSubmittedWorkDone();
            }
            await new Promise((done) => { setTimeout(done, 50); });
            rows.push({ name, rays: pages * 64, ms: median(times) });
        }
    }
    volume.destroy();
    answers.destroy();
    return rows;
}

// Outside timed frames only. WebGPU drawIndirect reads the instance count second.
async function instanceCount(gpu: Gpu, draw: GPUBuffer): Promise<number> {
    const copy = gpu.device.createBuffer({ size: draw.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    try {
        const encoder = gpu.device.createCommandEncoder();
        encoder.copyBufferToBuffer(draw, 0, copy, 0, draw.size);
        gpu.device.queue.submit([encoder.finish()]);
        await copy.mapAsync(GPUMapMode.READ);
        return new Uint32Array(copy.getMappedRange())[1]!;
    } finally { copy.destroy(); }
}

function screenTimes(times: Map<string, number>): Record<string, number> {
    return Object.fromEntries(['upscale samples', 'upscale', 'upscale p95', 'whole', 'whole p95'].map(name => {
        const value = times.get(name);
        if (!Number.isFinite(value)) throw new Error('Missing GPU time for ' + name);
        return [name, value!];
    }));
}

async function ground(gpu: Gpu, renderer: Renderer, camera: Camera): Promise<{ rows: GroundRow[]; upscale: UpscaleRow[]; burst?: ReturnType<typeof shadeBurst>; warmup?: WarmupReport }> {
    const scene = await buildGround(gpu, undefined, { measureEmission: emission });
    await renderer.setScene(scene);
    renderer.look.everything = false;
    renderer.look.radius = DEFAULT_LOOK.radius;
    const rows: GroundRow[] = [];
    const views: [string, number, number][] = [
        // Name, metres above the ground at the start of the walk, gaze up or down.
        ['standing at the start', 1.7, -0.05], ['looking at your feet', 1.7, -1.1], ['60 m up', 60, -0.5], ['2 km up', 2000, -0.25], ['from orbit', 12e6, -1.57],
    ];
    camera.round = true;
    const l = Math.hypot(0.2, 0.6, 0.8);
    const far = (away: number): Vec3 => [0.2 / l * away, 0.6 / l * away, -0.8 / l * away];
    let depth = 0;
    renderer.onFeet = (_, h) => { depth = h[12]!; };
    const splat: number[] = [], shade: number[] = [], whole: number[] = [];
    const timeline: ReadonlyMap<string, number>[] = [];
    const sample = (t: ReadonlyMap<string, number>): void => {
        timeline.push(t);
        const raster = t.get('splat');
        if (raster !== undefined) splat.push(raster);
        const ms = t.get('shade');
        if (ms !== undefined) shade.push(ms);
    };
    if (spikes) {
        renderer.timer.onWhole = (ms) => { whole.push(ms); };
        renderer.timer.onFrame = sample;
    }
    const settle = async (): Promise<number[]> => {
        const making: number[] = [];
        let made = -1;
        if (!spikes) renderer.timer.onFrame = (t) => { if (t.has('build')) making.push(t.get('build')!); };
        for (let i = 0, quiet = 0; i < 900 && quiet < 20; i++) {
            renderer.frame(camera.view(), null);
            await gpu.device.queue.onSubmittedWorkDone();
            quiet = scene.stats.waiting === 0 && scene.stats.made === made ? quiet + 1 : 0;
            made = scene.stats.made;
        }
        if (!spikes) renderer.timer.onFrame = null;
        return making;
    };
    // Down in steps: from far up the ground is known to a few metres only.
    let high = RADIUS + 15000;
    renderer.round = true;
    renderer.moving = false;
    if (coast) {
        const sea = renderer.water = await Water.load(gpu, kelp, ocean, surface);
        const screen = gpu.device.createTexture({ size: [renderer.width, renderer.height], format: navigator.gpu.getPreferredCanvasFormat(), usage: GPUTextureUsage.RENDER_ATTACHMENT });
        if (cloth) {
            // Use the same camera, cloth and high tide as the interactive trial.
            const canvas = document.createElement('canvas');
            canvas.id = 'view';
            document.querySelector('main')!.append(canvas);
            const trial = await drapery(gpu, camera, sea, true);
            renderer.cloth = trial.sheet;
            trial.home();
        } else shore(camera);
        renderer.look.sun = new Day(BAY, 16.65).sun;
        renderer.deep = 6;
        await settle();
        if (grass) {
            const plot = renderer.meadow = await Meadow.load(gpu, 1);
            const prepare = scene.prepare;
            renderer.deep = 1.7;
            sea.swash.ready = true;
            for (const view of ['Beach', 'Meadow', 'Inland']) {
                if (view === 'Beach') beach(camera);
                else meadow(camera);
                if (view === 'Inland') camera.turn(2.5);
                scene.prepare = prepare;
                await settle();
                scene.prepare = undefined;
                for (const on of [false, true, true, false]) {
                    plot.density = Number(on);
                    sea.seconds = 0;
                    sea.swash.reset();
                    renderer.upscaler.forget();
                    let tick = 0;
                    const step = () => { plot.time = sea.seconds = ++tick / 60; };
                    await drawFrames(gpu, renderer, camera, 48, step, screen);
                    const t = await frames(gpu, renderer, camera, 144, step, screen);
                    if (on && !(t.get('meadow')! > 0)) throw new Error('No grass pass');
                    const { splats, pages, blocks } = renderer.drawn;
                    rows.push({
                        name: view + (on ? ' grass' : ' bare'), splats, bricks: pages, boxes: blocks,
                        ms: {
                            meadow: t.get('meadow') ?? 0, 'meadow p95': t.get('meadow p95') ?? 0,
                            whole: t.get('whole')!, 'whole p95': t.get('whole p95')!,
                        },
                    });
                }
            }
            scene.prepare = prepare;
            screen.destroy();
            return { rows, upscale: [] };
        }
        if (surface) {
            const { eye: shoreEye, right: shoreRight } = camera.view();
            const heading = [...camera.heading] as Vec3;
            const placeAt = (forward: number, side: number, height: number): Vec3 => {
                const p = shoreEye.map((v, k) => v + forward * heading[k]! + side * shoreRight[k]!);
                const len = Math.hypot(...p);
                return p.map(v => v * (RADIUS + height) / len) as Vec3;
            };
            const views = [
                { name: 'Shore', setup: () => { shore(camera); renderer.deep = 6; sea.level = 0; sea.swell = 1.8; sea.swash.ready = false; }, move: false, pools: false },
                { name: 'Beach', setup: () => { beach(camera); renderer.deep = 1.7; sea.level = 1.39; sea.swell = 1.0; sea.swash.ready = true; }, move: false, pools: true },
                { name: 'Shallows', setup: () => { shore(camera); camera.eye = placeAt(34, -13, 5); camera.pitch = -0.72; renderer.deep = 1.7; sea.level = 0; sea.swell = 1.0; sea.swash.ready = false; }, move: false, pools: false },
                { name: 'Offshore', setup: () => { shore(camera); camera.eye = placeAt(70, -13, 5); camera.pitch = -0.35; renderer.deep = 6; sea.level = 0; sea.swell = 1.4; sea.swash.ready = false; }, move: false, pools: false },
                { name: 'Grazing', setup: () => { shore(camera, 6); camera.turn(-0.94); camera.pitch = -0.08; renderer.deep = 6; sea.level = 0; sea.swell = 1.4; sea.swash.ready = false; }, move: true, pools: false },
            ];
            const prepare = scene.prepare;
            for (const v of views) {
                v.setup();
                sea.ocean = 1;
                sea.fastOcean = true;
                sea.fastSurface = true;
                sea.surf.ocean.measure = false;
                await settle();
                const baseEye = [...camera.eye] as Vec3;
                const baseHeading = [...camera.heading] as Vec3;
                const baseRight = [...camera.view().right] as Vec3;
                const basePitch = camera.pitch;
                scene.prepare = undefined;
                for (const split of [false, true]) {
                    sea.surf.ocean.measure = split;
                    const mode = split ? 'stages' : 'natural';
                    const arms = split
                        ? (['ref', 'opt', 'opt', 'ref', 'ref', 'opt'] as const)
                        : (['ref', 'opt', 'opt', 'ref', 'ref', 'opt', 'opt', 'ref'] as const);
                    for (const arm of arms) {
                        sea.fastSurface = arm === 'opt';
                        sea.seconds = 0;
                        if (v.pools) sea.swash.reset();
                        camera.eye = [...baseEye] as Vec3;
                        camera.heading = [...baseHeading] as Vec3;
                        camera.pitch = basePitch;
                        renderer.upscaler.forget();
                        let tick = 0;
                        const step = () => {
                            sea.seconds = ++tick / 60;
                            if (v.move) {
                                const a = tick * 2 * Math.PI / 72;
                                camera.eye = baseEye.map((val, k) => val + 2.0 * Math.sin(a) * baseRight[k]!) as Vec3;
                                camera.heading = [...baseHeading] as Vec3;
                                camera.turn(0.08 * Math.sin(a));
                            }
                        };
                        await drawFrames(gpu, renderer, camera, v.pools ? 96 : 48, step, screen);
                        sea.surf.ocean.dispatches = 0;
                        const t = await frames(gpu, renderer, camera, 144, step, screen);
                        if (sea.surf.ocean.dispatches !== 144) throw new Error(`Expected 144 ocean dispatches in ${v.name} ${mode} ${arm}, got ${sea.surf.ocean.dispatches}`);
                        if (v.pools && !sea.swash.active) throw new Error('Beach swash did not run');
                        const { splats, pages, blocks } = renderer.drawn;
                        rows.push({
                            name: `${v.name} ${mode} ${arm}`, splats, bricks: pages, boxes: blocks,
                            ms: {
                                dispatches: sea.surf.ocean.dispatches,
                                water: t.get('water') ?? NaN,
                                'water p95': t.get('water p95') ?? NaN,
                                trace: t.get('water trace') ?? NaN,
                                sun: t.get('water sun') ?? NaN,
                                caustic: t.get('water caustic') ?? NaN,
                                shade: t.get('water shade') ?? NaN,
                                render: t.get('water render') ?? NaN,
                                'render p95': t.get('water render p95') ?? NaN,
                                whole: t.get('whole') ?? NaN,
                                'whole p95': t.get('whole p95') ?? NaN,
                            },
                        });
                    }
                }
                scene.prepare = prepare;
            }
            sea.surf.ocean.measure = false;
            screen.destroy();
            scene.destroy();
            return { rows, upscale: [] };
        }
        if (ocean) {
            const { eye: shoreEye, right: shoreRight } = camera.view();
            const heading = [...camera.heading] as Vec3;
            const placeAt = (forward: number, side: number, height: number): Vec3 => {
                const p = shoreEye.map((v, k) => v + forward * heading[k]! + side * shoreRight[k]!);
                const len = Math.hypot(...p);
                return p.map(v => v * (RADIUS + height) / len) as Vec3;
            };
            const views = [
                { name: 'Shore', eye: [...shoreEye] as Vec3, pitch: camera.pitch, deep: 6, swell: 1.8, move: false },
                { name: 'Offshore', eye: placeAt(70, -13, 5), pitch: -0.35, deep: 6, swell: 1.4, move: false },
                { name: 'Dive', eye: placeAt(34, -13, -4), pitch: 0.07, deep: 1.7, swell: 1.0, move: false },
                { name: 'Moving', eye: placeAt(34, -13, -3.5), pitch: 0.05, deep: 1.7, swell: 1.2, move: true },
            ] as const;
            const prepare = scene.prepare;
            for (const view of views) {
                camera.eye = [...view.eye] as Vec3;
                camera.pitch = view.pitch;
                renderer.deep = view.deep;
                sea.swell = view.swell;
                sea.ocean = 1;
                sea.surf.ocean.measure = false;
                await settle();
                const baseEye = [...camera.eye] as Vec3;
                const baseRight = [...camera.view().right] as Vec3;
                const baseUp = baseEye.map(v => v / Math.hypot(...baseEye)) as Vec3;
                scene.prepare = undefined;
                for (const split of [true, false]) {
                    sea.surf.ocean.measure = split;
                    const mode = split ? 'stages' : 'natural';
                    for (const arm of ['ref', 'opt', 'off', 'off', 'opt', 'ref', 'opt', 'ref', 'off'] as const) {
                        const on = arm !== 'off';
                        sea.ocean = on ? 1 : 0;
                        sea.fastOcean = arm === 'opt';
                        sea.seconds = 0;
                        camera.eye = [...baseEye] as Vec3;
                        renderer.upscaler.forget();
                        let tick = 0;
                        const step = () => {
                            sea.seconds = ++tick / 60;
                            if (view.move) {
                                const a = tick * 2 * Math.PI / 72;
                                const sx = 2.5 * Math.sin(a), sy = 1.1 * Math.cos(a);
                                camera.eye = baseEye.map((v, k) => v + sx * baseRight[k]! + sy * baseUp[k]!) as Vec3;
                            }
                        };
                        await drawFrames(gpu, renderer, camera, 48, step, screen);
                        sea.surf.ocean.dispatches = 0;
                        sea.surf.ocean.scrolls = 0;
                        const t = await frames(gpu, renderer, camera, 144, step, screen);
                        const dispatches = sea.surf.ocean.dispatches;
                        const scrolls = sea.surf.ocean.scrolls;
                        if (on && dispatches !== 144) throw new Error(`Expected 144 ocean dispatches in ${view.name} ${mode} ${arm}, got ${dispatches}`);
                        if (!on && dispatches !== 0) throw new Error(`Expected 0 ocean dispatches when off in ${view.name}, got ${dispatches}`);
                        if (on && view.move && scrolls < 8) throw new Error(`Expected grid scrolls in ${view.name}, got ${scrolls}`);
                        const { splats, pages, blocks } = renderer.drawn;
                        rows.push({
                            name: `${view.name} ${mode} ${arm}`, splats, bricks: pages, boxes: blocks,
                            ms: {
                                dispatches, scrolls,
                                transport: t.get('ocean transport') ?? NaN,
                                divergence: t.get('ocean divergence') ?? NaN,
                                relax: t.get('ocean relax') ?? NaN,
                                project: t.get('ocean project') ?? NaN,
                                solve: t.get('ocean solve') ?? NaN,
                                'solve p95': t.get('ocean solve p95') ?? NaN,
                                render: t.get('water render') ?? NaN,
                                'render p95': t.get('water render p95') ?? NaN,
                                water: t.get('water') ?? NaN,
                                'water p95': t.get('water p95') ?? NaN,
                                whole: t.get('whole') ?? NaN,
                                'whole p95': t.get('whole p95') ?? NaN,
                            },
                        });
                    }
                }
                scene.prepare = prepare;
            }
            sea.surf.ocean.measure = false;
            screen.destroy();
            scene.destroy();
            return { rows, upscale: [] };
        }
        if (kelp) {
            const { eye, right } = camera.view();
            const at = eye.map((v, k) => v + 34 * camera.heading[k]! - 13 * right[k]!);
            const prepare = scene.prepare;
            sea.surf.measureKelp = true;
            for (const [view, height, pitch] of [['Dive', -4, 0.07], ['Above', 5, -0.72]] as const) {
                camera.eye = at.map(v => v * (RADIUS + height) / Math.hypot(...at)) as Vec3;
                camera.pitch = pitch;
                renderer.deep = 1.7;
                await settle();
                scene.prepare = undefined;
                for (const mode of ['full', 'fast', 'layers', 'layers', 'fast', 'full', 'fast', 'full', 'layers']) {
                    sea.surf.fastKelp = mode !== 'full';
                    sea.surf.layered = mode === 'layers';
                    renderer.upscaler.forget();
                    let tick = 0;
                    const step = () => { sea.seconds = ++tick / 60; };
                    await drawFrames(gpu, renderer, camera, 48, step, screen);
                    const t = await frames(gpu, renderer, camera, 144, step, screen);
                    const instances = await instanceCount(gpu, sea.surf.command);
                    if (!instances || !t.has('garden')) throw new Error('Missing kelp in ' + view);
                    const { splats, pages, blocks } = renderer.drawn;
                    rows.push({ name: view + ' ' + mode, splats, bricks: pages, boxes: blocks,
                        ms: { instances, 'garden samples': t.get('garden samples')!, canopy: t.get('canopy')!,
                            garden: t.get('garden')!, 'garden p95': t.get('garden p95')!,
                            whole: t.get('whole')!, 'whole p95': t.get('whole p95')! } });
                }
                scene.prepare = prepare;
            }
            screen.destroy();
            scene.destroy();
            return { rows, upscale: [] };
        }
        if (particles) {
            // The same dive as the water check. Freeze terrain and repeat the
            // wave clock and camera path, including all eight jitter phases.
            const { eye, right } = camera.view();
            const at = eye.map((v, k) => v + 34 * camera.heading[k]! - 13 * right[k]!);
            const length = Math.hypot(...at);
            // At the surface look back towards the breaking water. Looking
            // out to sea submitted mist but left the sampled pixels dry.
            const height = raster ? 0.25 : -4;
            const dive = at.map(v => v * (RADIUS + height) / length) as Vec3;
            sea.surf.measureParticles = true;
            const prepare = scene.prepare;
            const views = raster ? ['Spray', 'Waterline'] : ['Kelp', 'Bed'];
            if (raster) sea.swell = 1.8;
            for (const view of views) {
                if (view !== 'Spray') {
                    camera.eye = dive;
                    if (raster) camera.turn(Math.PI);
                    camera.pitch = raster ? 0.02 : view === 'Bed' ? -0.65 : 0.07;
                    renderer.deep = 1.7;
                    await settle();
                }
                const pitch = camera.pitch;
                scene.prepare = undefined;
                for (const on of [false, true, true, false, false, true]) {
                    if (raster) sea.surf.cullSpray = on;
                    else sea.surf.compactParticles = on;
                    renderer.upscaler.forget();
                    let tick = 0;
                    const step = () => {
                        sea.seconds = ++tick / 60;
                        if (view === 'Bed') camera.pitch = pitch + 0.14 * Math.sin(tick * Math.PI / 48);
                    };
                    await drawFrames(gpu, renderer, camera, 48, step, screen);
                    const t = await frames(gpu, renderer, camera, 144, step, screen);
                    const instances = raster ? await instanceCount(gpu, sea.surf.sprayDraw) : sea.surf.particleCount;
                    if (!instances || sea.submerged === raster || !t.has('particles')) throw new Error('Missing particles in ' + view);
                    const { splats, pages, blocks } = renderer.drawn;
                    const label = raster ? (on ? ' culled' : ' full') : (on ? ' compact' : ' full');
                    rows.push({ name: view + label, splats, bricks: pages, boxes: blocks,
                        ms: { instances, 'particle samples': t.get('particles samples')!, particles: t.get('particles')!,
                            'particles p95': t.get('particles p95')!, whole: t.get('whole')!, 'whole p95': t.get('whole p95')! } });
                }
                scene.prepare = prepare;
            }
            screen.destroy();
            scene.destroy();
            return { rows, upscale: [] };
        }
        // Keep the bay comparison. Then move to the playable beach and advance
        // the column grid and free liquid continuously through three blocks.
        const block = async (name: string, bank = false) => {
            const on = name !== 'Dry';
            sea.enabled = on;
            sea.swell = cloth || bank || name === 'Swell' ? 1 : 0;
            if (renderer.cloth) {
                renderer.cloth.reset();
                renderer.cloth.gap = 1 / 60;
            }
            if (!bank) sea.seconds = 0;
            const step = () => { sea.seconds += 1 / 60; };
            await drawFrames(gpu, renderer, camera, 48, step, screen);
            const t = await frames(gpu, renderer, camera, 180, step, screen);
            const { splats, pages, blocks } = renderer.drawn;
            if (on && !t.has('water')) throw new Error('Missing GPU time for water');
            if (bank && !sea.swash.active) throw new Error('Beach grid did not start');
            const parcels = bank ? await instanceCount(gpu, sea.swash.liquid.draw) : 0;
            rows.push({ name, splats, bricks: pages, boxes: blocks,
                ms: { ...(cloth ? { cloth: t.get('cloth')!, 'cloth p95': t.get('cloth p95')! } : { parcels }),
                      water: t.get('water') ?? (on ? NaN : 0), 'water p95': t.get('water p95') ?? (on ? NaN : 0),
                      ...screenTimes(t) } });
        };
        for (const name of cloth ? ['Wash 1', 'Wash 2', 'Wash 3'] : ['Dry', 'Ripples', 'Swell', 'Swell', 'Ripples', 'Dry']) await block(name);
        if (!cloth) {
            beach(camera);
            renderer.deep = 1.7;
            await settle();
            sea.level = 1.39;
            sea.seconds = 0;
            sea.swash.ready = true;
            for (let i = 1; i <= 3; i++) await block('Beach, high tide ' + i, true);
            if (!rows.some(row => (row.ms.parcels ?? 0) > 0)) throw new Error('No free liquid sampled at high tide');
        }
        screen.destroy();
        scene.destroy();
        return { rows, upscale: [] };
    }
    for (const next of [2000, 150, 10]) {
        camera.look(far(high), [0, 0, 0]);
        renderer.feet = { at: far(high), down: far(-1) };
        await settle();
        high += depth + next;
    }
    renderer.feet = null;
    high -= 10;
    const day = new Day([0.2, 0.6, -0.8], 15.5);
    renderer.look.sun = day.sun;
    if (history) {
        const screen = gpu.device.createTexture({ size: [3840, 2160], format: navigator.gpu.getPreferredCanvasFormat(), usage: GPUTextureUsage.RENDER_ATTACHMENT });
        camera.look(far(high + 1.7), [0, 0, 0]);
        camera.pitch = -0.05;
        renderer.deep = 1.7;
        const prepare = scene.prepare;
        for (const lines of [2160, 1440]) {
            renderer.resize(lines * 16 / 9, lines, 3840, 2160);
            await settle();
            scene.prepare = undefined;
            // Eight and eighteen shifts both divide 72. Start each arm
            // at the same phase with a fresh, fully warmed history.
            for (const direct of [false, true, true, false, false, true]) {
                renderer.upscaler.direct = direct;
                renderer.upscaler.forget();
                await drawFrames(gpu, renderer, camera, 72, undefined, screen);
                const t = await frames(gpu, renderer, camera, 144, undefined, screen);
                if (renderer.upscaler.usingDirect !== direct) throw new Error('Wrong history path');
                const { splats, pages, blocks } = renderer.drawn;
                rows.push({ name: lines + (direct ? ' direct' : ' filtered'), splats, bricks: pages, boxes: blocks, ms: screenTimes(t) });
            }
            scene.prepare = prepare;
        }
        screen.destroy();
        scene.destroy();
        return { rows, upscale: [] };
    }
    if (emission) {
        const travel = async (name: string, move: (frame: number) => void): Promise<void> => {
            const times: number[] = [];
            const start = scene.stats.made;
            let i = 0;
            renderer.timer.onWhole = (ms) => whole.push(ms);
            renderer.timer.onFrame = (passes) => {
                const ms = passes.get('emit');
                if (ms !== undefined) times.push(ms);
            };
            await drawFrames(gpu, renderer, camera, 240, () => move(i++));
            renderer.timer.onWhole = renderer.timer.onFrame = null;
            if (!times.length || !whole.length) throw new Error('No GPU timestamps for ' + name);
            rows.push({
                name, splats: renderer.drawn.splats, bricks: renderer.drawn.pages, boxes: renderer.drawn.blocks,
                ms: {
                    'families': scene.stats.made - start, 'emit samples': times.length,
                    'emit mean': times.reduce((a, b) => a + b, 0) / times.length,
                    ...spread('emit', times), ...spread('whole', whole),
                },
            });
            whole.length = 0;
        };
        camera.look(far(high + 1.7), [0, 0, 0]);
        camera.pitch = -0.1;
        renderer.deep = 1.7;
        await travel('Arrival', () => {});
        await settle();
        const swing: Vec3 = [0, 0, 0];
        renderer.moving = true;
        await travel('Four half turns', (i) => {
            const before = camera.view().ahead;
            camera.turn((Math.floor(i / 60) % 2 === 0 ? 1 : -1) * Math.PI / 60);
            const ahead = camera.view().ahead;
            for (let k = 0; k < 3; k++) swing[k] += ((ahead[k]! - before[k]!) * 120 - swing[k]!) / 6;
            renderer.soon = { eye: camera.eye, ahead: lookingSoon(ahead, swing) };
        });
        renderer.soon = null;
        renderer.moving = false;
        camera.look(far(high + 100), [0, 0, 0]);
        camera.pitch = -0.25;
        renderer.deep = 100;
        await settle();
        renderer.moving = true;
        const start = camera.eye;
        const speed = camera.heading.map((v) => v * 1000) as Vec3;
        const at = (t: number): Vec3 => start.map((v, k) => v + speed[k]! * t) as Vec3;
        await travel('100 m up at 1 km/s', (i) => {
            camera.eye = at(i / 120);
            renderer.speed = speed;
            renderer.soon = { eye: at(i / 120 + 0.35), ahead: camera.view().ahead };
        });
        scene.destroy();
        return { rows, upscale: [] };
    }
    for (const [name, above, pitch] of views) {
        camera.look(far(high + above), [0, 0, 0]);
        renderer.deep = above;
        camera.pitch = pitch;
        const making = await settle();
        if (spikes) {
            // Use just one shade pipeline from the first ground frame. Mixing two pipelines
            // in a short comparison put a slow spell on whichever one started second.
            const save = (phase: string): void => {
                if (!splat.length || !shade.length || !whole.length) throw new Error('No GPU timestamps for ' + phase);
                rows.push({
                    name: phase, splats: renderer.drawn.splats, bricks: renderer.drawn.pages, boxes: renderer.drawn.blocks,
                    ms: {
                        'splat samples': splat.length, ...spread('splat', splat),
                        'shade samples': shade.length, ...spread('shade', shade),
                        'whole samples': whole.length, ...spread('whole', whole),
                    },
                });
                splat.length = shade.length = whole.length = 0;
            };
            await new Promise((done) => { setTimeout(done, 50); });
            save('Building ground');
            let warmup: WarmupReport | undefined;
            if (warmupPlan) {
                warmup = await warmShadePipeline(renderer, warmupPlan);
            }
            const screen = gpu.device.createTexture({
                size: [renderer.width, renderer.height], format: navigator.gpu.getPreferredCanvasFormat(), usage: GPUTextureUsage.RENDER_ATTACHMENT,
            });
            try {
                await drawFrames(gpu, renderer, camera, 1500, undefined, screen);
                save('Standing at 1440p');
            } finally {
                renderer.timer.onFrame = renderer.timer.onWhole = null;
                screen.destroy();
                scene.destroy();
            }
            return { rows, upscale: [], burst: shadeBurst(timeline), warmup };
        }
        // Still, and then with the sun dragged an hour a second: then charts are drawn in every frame.
        for (const dragged of [false, true]) {
            const t = await frames(gpu, renderer, camera, 80, dragged ? () => { day.set(day.hours + 1 / 120); renderer.look.sun = day.sun; } : undefined);
            rows.push({
                name: `${name}${dragged ? ', sun dragged' : ''}, ${(100 * scene.stats.full).toFixed(0)} % full`,
                splats: renderer.drawn.splats, bricks: renderer.drawn.pages, boxes: renderer.drawn.blocks,
                ms: {
                    ...Object.fromEntries(['whole', 'whole p95', 'choose', 'charts', 'air', 'cut', 'hull', 'splat', 'splat p95', 'wide', 'shade', 'shade p95', 'filter'].map((k) => [k, t.get(k) ?? NaN])),
                    'most to make': Math.max(...making),
                },
            });
        }
        day.set(15.5);
        renderer.look.sun = day.sun;
    }

    // A 4K screen: every pixel drawn, or 1440 lines and the upscaler, with the ground made for the pixels shown or for
    // those drawn (`shownDetail`).
    const upscale: UpscaleRow[] = [];
    const screen = gpu.device.createTexture({ size: [3840, 2160], format: navigator.gpu.getPreferredCanvasFormat(), usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const ways: [string, number, number][] = [['every pixel', 2160, 1], ['1440 lines, ground for the pixels shown', 1440, 1], ['1440 lines, ground for the pixels drawn', 1440, 0]];
    for (const [name, above, pitch] of [['standing at the start', 1.7, -0.05], ['60 m up', 60, -0.5]] as const) {
        for (const [how, lines, shownDetail] of ways) {
            renderer.resize(Math.round(lines * 16 / 9), lines, 3840, 2160);
            renderer.look.shownDetail = shownDetail;
            camera.look(far(high + above), [0, 0, 0]);
            renderer.deep = above;
            camera.pitch = pitch;
            await settle();
            await frames(gpu, renderer, camera, 30, undefined, screen);
            const t = await frames(gpu, renderer, camera, 80, undefined, screen);
            upscale.push({
                name: `${name}, ${how}`, drawn: `${renderer.width} x ${renderer.height}`,
                bricks: renderer.drawn.pages, boxes: renderer.drawn.blocks, splats: renderer.drawn.splats, whole: t.get('whole') ?? NaN,
                ms: Object.fromEntries(['whole p95', 'choose', 'build', 'charts', 'cut', 'hull', 'splat', 'splat p95', 'wide', 'shade', 'shade p95', 'filter', 'upscale', 'present'].map((k) => [k, t.get(k) ?? NaN])),
            });
        }
    }
    screen.destroy();
    renderer.look.shownDetail = DEFAULT_LOOK.shownDetail;
    renderer.resize(2560, 1440);
    camera.round = false;
    renderer.round = false;
    renderer.deep = 1;
    scene.destroy();
    return { rows, upscale };
}

async function run(): Promise<Report> {
    const gpu = await openGpu(() => undefined);
    if (coast && !cloth && !particles && !ocean) sandMap(gpu, true);
    const renderer = new Renderer(gpu, navigator.gpu.getPreferredCanvasFormat());
    renderer.resize(2560, 1440);
    const camera = new Camera();
    const rows: Row[] = [];
    if (biomes) return { card: gpu.card, size: `${renderer.width} x ${renderer.height}`, rows, ground: await groundsBench(gpu, renderer, camera), upscale: [], rays: [], errors: gpu.errors };
    for (const millions of spikes || emission || coast || history ? [] : [5.25, 10.5, 21]) {
        const scene = await buildMarbles(gpu, marbleField(millions * 1e6));
        await renderer.setScene(scene);
        const out = scene.extent;
        // The plan's test: nothing off screen, and every splat one pixel in radius, so it writes about 3 pixels.
        const all: Vec3 = [0, out * 1.5, -out * 1.9];
        const pixel = Math.hypot(...all) / (0.5 * renderer.height / Math.tan(camera.fov / 2));
        const views: [string, Vec3, Vec3, boolean, number?][] = [
            ['every splat on screen, 3 pixels each', all, [0, 0, 0], true, pixel / (0.26 * Math.PI / 32)],
            ['every splat, from the start view', [out * 0.18, out * 0.34, -out * 1.06], [0, 0.6, out * 0.04], true],
        ];
        if (millions === 10.5) {
            views.push(
                ['as drawn, from the start view', [out * 0.18, out * 0.34, -out * 1.06], [0, 0.6, out * 0.04], false],
                ['as drawn, among the marbles', [2, 9, -17], [0, 1, 4], false],
                ['as drawn, one marble fills the view', [1.1, 3.9, -6.2], [-0.2, 3.2, 0], false],
            );
        }
        for (const [name, from, to, everything, radius] of views) {
            camera.look(from, to);
            renderer.look.everything = everything;
            renderer.look.radius = radius ?? DEFAULT_LOOK.radius;
            await frames(gpu, renderer, camera, 60);
            const t = await frames(gpu, renderer, camera, 80);
            rows.push({
                name, splats: renderer.drawn.splats,
                cut: t.get('cut') ?? NaN, splat: t.get('splat') ?? NaN, shade: t.get('shade') ?? NaN,
            });
        }
        scene.destroy();
    }
    const { rows: groundRows, upscale, burst, warmup } = await ground(gpu, renderer, camera);
    return { burst, warmup, card: gpu.card, size: `${renderer.width} x ${renderer.height}`, rows, ground: groundRows, upscale, rays: spikes || emission || coast || history ? [] : await rays(gpu), errors: gpu.errors };
}

run().then((report) => {
    (window as unknown as { report: Report }).report = report;
    document.documentElement.dataset.ready = 'true';
}, (error: unknown) => {
    document.getElementById('trouble')!.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
    document.documentElement.dataset.ready = 'failed';
});
