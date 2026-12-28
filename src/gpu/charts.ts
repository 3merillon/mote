/**
 * WHY: decides when each chart is drawn anew, and draws it. A chart is the ground as seen from straight above: see
 * src/shaders/chart.wgsl. Only a few are drawn in a frame, those that need it most: hardly any while all stands still, and never
 * more than `ROOMS`, however fast the sun is dragged.
 */
import type { Vec3 } from '../camera.ts';
import type { Scene } from '../scene/scene.ts';
import { RADIUS } from '../world/ground.ts';
import { along, cross, dot, further, gap, square, unit } from '../vectors.ts';
import { ANCHORED, CHART, Layers, ROW, SNAP, ahead, evened, halfOf, onGrid, strayed, writeChart, writeRow, type Laid } from './chart-layers.ts';
import type { Gpu } from './device.ts';
import { Records, constant as numberIn, wordsOf } from './layout.ts';
import { bind, computeProgram, shaderText } from './programs.ts';

const text = shaderText('chart');
const constant = (name: string): number => numberIn(text, name);
const SUN = constant('SUN_CHARTS'), TOP = constant('TOP_CHARTS'), ALL = constant('ALL_CHARTS'), ON_HAND = constant('ON_HAND');
const SUN_SIZE = constant('SUN_SIZE'), TOP_SIZE = constant('TOP_SIZE');
const ROW_THREADS = numberIn(shaderText('chart-land'), 'THREADS');
/** The sun's own radius, seen from a distance of 1. */
export const SUN_WIDTH = constant('SUN_WIDTH'), LAND_SOFT = constant('LAND_SOFT');
const KEPT = { sun: constant('SUN_KEPT'), top: constant('TOP_KEPT') };
const FIRST_HALF = halfOf(0);
const NO_TOP = constant('NO_TOP'), MOST_LEAN = constant('MOST_LEAN');
const { room: ROOM, hole: HOLE, eye_on: EYE_ON, top: TOP_WORD } = wordsOf(CHART) as Record<string, number>;
const { steep: ROW_STEEP, layer: ROW_LAYER } = wordsOf(ROW) as Record<string, number>;
const HIGHEST = constant('HIGHEST_CHART');
const WHOLE = 26;                   // the level that holds the whole world
const REACHED = 0.62;               // of a chart's half: up to so far from the eye it is asked (`SHARP_TO`, sun.wgsl)
const GIVES_WAY = 1;                // and over so many levels before that, the next larger one takes over (the same name, sun.wgsl)
export const ROOMS = { sun: constant('CHART_SUN_ROOMS'), top: constant('CHART_TOP_ROOMS') };   // charts drawn in one frame, at most: all of the sun's in a few frames while it is dragged
const LAND_HALF = SUN_SIZE / 2, LAND_AREA = LAND_HALF ** 2;
const BEAM_FROM = ROOMS.sun * SUN_SIZE ** 2, BEAM_LAST = constant('BEAM_LAST');
const CAVE_LEVEL = constant('CAVE_LEVEL'), CAVE_FROM = BEAM_FROM + ROOMS.sun * LAND_AREA;
const TOP_PLANE = ROOMS.top * TOP_SIZE ** 2;
const USUAL = { sun: 2, top: 1 };
const FEWEST_BATCHES = 1 << 19;     // room in the list of what the charts of one frame draw, at the least: see `attach`
const WORK_BYTES = 6 * 4;           // indirect size and three batch counters, ChartWork in chart-cut and chart-splat
const STILL = 60;                   // frames without new ground or a step of the eye, after which charts are drawn anew by age only now and then
const FADE = 8;                     // frames over which a chart drawn anew comes in from the one before
const AGED = 3;                     // a chart is drawn anew by age once in this many rounds of all of them
const LATE = 1.5;                   // what the need of one from above must come to before it is drawn after two of the sun's
const MUST = 0.16;                  // how far from its middle the eye may be, in halves of it, before a chart is drawn whatever else is
const TOO_FAR = 0.18;               // the same for one that is still coming in
const HOLDS = 0.35;                 // of a smaller chart's half: with its middle no further off, it holds all that the next one leaves out
const EARLY = 0.06;                 // of a chart's half: so far ahead of a flying eye its middle is laid
const OVER = 0.4;                   // of its half: no further than this over the ground is one of the land laid. On the ground itself it held too little above an eye that is no higher than the chart is wide: 0.32 of its
                                    // half up along a wall, where rock is asked up to 0.62 of it away
const LEVEL = 0.5;                  // how much it counts for one of the land when the eye goes up or down, against as far to the side: from above it is on it all the same
const CROSSED = 25;                 // frames in which a flying eye goes half the edge of the smallest chart, at the least
const NEW_HERE = 10;                // frames after a leap in which the eye has no speed and the smallest chart is whichever it should be: the answer how deep the ground lies is up to 8 frames late
const FRESH = 60;                   // and in which the ground there still comes, coarse at first: so long all of the land are drawn anew in turn. The large ones by their usual age, a mountain threw the shadow of its first coarse shape for a second
const ROUND = 10;                   // each after so many frames, two in a frame
const QUICKLY = 4;                  // and comes in over so many: over 8 there are not layers enough
const RIPE = 0.9;                   // levels the smallest chart may be too small before the next one takes over, once that has come in
const TOO_LARGE = 0.8;              // and how many too large before a smaller one does: sooner, and it changed all the time near rock
const OUTGROWN = 1.3;               // and before it does so in any case
const LEFT = 0.6;                   // how far behind the smallest may lie, in halves of it, when it is about to be done with
const AHEAD = 0.0036;               // radians: while the sun moves, a chart is drawn for where it will stand so much later
const PAST = 0.0024;                // and is due again when the sun has gone so far beyond that
const FURTHEST = 0.018;             // but no further ahead than this
const REST = 0.0012;                // once the sun stands still: how far off it a chart may stay
const COMES = 0.25;                 // of the time it serves: while the sun moves a chart comes in over so much of it. Times all charts of the land that must stay well below the
                                    // layers to spare, or some find none to come in from and show at once: with 0.75 every shadow of a mountain went on in steps, with 0.3 some near one's feet
const LONG = 48;                    // frames over which a chart comes in at most, while the sun moves
const PAUSE = 20;                   // frames without a step of the sun, after which it stands still: a hand on the mouse does not move it in each
const DRAGGED = [0.0005, 0.0012];   // radians a frame: from here on the sun is being dragged a little, and altogether. A day of 24 minutes makes 0.00007
const SLOW = 16;                    // frames over which one drawn by age alone comes in: all that changes then is new ground
const SPARE = 4;                    // layers kept free for charts the eye or the sun needs, while others come in slowly
const QUIET = 8;                    // and after which the charts from above are drawn for the ground as it is now: `behind`
const ARRIVING = 30;                // frames after the ground last made something in which it still counts as changing
const MOST_RISEN = 1.4;             // widths of the sun: so far a chart's shade can follow it. The charts keep half as much again
const NOTHING = { tops_sure: 0, tops_new: 0, suns_held: 0, suns_two: 0, suns_due: 0, tops_due: 0,
    tops_right: [1, 0, 0] as Vec3, tops_up: [0, 0, -1] as Vec3, tops_towards: [0, 1, 0] as Vec3 };

/** Where the k-th chart of a frame is drawn: those of the land in `heights` (u32), those of the sky in `topHits` (vec2u). */
export const placeOf = (k: number): number => (k < ROOMS.sun ? k * SUN_SIZE ** 2 : (k - ROOMS.sun) * TOP_SIZE ** 2);

const HIGHEST_LAND = 15000;         // metres
/** Is the sun so far down that it lights no ground the eye can see, not even a peak that stands beyond the horizon and looks over its own? */
export function sunGone(eye: Vec3, sun: Vec3): boolean {
    const r = Math.max(RADIUS, Math.hypot(...eye));
    const down = Math.acos(RADIUS / r) + 2 * Math.acos(RADIUS / (RADIUS + HIGHEST_LAND)) + 0.005;
    return dot(sun, eye) / r < -Math.sin(Math.min(down, Math.PI / 2));
}
/** `wide`: how broad the sun was taken to be. Of the charts from above: `knows`, that it was told by all larger ones what rises far off, `lacks`, that it found no finer one to fill its middle from, and
 * `hole`, 1 where it did. */
interface Chart extends Laid { readonly hole: number; readonly mask: number; readonly phase: number; readonly lacks: boolean; readonly wide: number; knows: boolean }
/** The two kinds, and what differs when some of them are chosen: so many texels along an edge, and drawn in one frame at most and as a rule. */
interface Kind { readonly layers: Layers<Chart>; readonly sky: boolean; readonly size: number; readonly most: number; readonly usual: number }
export interface ChartPrograms {
    cut: GPUComputePipeline; finish: GPUComputePipeline; splat: GPUComputePipeline;
    land: GPUComputePipeline; beam: GPUComputePipeline; sweep: GPUComputePipeline;
    fill: GPUComputePipeline; skyline: GPUComputePipeline;
}

/** Asked for by themselves, long before the charts take their room. */
export async function chartPrograms(gpu: Gpu): Promise<ChartPrograms> {
    const [cut, finish, splat, land, beam, sweep, fill, skyline] = await Promise.all([
        computeProgram(gpu, 'chart-cut'), computeProgram(gpu, 'chart-cut', { entry: 'finish' }), computeProgram(gpu, 'chart-splat'),
        computeProgram(gpu, 'chart-land', { entry: 'fill' }), computeProgram(gpu, 'chart-land', { entry: 'beam' }), computeProgram(gpu, 'chart-land', { entry: 'sweep' }),
        computeProgram(gpu, 'chart-top', { entry: 'fill' }), computeProgram(gpu, 'chart-top', { entry: 'skyline' }),
    ]);
    return { cut, finish, splat, land, beam, sweep, fill, skyline };
}

/** A share from -1 to 1 as a whole number of so many bits. */
const packed = (share: number, bits: number): number => Math.round(Math.max(-1, Math.min(1, share)) * (2 ** (bits - 1) - 1)) & (2 ** bits - 1);

/** How high the sun stands over the plane of a chart, radians. Straight overhead counts as a degree less: its upper edge would stand beyond. */
const height = (sun: Vec3, c: Chart): number => Math.asin(Math.max(-0.9998, Math.min(0.9998, dot(sun, c.towards))));
/** The tangents of how high the sun's upper edge, its middle and its lower edge stand there. A broad sun near the zenith keeps its upper edge on this side of it: beyond, it lay below the ground. */
function steepness(c: Chart): Vec3 {
    const high = height(c.sun, c);
    return [Math.tan(Math.min(high + c.wide, 1.5608)), Math.tan(high), Math.tan(high - c.wide)];
}

/** How far the eye has come past the place a chart was drawn round, metres: less than nothing while it still lies ahead. */
function past(c: Chart, eye: Vec3, course: Vec3): number {
    const pace = Math.sqrt(dot(course, course));
    return pace > 0 ? further(eye, c.at, course) / pace : gap(eye, c.at);
}

/** Beside where it lies, one of the land tells how high the sun stands over it, and one of the sky where its middle comes from. */
function tell(r: Records, k: number, c: Chart | null, layer: number, shown: number, eye: Vec3): void {
    const sky = k % ALL >= SUN, at = k * r.words;
    writeChart(r, k, c, layer, shown, eye, sky ? TOP_SIZE : SUN_SIZE);
    if (!c) return;
    r.f32[at + HOLE!] = c.hole + 2 * c.mask;
    if (sky) return;
    r.u32[at + TOP_WORD!] = c.phase;
    const [upper, middle, lower] = steepness(c);
    r.f32[at + EYE_ON!] = upper;
    r.f32[at + EYE_ON! + 1] = lower;
    r.f32[at + EYE_ON! + 2] = middle;
}

/** What one of the sky is looked up with. `known`: the axes all of them share, against which one drawn before they last
 * changed leans a little. */
function lookedDown(r: Records, k: number, c: Chart | null, layer: number, eye: Vec3, known: typeof NOTHING): void {
    const { f32, u32 } = r;
    const at = k * r.words;
    u32[at + TOP_WORD!] = NO_TOP;
    if (!c) return;
    f32[at + EYE_ON!] = further(eye, c.middle, c.right);
    f32[at + EYE_ON! + 1] = further(eye, c.middle, c.up);
    f32[at + EYE_ON! + 2] = further(eye, c.middle, c.towards);
    const lean = (along_: Vec3): number => packed(dot(c.towards, along_) / MOST_LEAN, 11);
    u32[at + TOP_WORD!] = (c.level | layer << 5 | lean(known.tops_right) << 10 | lean(known.tops_up) << 21) >>> 0;
}

/** And one of the land, with how far the sun has risen since it was drawn. */
function lookedUp(r: Records, k: number, c: Chart, layer: number, eye: Vec3, sun: Vec3, shown: number): void {
    const at = k * r.words, risen = (height(sun, c) - height(c.sun, c)) / (2 * c.wide);
    writeRow(r, k, c, layer, shown, eye);
    r.f32[at + ROW_STEEP!] = steepness(c)[1];
    r.u32[at + ROW_LAYER!]! |= c.phase << 8;
    r.u32[at + ROW_LAYER!]! |= Math.round(Math.max(-MOST_RISEN, Math.min(MOST_RISEN, risen)) * 8192) << 16;
}

export class Charts {
    /** What shade.wgsl binds, in its order. */
    readonly looks: (GPUBuffer | GPUTextureView | GPUSampler | null)[];
    /** And after the air's: what the charts of the land are looked up with, `SunRow` in chart.wgsl. */
    readonly rows: GPUTextureView;
    /** 256x256 sqrt terrain albedo charts for coloured ground bounce. */
    readonly tintsView: GPUTextureView;
    /** Level of the smallest chart. */
    from = 0;
    /** Whether the charts from above are of any use from here. */
    sky = false;
    /** How many batches of splats the charts of this frame take: the card counts them, and draws by it. */
    private readonly work: GPUBuffer;

    private readonly gpu: Gpu;
    private readonly record = new Records(CHART, ON_HAND);
    /** The charts as they stood before this frame drew any: what a chart that is drawn later in the frame still holds. */
    private readonly prior = new Records(CHART, ON_HAND);
    private readonly row = new Records(ROW, 2 * SUN);
    private readonly rowsPicture: GPUTexture;
    private readonly uniform: GPUBuffer;
    private readonly before: GPUBuffer;
    private readonly textures: GPUTexture[];
    private readonly buffers: GPUBuffer[];
    /** Scratch buffer for drawing the land and sky charts. */
    readonly heights: GPUBuffer;
    private readonly topHits: GPUBuffer;
    private batches: GPUBuffer | null = null;
    /** Which chart is being made: of the land's its place among them, of the sky's its level. */
    private readonly which: GPUBuffer[];
    private readonly smooth: GPUSampler;
    private readonly lands = new Layers<Chart>(SUN, KEPT.sun);
    private readonly skies = new Layers<Chart>(TOP, KEPT.top);
    /** For each place in `heights` the number of the last drawing there, 1 to 255 (`height_in`, chart.wgsl), and the places that
     * have run through all of them and must be wiped. */
    private readonly drawing = new Uint32Array(ROOMS.sun + ROOMS.top);
    private readonly worn = new Set<number>();
    private steppedUp = false;
    /** The mean of the sun's last steps, a frame; all 0 when it stands still. And frames since its last. */
    /** Destination of the current sunlight fade. */
    forecast: Vec3 | null = null;
    private swing: Vec3 = [0, 0, 0];
    private paused = 0;
    /** How much the sun is being dragged, 0 to 1. */
    private quick = 0;
    /** The eye's last steps, evened out: metres a frame. */
    private course: Vec3 = [0, 0, 0];
    /** The level the smallest chart should have, by how many it rises a frame, and the frames until the one there is done with. */
    private wished: number | null = null;
    private rising = 0;
    private soon = Infinity;
    /** Frames in which neither the eye moved nor any ground was made. */
    private settled = 0;
    private programs: ChartPrograms | null = null;
    private groups: { cut: GPUBindGroup; finish: GPUBindGroup; splat: GPUBindGroup;
        land: (k: number) => [GPUBindGroup, GPUBindGroup, GPUBindGroup | null];
        fill: (k: number, above: number) => GPUBindGroup; skyline: (k: number) => GPUBindGroup } | null = null;
    /** The level way to the sun. */
    private sunward: Vec3 = [1, 0, 0];
    private east: Vec3 = [1, 0, 0];
    private above: Vec3 = [0, 1, 0];
    /** How far the eye is from the middle of the world. */
    private eyeFar = RADIUS;
    private anchor: Vec3 = [0, 0, 0];
    /** The eye's leaps so far, and the frame of the last. */
    private leaps = 0;
    private leaptAt = -NEW_HERE;
    private turn = 0;
    /** What the ground had made, and the frame in which that last changed. */
    private made = -1;
    private madeAt = -ARRIVING;
    /** What the shaders know of the charts without reading their records, a bit for each: the fields of Frame by these names. */
    known = { ...NOTHING };
    /** Added to how much every chart is needed: the checks have all of them drawn anew with it. */
    hurry = 0;
    /** The eye has only just been put where it is: it has no speed yet. */
    leapt = false;
    /** How broad the sun is for shadows of the land, its radius from a distance of 1. Another one has their charts drawn anew. */
    wide = SUN_WIDTH * LAND_SOFT;
    private last: { eye: Vec3; foot: Vec3; sun: Vec3 } | null = null;
    /** Which are drawn in this frame, of each kind. */
    private dueNow: { sun: number[]; top: number[] } = { sun: [], top: [] };
    /** The charts of the sky before this frame drew any, and where they lay. */
    private readonly earlier: (Chart | null)[] = Array.from({ length: TOP }, () => null);
    private readonly lay: number[] = Array.from({ length: TOP }, () => 0);
    private readonly word = new Uint32Array(4);

    /** Not `real`: empty ones, for scenes in plain light. */
    constructor(gpu: Gpu, real: boolean) {
        const { device } = gpu;
        this.gpu = gpu;
        const { STORAGE, COPY_DST, INDIRECT, UNIFORM } = GPUBufferUsage;
        const { STORAGE_BINDING, TEXTURE_BINDING, COPY_DST: INTO } = GPUTextureUsage;
        const own = (label: string, size: number, usage: number): GPUBuffer => device.createBuffer({ label, size, usage });
        const picture = (label: string, size: number, layers: number, format: GPUTextureFormat, usage: number, extraRows = 0): GPUTexture => device.createTexture({
            label, size: real ? [size, size + extraRows, layers] : [1, 1, 1], format, usage: usage | TEXTURE_BINDING,
        });
        const some = (bytes: number): number => (real ? bytes : 256);
        this.uniform = own('charts', this.record.bytes.byteLength, UNIFORM | COPY_DST);
        this.before = own('charts before', this.record.bytes.byteLength, UNIFORM | COPY_DST);
        this.heights = own('chart heights', some((CAVE_FROM + TOP_SIZE ** 2) * 4), STORAGE | COPY_DST);
        this.topHits = own('chart top hits', some(3 * TOP_PLANE * 8), STORAGE | COPY_DST);
        this.work = own('chart work', WORK_BYTES, STORAGE | INDIRECT | COPY_DST);
        this.which = Array.from({ length: ALL }, () => own('which chart', 16, UNIFORM | COPY_DST));
        for (let i = 0; i < SUN; i++) device.queue.writeBuffer(this.which[i]!, 0, new Uint32Array([i, 0, 0, 0]));
        this.buffers = [this.uniform, this.before, this.heights, this.topHits, this.work, ...this.which];
        // A few more layers than charts: they hold the ones going out, while new ones come in. `lands`, `tops` and `tints` hold
        // two layers each. The second holds depth from the sun for land, ceiling and floor for sky.
        const shades = picture('shades', SUN_SIZE, this.lands.size, 'r16float', STORAGE_BINDING);
        const lands = picture('lands', LAND_HALF, 2 * this.lands.size, 'rgba16float', STORAGE_BINDING);
        const whole = picture('land', SUN_SIZE, 1, 'r32float', STORAGE_BINDING, 6);  // three heights and distances at the sunward rim
        const tops = picture('mean heights', TOP_SIZE, 2 * this.skies.size, 'rgba16float', STORAGE_BINDING);
        const skylines = picture('skylines', TOP_SIZE, 2 * this.skies.size + 2, 'rgba8unorm', STORAGE_BINDING);
        const tints = picture('ground tints', TOP_SIZE / 4, 2 * this.skies.size, 'rgba8unorm', STORAGE_BINDING);
        this.rowsPicture = device.createTexture({ label: 'chart rows', size: [3, 2 * SUN], format: 'rgba32uint', usage: TEXTURE_BINDING | INTO });
        this.rows = this.rowsPicture.createView();
        this.textures = [shades, lands, tops, skylines, tints, whole, this.rowsPicture];
        this.smooth = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
        const all = (t: GPUTexture): GPUTextureView => t.createView({ dimension: '2d-array' });
        this.tintsView = all(tints);
        this.looks = [this.uniform, all(shades), all(lands), all(tops), all(skylines), this.smooth, null];
    }

    attach(scene: Scene, frame: GPUBuffer, p: ChartPrograms): void {
        const { gpu, uniform, work, heights, lands: suns, skies } = this;
        if (!scene.ground) throw new Error('charts need a ground');
        this.programs = p;
        // Every brick the charts of a frame take must find a place in this list: one that does not is left out of its
        // chart, and its shadow is missing until the chart is drawn again. Twelve charts in one frame, as while the sun
        // is dragged or all are drawn anew, asked for 400,000 to 880,000 batches with a full store, at 1440 and 2160 lines,
        // and a list of 524,288 left out other bricks in every frame: shadows flashed, and charts drawn twice in a row
        // with nothing changed disagreed on 1 % of points. So the list holds a batch for every chunk the store holds,
        // twice the most seen.
        const wanted = Math.max(FEWEST_BATCHES, scene.chunkCount) * 8;
        if (!this.batches || this.batches.size < wanted) {
            this.batches?.destroy();
            this.batches = gpu.device.createBuffer({ label: 'chart batches', size: wanted, usage: GPUBufferUsage.STORAGE });
        }
        const { batches } = this;
        const { nodes } = scene.ground;
        const [shades, lands, tops, skylines, tints, whole] = this.textures as [GPUTexture, GPUTexture, GPUTexture, GPUTexture, GPUTexture, GPUTexture];
        const each = (t: GPUTexture, layers: number, at_once = 1): GPUTextureView[] => Array.from({ length: layers / at_once }, (_, k) =>
            t.createView({ dimension: at_once === 1 ? '2d' : '2d-array', baseArrayLayer: k * at_once, arrayLayerCount: at_once }));
        const top = each(tops, 2 * skies.size, 2), pair = each(skylines, 2 * skies.size, 2), tint = each(tints, 2 * skies.size, 2);
        const all = (t: GPUTexture): GPUTextureView => t.createView({ dimension: '2d-array' });
        const shadesAll = all(shades), landsAll = all(lands);
        const shade = each(shades, suns.size), land = each(lands, 2 * suns.size, 2), one = whole.createView();
        const masks = skylines.createView({ dimension: '2d-array', baseArrayLayer: 2 * skies.size, arrayLayerCount: 2 });
        const own = (k: number): number => skies.layer[k]!;
        // The layer a neighbour lies in, or lay in, for a program that writes the one of `k`. A neighbour that is not there has the number of its last layer, which may be anybody's by now, and that of `k`
        // itself too: nothing is read of it then, but a card drops the whole frame when one program is given a layer to read and to write.
        const besides = (k: number, layer: number): number => (layer === own(k) ? (layer + 1) % skies.size : layer);
        const besidesSun = (mine: number, layer: number): number => (layer === mine ? (layer + 1) % suns.size : layer);
        // The chart of the sky a level down or up.
        const beside = (k: number, by: number): number => besides(k, own((k + by + TOP) % TOP));
        this.groups = {
            cut: bind(gpu, p.cut, frame, scene.pages, nodes, scene.table, uniform, batches, work),
            finish: bind(gpu, p.finish, null, null, null, null, null, null, work),
            splat: bind(gpu, p.splat, frame, scene.pages, nodes, batches, work, scene.place, scene.look, uniform, heights, this.topHits),
            land: (k) => {
                const mine = suns.layer[k]!, above = besidesSun(mine, suns.layer[(k + 1) % SUN]!), which = this.which[k]!;
                return [bind(gpu, p.land, uniform, null, heights, which, null, null, one, null, null, landsAll, null, this.smooth),
                    bind(gpu, p.sweep, uniform, null, null, which, null, null, null, one, land[mine]!, null, shade[mine]!),
                    suns.now[k]!.level <= BEAM_LAST ? bind(gpu, p.beam, uniform, null, heights, which, null, land[above]!, null, null, land[mine]!) : null];
            },
            // Each time anew: which layers they are changes with every drawing. `above`: where the next coarser one lay before.
            fill: (k, above) => bind(gpu, p.fill, frame, uniform, this.topHits, this.which[SUN + k]!, top[beside(k, -1)]!, top[own(k)]!,
                null, null, top[besides(k, above)]!, null, this.smooth, shadesAll, landsAll, null, this.before, this.rows, tint[beside(k, -1)]!, tint[own(k)]!),
            skyline: (k) => bind(gpu, p.skyline, frame, uniform, null, this.which[SUN + k]!, null, null,
                top[own(k)]!, pair[beside(k, 1)]!, top[beside(k, 1)]!, pair[own(k)]!, this.smooth, null, null, heights, null, null, null, null, masks),
        };
    }

    /** All charts are of another world now. */
    forget(): void { this.groups = null; this.forgetLayers(); }
    /** The ground changed shape, but the same buffers still hold it. */
    forgetLayers(): void { this.lands.forget(); this.skies.forget(); this.snow = null; this.snowAt = 0; this.snowBurstAt = 0; }
    private snow: number | null = null;
    private snowAt = 0;
    private snowBurstAt = 0;

    /** Chooses the charts of this frame. `deep`: how far the nearest ground is, metres. `made`: bricks the ground has made. `leaps`: how many times the eye was put somewhere else, as the camera counts. */
    plan(eye: Vec3, sun: Vec3, deep: number, made: number, leaps: number, snow = 0): void {
        const { lands, skies } = this;
        this.turn++;
        if (this.snow === null) this.snow = snow;
        else if (snow !== this.snow) {
            if (this.turn - this.snowAt > 12) this.snowBurstAt = this.turn;
            this.snow = snow;
            this.snowAt = this.turn;
        }
        // Ground that is still being made changes the charts as much as a moving eye: with the eye in one place and turning,
        // new stones beyond the kept ring may still be made. Turning alone without new bricks changes no chart.
        if (made !== this.made) { this.made = made; this.madeAt = this.turn; }
        // What they hold is ground, so it is by the ground under the eye that they go. Laid round the eye itself every one of the land's was drawn again and again while it climbed, more than there are layers
        // to come in from, and the shadows of whole mountains went on in steps on the way out to orbit.
        const far = this.eyeFar = Math.hypot(...eye), foot = along(eye, 1, eye, -Math.min(deep, Math.max(0, far - RADIUS + HIGHEST_LAND)) / Math.max(1, far));
        // A leap is no speed. Taken for one it left out the charts of all that stands near, for up to a second. Nor does that ground rise or sink faster than the eye goes: it jumps by itself when the answer how deep it lies comes, some frames later.
        if (leaps !== this.leaps) { this.leaps = leaps; this.leaptAt = this.turn; }
        this.leapt = this.turn - this.leaptAt < NEW_HERE;
        const { last } = this, stepped = last ? gap(eye, last.eye) : 0;
        const went = last ? along(foot, 1, last.foot, -1) : [0, 0, 0] as Vec3, high = unit(eye), rose = dot(went, high);
        const moved = stepped > 0;
        this.course = this.leapt || this.hurry > 0 ? [0, 0, 0] : evened(this.course, along(went, 1, high, Math.max(-stepped, Math.min(stepped, rose)) - rose));
        const step = last ? along(sun, 1, last.sun, -1) : [0, 0, 0] as Vec3;
        const jumped = Math.hypot(...step);
        this.paused = jumped > 0 ? 0 : this.paused + 1;
        this.swing = (this.forecast && gap(this.forecast, sun) < 1e-9) || this.paused > PAUSE || jumped > 0.05 || this.hurry > 0 ? [0, 0, 0] : evened(this.swing, step);
        this.settled = !moved && this.turn - this.madeAt >= ARRIVING ? this.settled + 1 : 0;
        this.last = { eye: [...eye], foot, sun: [...sun] };
        lands.step();
        skies.step();
        // The smallest chart reaches about twice as far as the nearest ground. Near rock that distance changes all the time,
        // and every change of the smallest chart changes the shadows close by: so it changes only when it is a whole level off.
        // Nor is one of use that the eye crosses in a few frames: low and fast each was drawn anew before it had come in, six in a frame, and all they changed was seen as a step.
        const wish = Math.max(Math.log2(Math.max(deep, 1e-3) / FIRST_HALF) + 1, Math.log2(CROSSED * Math.hypot(...this.course) / FIRST_HALF));
        this.rising = this.hurry > 0 || this.wished === null ? 0 : 0.5 * this.rising + 0.5 * (wish - this.wished);
        this.wished = wish;
        const was = this.from;
        const off = wish - this.from;
        const next = (this.from + 1) % SUN;
        // Out of the smallest one's reach the ground needs it no more. Then the next one fills its middle, and is drawn anew for it:
        // best when it has just come in.
        const ripe = off > RIPE && lands.now[next]?.level === this.from + 1 && lands.shown(next) >= 1;
        if (off < -TOO_LARGE || off > OUTGROWN || ripe) {
            const target = Math.max(0, Math.min(WHOLE - 4, Math.round(wish)));
            // One level a frame while flying in or out, so fine charts fade in and out over `FADE` frames instead of
            // popping whole rings of shadows on or off in a single frame, and each new top chart finds its roof ready. Just after a leap all are new.
            const ready = this.hurry === 0 && !this.leapt && Math.abs(target - was) <= 16 && (lands.now.some(Boolean) || skies.now.some(Boolean));
            this.from = ready ? was + Math.sign(target - was) : target;
        }
        this.steppedUp = this.from > was;
        this.soon = this.rising > 0 ? (OUTGROWN - (wish - this.from)) / this.rising : Infinity;
        // Nothing lies close enough to ask the smallest chart any more by the time it is done with.
        if (this.steppedUp && was + SUN > WHOLE) lands.drop(was % SUN);
        this.sky = deep < 80000;

        // The grid is counted from a point close by. Counted from the middle of the world it would slide along with the
        // eye, and race through the ground whenever the sun moves: light trembled on every edge.
        if (gap(eye, this.anchor) > ANCHORED) {
            this.anchor = [...eye];
            this.above = unit(eye);
        }
        // The axes of a chart follow the sun, or the eye round the world, without ever flipping over.
        const up = this.above;
        this.east = square(this.east, up);
        for (let i = 0; i < TOP; i++) { this.earlier[i] = skies.now[i]!; this.lay[i] = skies.layer[i]!; }
        // Each drawing cuts the edges of shadows into other texels. Drawn anew every 0.0012 radians, 16 frames of a day that runs,
        // they swayed to and fro six times as far as they went. So while the sun moves its charts are drawn for a place ahead of it,
        // serve until it has gone as far beyond, shadows moved on them all the while, and come in slowly.
        const turning = Math.hypot(...this.swing);
        const quick = Math.max(0, Math.min(1, (turning - DRAGGED[0]!) / (DRAGGED[1]! - DRAGGED[0]!)));
        this.quick = Math.max(this.quick - 1 / 32, Math.min(this.quick + 1 / 8, quick));
        const lead = this.forecast ? gap(sun, this.forecast) : Math.max(AHEAD * (1 + this.quick), Math.min(FURTHEST, 1.5 * turning));
        const later = this.forecast ?? (turning > 0 ? unit(along(sun, 1, this.swing, lead / turning)) : sun);
        // Straight overhead it has no level way: then the last one serves.
        const level = along(later, 1, up, -dot(later, up));
        this.sunward = Math.hypot(...level) > 0.01 ? unit(level) : square(this.sunward, up);
        // At night nobody asks the charts of the land, and by the time it lights anything they are all there again.
        const night = sunGone(eye, sun);
        if (night) for (let i = 0; i < SUN; i++) lands.drop(i);
        const suns = night ? [] : this.pick({ layers: lands, sky: false, size: SUN_SIZE, most: ROOMS.sun, usual: USUAL.sun }, eye, gap(eye, foot), up, this.sunward, sun, later, lead, 0, moved);
        const tops = this.sky ? this.pick({ layers: skies, sky: true, size: TOP_SIZE, most: ROOMS.top, usual: USUAL.top }, eye, gap(eye, foot), up, this.east, sun, sun, lead, suns.length, moved) : [];
        this.dueNow = { sun: suns, top: tops };

        const { record: r, prior, row } = this;
        const known = { ...NOTHING, tops_right: this.east, tops_up: cross(up, this.east), tops_towards: up };
        // `there`: it is one of those asked now. `on`: the one before it, while the new one comes in.
        const inUse = ({ now, was, count }: Layers<Chart>, i: number, shown: number): { there: Chart | null; on: Chart | null } => {
            const of = (c: Chart | null): Chart | null => (c && c.level >= this.from && c.level < this.from + count ? c : null);
            return { there: of(now[i]!), on: shown < 1 && now[i]?.level === was[i]?.level ? of(was[i]!) : null };
        };
        for (let i = 0; i < SUN; i++) {
            const shown = lands.shown(i), { there, on } = inUse(lands, i, shown), bit = 1 << i;
            tell(r, i, there, lands.layer[i]!, shown, eye);
            tell(r, ALL + i, on, lands.slot[i]!, 1, eye);
            if (there) { known.suns_held |= bit; lookedUp(row, i, there, lands.layer[i]!, eye, sun, shown); }
            if (on) { known.suns_two |= bit; lookedUp(row, SUN + i, on, lands.slot[i]!, eye, sun, 1); }
        }
        for (let i = 0; i < TOP; i++) {
            const shown = skies.shown(i), { there, on } = this.sky ? inUse(skies, i, shown) : { there: null, on: null }, bit = 1 << i, k = SUN + i;
            tell(r, k, there, skies.layer[i]!, shown, eye);
            tell(r, ALL + k, on, skies.slot[i]!, 1, eye);
            lookedDown(r, k, there, skies.layer[i]!, eye, known);
            lookedDown(r, ALL + k, on, skies.slot[i]!, eye, known);
            if (shown < 1) known.tops_new |= bit;
            if (there && gap(eye, there.middle) < 0.2 * halfOf(there.level)) known.tops_sure |= bit;
        }
        for (const i of suns) known.suns_due |= 1 << i;
        for (const i of tops) known.tops_due |= 1 << i;
        this.known = known;
        const { queue } = this.gpu.device;
        // A new chart of the sky asks the next larger one, which is filled after it, for what that held before this frame.
        if (tops.length > 0) {
            prior.u32.set(r.u32);
            for (const i of tops) {
                const c = this.earlier[i]!;
                tell(prior, SUN + i, c !== null && c.level >= this.from && c.level < this.from + TOP ? c : null, this.lay[i]!, 1, eye);
            }
            queue.writeBuffer(this.before, 0, prior.bytes);
        }
        for (const i of tops) {
            this.word[0] = skies.now[i]!.level;
            queue.writeBuffer(this.which[SUN + i]!, 0, this.word);
        }
        suns.forEach((i, k) => {
            r.u32[i * r.words + ROOM!] = this.place(k, this.worn);
            // Every pinhole and every row follows the same chain. Leave out absent levels and
            // stop at the coarsest, particularly in orbit where most of a chart can be empty.
            const level = lands.now[i]!.level;
            let larger = 0;
            for (let j = level + 1; j < this.from + SUN; j++) if (known.suns_held & (1 << (j % SUN))) larger |= 1 << (j - level);
            r.f32[i * r.words + HOLE!] = larger;
        });
        tops.forEach((i, k) => { r.u32[(SUN + i) * r.words + ROOM!] = this.place(ROOMS.sun + k, this.worn); });
        queue.writeBuffer(this.uniform, 0, r.bytes);
        queue.writeTexture({ texture: this.rowsPicture }, row.bytes, { bytesPerRow: 48 }, [3, 2 * SUN]);
    }

    /** Is the drawing that was begun there still the last one? */
    holds(k: number, room: number): boolean { return placeOf(k) + this.drawing[k]! === room; }
    /** The k-th place, for one more drawing there: where it lies, and in the lowest 8 bits the drawing's number. `worn`: must be wiped first. */
    place(k: number, worn: Set<number>): number {
        this.drawing[k]!++;
        if (this.drawing[k]! > 255) { this.drawing[k] = 1; worn.add(k); }
        return placeOf(k) + this.drawing[k]!;
    }

    /** Wipes every plane of a worn slot in `heights` or `topHits` once its drawing counter wraps past 255. */
    clearSlot(encoder: GPUCommandEncoder, k: number): void {
        if (k < ROOMS.sun) {
            encoder.clearBuffer(this.heights, placeOf(k) * 4, SUN_SIZE ** 2 * 4);
            encoder.clearBuffer(this.heights, (BEAM_FROM + k * LAND_AREA) * 4, LAND_AREA * 4);
        } else {
            const slot = k - ROOMS.sun;
            for (let plane = 0; plane < 3; plane++) encoder.clearBuffer(this.topHits, (plane * TOP_PLANE + slot * TOP_SIZE ** 2) * 8, TOP_SIZE ** 2 * 8);
        }
    }

    /** The charts that need it most: missing ones, then those whose eye or sun has moved furthest, then the oldest. Beyond the
     * `usual` number only those that press. `high`: how high the eye is over the ground. `later`: the sun they are drawn for. */
    private pick({ layers, sky, size, most, usual }: Kind, eye: Vec3, high: number, towards: Vec3, right: Vec3, sun: Vec3, later: Vec3, lead: number, already: number, moved: boolean): number[] {
        const turning = Math.hypot(...this.swing), course = along(this.course, 1, towards, -dot(this.course, towards)), stride = Math.hypot(...course), { count } = layers;
        // Where one is laid: round the eye, but of the land's no higher over the ground than so much of its half, and on planetary
        // charts lowered with Earth's curvature sag so the curved limb stays inside the box without dropping what stands over the eye.
        const round = (level: number): Vec3 => {
            if (sky) return eye;
            const half = halfOf(level);
            const sag = half > 2e6 ? Math.min(0.28 * half, Math.max(0, Math.min(half, RADIUS) ** 2 / (2 * RADIUS) - 0.08 * half)) : 0;
            const base = Math.max(0, high - OVER * half);
            const drop = high <= REACHED * half ? Math.max(base, Math.min(0.06 * half, sag)) : Math.min(0.75 * half, base + sag);
            return along(eye, 1, towards, -drop);
        };
        const wants: { i: number; level: number; need: number; pressing: number; must: boolean }[] = [];
        // Painted snow changes the reflected colour on the sky charts only.
        const snowAt = sky ? this.snowAt : 0;
        const hadAny = layers.now.some(Boolean), fresh = !sky && this.turn - this.leaptAt < FRESH && this.turn - this.madeAt < ARRIVING;
        // Those of the land go on until one reaches from the eye to the far side of what it sees. The next is there before anything
        // asks it: it came when most of the world did, and the shadows of a whole picture changed in one step, 14,900 km up.
        const last = !sky ? Math.min(HIGHEST, Math.max(WHOLE, Math.ceil(Math.log2(this.eyeFar / (REACHED * FIRST_HALF)) + GIVES_WAY))) : WHOLE;
        for (let level = this.from; level < this.from + count && level <= last; level++) {
            const i = level % count;
            const c = layers.now[i];
            const half = halfOf(level), place = round(level);
            // One that is not there comes before all others. Of the sky the smallest first, and of the land the largest: each asks those larger than itself what shades it from far off, and drawn before them it did not know the
            // mountains for a second after a leap. One that lies where the eye was then is as good as none.
            let need = sky ? 1000 - level : 1000 + level;
            let pressing = need;
            let must = true;
            if (c && c.level === level && (sky || gap(place, c.at) < half)) {
                const here = sky ? place : along(place, 1, c.towards, (LEVEL - 1) * further(place, c.at, c.towards)), went = gap(here, c.at) / half;
                const sunTurned = gap(sun, c.sun);
                // After a leap the finest are there first, and know nothing yet of what rises far off, nor of a high rock over them. As soon as all are there each is told, the largest first.
                const deaf = sky && !c.knows && this.reaches(level);
                const fillHole = deaf || sky && ((this.steppedUp && level === this.from) || (c.lacks && level > this.from && this.fills(level, place)));
                const pastLead = further(sun, c.sun, this.swing) > 0 ? sunTurned : Math.max(0, sunTurned - lead);
                const dragTurn = pastLead / (PAST * (1 + this.quick)) + (pastLead > 2 * PAST ? 0.03 * level : 0);
                const turned = !sky && c.wide !== this.wide ? 2 : sky ? sunTurned / 0.0018 : turning > 0 ? dragTurn
                    : sunTurned > SNAP ? sunTurned / REST + level : Math.min(sunTurned / REST, 1.1);         // all at once: the largest first, for each asks those
                pressing = deaf ? 500 + level : fillHole ? 500 : strayed(c, here) / half * 10 + turned;
                const ring = level - this.from;
                const tintChanged = c.turn < snowAt;
                const snowAge = tintChanged ? Math.min(this.turn - c.turn, this.turn - this.snowBurstAt + 1) : 0;
                const snowNear = tintChanged && (ring < 5 || snowAge >= 4);
                // Not while it comes in, unless the sun, a fast-moving eye (`went >= 0.18`, inside `OVERLAP = 0.55`), a
                // newly retired inner chart (`fillHole`), or changed snow close by (`snowNear`) needs it filled at once.
                const shown = layers.shown(i);
                // The smallest of an eye that climbs fast would be done with before a new drawing had come in: it stays where it is.
                if (!fillHole && !snowNear && level === this.from && this.soon < FADE && turned < 1.7 && went < LEFT && this.hurry === 0) continue;
                if (!fillHole && !snowNear && shown < 1 && turned < 1.7 && went < TOO_FAR && this.hurry === 0) {
                    // One that comes in slowly comes in the rest of the way as fast as any other, from where it is: faster, and the
                    // light of the sky jumped while walking.
                    if (pressing >= 0.25 || this.steppedUp || tintChanged) layers.hasten(i, tintChanged ? 2 : FADE);
                    // And has come in when the eye will have gone too far for it. Drawn anew before that, the one going out was
                    // dropped with most of its share still showing: zooming out fast, shadows jumped by up to nine tenths.
                    if (stride > 0) layers.hasten(i, Math.max(1, (TOO_FAR * half - past(c, here, course)) / stride));
                    continue;
                }
                // By age only now and then: all that changes by age is the ground, as new detail comes, and a chart drawn
                // anew is looked up twice while it comes in. While new bricks are arriving, near sun charts spend the age
                // turns close by so stone shadows grow in with their stones; otherwise every ring gets an even turn. Half as often
                // while the eye moves: every 14 frames, and 16 to come in, the six nearest were looked up twice in the whole flight.
                const arriving = this.turn - this.madeAt < ARRIVING;
                const span = fresh ? ROUND : !sky && arriving ? (ring > 9 ? 80 : (ring < 6 ? 14 : 28) * (moved ? 2 : 1)) : AGED * count / usual;
                const age = (this.turn - c.turn) * (1 + this.hurry), each = this.settled > STILL ? 200 : span;
                const aged = !sky ? age / each : this.behind(c, age, each, span);
                // The first survey after a flight can predate the cave itself. Catch up
                // once the bricks arrive, without taking extra turns on settled ground.
                if (sky && level === CAVE_LEVEL && c.turn < this.madeAt && arriving && age >= ROUND) pressing = Math.max(pressing, 1.6);
                if (tintChanged) pressing = Math.max(pressing, (ring < 5 ? 3.6 - 0.3 * ring : 1.4 - 0.04 * ring) + 0.45 * Math.min(snowAge, 16));
                need = (this.hurry > 0 ? aged : Math.min(aged, 2)) + pressing;
                // The survey can have the floor but still be waiting for
                // the roof from its finer neighbours. Pass new ground up
                // to it in order, using the ordinary turn from above.
                if (sky && !moved && arriving && level < CAVE_LEVEL && level >= CAVE_LEVEL - 4 && c.turn < this.madeAt && age >= ROUND && this.hurry === 0) {
                    const finer = level > this.from ? layers.now[(level - 1) % count] : null;
                    if (level === CAVE_LEVEL - 4 || !finer || finer.turn > c.turn) need = Math.max(need, 1 + age / span);
                }
                // Not by age: after a long stand all are old at once, and the first step had six and four of them drawn.
                must = fillHole || went > MUST || (tintChanged && ring < 5 && snowAge <= 2);
            }
            if (need >= 0.99) wants.push({ i, level, need, pressing, must });
        }
        wants.sort((a, b) => b.need - a.need);
        // Each chart is twice as wide as the one before, so in even flight many fall due in the same frame: six and four at once
        // cost 3 ms that the frames round it did not, and a few frames later they are as good. So after the neediest one each has
        // to press harder than the one before it, until it must: none lies further off than it did when all of them were
        // drawn as soon as the third one pressed.
        // And one from above waits after two of the sun's, until it is late: three came in every fifth frame of a calm flight,
        // and none in the next. The sun's do not wait for each other: 12 to 15 points in the low flight's shade flashed then.
        if (wants.length === 0 || (already > 1 && !wants[0]!.must && wants[0]!.need < LATE && this.hurry === 0)) return [];
        const chosen = wants.splice(0, 1);
        let bar = usual > 1 ? 1 : 1.2;
        for (const w of [...wants].sort((a, b) => b.pressing - a.pressing)) {
            if (chosen.length === most) break;
            if (!w.must && this.hurry === 0) {
                if (w.pressing < bar) continue;
                bar += 0.2;
            }
            chosen.push(w);
        }
        for (const w of wants) if (chosen.length < usual && !chosen.includes(w)) chosen.push(w);
        // From above, finer ones first: each fills its middle from the next finer.
        chosen.sort((a, b) => a.level - b.level);
        const up = cross(towards, right);
        const drawn: number[] = [];
        for (const { i, level, pressing } of chosen) {
            const old = layers.now[i]!, place = round(level);
            const sunTurned = old ? gap(sun, old.sun) : 0;
            // Drawn again though little of the last drawing shows yet: the one going out stays, and the new one takes the place of
            // the last.
            const before = layers.was[i]!;
            const goesOn = before !== null && old?.level === before.level && layers.shown(i) < 0.5
                && old.level === level && this.hurry === 0 && gap(sun, before.sun) < SNAP;
            // Unless the eye or the sun has gone too far for it, it waits for a layer to come in from: shown at once, a stone's shadow came all
            // at once, and when the sun had been dragged and stood still again two of them did. And one of the land leaves the last layer to those that cannot wait: in a climb seven came by age in three frames, and the next that had to come found none.
            const snowWait = old !== null && old.turn < snowAt && sunTurned < SNAP && gap(place, old.at) < MUST * halfOf(level);
            // Many levels can be due together when the clock starts. Within
            // reach, let an existing fade finish before borrowing its layer.
            const playing = this.forecast !== null && sunTurned < SNAP;
            const waits = sky ? pressing < 0.9 && sunTurned < 1e-4
                : (pressing < 1.8 || playing) && gap(place, old?.at ?? place) < MUST * halfOf(level);
            const room = goesOn || old?.level !== level || this.hurry > 0 ? -1 : waits ? (sky || layers.spares() > 1 ? layers.free() : -1) : layers.freed();
            if (room < 0 && (waits || snowWait) && !goesOn && old?.level === level && this.hurry === 0) continue;
            drawn.push(i);
            const texel = 2 * halfOf(level) / size;
            // Laid a little ahead of an eye that flies, a chart serves half as long again.
            const at = ahead(place, course, EARLY * halfOf(level));
            // A colour tile averages four by four texels. Keep those groups
            // fixed on the ground, retaining the height grid of the ceiling
            // mask. The land charts still follow their half-size second view.
            const survey = sky && level === CAVE_LEVEL;
            const middle = onGrid(at, this.anchor, right, up, towards, (sky ? 4 : 2) * texel, sky && !survey ? texel : 2 * texel);
            // The middle of one of the sky comes from the next smaller chart, if that was there before this frame and near enough to hold it.
            const finer = sky && level > this.from ? this.earlier[(level - 1) % count] : null;
            // The survey has its own pair of layers. Keep its old mask while it fades.
            const mask = survey && old?.level === level ? (goesOn ? old.mask : 1 - old.mask) : 0;
            const hole = finer && finer.level === level - 1 && gap(finer.middle, middle) < HOLDS * halfOf(level - 1) ? 1 : 0;
            // The second land picture looks along the light. Snap its remaining axis as well as the
            // horizontal ones, or it moves a fraction of a texel every time the chart recentres.
            let phase = 0;
            if (!sky) {
                const angle = Math.asin(Math.max(-0.9998, Math.min(0.9998, dot(later, towards))));
                const across = along(towards, Math.cos(angle), right, -Math.sin(angle));
                phase = Math.round(256 * further(middle, this.anchor, across) / (2 * texel)) & 255;
            }
            const lacks = sky && level > this.from && !this.fills(level, middle);
            const chart: Chart = { level, hole, mask, phase, lacks, middle, at, from: place, right: [...right], up, towards: [...towards], sun: [...later], wide: this.wide, turn: this.turn, knows: false };
            if (goesOn) { layers.renew(i, chart); continue; }
            // The one before comes along, unless the sun has gone so far since that its light lies elsewhere. The checks
            // that have all drawn anew at once want them as they are.
            // And only while a layer is free to keep it in; else the new one shows at once, as when flying fast.
            const tintChanged = old !== null && old.turn < snowAt;
            const over = old !== null && old.level === level && sunTurned < SNAP && this.hurry === 0 && room >= 0;
            const born = !over && (!old || old.level > level) && hadAny && this.hurry === 0;
            // Drawn before movement demands it, only new ground has changed: a stone that came since grows its shadow, rather
            // than throwing all of it in a few frames. While layers are left over for what the eye or the sun needs.
            const arc = playing ? lead + PAST : (AHEAD + PAST) * (1 + this.quick);
            const frames = tintChanged ? 2 : fresh ? QUICKLY : !sky && turning > 0 ? Math.max(1, Math.min(LONG, Math.round(COMES * arc / turning)))
                : !sky && pressing < 0.9 && !born && sunTurned < 1e-4 && layers.spares() > SPARE ? SLOW : FADE;
            layers.put(i, chart, over ? room : -1, frames, born);
        }
        // Their skylines are drawn from the largest to the smallest, so those of one frame learn of each other.
        if (sky) for (let n = drawn.length - 1; n >= 0; n--) { const c = layers.now[drawn[n]!]!; c.knows = this.larger(c.level)?.knows ?? this.reaches(c.level); }
        return drawn;
    }

    /**
     * How overdue one from above is by age, 1 when it is due. The heights in its middle each has from the next smaller one, and what rises far off from the next larger one, and those have them from
     * the next in turn. So when the ground has changed and come to rest, they are drawn once from the smallest to the largest, and once more back again; and apart from that one after another from the
     * largest down, where only the largest goes by its own age. Each by its own, they went the way they had first been drawn. Then what the largest had seen while the ground was still coarse came down
     * by one chart in 200 frames: 8 seconds after a leap the shade of a whole mountain lost a third of its light, and had it back 4 seconds later.
     */
    private behind(c: Chart, age: number, each: number, span: number): number {
        const larger = this.larger(c.level), rest = this.madeAt + QUIET, rests = this.turn >= rest;
        if (rests && c.turn < rest) {
            const smaller = c.level > this.from ? this.skies.now[(c.level - 1) % TOP] : null;
            return !smaller || smaller.level !== c.level - 1 || smaller.turn >= rest ? 1 + age / each : 0.5 * age / each;
        }
        if (!larger) return age / each;
        if (larger.turn <= c.turn) return 0.5 * age / each;
        if (!rests) return 0.5 + age / span;
        // On the way up it is not yet to be told: only when the largest has been drawn, and the next one has heard of it.
        const next = this.larger(larger.level), largest = this.skies.now[Math.min(WHOLE, this.from + TOP - 1) % TOP];
        return largest && largest.turn >= rest && (!next || next.turn <= larger.turn) ? 1 + age / each : 0.5 * age / each;
    }

    /** The next larger one from above, or null where this is the largest or that one is not there. */
    private larger(level: number): Chart | null {
        const c = level < this.from + TOP - 1 ? this.skies.now[(level + 1) % TOP] : null;
        return c && c.level === level + 1 ? c : null;
    }
    /** Is every one there from this level to the largest, so that this one can learn of what rises far off? */
    private reaches(level: number): boolean {
        for (let k = level; k < Math.min(WHOLE, this.from + TOP - 1); k++) if (!this.larger(k)) return false;
        return true;
    }

    /** Is there a finer chart from above, itself whole, from which one of this level laid there could fill its middle? */
    private fills(level: number, middle: Vec3): boolean {
        const finer = this.skies.now[(level - 1) % TOP];
        return !!finer && finer.level === level - 1 && !finer.lacks && gap(finer.middle, middle) < HOLDS * halfOf(level - 1);
    }

    draw(encoder: GPUCommandEncoder, pages: number, named: (label: string) => GPUComputePassDescriptor): void {
        const { programs: p, groups: g, dueNow: due } = this;
        if (!p || !g || due.sun.length + due.top.length === 0) return;
        encoder.clearBuffer(this.work);
        if (due.top.includes(CAVE_LEVEL) && this.skies.now[CAVE_LEVEL]?.level === CAVE_LEVEL) {
            encoder.clearBuffer(this.heights, CAVE_FROM * 4, TOP_SIZE ** 2 * 4);
        }
        for (const k of this.worn) this.clearSlot(encoder, k);
        this.worn.clear();
        const run = (pass: GPUComputePassEncoder, program: GPUComputePipeline, group: GPUBindGroup, x: number, y = 1, z = 1): void => {
            pass.setPipeline(program);
            pass.setBindGroup(0, group);
            pass.dispatchWorkgroups(x, y, z);
        };
        const cut = encoder.beginComputePass(named('charts'));
        run(cut, p.cut, g.cut, Math.ceil(pages / 64));
        run(cut, p.finish, g.finish, 1);
        cut.setPipeline(p.splat);
        cut.setBindGroup(0, g.splat);
        cut.dispatchWorkgroupsIndirect(this.work, 0);
        cut.end();
        const rest = encoder.beginComputePass(named('charts'));
        // The larger ones first: how high the shade reaches at its sunward end each asks of the next larger.
        for (const i of [...due.sun].reverse()) {
            const [land, sweep, beam] = g.land(i);
            run(rest, p.land, land, SUN_SIZE / ROW_THREADS + 1, SUN_SIZE);
            run(rest, p.sweep, sweep, LAND_HALF);
            if (beam) run(rest, p.beam, beam, LAND_HALF / 8, LAND_HALF / 8);
        }
        // Each fills its middle from the next finer, and takes its far skyline from the next coarser. So all are filled from
        // fine to coarse first, and then the skylines are drawn from coarse to fine.
        for (const i of due.top) run(rest, p.fill, g.fill(i, this.lay[(i + 1) % TOP]!), TOP_SIZE / 16, TOP_SIZE / 16);
        for (const i of [...due.top].reverse()) run(rest, p.skyline, g.skyline(i), TOP_SIZE / 8, TOP_SIZE / 8);
        rest.end();
    }

    destroy(): void {
        for (const thing of [...this.textures, ...this.buffers]) thing.destroy();
        this.batches?.destroy();
    }
}
