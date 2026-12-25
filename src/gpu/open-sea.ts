/**
 * WHY: the open sea, summed from a whole spectrum of waves and white where they break. Here are the wind, the clock and the place of
 * the eye; open.wgsl says what each number is for. The shore keeps its own few waves, which the breakers are built on: these take over
 * where the water is deep, and give way again above some kilometres, where no wave can be told from the next.
 */
import type { Vec3 } from '../camera.ts';
import { swell } from '../world/swell.ts';
import { between, beyond, coxMunk, whiteShare, type Weather } from '../world/spectrum.ts';
import type { Charts } from './charts.ts';
import type { Gpu } from './device.ts';
import { Records, structLayout } from './layout.ts';
import { bind, counted, shaderModule, shaderText } from './programs.ts';
import type { Dispatch } from './surf.ts';

const text = shaderText('open');
const of = (name: string): number => Number(new RegExp(`const ${name} = ([\\d.]+)`).exec(text)![1]);
const SIDE = of('OPEN_SIDE'), SQUARES = of('OPEN_SQUARES'), ROUND = of('OPEN_ROUND');
const MIPS = Math.log2(SIDE) + 1;
const NEAR = of('NEAR_HALF'), FAR = of('FAR_HALF');
/** Metres along the edge of each square. No two repeat together. Then the longest and the shortest waves each one holds. */
const SIZES = [640, 139, 31, 7.1];
const LONGEST = [1e6, 12.6, 2.75, 0.61];
const SHORTEST = [12.6, 2.75, 0.61, 0.14];
/** The share of the white that is breaking at any moment, on the two squares that break, and how fast that whitens, per second and deviation. */
const BREAKING = [0.09, 0.42], WHITEN = 22;
const TURNS = 1;                // frames in which all rows of the depth maps are asked once

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const part = (x: number): number => x - Math.floor(x);
const ease = (from: number, to: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t); };
/** Where the shore's long waves go: approach() in sea.wgsl. */
const TRAVEL = [0, 1, 2].map(k => swell[0]!.vector[k]! + swell[1]!.vector[k]! + swell[2]!.vector[k]!) as Vec3;

const stages = ['start', 'rows', 'columns', 'foam', 'lay', 'halve', 'depth'] as const;
type Programs = Record<typeof stages[number], GPUComputePipeline>;

/** What the water knows about the place and the moment. */
export interface Moment {
    readonly eye: Vec3;
    /** The eye over the water and the water over the world's middle, metres. */
    readonly height: number;
    readonly radius: number;
    readonly seconds: number;
    /** 1 on the ocean, less on a lake: how high waves grow there. */
    readonly shelter: number;
    /** 0 on rivers and in the waterline's own view. */
    readonly room: number;
    readonly swell: number;
    readonly waves: number;
    readonly gusts: number;
    readonly charts: Charts;
    readonly frame: GPUBuffer;
}

export class OpenSea {
    /** 0: the sea as it was before, a few long waves and noise. */
    amount = 0;
    /** Metres a second at the middle of the wind's slider: a moderate breeze. */
    wind = 7.5;
    /** Kilometres of open water the wind has crossed. */
    fetch = 70;
    /** Significant height and length of the waves from far away, metres. */
    swellHeight = 0.7;
    swellLength = 95;
    chop = 1;
    /** Times the whitecaps that belong to the wind, and the seconds one stays. */
    whitecaps = 1;
    last = 3.2;
    /** Metres of water between which the shore's waves give way. */
    shoal = 2.5;
    deep = 9;

    readonly uniform: GPUBuffer;
    readonly laid: GPUTexture;
    readonly look: GPUTextureView;
    readonly around: GPUSampler;
    readonly record = new Records(structLayout(text, 'Open'));
    private readonly gpu: Gpu;
    private readonly programs: Programs;
    private readonly start: GPUBuffer;
    private readonly moved: GPUTexture;
    private readonly parcels: GPUTexture[];
    private readonly kept: GPUBuffer;
    private readonly groups: { start: GPUBindGroup; rows: GPUBindGroup; columns: GPUBindGroup; foam: GPUBindGroup[]; lay: GPUBindGroup[]; halve: GPUBindGroup[] };
    private depthGroup?: GPUBindGroup;
    private charts?: Charts;
    private frame?: GPUBuffer;
    private at: [number, number] = [0, 0];
    private lastEye?: Vec3;
    private lastTime = NaN;
    private made = '';
    private shown = '';
    private middle?: Vec3;
    private axes: [Vec3, Vec3] = [[1, 0, 0], [0, 1, 0]];
    private turn = 0;
    private side = 0;

    private constructor(gpu: Gpu, programs: Programs) {
        this.gpu = gpu;
        this.programs = programs;
        const { device } = gpu;
        const all = SIDE * SIDE * SQUARES;
        this.uniform = device.createBuffer({ label: 'open sea', size: this.record.bytes.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        const store = (label: string, size: number) => device.createBuffer({ label, size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        const picture = (label: string, layers: number, mips = 1) => device.createTexture({
            label, size: [SIDE, SIDE, layers], mipLevelCount: mips, format: 'rgba16float',
            usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
        });
        this.start = store('waves at rest', all * 16);
        const sums = store('waves summed', all * 16);
        this.kept = store('how deep', SIDE * SIDE * 2 * 4);
        this.moved = picture('water moved', SQUARES);
        this.parcels = [picture('parcels', SQUARES), picture('parcels before', SQUARES)];
        this.laid = picture('open sea', 2 * SQUARES + 2, MIPS);
        this.look = this.laid.createView();
        this.around = device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 });
        const p = programs, own = this.uniform;
        const level = (i: number) => this.laid.createView({ baseMipLevel: i, mipLevelCount: 1 });
        const now = this.parcels.map(t => t.createView()), moved = this.moved.createView();
        this.groups = {
            start: bind(gpu, p.start, own, this.start),
            rows: bind(gpu, p.rows, own, this.start, sums),
            columns: bind(gpu, p.columns, null, null, sums, moved),
            foam: [0, 1].map(i => bind(gpu, p.foam, own, moved, now[1 - i]!, now[i]!)),
            lay: [0, 1].map(i => bind(gpu, p.lay, own, moved, now[i]!, this.around, level(0))),
            halve: Array.from({ length: MIPS - 1 }, (_, i) => bind(gpu, p.halve, null, null, null, null, level(i + 1), level(i))),
        };
    }

    static async load(gpu: Gpu): Promise<OpenSea> {
        const [start, wave, foam, lay, depth] = await Promise.all(['open-start', 'open-wave', 'open-foam', 'open-lay', 'open-depth'].map(f => shaderModule(gpu, f)));
        const make = (label: string, module: GPUShaderModule, entryPoint = 'main') => counted(gpu.device.createComputePipelineAsync({ label, layout: 'auto', compute: { module, entryPoint } }));
        const made = await Promise.all([make('open.start', start!), make('open.rows', wave!, 'rows'), make('open.columns', wave!, 'columns'),
            make('open.foam', foam!), make('open.lay', lay!), make('open.halve', lay!, 'halve'), make('open.depth', depth!)]);
        return new OpenSea(gpu, Object.fromEntries(stages.map((s, i) => [s, made[i]!])) as Programs);
    }

    /** What the wind has made of the water here. */
    weather(shelter = 1, gusts = 1): Weather {
        return { wind: this.wind * gusts, fetch: this.fetch * 1000 * shelter * shelter, swell: this.swellHeight * Math.max(0, 1.5 * shelter - 0.5), swellLength: this.swellLength };
    }

    /** Works out this frame's sea and fills the record. Returns how high its crests may stand. */
    step(m: Moment, run: Dispatch): number {
        const r = this.record;
        const amount = this.amount * m.room * Math.min(1, m.waves) * (1 - ease(6000, 11800, m.height));
        const { eye } = m;
        const up = unit(eye);
        const along = dot(TRAVEL, up);
        const x = unit(TRAVEL.map((v, k) => v - up[k]! * along) as Vec3), y = cross(up, x);
        // The squares are carried along under the eye. Counted from a fixed point instead, the round world would stretch them.
        const gone = this.lastEye ? eye.map((v, k) => v - this.lastEye![k]!) as Vec3 : undefined;
        if (gone && Math.hypot(...gone) < 20000 && m.height < 20000) this.at = [this.at[0] + dot(gone, x), this.at[1] + dot(gone, y)];
        else this.at = [dot(eye, x), dot(eye, unit([1, 2, 3]))];
        this.lastEye = [...eye];

        const weather = this.weather(m.shelter, m.gusts);
        const gain = [Math.min(1.6, m.swell), Math.min(1.6, m.swell), m.waves, m.waves];
        const parts = SIZES.map((_, i) => between(weather, Math.min(LONGEST[i]!, SIZES[i]!), SHORTEST[i]!));
        const sigma = Math.sqrt(parts.reduce((s, p, i) => s + p.height * gain[i]! ** 2, 0));
        const peak = 4.8 * sigma + 0.02;
        const drawn = parts.reduce((s, p) => s + p.slope, 0);
        const all = Math.max(coxMunk(weather.wind), drawn + 0.002) * Math.min(1, m.waves) ** 2;
        const seconds = m.seconds - this.lastTime;
        const dt = seconds > 0 && seconds < 0.25 ? seconds : 0;

        r.set('x', x); r.set('y', y);
        r.set('amount', amount);
        r.set('peak', peak);
        r.set('size', SIZES);
        r.set('at_x', SIZES.map(s => part(this.at[0] / s)));
        r.set('at_y', SIZES.map(s => part(this.at[1] / s)));
        r.set('longest', LONGEST); r.set('shortest', SHORTEST);
        r.set('gain', gain);
        r.set('wind', weather.wind); r.set('fetch', weather.fetch);
        r.set('swell', weather.swell); r.set('swell_length', weather.swellLength);
        r.set('turn', -0.42);
        r.set('chop', this.chop);
        r.set('beat', Math.floor(part(m.seconds / ROUND) * 2 ** 32) >>> 0);
        r.set('dt', dt);
        // Which crests break is a matter of how hard the water is squeezed; how many, of the wind. So the squeeze that turns it white is
        // set where the hardest squeezed leave as much white as was measured. The two smallest squares only wrinkle.
        const white = whiteShare(weather.wind) * this.whitecaps;
        const folds = parts.map((p, i) => i < 2 && white > 0 ? Math.sqrt(p.slope) * this.chop * gain[i]! * beyond(BREAKING[i]! * white) : 1e6);
        r.set('folds', folds);
        r.set('whiten', parts.map((p, i) => i < 2 ? WHITEN / Math.max(1e-4, Math.sqrt(p.slope) * this.chop * gain[i]!) : 0));
        r.set('last', this.last);
        r.set('fine', all - drawn * Math.min(1, m.waves) ** 2);
        r.set('all_', all);
        r.set('height', m.height); r.set('radius', m.radius);
        r.set('shoal', this.shoal); r.set('deep', this.deep);

        if (amount > 0) {
            // The depth of the water, asked on a grid fixed to the world and kept centred round the eye.
            const far = this.middle ? Math.hypot(...eye.map((v, k) => v - this.middle![k]!)) : Infinity;
            const fresh = far > 4096;
            if (fresh) { this.middle = [...eye]; this.axes = [x, y]; this.turn = 0; }
            const off = eye.map((v, k) => v - this.middle![k]!) as Vec3;
            const rows = fresh ? SIDE : SIDE / TURNS;
            r.set('row', fresh ? 0 : this.turn++ % TURNS * rows);
            r.set('fresh', Number(fresh));
            r.set('map_x', this.axes[0]); r.set('map_y', this.axes[1]);
            const fx = dot(off, this.axes[0]), fy = dot(off, this.axes[1]);
            const snapOff = (half: number): [number, number] => {
                const step = 2 * half / SIDE;
                return [fx - Math.round(fx / step) * step, fy - Math.round(fy / step) * step];
            };
            r.set('near_off', snapOff(NEAR)); r.set('far_off', snapOff(FAR));
            if (this.charts !== m.charts || this.frame !== m.frame) {
                const [records, , , tops, , smooth] = m.charts.looks;
                this.depthGroup = bind(this.gpu, this.programs.depth, m.frame, this.uniform, records!, tops!, smooth!, this.kept, this.laid.createView({ baseMipLevel: 0, mipLevelCount: 1 }));
                this.charts = m.charts;
                this.frame = m.frame;
            }
            const p = this.programs, g = this.groups, groups = SIDE / 8;
            run('open depth', p.depth, this.depthGroup!, groups, rows / 8, 2);
            const made = [weather.wind, weather.fetch, weather.swell, weather.swellLength].map(v => v.toPrecision(3)).join();
            const shown = [made, m.seconds, gain, this.chop].join();
            if (made !== this.made) run('open start', p.start, g.start, groups, groups, SQUARES);
            // A sea that stands still is worked out once.
            if (shown !== this.shown) {
                this.side ^= 1;
                run('open waves', p.rows, g.rows, SIDE, SQUARES);
                run('open waves', p.columns, g.columns, SIDE, SQUARES);
                run('open foam', p.foam, g.foam[this.side]!, groups, groups, SQUARES);
                run('open lay', p.lay, g.lay[this.side]!, groups, groups, SQUARES);
                g.halve.forEach((group, i) => { const n = Math.max(1, SIDE / 2 ** (i + 1) / 8); run('open lay', p.halve, group, n, n, 2 * SQUARES); });
            }
            this.made = made;
            this.shown = shown;
        } else this.middle = undefined;
        this.lastTime = m.seconds;
        this.gpu.device.queue.writeBuffer(this.uniform, 0, r.bytes);
        return amount > 0 ? peak : 0;
    }
}
