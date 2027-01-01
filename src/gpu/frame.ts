/**
 * WHY: the order of work in a frame, what the shaders are told of it, and what the renderer keeps from one to the next. The passes of the picture are in frame-passes.ts, what comes back from the card in
 * frame-answers.ts, and the words the page needs in look.ts.
 */
import type { Vec3, View } from '../camera.ts';
import type { Scene } from '../scene/scene.ts';
import { Air, airBox, exposureFor, hazeRange, highOf } from './air.ts';
import { LitGas } from '../world/lit-gas.ts';
import type { Gpu } from './device.ts';
import { AIM_BYTES, AT_AIM, AT_COUNTS, AT_HEIGHTS, AT_METER, AT_STEPS, AT_WIDE, BACK_BYTES, COUNT_BYTES, HEIGHTS, METER_BYTES, STEPS_BYTES, WIDE_BYTES, WORK_BYTES, aimIn, asksAnew, drawnIn, feltIn, meterIn, popsIn, type Asked } from './frame-answers.ts';
import { MOST_TIES, compute, drawPicture, type Groups } from './frame-passes.ts';
import { loadPrograms, type BuildPrograms, type Programs } from './frame-programs.ts';
import { Records, constant, structLayout, type Layout } from './layout.ts';
import { loosePrograms, type Loose } from './loose.ts';
import { DEFAULT_LOOK, wayThrough, type Aiming, type Drawn, type Feet, type Look, type Meter, type Pops, type Spot } from './look.ts';
import { COMMON, bind, computeProgram, shaderText } from './programs.ts';
import { SUN_WIDTH, SunMap, sunPrograms, type SunPrograms } from './sun-map.ts';
import { BiteView } from './bite.ts';
import { GlowView } from './glow.ts';
import { Lines } from './lines.ts';
import { Mend } from './mend.ts';
import { Strikes } from './strikes.ts';
import { PassTimer } from './timing.ts';
import { Upscaler } from './upscaler.ts';
import { NONE_GREAT, NO_SINKS } from '../world/great.ts';
import { MOST_FAMILIES } from '../world/ground.ts';
import { SNOW, snowNow, type SnowFigures } from '../world/snow.ts';

const skyGrid = shaderText('sky-grid');
const DENSITY = constant(skyGrid, 'SKY_DENSITY');
const PROBES = constant(skyGrid, 'SKY_PROBES');
const SCALES = constant(skyGrid, 'SKY_SCALES');

const READBACKS = 6;
const MOST_BLOCKS = 1 << 20;
/** Splats wider than the pixel loop can cover are drawn by wide.wgsl. */
export const MOST_WIDE = 1 << 18;

interface Back { readonly buffer: GPUBuffer; busy: boolean }
/** Of the frame that was asked where it looks. */
interface Aimed { readonly by: Aiming; readonly eye: Vec3; readonly way: Vec3; readonly on: Spot; readonly deep: number; readonly version: number }
const SIGHT_START = 64;     // the sight clock's first tick: see `clock`

export class Renderer {
    readonly timer: PassTimer;
    readonly look: Look = { ...DEFAULT_LOOK, sun: [...DEFAULT_LOOK.sun] };
    width = 0;
    height = 0;
    /** The size shown, at least the size drawn. */
    shownWidth = 0;
    shownHeight = 0;
    /** Smoothing over time and the upscaler, step 7. */
    readonly upscaler: Upscaler;
    /** What the eye is used to, times the lever: as the last frame was drawn. */
    exposure = 1;
    /** How wet the rain has left the open ground, 0 to 1: src/world/weather.ts. */
    rained = 0;
    /** What the card chose to draw, and what it found, a few frames ago. */
    drawn: Drawn = { splats: 0, pages: 0, blocks: 0, wide: 0, late: 0, worst: 0 };
    meter: Meter = { gaps: 0, open: 0 };
    popped: Pops = { patch: 0, p999: 0, largest: 0 };
    onPops: ((pops: Pops) => void) | null = null;
    /** Who wants to know in every frame what the middle of the picture shows. */
    aiming: Aiming | null = null;
    watch = true;
    /** Where to look for the ground, and who hears the 25 heights, how far up a roof is, and the 39 probes found: see feet.wgsl. */
    feet: Feet | null = null;
    onFeet: ((from: Feet, heights: Float32Array, probes: Float32Array) => void) | null = null;
    /** Where was asked last, in which frame, and how many bricks the ground had made by then. */
    private asked: Asked | null = null;
    /** Where the eye is about to be and to look. Without it the ground is chosen for where it is. */
    soon: { eye: Vec3; ahead: Vec3 } | null = null;
    /** The eye moves or turns, or did a moment ago. While it is still, detail must not go back and forth. */
    moving = true;
    /** What the governor allows: this share of the new ground. */
    share = 1;
    /** The scene is a round world with its middle at the origin. */
    round = false;
    /** About how far the nearest thing is, metres. Depth in the finished picture is kept relative to it. */
    deep = 1;
    readonly snow: SnowFigures = { ...SNOW };
    private hasPaint = false;
    /** Of the eye, metres a second. Ground that streams past is made less fine. */
    speed: Vec3 = [0, 0, 0];

    /** Nearness and splat number for each pixel. */
    seen: GPUBuffer | null = null;
    /** Light, and nearness in the fourth channel: as shaded, and after the filter. */
    picture: GPUTexture | null = null;
    smoothed: GPUTexture | null = null;

    /** Pieces that have come loose from the world, once there were any: loose.ts. */
    private loose_: Loose | null = null;
    private looseShade: GPUBindGroup | null = null;
    get loose(): Loose | null { return this.loose_; }
    set loose(loose: Loose | null) { this.loose_ = loose; this.groups = null; }
    /** For those who keep a record like it: the frame's own. */
    get frameLayout(): Layout { return this.record.layout; }

    private readonly gpu: Gpu;
    private readonly format: GPUTextureFormat;
    private readonly record = new Records(structLayout(COMMON, 'Frame'));
    readonly uniform: GPUBuffer;
    private readonly meterBuffer: GPUBuffer;
    private readonly heights: GPUBuffer;
    private readonly steps: GPUBuffer;
    private before: GPUTexture | null = null;
    private popGroup: GPUBindGroup | null = null;
    private elapsed = 1e-3;
    private tickedAt = performance.now();
    private readonly blocks: GPUBuffer;
    private readonly wide: GPUBuffer;
    private readonly noneWide: GPUBuffer;
    /** For cards without 64-bit atomics: nearest32.wgsl. */
    private readonly ties: GPUBuffer | null;
    private readonly backs: Back[];
    readonly sampler: GPUSampler;
    readonly nearest: GPUSampler;
    private programs: Programs | null = null;
    private buildGroups: BuildGroups | null = null;
    private scene: Scene | null = null;
    /** The Work of the frame, then the pages drawn, then the batches of chunks: `Drawing`, common.wgsl. One store, so that
     * no pass binds more than eight; the dispatches and draws it sizes read their numbers from its head. */
    private drawing: GPUBuffer | null = null;
    private inPicture: GPUBuffer | null = null;
    private sight: GPUBuffer | null = null;
    /** Ticks while the eye moves; each brick on screen notes it (shade.wgsl), and one unseen for 40 ticks may be hidden.
     * It starts well past 40: started at 1, beside notes of 0, no brick had been out of sight long enough, the skyline
     * hid nothing until the eye first moved, and a cold start made every hidden hillside at full detail. */
    private clock = SIGHT_START;
    /** Where each pixel's splat truly is, and which way it faces. */
    offsets: GPUTexture | null = null;
    /** Coverage and freshness packed by snow-find.wgsl. */
    snowed_: GPUTexture | null = null;
    private hullDepth: GPUTexture | null = null;
    /** The least of the hull over squares of 8, 16, 32 and 64 pixels: behind.wgsl. */
    private hullLeast: GPUTexture | null = null;
    private hullView: GPUTextureView | null = null;
    private groups: Groups | null = null;
    private shown: GPUBindGroup | null = null;
    private turn = 0;
    /** The last frame shown was smoothed over time: if not, the next starts a new history. */
    private upscaling = false;
    readonly air: Air;
    private readonly mend: Mend;
    /** What the spade would take. */
    readonly bite: BiteView;
    readonly glow: GlowView;
    /** Stones on their way, for whoever throws them: src/world/shower.ts. */
    readonly lines: Lines;
    readonly strikes: Strikes;
    /** Made when a scene first stands in real light. Until then, empty ones. */
    sunMap: SunMap;
    /** Under way or done: the two programs `buildStep` needs, those of the frame, and those of the sun's view. */
    private firstReady: Promise<BuildPrograms> | null = null;
    private frameReady: Promise<void> | null = null;
    private sunReady: Promise<SunPrograms> | null = null;
    private sunReal = false;
    private readonly density: GPUTexture;
    readonly openings: GPUTexture;
    private probes?: [GPUBindGroup, GPUBindGroup];
    private sunPrograms: SunPrograms | null = null;
    private building: BuildPrograms | null = null;
    private spareReady: Promise<void> | null = null;
    private spares: Readonly<Record<'cut' | 'pops', GPUComputePipeline>> | null = null;
    /** The scene that `lay` has got ready for `buildStep`, until `setScene` makes it whole. */
    private laid: Scene | null = null;

    constructor(gpu: Gpu, format: GPUTextureFormat) {
        const { device } = gpu;
        this.gpu = gpu;
        this.format = format;
        this.timer = new PassTimer(gpu);
        const grid = (label:string, size:[number,number,number]) => device.createTexture({
            label, size, dimension:'3d', format:'rgba8unorm', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING
        });
        this.density = grid('sky density',[DENSITY, DENSITY, DENSITY * SCALES]);
        this.openings = grid('sky access',[3 * PROBES, PROBES, PROBES * SCALES]);
        const own = (label: string, size: number, usage: number): GPUBuffer => device.createBuffer({ label, size, usage });
        const { STORAGE, COPY_DST, COPY_SRC, INDIRECT, UNIFORM, MAP_READ } = GPUBufferUsage;
        this.uniform = own('frame', this.record.layout.size, UNIFORM | COPY_DST);
        this.meterBuffer = own('meter', METER_BYTES, STORAGE | COPY_DST | COPY_SRC);
        this.heights = own('heights', HEIGHTS * 4, STORAGE | COPY_SRC);
        this.steps = own('steps', STEPS_BYTES, STORAGE | COPY_DST | COPY_SRC);
        this.blocks = own('blocks', MOST_BLOCKS * 4, STORAGE | COPY_SRC);
        this.wide = own('wide', WIDE_BYTES + MOST_WIDE * 4, STORAGE | INDIRECT | COPY_DST | COPY_SRC);
        this.noneWide = own('none wide', WIDE_BYTES, COPY_SRC | COPY_DST);
        device.queue.writeBuffer(this.noneWide, 0, new Uint32Array([6, 0, 0, 0]));
        this.ties = gpu.atomics64 ? null : own('ties', 4 + MOST_TIES * 12, STORAGE | COPY_DST);
        this.backs = Array.from({ length: READBACKS }, () => ({ buffer: own('back', BACK_BYTES, MAP_READ | COPY_DST), busy: false }));
        this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
        this.nearest = device.createSampler();
        this.air = new Air(gpu);
        this.mend = new Mend(gpu);
        this.bite = new BiteView(gpu, format);
        this.sunMap = new SunMap(gpu, false);
        this.glow = new GlowView(gpu, format);
        this.lines = new Lines(gpu, format);
        this.strikes = new Strikes(gpu);
        this.upscaler = new Upscaler(gpu, format);
    }

    /**
     * Has every program made, and with `ground` those of the sun's view too. `setScene` waits for it; a start asks for it beside
     * `buildGround`, so that no program waits for another. One after the other they were five waits in a row.
     */
    async prepare(ground: boolean): Promise<void> {
        this.frameReady ??= Promise.all([loadPrograms(this.gpu, this.format, this.first()), this.air.load(this.uniform, this.openings.createView()), this.upscaler.load()])
            .then(([programs]) => { this.programs = programs; });
        if (ground) this.sunReady ??= sunPrograms(this.gpu);
        await Promise.all([this.frameReady, this.sunReady]);
    }

    /** Has all made that only digging needs. Asked for when somebody took the spade, it held up the picture for seconds, just when they wanted to dig. */
    async tools(): Promise<void> {
        await Promise.all([this.bite.warm(), this.glow.warm(), this.lines.warm(), this.strikes.warm(), this.upscaler.follow(), loosePrograms(this.gpu)]);
    }

    private first(): Promise<BuildPrograms> {
        const buildGpu: Gpu = this.gpu.whose ? this.gpu : { ...this.gpu, whose: 'build' };
        this.firstReady ??= Promise.all([computeProgram(buildGpu, 'cut', { entry: 'finish' }), computeProgram(buildGpu, 'feet')])
            .then(([finish, feet]) => (this.building = { finish, feet }));
        return this.firstReady;
    }

    /** Two programs that hardly anybody needs: the cut for scenes that have none of their own, and the pop meter. On the ground they are asked for
     * when the meter is first switched on. */
    private spare(): Promise<void> {
        this.spareReady ??= Promise.all([computeProgram(this.gpu, 'cut'), computeProgram(this.gpu, 'pops')]).then(([cut, pops]) => { this.spares = { cut, pops }; });
        return this.spareReady;
    }

    /**
     * Gets a scene as far as `buildStep` needs it, which is all but the light and the picture: the first ground is made while most programs are
     * still being compiled. `setScene` does the rest.
     */
    async lay(scene: Scene): Promise<void> {
        await this.first();
        this.makeRoom(scene);
        this.laid = scene;
        // It takes the card a quarter of a second to find room for the sun's view, and here it has nothing else to do.
        if (scene.ground) this.makeSunMap();
    }

    /** No sooner than there is a ground: where the card has no room for its store the page says so, and a sun map that found none either would
     * have written the browser's own words over it. */
    private makeSunMap(): void {
        if (this.sunReal) return;
        this.sunReal = true;
        this.sunMap.destroy();
        this.sunMap = new SunMap(this.gpu, true);
    }

    async setScene(scene: Scene): Promise<void> {
        await Promise.all([this.prepare(!!scene.ground), this.laid === scene ? undefined : this.spare()]);
        this.upscaler.forget();
        if (scene.ground) { this.sunPrograms = await this.sunReady!; this.makeSunMap(); }
        this.sunMap.forget();
        this.air.forget();
        if (this.laid !== scene) this.makeRoom(scene);
        this.laid = null;
        this.groups = null;
        this.shown = null;
    }

    /** What the frame keeps for each page of a scene. */
    private makeRoom(scene: Scene): void {
        const { device } = this.gpu;
        this.scene = scene;
        this.drawing?.destroy();
        this.inPicture?.destroy();
        this.sight?.destroy();
        this.sight = device.createBuffer({ label: 'sight', size: scene.pageCount * 8, usage: GPUBufferUsage.STORAGE });
        this.clock = SIGHT_START;
        const { STORAGE, INDIRECT, COPY_DST, COPY_SRC } = GPUBufferUsage;
        this.drawing = device.createBuffer({
            label: 'drawing', size: WORK_BYTES + (scene.pageCount + scene.chunkCount) * 8, usage: STORAGE | INDIRECT | COPY_DST | COPY_SRC,
        });
        this.inPicture = device.createBuffer({ label: 'pages in the picture', size: 16 + scene.pageCount * 8, usage: STORAGE | INDIRECT });
        this.buildGroups = null;
        this.groups = null;
        this.shown = null;
    }

    /** The size drawn, and the size shown when that is larger: the upscaler makes up the difference. */
    resize(width: number, height: number, shownWidth = width, shownHeight = height): void {
        this.shownWidth = Math.max(width, shownWidth);
        this.shownHeight = Math.max(height, shownHeight);
        if (width === this.width && height === this.height) return;
        const { device } = this.gpu;
        this.width = width;
        this.height = height;
        for (const old of [this.seen, this.picture, this.smoothed, this.offsets, this.snowed_, this.hullDepth, this.hullLeast, this.before]) old?.destroy();
        this.seen = device.createBuffer({
            label: 'seen', size: Math.ceil(width * height / 2) * 16,        // empty.wgsl clears two pixels at a time
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const { STORAGE_BINDING, TEXTURE_BINDING, COPY_SRC, RENDER_ATTACHMENT } = GPUTextureUsage;
        const own = (label: string, format: GPUTextureFormat, usage: number): GPUTexture => device.createTexture({ label, size: [width, height], format, usage });
        this.picture = own('picture', 'rgba16float', STORAGE_BINDING | TEXTURE_BINDING | COPY_SRC);
        this.smoothed = own('smoothed', 'rgba16float', STORAGE_BINDING | TEXTURE_BINDING | COPY_SRC);
        this.offsets = own('offsets', 'rg32uint', STORAGE_BINDING | TEXTURE_BINDING | COPY_SRC);
        this.snowed_ = own('snowed', 'r32uint', STORAGE_BINDING | TEXTURE_BINDING | COPY_SRC);
        this.hullDepth = own('hull', 'depth32float', RENDER_ATTACHMENT | TEXTURE_BINDING);
        this.hullView = this.hullDepth.createView();
        this.hullLeast = device.createTexture({
            label: 'least of the hull', size: [Math.ceil(width / 64) * 8, Math.ceil(height / 64) * 8], mipLevelCount: 4, format: 'r32float',
            usage: STORAGE_BINDING | TEXTURE_BINDING,
        });
        this.before = null;
        this.popGroup = null;
        this.groups = null;
        this.shown = null;
    }

    private bindScene(p: Programs, scene: Scene): Groups {
        const { gpu, uniform, drawing, inPicture, sight, blocks, wide, seen, picture, smoothed, offsets, snowed_: snowed, hullView: solid, hullLeast: least, meterBuffer: meter } = this;
        if (!drawing || !inPicture || !least || !sight || !seen || !picture || !smoothed || !offsets || !snowed || !solid) throw new Error('set a size before drawing');
        if (scene.ground) this.probes = [
            bind(gpu,p.density,uniform,scene.ground.nodes,scene.ground.field,this.density.createView()),
            bind(gpu,p.cones,uniform,this.density.createView(),this.sampler,this.openings.createView()),
        ];
        const shaded = [uniform, seen, scene.look, picture.createView(), offsets.createView(), scene.pages, scene.place, solid, meter,
            drawing, scene.table, sight, ...this.sunMap.looks, this.nearest, this.sampler, null, ...this.air.looks, null, this.air.sky];
        const lit = [...shaded, snowed.createView(), null, this.openings.createView()];
        if (scene.ground && this.sunPrograms) this.sunMap.attach(scene, uniform, seen, this.sunPrograms);
        const groups: Groups = {
            show: scene.attach?.({ uniform, drawing, blocks, inPicture, sight }) ?? null,
            empty: bind(gpu, p.empty, seen),
            cut: this.spares && bind(gpu, this.spares.cut, uniform, scene.pages, drawing, inPicture),
            finish: bind(gpu, p.finish, null, null, drawing, inPicture),
            hull: bind(gpu, p.hull, uniform, scene.pages, blocks),
            shrink: bind(gpu, p.shrink, null, solid, ...[0, 1, 2, 3].map((k) => least.createView({ baseMipLevel: k, mipLevelCount: 1 })), null, null, null, null, null, this.nearest),
            pick: bind(gpu, p.pick, uniform, null, null, null, null, null, least.createView(), scene.pages, inPicture, scene.table, drawing),
            picked: bind(gpu, p.picked, null, null, null, null, null, null, null, null, null, null, drawing),
            splat: bind(gpu, p.splat, uniform, scene.pages, drawing, scene.place, scene.look, seen, solid, wide, null, this.ties),
            wide: bind(gpu, p.wide, uniform, scene.pages, drawing, scene.table, scene.place, scene.look, wide, seen, solid, this.ties),
            ties: p.ties && bind(gpu, p.ties, seen, this.ties),
            shade: bind(gpu, p.shade, ...lit),
            snow: bind(gpu, p.snow, uniform, seen, scene.look, scene.pages, scene.place, scene.table, drawing, snowed.createView()),
            filter: bind(gpu, p.filter, uniform, picture.createView(), offsets.createView(), smoothed.createView()),
        };
        if (scene.ground) groups.feet = this.bindFeet(p.feet, scene.ground);
        if (this.loose_) {
            this.loose_.lend({ programs: p, width: this.width, height: this.height, seen, hull: solid, least: least.createView(), snowed: snowed.createView(), blocks, inPicture, wide, noneWide: this.noneWide, ties: this.ties });
            this.looseShade = this.loose_.shadeGroup(lit);
        }
        this.groups = groups;
        return groups;
    }

    /**
     * How many times smaller cells and splat spacings are asked for than the pixels drawn would want. Ground made for the pixels drawn would be as soft shown larger as a stretch: no shift brings back a stone that
     * was never made. So it is made for the pixels shown, and each frame samples it at other places. Frames that are not shown ask for the same, and so does the ground made behind the start-up screen, or it would
     * change between them.
     */
    private get finer(): number { return this.look.upscale ? Math.max(1, this.shownHeight / this.height) ** Math.min(1, Math.max(0, this.look.shownDetail)) : 1; }

    /** Seconds since the start, as the shaders have it. It stands while the page sleeps so precision and slides hold. */
    get time(): number { return this.elapsed; }
    /** Steps the shader clock on behind the start-up screen once ground is ready, so their fade-ins stand finished when the picture is shown. */
    fastForward(seconds: number): void { this.elapsed = Math.fround(this.elapsed + Math.max(0, seconds)); }
    /** The eye over the sea, kilometres, how much of the sun it has through what is missing of the world, and how much gas in the sun it sees there. */
    private high = 0;
    private through = 0;
    private litGas = 0;
    private readonly gasInSight = new LitGas();
    /** Pixels to the unit at a distance of one. */
    private focal(view: View): number { return 0.5 * this.height / Math.tan(view.fov * 0.5); }

    private write(view: View, scene: Scene, shift: readonly [number, number], finer: number, buildOnly = false): void {
        const { look, record: r } = this;
        const now = performance.now(), dt = Math.min(2, Math.max(0, (now - this.tickedAt) / 1000));
        this.tickedAt = now;
        this.elapsed = Math.fround(this.elapsed + Math.max(dt, Math.max(1e-4, this.elapsed * 2e-7)));
        const real = !!scene.ground && !look.plain;
        // The eye in whole steps and a rest. Further out than whole numbers reach, the rest takes it all: from there
        // nobody sees half a metre.
        const { unit } = scene;
        const whole = view.eye.map((v) => Math.max(-2e9, Math.min(2e9, Math.floor(v / unit))));
        r.set('eye_at', whole);
        r.set('eye_rest', view.eye.map((v, k) => v - whole[k]! * unit));
        r.set('unit', unit);
        r.set('middle', this.round ? view.eye.map((v) => -v) : [0, -1e7, 0]);
        r.set('deep', this.deep);
        const seen = (p: Vec3 | undefined): number[] => (p ? p.map((v, k) => v - view.eye[k]!) : [0, 0, 0]);
        r.set('right', view.right);
        r.set('up', view.up);
        r.set('ahead', view.ahead);
        const focal = this.focal(view);
        r.set('focal', focal);
        r.set('shift', shift);
        r.set('width', this.width);
        r.set('height', this.height);
        r.set('near', 0.02);
        const s = Math.hypot(...look.sun) || 1;
        const sun = look.sun.map((v) => v / s) as Vec3;
        r.set('sun', sun);
        const away = Math.hypot(...view.eye);
        const high = highOf(away, this.air.settling.drained);
        this.high = high;
        if (!buildOnly) {
            const snow = snowNow(this.snow, real);
            for (const name in snow) r.set(name, snow[name as keyof typeof snow]);
            r.set('rock_breaks', scene.ground?.rule().breaks ?? 1);
        }
        // Where nobody asks for shadows none are kept: the sun and the ground go on meanwhile.
        if (real && !buildOnly) { if (look.shadows && !look.plain) this.sunMap.plan(view, sun, focal, this.width * this.height, this.turn, dt); else this.sunMap.forget(); }
        // Shadows are drawn from the ground that is in the picture, in the same frame: new ground need not wait for them.
        const { change } = scene, changes = !!change?.ready;
        if (changes) change!.go();
        const greats = real ? scene.greats ?? NONE_GREAT : NONE_GREAT, sinks = real ? scene.sinks ?? NO_SINKS : NO_SINKS;
        r.set('sinks', sinks.balls);
        r.set('sink_count', sinks.count);
        if (!buildOnly) {
            r.set('greats', greats.balls);
            r.set('great_count', greats.count);
            this.air.follow(greats.hold, dt, greats.count > 0 && look.shadows ? { sun, made: scene.stats?.made ?? 0, dug: (scene.dug ?? 0) + (changes ? 1 : 0) } : null);
            this.through += ((greats.count > 0 ? greats.sunAt(view.eye, sun) : 0) - this.through) * Math.min(1, 2 * dt);
            const dusk = view.eye[0] * sun[0] + view.eye[1] * sun[1] + view.eye[2] * sun[2] < 0.4 * away;
            this.litGas += (this.gasInSight.share(greats, view.eye, sun, dusk && high < 1600 && this.through < 0.9) - this.litGas) * Math.min(1, 3 * dt);
        }
        const { gas } = this.air.settling, [hazeNear, hazeFar] = hazeRange(high, gas.air_top);
        for (const name in gas) r.set(name, gas[name as keyof typeof gas]);
        r.set('gas_sides', this.air.gas.sides);
        r.set('air_shade', this.air.gas.shade);
        r.set('air_turn', this.air.gas.turn);
        r.set('air_was', this.air.gas.was);
        r.set('air_box', this.round ? airBox(view.eye, view, focal, [this.width, this.height], shift, gas.air_top) : [0, 0, 1, 1]);
        r.set('high', high);
        r.set('haze', look.haze);
        r.set('haze_near', hazeNear);
        r.set('haze_far', hazeFar);
        r.set('bounce', look.bounce);
        r.set('sun_wide', SUN_WIDTH * look.softness);
        this.exposure = look.exposure * (real ? exposureFor(view.eye.reduce((sum, v, k) => sum + v / away * sun[k]!, 0), high, this.through, this.litGas) : 1);
        r.set('exposure', this.exposure);
        r.set('wet', real ? look.wet ?? this.rained : 0);
        r.set('lamp', real ? look.lantern : 0);
        r.set('tone', look.tone);
        r.set('punch', look.punch);
        r.set('open_', look.open);
        r.set('radius', look.radius);
        r.set('spacing', look.spacing / finer);
        r.set('widest', look.widest);
        r.set('blend', look.blend);
        r.set('pages', scene.pageCount);
        r.set('chunks', scene.chunkCount);
        r.set('flags', (look.everything ? 3 : 0) | (look.showPages ? 4 : 0) | (look.magenta ? 8 : 0)
            | (look.closing ? 0 : 16) | (look.filter ? 0 : 32) | (look.slide ? 0 : 64)
            | (real ? 0 : 256) | (look.shadows ? 0 : 512) | (look.colouredBounce ? 2048 : 0) | (look.bands ? 0 : 4096) | (look.skyline ? 16384 : 0));
        r.set('feet', seen(this.feet?.at));
        r.set('down', this.feet?.down ?? [0, -1, 0]);
        r.set('course', this.feet?.course ?? [0, 0, 0]);
        r.set('arc', this.feet?.arc ?? 0);
        r.set('straight', this.feet?.straight ?? 0);
        r.set('rise', this.feet?.rise ?? 0);
        r.set('phase', this.feet?.phase ?? 0);
        r.set('speed', this.speed);
        if (this.moving && !buildOnly) this.clock++;
        r.set('clock', this.clock);
        r.set('detail', look.detail / finer);
        r.set('soon', seen(this.soon?.eye));
        r.set('soon_ahead', this.soon?.ahead ?? view.ahead);
        r.set('time', this.time);
        r.set('budget', Math.max(0, Math.min(MOST_FAMILIES * (scene.rounds ?? 1), Math.round(look.build * this.share))));
        r.set('turn', this.turn);
        this.gpu.device.queue.writeBuffer(this.uniform, 0, r.bytes);
    }

    private buildLoose(encoder: GPUCommandEncoder, named: (label: string) => GPUComputePassDescriptor, { ground }: Scene, view: View): void {
        const { blocks, inPicture } = this;
        if (ground && inPicture) this.loose_?.build(encoder, named, this.record, view, { uniform: this.uniform, nodes: ground.nodes, field: ground.field, blocks, inPicture });
    }
    private bindFeet(program: GPUComputePipeline, { nodes, field }: NonNullable<Scene['ground']>): GPUBindGroup {
        return bind(this.gpu, program, this.uniform, nodes, field, this.heights);
    }

    /**
     * Runs only ground building, visibility cut (skyline + late count), and walker feet. Left out are the sun's view, Air, Hull,
     * Splat, Shade, Filter, Upscale and Present while the start-up screen hides the canvas.
     */
    buildStep(view: View, probe = true): void {
        const { device } = this.gpu;
        const { scene, building: bp } = this;
        if (!scene || !bp || !this.drawing || !this.inPicture || !this.sight) return;
        if (!this.buildGroups) {
            const { gpu, uniform, drawing, inPicture, blocks, sight } = this;
            this.buildGroups = {
                show: scene.attach?.({ uniform, drawing, blocks, inPicture, sight }) ?? null,
                finish: bind(gpu, bp.finish, null, null, drawing, inPicture),
                feet: scene.ground ? this.bindFeet(bp.feet, scene.ground) : undefined,
            };
        }
        const bg = this.buildGroups;
        this.turn++;
        this.write(view, scene, [0, 0], this.finer, true);

        const encoder = device.createCommandEncoder({ label: 'buildStep' });
        const named = (label: string): GPUComputePassDescriptor => ({ label });
        scene.prepare?.(encoder, named);
        this.buildLoose(encoder, named, scene, view);
        encoder.clearBuffer(this.drawing, 0, WORK_BYTES);
        if (bg.show) {
            const cut = encoder.beginComputePass(named('cut'));
            cut.setPipeline(bg.show.program);
            cut.setBindGroup(0, bg.show.group);
            cut.dispatchWorkgroups(Math.ceil(scene.pageCount / 64));
            cut.setPipeline(bp.finish);
            cut.setBindGroup(0, bg.finish);
            cut.dispatchWorkgroups(1);
            cut.end();
        }
        const back = this.backs.find((b) => !b.busy);
        const feet = probe && back && this.feet && bg.feet ? this.feet : null;
        if (feet) compute(encoder, named('feet'), bp.feet, bg.feet!, 1);
        if (back) this.copyBack(encoder, back, scene, feet);
        device.queue.submit([encoder.finish()]);
        if (back) this.readBack(back, scene, feet, false);
    }

    /** Draws one frame. With no target the picture is made but not shown. */
    frame(view: View, target: GPUTextureView | null): void {
        const { device } = this.gpu;
        const { scene, programs: p, timer, width, height } = this;
        if (!scene || !p) return;
        this.turn++;
        // Only a frame that is shown is shifted and kept: the checks' frames are drawn as they are.
        const upscale = !!target && this.look.upscale;
        if (upscale) {
            if (!this.upscaling) this.upscaler.forget();
            this.upscaler.size(width, height, this.shownWidth, this.shownHeight);
        }
        if (target) this.upscaling = upscale;
        this.write(view, scene, upscale ? this.upscaler.shift() : [0, 0], this.finer);
        const groups = this.groups ?? this.bindScene(p, scene);

        const encoder = device.createCommandEncoder({ label: 'frame' });
        timer.begin(this.watch);
        const named = (label: string): GPUComputePassDescriptor => ({ label, ...timer.pass(label) });
        const tiles = [Math.ceil(width / 8), Math.ceil(height / 8)] as const;
        // The first dry frame clears the texture once, including after a change of scene.
        const paint = !!scene.ground && !this.look.plain && (this.snow.falls > 0 || this.snow.more + this.snow.fallen > 0);
        // Only while one is in the picture: without them all is as if there were none.
        const loose = (): Loose | null => (this.loose_?.any ? this.loose_ : null);
        const sunMap = scene.ground && !this.look.plain && this.look.shadows ? this.sunMap : null;
        // For the pop meter: the same camera, but still with the bricks and slides of the last frame.
        if (this.look.pops) void this.spare();
        const meter = this.look.pops && !!scene.prepare && this.turn > 2 ? this.spares?.pops : undefined;
        // After the sun's view, for the gas takes its shade from that. The pop meter needs the same air for both pictures, and has it before.
        const airs = (says: (label: string) => GPUComputePassDescriptor): void => {
            if (scene.ground && !this.look.plain) this.air.draw(encoder, this.uniform, `${this.look.haze} ${this.look.bands}`, view.eye, this.high, this.look.sun, this.round, (scene.greats?.count ?? 0) > 0 ? this.sunMap : null, says);
        };
        const draw = (timed: boolean): void => drawPicture(encoder, {
            programs: p, groups, spare: this.spares?.cut, scene, width, height, hull: this.hullView!, paint: paint || this.hasPaint,
            drawing: this.drawing!, inPicture: this.inPicture!, meter: this.meterBuffer, wide: this.wide, noneWide: this.noneWide, ties: this.ties,
            mend: (says) => this.mend.draw(encoder, says, scene, this.uniform, this.seen!, this.hullView!, width, height),
            loose: loose() ? { all: this.loose_!, shade: this.looseShade! } : null,
            shadows: timed ? (says) => { sunMap?.draw(encoder, width, height, says); if (!meter) airs(says); } : null,
        }, timer, timed);

        // Light samples the ground as it was drawn last frame.
        if (scene.ground && !this.look.plain) {
            if(this.probes && this.look.skyline) {
                const pass=encoder.beginComputePass(named('shelter'));
                pass.setPipeline(p.density);
                pass.setBindGroup(0,this.probes[0]);
                // The two widest are for great holes only: `sky_scales`, sky-grid.wgsl.
                const scales = (scene.greats?.count ?? 0) > 0 ? SCALES : SCALES - 2;
                pass.dispatchWorkgroups(DENSITY / 4, DENSITY / 4, DENSITY * scales / 4);
                pass.setPipeline(p.cones);
                pass.setBindGroup(0,this.probes[1]);
                pass.dispatchWorkgroups(3 * PROBES / 4, PROBES / 4, PROBES * scales / 4);
                pass.end();
            }
        }
        if (meter) {
            airs(named);
            this.before ??= device.createTexture({
                label: 'before', size: [width, height], format: 'rgba16float', usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING,
            });
            this.popGroup ??= bind(this.gpu, meter, this.before.createView(), this.smoothed!.createView(), this.steps, this.uniform);
            draw(false);
            encoder.copyTextureToTexture({ texture: this.smoothed! }, { texture: this.before }, [width, height]);
        }
        scene.prepare?.(encoder, named);
        this.buildLoose(encoder, named, scene, view);
        this.loose_?.prepare(view, this.upscaler.eyeWas ?? view.eye);
        sunMap?.follow(this.loose_?.pieces.filter((piece) => piece.shown).map((piece) => piece.moving) ?? [], view.eye);
        draw(true);
        this.hasPaint = paint;
        if (meter) {
            encoder.clearBuffer(this.steps);
            compute(encoder, named('pop meter'), meter, this.popGroup!, ...tiles);
        }
        if (upscale) this.upscaler.gather(encoder, named('upscale'), this.uniform, this.smoothed!, view, this.focal(view), this.exposure, loose() ? { offsets: this.offsets!, bodies: this.loose_!.bodies } : undefined);
        const { aiming } = this;
        const back = this.watch || this.feet || aiming || scene.counts ? this.backs.find((b) => !b.busy) : undefined;
        const made = scene.stats?.made ?? 0;
        const stirred = made + (this.loose_?.stirred ?? 0);
        const feet = back && this.feet && groups.feet && asksAnew(this.feet, this.asked, this.turn, stirred) ? this.feet : null;
        if (!this.feet) this.asked = null;
        if (feet) {
            this.asked = { feet, turn: this.turn, made: stirred };
            compute(encoder, named('feet'), p.feet, groups.feet!, 1);
        }
        if (scene.ground) this.strikes.step(encoder, this.uniform, scene.ground, view.eye);

        if (target && upscale) {
            this.upscaler.show(encoder, { label: 'present', ...timer.pass('present') }, this.uniform, target);
        } else if (target) {
            this.shown ??= bind(this.gpu, p.present, this.smoothed!.createView(), this.sampler, this.uniform);
            const present = encoder.beginRenderPass({
                label: 'present', ...timer.pass('present'),
                colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }],
            });
            present.setPipeline(p.present);
            present.setBindGroup(0, this.shown);
            present.draw(3);
            present.end();
        }
        if (target) this.glow.draw(encoder, this.uniform, this.smoothed!, target, this.shownWidth, this.shownHeight, view);
        if (target) this.bite.draw(encoder, this.uniform, this.smoothed!, target, this.shownWidth, this.shownHeight, view);
        if (target) this.lines.draw(encoder, this.uniform, this.smoothed!, target, this.shownWidth, this.shownHeight, view.eye);

        timer.end(encoder);
        if (back) {
            this.copyBack(encoder, back, scene, feet);
            encoder.copyBufferToBuffer(this.meterBuffer, 0, back.buffer, AT_METER, METER_BYTES);
            if (meter) encoder.copyBufferToBuffer(this.steps, 0, back.buffer, AT_STEPS, STEPS_BYTES);
            encoder.copyBufferToBuffer(this.wide, 0, back.buffer, AT_WIDE, WIDE_BYTES);
        }
        let aimed: Aimed | null = null;
        if (back && aiming) {
            const on = aiming.on(), origin = [Math.min(width - 1, Math.floor(on[0] * width)), Math.min(height - 1, Math.floor(on[1] * height))];
            encoder.copyTextureToBuffer({ texture: this.picture!, origin }, { buffer: back.buffer, offset: AT_AIM }, [1, 1]);
            encoder.copyTextureToBuffer({ texture: this.offsets!, origin }, { buffer: back.buffer, offset: AT_AIM + AIM_BYTES }, [1, 1]);
            aimed = { by: aiming, eye: [...view.eye], way: wayThrough(view, on, width / height), on, deep: this.deep, version: aiming.version() };
        }
        device.queue.submit([encoder.finish()]);
        timer.collect();
        this.strikes.read();
        if (back) this.readBack(back, scene, feet, !!meter, aimed);
    }

    /** What the ground says of itself, in every frame: what was drawn of it, the heights under the feet if they were asked for, and its counts. */
    private copyBack(encoder: GPUCommandEncoder, back: Back, { counts }: Scene, feet: Feet | null): void {
        encoder.copyBufferToBuffer(this.drawing!, 0, back.buffer, 0, WORK_BYTES);
        if (feet) encoder.copyBufferToBuffer(this.heights, 0, back.buffer, AT_HEIGHTS, HEIGHTS * 4);
        if (counts) encoder.copyBufferToBuffer(counts.buffer, 0, back.buffer, AT_COUNTS, Math.min(counts.bytes, COUNT_BYTES));
    }
    private readBack(back: Back, scene: Scene, feet: Feet | null, pops: boolean, aimed: Aimed | null = null): void {
        back.busy = true;
        back.buffer.mapAsync(GPUMapMode.READ).then(() => {
            const all = back.buffer.getMappedRange();
            const w = new Uint32Array(all);
            this.drawn = drawnIn(w);
            this.meter = meterIn(w);
            scene.hear?.(all, AT_COUNTS);
            if (feet) {
                const { heights, probes } = feltIn(all);
                this.onFeet?.(feet, heights, probes);
            }
            if (aimed && this.aiming === aimed.by) aimed.by.hear(aimIn(all, aimed.eye, aimed.way, aimed.on, aimed.deep, aimed.version));
            if (pops) {
                this.popped = popsIn(w);
                this.onPops?.(this.popped);
            }
            back.buffer.unmap();
            back.busy = false;
        }, () => { back.busy = false; });
    }
}

interface BuildGroups {
    show: { program: GPUComputePipeline; group: GPUBindGroup } | null;
    finish: GPUBindGroup;
    feet?: GPUBindGroup;
}
