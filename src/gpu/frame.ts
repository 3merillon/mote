/**
 * WHY: the order of work in a frame. Each pass is one or two dispatches whose size the card decides, so
 * this file stays short whatever the world holds.
 */
import { sandBindings, sandMap } from './sand.ts';
import { LEFT, BACK, SCALE } from '../world/sand.ts';
import type { Vec3, View } from '../camera.ts';
import type { Scene } from '../scene/scene.ts';
import { Air, exposureFor, hazeRange } from './air.ts';
import { Charts, chartPrograms, type ChartPrograms } from './charts.ts';
import type { Gpu } from './device.ts';
import { Records, structLayout } from './layout.ts';
import { COMMON, bind, computeProgram, drawProgram, shaderText } from './programs.ts';
import { PassTimer } from './timing.ts';
import type { Water } from './water.ts';
import type { Trees } from './trees.ts';
import type { Clouds } from './clouds.ts';
import type { Mist } from './mist.ts';
import type { Stars } from './stars.ts';
import type { Meadow } from './meadow.ts';
import type { Cloth } from './cloth.ts';
import { Upscaler } from './upscaler.ts';
import { MOST_FAMILIES, RADIUS } from '../world/ground.ts';

/** What may be turned while looking. Every one has a console lever or a key, see src/main.ts. */
export interface Look {
    /** Footprint of a splat, in spacings. */
    radius: number;
    /** Pages are thinned until splats are this many pixels apart. */
    spacing: number;
    /** Splats with a larger radius, in pixels, are drawn by the triangle hardware. */
    widest: number;
    /** Reach of the filter that blends neighbouring splats, pixels. */
    blend: number;
    /** Towards the sun. */
    sun: Vec3;
    /** A sun that nothing hides, and no air: for the marbles, and for checks of shape and colour. */
    plain: boolean;
    shadows: boolean;
    /** Ground that rises around a place hides some of the sky. */
    skyline: boolean;
    /** Dust in the air, times what is usual. */
    haze: number;
    /** Light thrown back by the ground, times what is true. */
    bounce: number;
    /** Coloured ground bounce from surrounding terrain albedo and two-surface multi-bounce sky ambient. */
    colouredBounce: boolean;
    /** The air for twelve bands of light, and the AgX curve. Off: for red, green and blue alone, and a curve for each. */
    bands: boolean;
    /** Brightness of the picture, on top of what the eye gets used to. */
    exposure: number;
    /** Draw every page and every splat, whatever the pixels can use. */
    everything: boolean;
    showPages: boolean;
    /** A sky that cannot be mistaken for ground. */
    magenta: boolean;
    closing: boolean;
    filter: boolean;
    /** Detail slides in. Off: it switches at once. */
    slide: boolean;
    /** Ground cells may look this many pixels wide. */
    detail: number;
    /** Families of bricks made in a frame, at most. */
    build: number;
    /** Count what each change of detail does to the picture. Draws everything twice. */
    pops: boolean;
    /** Smoothing over time: anti-aliasing, and the upscaler when fewer lines are drawn than shown. Off: a plain stretch. */
    upscale: boolean;
    /** 0 to 1: how far ground and splats are made for the pixels shown rather than the fewer drawn, while upscaling. At 1
     * the ground is the same whatever is drawn, and the upscaler gathers its detail over a few frames; at 0 it is made for
     * the pixels drawn, cheaper and as soft as a stretch. */
    shownDetail: number;
}

export const DEFAULT_LOOK: Readonly<Look> = {
    radius: 1.1, spacing: 1, widest: 96, blend: 0.35, sun: [-0.52, 0.66, -0.54],
    everything: false, showPages: false, magenta: false, closing: true, filter: true,
    slide: true, detail: 1.5, build: 384, pops: false, upscale: true, shownDetail: 1,
    plain: false, shadows: true, skyline: true, haze: 1, bounce: 1, colouredBounce: true, bands: false, exposure: 1,
};

/** Where rays look for the ground: down from `at`, and down along the way. */
export interface Feet {
    at: Vec3; down: Vec3;
    /** Level direction of travel, and how fast that goes round the world, radians a second. */
    course?: Vec3; arc?: number;
    /** How fast the eye climbs, and whatever the one who asks wants back with the answer. */
    /** `tops`: also how high the land is at each point along the way. It costs a ray for each, so level flight and walking go without. */
    tops?: boolean;
    rise?: number; way?: { r: number; up: Vec3; rise: number; level: number; course: Vec3 };
}

export interface Drawn {
    splats: number; pages: number; blocks: number;
    /** Splats so wide that the triangle hardware drew them. */
    wide: number;
    /** Pages on screen whose cells look too large, and how many times too large the worst is. */
    late: number; worst: number;
}
export interface Meter {
    /** Pixels filled from a neighbour, and pixels where none was found, in one frame. */
    gaps: number; open: number;
}
/**
 * What the last change of detail did to the picture, in steps of 255: all but one in a thousand changed less than
 * `patch` (means of 4 x 4 pixels) and `p999` (single pixels). `largest` is the worst patch.
 */
export interface Pops { patch: number; p999: number; largest: number }

const WORK_BYTES = 48;
const METER_BYTES = 8;
const RAYS = 25;                    // answers of feet.wgsl, four numbers each: rays down, then probes along the way
const GROUND_WORDS = 64 * 4;
const PROBES = 39;                  // of those, the points along the way
const TOPS = GROUND_WORDS + PROBES * 8; // behind a tapered trunk segment per probe: how high the land is at each
const HEIGHTS = TOPS + PROBES;
const STEPS_BYTES = 2048;
const WIDE_BYTES = 16;
const COUNT_BYTES = 48;             // a scene's own, at most
// Where each of these lies in what is read back.
const AT_METER = WORK_BYTES, AT_HEIGHTS = AT_METER + METER_BYTES, AT_STEPS = AT_HEIGHTS + HEIGHTS * 4, AT_WIDE = AT_STEPS + STEPS_BYTES, AT_COUNTS = AT_WIDE + WIDE_BYTES;
const BACK_BYTES = AT_COUNTS + COUNT_BYTES;
const READBACKS = 6;
const MOST_BLOCKS = 1 << 20;
const MOST_WIDE = 1 << 16;
/** Splats exactly as near as another, a frame. At 4K up to 33,000 were counted; beyond the list the first one keeps the pixel. */
const MOST_TIES = 1 << 16;

interface Back { readonly buffer: GPUBuffer; busy: boolean }
interface Groups {
    empty: GPUBindGroup; cut: GPUBindGroup; finish: GPUBindGroup; hull: GPUBindGroup; shrink: GPUBindGroup; pick: GPUBindGroup; picked: GPUBindGroup;
    splat: GPUBindGroup; wide: GPUBindGroup; shade: GPUBindGroup[]; filter: GPUBindGroup;
    ties: GPUBindGroup | null;
    /** The scene's own cut, if it has one. */
    show: { program: GPUComputePipeline; group: GPUBindGroup } | null;
    pieces?: GPUBindGroup;
    split?: GPUBindGroup;
    feet?: GPUBindGroup;
    walk?: GPUBindGroup;
}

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
    water?: Water;
    cloth?: Cloth;
    meadow?: Meadow;
    trees?: Trees;
    clouds?: Clouds;
    stars?: Stars;
    mist?: Mist;
    /** The clouds' two pictures as they were last asked for: a view made anew in each frame would need new bindings. */
    private cloudLooks: GPUTextureView[] = [];
    private wet = false;
    private draped = false;
    private showingLens = false;
    private misted = false;
    /** What the eye is used to, times the lever: as the last frame was drawn. */
    exposure = 1;
    /** What the card chose to draw, and what it found, a few frames ago. */
    drawn: Drawn = { splats: 0, pages: 0, blocks: 0, wide: 0, late: 0, worst: 0 };
    meter: Meter = { gaps: 0, open: 0 };
    popped: Pops = { patch: 0, p999: 0, largest: 0 };
    onPops: ((pops: Pops) => void) | null = null;
    watch = true;
    /** Where to look for the ground, and who hears the 25 heights and 39 probes found: see feet.wgsl. */
    digging = false;
    readonly scars: { at:Vec3; normal:Vec3; blows:number }[] = [];
    fracture = 1;
    rockStep = 0;
    readonly pieces: GPUBuffer;
    readonly cuts: {at:Vec3; normal:Vec3; colour:Vec3; radius:number; owner?:string}[] = [];
    readonly rubble: {key:string; cell:Vec3; size:number; centre:Vec3; long:Vec3; short:Vec3; height:number; colour:Vec3; turn?:number}[] = [];
    get fragmentCount() { return this.cuts.length*6+this.rubble.length*12; }
    feet: Feet | null = null;
    onFeet: ((from: Feet, heights: Float32Array, probes: Float32Array, ground: Float32Array, stems: Float32Array) => void) | null = null;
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
    /** Of the eye, metres a second. Ground that streams past is made less fine. */
    speed: Vec3 = [0, 0, 0];

    /** Nearness and splat number for each pixel. */
    seen: GPUBuffer | null = null;
    /** Light and nearness as shaded, then filtered. The coast reuses picture for the water
     * composite after filtering. A negative nearness marks a changing reflection. */
    picture: GPUTexture | null = null;
    smoothed: GPUTexture | null = null;
    private filtered: GPUTexture | null = null;
    private presented: GPUTexture | null = null;

    private readonly gpu: Gpu;
    private readonly format: GPUTextureFormat;
    private readonly record = new Records(structLayout(COMMON, 'Frame'));
    readonly uniform: GPUBuffer;
    private readonly meterBuffer: GPUBuffer;
    private readonly heights: GPUBuffer;
    private readonly steps: GPUBuffer;
    private before: GPUTexture | null = null;
    private popGroup: GPUBindGroup | null = null;
    private readonly began = performance.now();
    private readonly blocks: GPUBuffer;
    private readonly wide: GPUBuffer;
    private readonly noneWide: GPUBuffer;
    /** For cards without 64-bit atomics: nearest32.wgsl. */
    private readonly ties: GPUBuffer | null;
    private readonly backs: Back[];
    private readonly sampler: GPUSampler;
    private readonly nearest: GPUSampler;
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
    private hullDepth: GPUTexture | null = null;
    /** The least of the hull over squares of 8, 16, 32 and 64 pixels: behind.wgsl. */
    private hullLeast: GPUTexture | null = null;
    private hullView: GPUTextureView | null = null;
    private groups: Groups | null = null;
    private shown: GPUBindGroup | null = null;
    private turn = 0;
    /** Total shade compute dispatches submitted on the active shade pipeline, for opt-in warm-up. */
    shadeDispatches = 0;
    /** The last frame shown was smoothed over time: if not, the next starts a new history. */
    private upscaling = false;
    readonly air: Air;
    private readonly noClouds: GPUTextureView;
    /** Made when a scene first stands in real light. Until then, empty ones. */
    charts: Charts;
    /** Under way or done: the programs of the frame, and those of the charts. */
    private frameReady: Promise<void> | null = null;
    private chartsReady: Promise<ChartPrograms> | null = null;
    private charted = false;

    constructor(gpu: Gpu, format: GPUTextureFormat) {
        const { device } = gpu;
        this.gpu = gpu;
        this.format = format;
        this.timer = new PassTimer(gpu, 64);
        const own = (label: string, size: number, usage: number): GPUBuffer => device.createBuffer({ label, size, usage });
        const { STORAGE, COPY_DST, COPY_SRC, INDIRECT, UNIFORM, MAP_READ } = GPUBufferUsage;
        this.pieces = own('loose rock',96*structLayout(shaderText('shard'),'Shard').size,STORAGE | UNIFORM | COPY_SRC);
        this.uniform = own('frame', this.record.layout.size, UNIFORM | COPY_DST);
        this.meterBuffer = own('meter', METER_BYTES, STORAGE | COPY_DST | COPY_SRC);
        this.heights = own('heights', HEIGHTS * 4, STORAGE | COPY_SRC | COPY_DST);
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
        this.noClouds = gpu.device.createTexture({ label: 'no clouds', size: [1, 1], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING }).createView();
        this.charts = new Charts(gpu, null);
        this.upscaler = new Upscaler(gpu, format);
    }

    /**
     * Has every program made, and with `ground` those of the charts too. `setScene` waits for it; a start asks for it beside
     * `buildGround`, so that no program waits for another. One after the other they were five waits in a row.
     */
    async prepare(ground: boolean): Promise<void> {
        this.frameReady ??= Promise.all([loadPrograms(this.gpu, this.format), this.air.load(this.uniform), this.upscaler.load()])
            .then(([programs]) => { this.programs = programs; });
        if (ground) this.chartsReady ??= chartPrograms(this.gpu);
        await Promise.all([this.frameReady, this.chartsReady]);
    }

    async setScene(scene: Scene): Promise<void> {
        const { device } = this.gpu;
        await this.prepare(!!scene.ground);
        if (scene.ground && !this.charted) {
            this.charted = true;
            // No sooner: where the card has no room for the ground's store the page says so, and charts that found none either would
            // have written the browser's own words over it.
            this.charts.destroy();
            this.charts = new Charts(this.gpu, await this.chartsReady!);
        }
        this.upscaler.forget();
        this.charts.forget();
        if (scene.ground) this.charts.attach(scene, this.uniform);
        this.scene = scene;
        this.drawing?.destroy();
        this.inPicture?.destroy();
        this.sight?.destroy();
        this.sight = device.createBuffer({ label: 'sight', size: scene.pageCount * 4, usage: GPUBufferUsage.STORAGE });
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
        for (const old of [this.seen, this.picture, this.filtered, this.offsets, this.hullDepth, this.hullLeast, this.before]) old?.destroy();
        this.seen = device.createBuffer({
            label: 'seen', size: Math.ceil(width * height / 2) * 16,        // empty.wgsl clears two pixels at a time
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const { STORAGE_BINDING, TEXTURE_BINDING, COPY_SRC, RENDER_ATTACHMENT } = GPUTextureUsage;
        const own = (label: string, format: GPUTextureFormat, usage: number): GPUTexture => device.createTexture({ label, size: [width, height], format, usage });
        this.picture = own('picture', 'rgba16float', GPUTextureUsage.COPY_DST | STORAGE_BINDING | TEXTURE_BINDING | COPY_SRC | RENDER_ATTACHMENT);
        this.filtered = own('smoothed', 'rgba16float', STORAGE_BINDING | TEXTURE_BINDING | COPY_SRC | RENDER_ATTACHMENT);
        this.smoothed = this.filtered;
        this.offsets = own('offsets', 'rg32uint', STORAGE_BINDING | TEXTURE_BINDING);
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
        this.presented = null;
    }

    private bindScene(p: Programs, scene: Scene): Groups {
        const { gpu, uniform, drawing, inPicture, sight, blocks, wide, seen, picture, filtered, offsets, hullView: solid, hullLeast: least, meterBuffer: meter, heights } = this;
        if (!drawing || !inPicture || !least || !sight || !seen || !picture || !filtered || !offsets || !solid) throw new Error('set a size before drawing');
        const groups: Groups = {
            show: scene.attach?.({ uniform, drawing, blocks, inPicture, sight }) ?? null,
            empty: bind(gpu, p.empty, seen),
            cut: bind(gpu, p.cut, uniform, scene.pages, drawing, inPicture),
            finish: bind(gpu, p.finish, null, null, drawing, inPicture),
            hull: bind(gpu, p.hull, uniform, scene.pages, blocks),
            shrink: bind(gpu, p.shrink, null, solid, ...[0, 1, 2, 3].map((k) => least.createView({ baseMipLevel: k, mipLevelCount: 1 })), null, null, null, null, null, this.nearest),
            pick: bind(gpu, p.pick, uniform, null, null, null, null, null, least.createView(), scene.pages, inPicture, scene.table, drawing),
            picked: bind(gpu, p.picked, null, null, null, null, null, null, null, null, null, null, drawing),
            splat: bind(gpu, p.splat, uniform, scene.pages, drawing, scene.place, scene.look, seen, solid, wide, null, this.ties, ...sandBindings(gpu,10)),
            wide: bind(gpu, p.wide, uniform, scene.pages, drawing, scene.table, scene.place, scene.look, wide, seen, solid, this.ties, ...sandBindings(gpu,10)),
            ties: p.ties && bind(gpu, p.ties, seen, this.ties),
            // One for each of the two pictures the clouds are drawn into by turns.
            shade: (this.cloudLooks = this.clouds?.looks ?? [this.noClouds]).map((clouds) => bind(gpu, p.shade, uniform, seen, scene.look, picture.createView(), offsets.createView(), scene.pages, scene.place, solid, meter,
                drawing, scene.table, sight, ...this.charts.looks, ...this.air.looks, ...sandBindings(gpu,24),this.pieces, clouds, this.charts.rows, this.air.sky, this.charts.tintsView)),
            filter: bind(gpu, p.filter, uniform, picture.createView(), offsets.createView(), filtered.createView()),
        };
        if (scene.ground) {
            const { nodes, field, stock } = scene.ground;
            groups.split = bind(gpu,p.split,uniform,nodes,field,this.pieces,...sandBindings(gpu,4));
            groups.pieces = bind(gpu,p.pieces,uniform,this.pieces,seen,null,null,null,null,null,null,this.ties);
            groups.feet = bind(gpu, p.feet, uniform, nodes, field, heights, filtered.createView(), seen, scene.look, stock, ...sandBindings(gpu,8),this.pieces);
            groups.walk = bind(gpu, p.walk, uniform, nodes, field, heights, null, null, null, ...sandBindings(gpu,7),this.pieces);
        }
        this.groups = groups;
        return groups;
    }

    /** `finer`: how many times smaller cells and splat spacings are asked for than the pixels drawn would want. */
    private write(view: View, scene: Scene, shift: readonly [number, number], finer: number, buildOnly = false): void {
        const { look, record: r } = this;
        const real = !!scene.ground && !look.plain;
        // The eye in whole steps and a rest. Further out than whole numbers reach, the rest takes it all: from there
        // nobody sees half a metre.
        const { unit } = scene;
        const whole = view.eye.map((v) => Math.max(-2e9, Math.min(2e9, Math.floor(v / unit))));
        r.set('eye_at', whole);
        r.set('eye_rest', view.eye.map((v, k) => v - whole[k]! * unit));
        const map = sandMap(this.gpu);
        r.set('edits', scene.ground ? map.bounds : [1,1,-1,-1]);
        const { frame } = map;
        r.set('tread_root', frame.root); r.set('tread_rest', frame.rest); r.set('tread_reach', frame.reach);
        r.set('tread_x', frame.x); r.set('tread_up', frame.up); r.set('tread_z', frame.z);
        r.set('tread_dark', frame.dark); r.set('tread_rough', frame.rough);
        r.set('breaks',scene.ground ? this.cuts.length : 0);
        r.set('rock_dt',Math.min(0.05,this.rockStep));
        const tint=(colour:Vec3)=>colour.reduce((v,x,j)=>v+Math.round(255*Math.sqrt(x))*256**j,0);
        r.set('destroyed',scene.ground ? this.rubble.length : 0);
        this.rubble.forEach((body,i)=>{
            body.turn ??= this.turn;
            r.set('owner'+i,[...body.cell,body.size]);
            r.set('mass'+i,[...body.centre,body.turn]);
            r.set('long'+i,[...body.long,body.height]);
            r.set('short'+i,[...body.short,tint(body.colour)]);
        });
        this.cuts.forEach((cut,i)=>{
            const removed=this.rubble.some(b=>b.key===cut.owner);
            r.set('cut'+i,[...cut.at,removed ? -cut.radius : cut.radius]);
            r.set('axis'+i,[...cut.normal,tint(cut.colour)]);
        });
        this.scars.forEach((scar,i) => {
            r.set('scar'+i, [...scar.at,scar.blows*this.fracture]);
            r.set('face'+i, [...scar.normal,0]);
        });
        r.set('deposit', [LEFT,BACK,SCALE,Number(this.digging)]);
        if (map.changed) {
            this.charts.disturb(map.strike,this.rubble.at(-1)?.turn===this.turn);
            map.changed = map.strike = false;
        }
        r.set('unit', unit);
        r.set('middle', this.round ? view.eye.map((v) => -v) : [0, -1e7, 0]);
        r.set('deep', this.deep);
        const seen = (p: Vec3 | undefined): number[] => (p ? p.map((v, k) => v - view.eye[k]!) : [0, 0, 0]);
        r.set('right', view.right);
        r.set('up', view.up);
        r.set('ahead', view.ahead);
        r.set('focal', 0.5 * this.height / Math.tan(view.fov * 0.5));
        r.set('shift', shift);
        r.set('width', this.width);
        r.set('height', this.height);
        r.set('near', 0.02);
        const s = Math.hypot(...look.sun) || 1;
        const sun = look.sun.map((v) => v / s) as Vec3;
        r.set('sun', sun);
        const away = Math.hypot(...view.eye);
        const high = Math.max(0.001, (away - RADIUS) / 1000);
        const [hazeNear, hazeFar] = hazeRange(high);
        if (real && !buildOnly) this.charts.plan(view.eye, sun, this.deep, scene.stats?.made ?? 0);
        r.set('high', high);
        r.set('haze', look.haze);
        r.set('haze_near', hazeNear);
        r.set('haze_far', hazeFar);
        r.set('bounce', look.bounce);
        const cloudy = real && !look.plain && !buildOnly && this.clouds?.on;
        if (cloudy) this.clouds!.write(r, view, sun, 0.5 * this.height / Math.tan(view.fov * 0.5), this.width, this.height);
        else r.set('clouds', [0, 0, 0, 1]);
        this.exposure = look.exposure * (real ? exposureFor(view.eye.reduce((sum, v, k) => sum + v / away * sun[k]!, 0), high) : 1);
        // Under a closed layer the light is a third of a clear day's, and an eye opens up to it. Above the layer the sun is as bright as ever.
        if (cloudy && this.clouds!.closed > 0) this.exposure *= 1 + 0.6 * this.clouds!.closed * Math.min(1, Math.max(0, 2 - high / 1.5));
        r.set('exposure', this.exposure);
        r.set('beams', cloudy ? this.clouds!.beams : 0);
        r.set('charts_from', this.charts.from);
        r.set('sky_charts', this.charts.sky && look.skyline ? 1 : 0);
        const { known } = this.charts;
        for (const name in known) r.set(name, known[name as keyof typeof known]);
        r.set('radius', look.radius);
        r.set('spacing', look.spacing / finer);
        r.set('widest', look.widest);
        r.set('blend', look.blend);
        r.set('pages', scene.pageCount);
        const grass = scene.ground && this.meadow;
        r.set('pasture', grass ? [grass.density, grass.season, grass.height, 1] : [0,0,0,Number(!!scene.ground)]);
        const wood = scene.ground && this.trees;
        r.set('woods', [...(wood ? [wood.density, wood.autumn, wood.far?.reach ?? 0] : [0, 0, 0]), grass && grass.flora ? grass.flowers : 0]);
        r.set('chunks', scene.chunkCount);
        r.set('flags', (look.everything ? 3 : 0) | (look.showPages ? 4 : 0) | (look.magenta ? 8 : 0)
            | (look.closing ? 0 : 16) | (look.filter ? 0 : 32) | (look.slide ? 0 : 64)
            | (real ? 0 : 256) | (look.shadows ? 0 : 512) | (look.colouredBounce ? 1024 : 0) | (look.bands ? 2048 : 0) | (this.feet?.tops ? 4096 : 0));
        r.set('feet', seen(this.feet?.at));
        r.set('down', this.feet?.down ?? [0, -1, 0]);
        r.set('course', this.feet?.course ?? [0, 0, 0]);
        r.set('arc', this.feet?.arc ?? 0);
        r.set('rise', this.feet?.rise ?? 0);
        r.set('speed', this.speed);
        if (this.moving && !buildOnly) this.clock++;
        r.set('clock', this.clock);
        r.set('detail', look.detail / finer);
        r.set('soon', seen(this.soon?.eye));
        r.set('soon_ahead', this.soon?.ahead ?? view.ahead);
        r.set('time', (performance.now() - this.began) / 1000);
        r.set('budget', Math.max(0, Math.min(MOST_FAMILIES, Math.round(look.build * this.share))));
        r.set('turn', this.turn);
        this.gpu.device.queue.writeBuffer(this.uniform, 0, r.bytes);
    }

    /**
     * Runs only ground building, visibility cut (skyline + late count), and walker feet — skipping Charts, Air, Hull,
     * Splat, Shade, Filter, Upscale and Present while the start-up screen hides the canvas (and while shade.wgsl compiles).
     */
    buildStep(view: View): void {
        const { device } = this.gpu;
        const { scene, programs: bp, height } = this;
        if (!scene || !bp || !this.drawing || !this.inPicture || !this.sight) return;
        if (!this.buildGroups) {
            const { gpu, uniform, drawing, inPicture, blocks, sight, heights } = this;
            this.buildGroups = {
                show: scene.attach?.({ uniform, drawing, blocks, inPicture, sight }) ?? null,
                finish: bind(gpu, bp.finish, null, null, drawing, inPicture),
                feet: scene.ground ? bind(gpu, bp.walk, uniform, scene.ground.nodes, scene.ground.field, heights, null, null, null, ...sandBindings(gpu, 7), this.pieces) : undefined,
            };
        }
        const bg = this.buildGroups;
        this.turn++;
        const finer = this.look.upscale ? Math.max(1, this.shownHeight / height) ** Math.min(1, Math.max(0, this.look.shownDetail)) : 1;
        this.write(view, scene, [0, 0], finer, true);

        const encoder = device.createCommandEncoder({ label: 'buildStep' });
        const named = (label: string): GPUComputePassDescriptor => ({ label });
        scene.prepare?.(encoder, named);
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
        const { counts } = scene;
        const back = this.backs.find((b) => !b.busy);
        const feet = back && this.feet && bg.feet ? this.feet : null;
        if (feet) {
            const pass = encoder.beginComputePass(named('feet'));
            pass.setPipeline(bp.walk);
            pass.setBindGroup(0, bg.feet!);
            pass.dispatchWorkgroups(64);
            pass.end();
        }
        if (back) {
            encoder.copyBufferToBuffer(this.drawing, 0, back.buffer, 0, WORK_BYTES);
            if (feet) encoder.copyBufferToBuffer(this.heights, 0, back.buffer, AT_HEIGHTS, HEIGHTS * 4);
            if (counts) encoder.copyBufferToBuffer(counts.buffer, 0, back.buffer, AT_COUNTS, Math.min(counts.bytes, COUNT_BYTES));
        }
        device.queue.submit([encoder.finish()]);
        if (back) this.readBack(back, scene, feet, false);
    }

    /** Draws one frame. With no target the picture is made but not shown. */
    frame(view: View, target: GPUTextureView | null): void {
        const { device } = this.gpu;
        const { scene, programs: p, timer, width, height } = this;
        if (!scene || !p) return;
        if (this.clouds?.size(width, height)) this.groups = null;
        const groups = this.groups ?? this.bindScene(p, scene);
        this.turn++;
        // Only a frame that is shown is shifted and kept: the checks' frames are drawn as they are.
        const upscale = !!target && this.look.upscale;
        if (upscale) {
            if (!this.upscaling) this.upscaler.forget();
            this.upscaler.size(width, height, this.shownWidth, this.shownHeight);
        }
        if (target) this.upscaling = upscale;
        // Ground made for the pixels drawn would be as soft shown larger as a stretch: no shift brings back a stone that was
        // never made. So it is made for the pixels shown, and each frame samples it at other places. Frames that are not
        // shown ask for the same, or the ground would change between them.
        const finer = this.look.upscale ? Math.max(1, this.shownHeight / height) ** Math.min(1, Math.max(0, this.look.shownDetail)) : 1;
        this.write(view, scene, upscale ? this.upscaler.shift() : [0, 0], finer);

        const encoder = device.createCommandEncoder({ label: 'frame' });
        timer.begin(this.watch);
        const named = (label: string): GPUComputePassDescriptor => ({ label, ...timer.pass(label) });
        const run = (label: string, program: GPUComputePipeline, group: GPUBindGroup, x: number, y = 1): void => {
            const pass = encoder.beginComputePass(named(label));
            pass.setPipeline(program);
            pass.setBindGroup(0, group);
            pass.dispatchWorkgroups(x, y);
            pass.end();
        };
        const tiles = [Math.ceil(width / 8), Math.ceil(height / 8)] as const;
        const cloudy = scene.ground && !this.look.plain && this.clouds?.on ? this.clouds : null;
        const draw = (timed: boolean): void => {
            const says = timed ? named : (label: string): GPUComputePassDescriptor => ({ label: `${label}, before` });
            const one = (label: string, program: GPUComputePipeline, group: GPUBindGroup, x: number, y = 1): void => {
                const pass = encoder.beginComputePass(says(label));
                pass.setPipeline(program);
                pass.setBindGroup(0, group);
                pass.dispatchWorkgroups(x, y);
                pass.end();
            };
            encoder.clearBuffer(this.meterBuffer);
            encoder.clearBuffer(this.drawing!, 0, WORK_BYTES);
            encoder.copyBufferToBuffer(this.noneWide, 0, this.wide, 0, WIDE_BYTES);
            if (this.ties) encoder.clearBuffer(this.ties, 0, 4);
            const cut = encoder.beginComputePass(says('cut'));
            cut.setPipeline(p.empty);
            cut.setBindGroup(0, groups.empty);
            cut.dispatchWorkgroups(256, Math.ceil(width * height / (2 * 64 * 256)));
            cut.setPipeline(groups.show?.program ?? p.cut);
            cut.setBindGroup(0, groups.show?.group ?? groups.cut);
            cut.dispatchWorkgroups(Math.ceil(scene.pageCount / 64));
            cut.setPipeline(p.finish);
            cut.setBindGroup(0, groups.finish);
            cut.dispatchWorkgroups(1);
            cut.end();

            const hull = encoder.beginRenderPass({
                label: 'hull', ...(timed ? timer.pass('hull') : {}), colorAttachments: [],
                depthStencilAttachment: { view: this.hullView!, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' },
            });
            hull.setPipeline(p.hull);
            hull.setBindGroup(0, groups.hull);
            hull.drawIndirect(this.drawing!, 24);
            hull.end();

            const splat = encoder.beginComputePass(says('splat'));
            splat.setPipeline(p.shrink);
            splat.setBindGroup(0, groups.shrink);
            splat.dispatchWorkgroups(Math.ceil(width / 64), Math.ceil(height / 64));
            splat.setPipeline(p.pick);
            splat.setBindGroup(0, groups.pick);
            splat.dispatchWorkgroupsIndirect(this.inPicture!, 0);
            splat.setPipeline(p.picked);
            splat.setBindGroup(0, groups.picked);
            splat.dispatchWorkgroups(1);
            splat.setPipeline(p.splat);
            splat.setBindGroup(0, groups.splat);
            splat.dispatchWorkgroupsIndirect(this.drawing!, 0);
            splat.end();

            const wide = encoder.beginRenderPass({
                label: 'wide', ...(timed ? timer.pass('wide') : {}), colorAttachments: [],
                depthStencilAttachment: { view: this.hullView!, depthReadOnly: true },
            });
            wide.setPipeline(p.wide);
            wide.setBindGroup(0, groups.wide);
            wide.drawIndirect(this.wide, 0);
            wide.end();
            if (groups.pieces && this.fragmentCount) one('splat',p.pieces,groups.pieces,16,this.fragmentCount);
            if (p.ties && groups.ties) one('ties', p.ties, groups.ties, MOST_TIES / 64);
            if (timed && cloudy) cloudy.draw(encoder, named, this.uniform, this.seen!, this.air);
            one('shade', p.shade, groups.shade[this.clouds?.shown ?? 0]!, ...tiles);
            this.shadeDispatches++;
            one('filter', p.filter, groups.filter, ...tiles);
        };

        // While a boulder is being retired the charts need exactly the
        // same set of open families as the visible ground.
        const prepared = this.charts.rebuilding && !this.look.pops;
        if (prepared) scene.prepare?.(encoder, named);
        if (scene.ground && !this.look.plain) {
            this.charts.draw(encoder, scene.pageCount, named);
            const { clouds: heights, cloud_least: least } = this.record.layout.fields;
            cloudy?.survey(encoder, named, this.uniform, { clouds: heights!.offset, least: least!.offset }, this.charts);
            cloudy?.shadow(encoder, named, this.uniform, this.air);
            // Under a closed layer the sky's light is that of the cloud, whose floor goes up and down with the land.
            const shut = cloudy?.closed ?? 0;
            this.air.draw(encoder, `${this.look.haze} ${this.look.bands}`, shut > 0 ? `${shut} ${this.turn >> 5}` : '', named);
        }
        if (groups.split && this.fragmentCount) run('splat',p.split,groups.split,1);
        // For the pop meter: the same camera, but still with the bricks and slides of the last frame.
        const pops = this.look.pops && !!scene.prepare && this.turn > 2;
        if (pops) {
            this.before ??= device.createTexture({
                label: 'before', size: [width, height], format: 'rgba16float', usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING,
            });
            this.popGroup ??= bind(this.gpu, p.pops, this.before.createView(), this.filtered!.createView(), this.steps, this.uniform);
            draw(false);
            encoder.copyTextureToTexture({ texture: this.filtered! }, { texture: this.before }, [width, height]);
        }
        if (!prepared) scene.prepare?.(encoder, named);
        draw(true);
        if (pops) {
            encoder.clearBuffer(this.steps);
            run('pop meter', p.pops, this.popGroup!, ...tiles);
        }
        if (scene.ground && !this.look.plain) {
            this.stars?.draw(encoder, named, view.eye, this.look.sun, this.uniform, this.air, cloudy ? this.cloudLooks[cloudy.shown]! : this.noClouds, this.picture!, this.filtered!);
        }
        // Filtering keeps the original depth in picture. Test blades against it
        // and give the cloth, water and temporal gather the nearest leaf.
        if (this.trees) encoder.clearBuffer(this.heights, GROUND_WORDS * 4, PROBES * 32);
        let base = this.filtered!;
        if (scene.ground && !this.look.plain) {
            // Wide was the last reader of hull depth. Reuse it for the leaves.
            this.meadow?.draw(encoder, named, view.eye, this.uniform, scene.ground, this.charts,
                this.air, this.picture!, this.filtered!, this.hullDepth!);
            if (this.trees) {
                base = this.trees.draw(encoder, named, view.eye, this.uniform, scene.ground, this.charts,
                    this.air, this.filtered!, this.hullDepth!, this.heights, this.look.sun, this.meadow?.flora);
            }
        }
        this.smoothed = base;
        const sea = scene.ground && !this.look.plain && this.water?.enabled ? this.water : null;
        if (this.wet !== !!sea) {
            this.upscaler.forget();
            this.shown = null;
            this.wet = !!sea;
        }
        let showingLens = false;
        const sheet = scene.ground && this.cloth?.nearby(view.eye) ? this.cloth : undefined;
        if (this.draped !== !!sheet) {
            this.shown = null;
            this.draped = !!sheet;
        }
        sheet?.follow(encoder, view.eye, view.ahead);
        let image = sheet?.prepare(base) ?? base;
        // Advance the shore first. Draw cloth into the opaque picture so
        // it receives the same refraction, spray and haze as the rocks.
        // Keep substeps in one pass. Each dispatch sees the writes of
        // the last and a long wave step still needs only one timing slot.
        let group: GPUBindGroup | undefined;
        if (sea) {
            if (sea.surf.ocean.measure) {
                let active: GPUComputePassEncoder | undefined;
                let current = '';
                const close = () => { active?.end(); active = undefined; };
                group = sea.prepare(view.eye, this.uniform, image, this.picture!, this.charts, this.air, scene.ground!,
                    (label, program, bindings, x, y, z) => {
                        if (label !== current) {
                            close();
                            active = encoder.beginComputePass(named(label));
                            current = label;
                        }
                        active!.setPipeline(program);
                        active!.setBindGroup(0, bindings);
                        active!.dispatchWorkgroups(x, y, z);
                    }, this.pieces, !!sheet, this.offsets!);
                close();
            } else {
                const step = encoder.beginComputePass(named(sea.surf.measureKelp ? 'roots' : 'water'));
                group = sea.prepare(view.eye, this.uniform, image, this.picture!, this.charts, this.air, scene.ground!,
                    (_, program, bindings, x, y, z) => {
                        step.setPipeline(program);
                        step.setBindGroup(0, bindings);
                        step.dispatchWorkgroups(x, y, z);
                    }, this.pieces, !!sheet, this.offsets!);
                step.end();
            }
        }
        sheet?.draw(encoder, named, view.eye, this.uniform, scene.ground!, base, this.charts, sea, this.pieces);
        if (sea && group) {
            const splitOcean = sea.surf.ocean.measure;
            if (sea.growing) sea.surf.vegetation(encoder, named(sea.surf.measureKelp || splitOcean ? 'canopy' : 'water'), run);
            if (sea.swash.active) sea.swash.liquid.render(encoder,named(splitOcean ? 'liquid' : 'water').timestampWrites);
            sea.render(encoder, named, group, width, height, splitOcean);
            if (sea.splashing || sea.submerged) {
                const label = sea.surf.measureParticles || splitOcean ? 'particles' : 'water';
                sea.surf.draw(encoder, named(label), sea.submerged);
            }
            if (sheet && !sea.submerged) sheet.wake.draw(encoder, named('cloth'), sea, this.uniform, image, this.picture!.createView());
            showingLens = !!target && sea.refracting;
            if (showingLens) sea.throughLens(run);
            else image = this.picture!;
        }
        if (scene.ground && !this.look.plain && this.mist && !sea?.submerged) {
            const clear = image;
            image = this.mist.draw(encoder, named, view, this.look.sun, this.uniform, this.charts, this.air, image);
            if (this.misted !== (image !== clear)) { this.misted = !this.misted; this.shown = null; }
        }
        if (cloudy?.before(view)) cloudy.over(encoder, named, this.uniform, image);
        // With smoothing off the presentation bind group follows the target too.
        if (this.showingLens !== showingLens || this.presented !== image) {
            this.showingLens = showingLens;
            this.presented = image;
            this.shown = null;
        }
        if (upscale) this.upscaler.gather(encoder, named('upscale'), this.uniform, image, view, 0.5 * height / Math.tan(view.fov * 0.5), this.exposure);
        const { counts } = scene;
        const back = this.watch || this.feet || counts ? this.backs.find((b) => !b.busy) : undefined;
        const feet = back && this.feet && groups.feet ? this.feet : null;
        // Only the shovel needs the whole pass: see feet.wgsl.
        if (feet) this.digging ? run('feet', p.feet, groups.feet!, 1) : run('feet', p.walk, groups.walk!, 64);

        if (target && upscale) {
            this.upscaler.show(encoder, { label: 'present', ...timer.pass('present') }, this.uniform, target);
        } else if (target) {
            this.shown ??= bind(this.gpu, p.present, image.createView(), this.sampler, this.uniform);
            const present = encoder.beginRenderPass({
                label: 'present', ...timer.pass('present'),
                colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }],
            });
            present.setPipeline(p.present);
            present.setBindGroup(0, this.shown);
            present.draw(3);
            present.end();
        }

        timer.end(encoder);
        if (back) {
            encoder.copyBufferToBuffer(this.drawing!, 0, back.buffer, 0, WORK_BYTES);
            encoder.copyBufferToBuffer(this.meterBuffer, 0, back.buffer, AT_METER, METER_BYTES);
            if (feet) encoder.copyBufferToBuffer(this.heights, 0, back.buffer, AT_HEIGHTS, HEIGHTS * 4);
            if (pops) encoder.copyBufferToBuffer(this.steps, 0, back.buffer, AT_STEPS, STEPS_BYTES);
            encoder.copyBufferToBuffer(this.wide, 0, back.buffer, AT_WIDE, WIDE_BYTES);
            if (counts) encoder.copyBufferToBuffer(counts.buffer, 0, back.buffer, AT_COUNTS, Math.min(counts.bytes, COUNT_BYTES));
        }
        device.queue.submit([encoder.finish()]);
        timer.collect();
        if (back) this.readBack(back, scene, feet, pops);
    }

    waitDone(): Promise<void> {
        return this.gpu.device.queue.onSubmittedWorkDone();
    }

    /** Runs `passes` untimed shade dispatches on the current settled scene buffers, for opt-in warm-up. */
    warmShade(passes: number): boolean {
        if (!this.scene || !this.programs || !this.groups || passes <= 0) return false;
        const { device } = this.gpu;
        const tiles = [Math.ceil(this.width / 8), Math.ceil(this.height / 8)] as const;
        const encoder = device.createCommandEncoder({ label: 'warm shade' });
        for (let i = 0; i < passes; i++) {
            const pass = encoder.beginComputePass({ label: 'warm shade' });
            pass.setPipeline(this.programs.shade);
            pass.setBindGroup(0, this.groups.shade[0]!);
            pass.dispatchWorkgroups(tiles[0], tiles[1]);
            pass.end();
        }
        encoder.clearBuffer(this.meterBuffer);
        device.queue.submit([encoder.finish()]);
        this.shadeDispatches += passes;
        return true;
    }

    private readBack(back: Back, scene: Scene, feet: Feet | null, pops: boolean): void {
        back.busy = true;
        back.buffer.mapAsync(GPUMapMode.READ).then(() => {
            const all = back.buffer.getMappedRange();
            const w = new Uint32Array(all);
            this.drawn = { splats: w[4]!, pages: w[5]!, blocks: w[7]!, wide: w[AT_WIDE / 4 + 1]!, late: w[10]!, worst: w[11]! / 100 };
            this.meter = { gaps: w[AT_METER / 4]!, open: w[AT_METER / 4 + 1]! };
            scene.hear?.(all, AT_COUNTS);
            if (feet) {
                const found = new Float32Array(all, AT_HEIGHTS, HEIGHTS), heights = new Float32Array(RAYS);
                for (let i = 0; i < RAYS; i++) heights[i] = found[i * 4]!;
                // Behind the probes, how high the land is at each.
                const probes = new Float32Array(PROBES * 5);
                probes.set(found.subarray(RAYS * 4, GROUND_WORDS));
                if (feet.tops) probes.set(found.subarray(TOPS), PROBES * 4); else probes.fill(1e9, PROBES * 4);
                this.onFeet?.(feet, heights, probes, found.slice(0, RAYS * 4), found.slice(GROUND_WORDS, TOPS));
            }
            if (pops) {
                const first = AT_STEPS / 4;
                // The value that all but one in a thousand stay below, and the largest.
                const read = (at: number): [number, number] => {
                    const steps = w.subarray(at, at + 256);
                    const all = steps.reduce((a, b) => a + b, 0);
                    let p999 = 0, largest = 0, above = all;
                    for (let v = 0; v < 256; v++) {
                        above -= steps[v]!;
                        if (steps[v]! > 0) largest = v;
                        if (above > all * 0.001) p999 = v + 1;
                    }
                    return [p999, largest];
                };
                const [p999] = read(first);
                const [patch, largest] = read(first + 256);
                this.popped = { patch, p999, largest };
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

interface Programs {
    readonly empty: GPUComputePipeline;
    readonly cut: GPUComputePipeline;
    readonly finish: GPUComputePipeline;
    readonly hull: GPURenderPipeline;
    readonly shrink: GPUComputePipeline;
    readonly pick: GPUComputePipeline;
    readonly picked: GPUComputePipeline;
    readonly splat: GPUComputePipeline;
    readonly wide: GPURenderPipeline;
    readonly split: GPUComputePipeline;
    readonly pieces: GPUComputePipeline;
    readonly ties: GPUComputePipeline | null;
    readonly shade: GPUComputePipeline;
    readonly filter: GPUComputePipeline;
    readonly pops: GPUComputePipeline;
    readonly feet: GPUComputePipeline;
    readonly walk: GPUComputePipeline;
    readonly present: GPURenderPipeline;
}

async function loadPrograms(gpu: Gpu, format: GPUTextureFormat): Promise<Programs> {
    if (structLayout(COMMON, 'Work').size !== WORK_BYTES) throw new Error('the Work record changed size');
    // The shading first: it takes longest to compile by far, and the others find room beside it.
    const [shade, empty, cut, finish, hull, shrink, pick, picked, splat, wide, split, pieces, ties, filter, pops, feet, walk, present] = await Promise.all([
        computeProgram(gpu, 'shade'),
        computeProgram(gpu, 'empty'),
        computeProgram(gpu, 'cut'),
        computeProgram(gpu, 'cut', { entry: 'finish' }),
        drawProgram(gpu, 'hull', [], () => ({ depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' } })),
        computeProgram(gpu, 'behind', { entry: 'shrink' }),
        computeProgram(gpu, 'behind', { entry: 'pick' }),
        computeProgram(gpu, 'behind', { entry: 'finish' }),
        computeProgram(gpu, 'splat'),
        drawProgram(gpu, 'wide', [], (module) => ({
            fragment: { module, entryPoint: 'show', targets: [] },
            // No test: a disc leans, and its corner's depth says nothing. The shader asks the hull itself.
            depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'always' },
        })),
        computeProgram(gpu, 'breakage'),
        computeProgram(gpu, 'shard-splat'),
        gpu.atomics64 ? null : computeProgram(gpu, 'ties'),
        computeProgram(gpu, 'filter'),
        computeProgram(gpu, 'pops'),
        computeProgram(gpu, 'feet'),
        computeProgram(gpu, 'feet', { entry: 'walk' }),
        drawProgram(gpu, 'present', [], (module) => ({ fragment: { module, entryPoint: 'show', targets: [{ format }] } })),
    ]);
    return { empty, cut, finish, hull, shrink, pick, picked, splat, wide, split, pieces, ties, shade, filter, pops, feet, walk, present };
}
