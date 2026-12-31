/**
 * WHY: the sky and the haze. Five small tables are worked out once, and again when there is less land or more; the haze between the eye and the ground is
 * worked out in every frame, for 160 x 90 rays, while the open sky stands until the eye or the sun moves. See src/shaders/air.wgsl, and docs/air-plan.md for worlds with great holes.
 */
import { AIR_TOP, WHOLE, Settling, type Hold } from '../world/gas.ts';
import type { Gpu } from './device.ts';
import { GasShade, type Lights } from './gas-shade.ts';
import { constant } from './layout.ts';
import { bind, computeProgram, shaderText } from './programs.ts';
import type { SunMap } from './sun-map.ts';

const SEA = 6371, HOLLOW = 14, HOLLOWER = 30;        // kilometres, as in air.wgsl
const PEAK = 15;                    // no mountain is higher
export const HAZE = [160, 90, 64] as const;         // the last as HAZE_DEEP in sky.wgsl
const SKY = [128, 256] as const;    // as in sky.wgsl
const LET_IN = [144, 104, constant(shaderText('air-inside'), 'LET_IN_DEEP')] as const;      // looks, and steps along each: what rock lets in of the light inside the world
const CELLS = constant(shaderText('gas-shade'), 'CELLS');

/** Where a table lies in `airs`, the picture that holds them all: x, y, width and height, read from sky.wgsl. */
const placeOf = (name: string): [number, number, number, number] => {
    const found = new RegExp(`const ${name} = vec\\df\\(([^)]*)\\)`).exec(shaderText('sky'));
    if (!found) throw new Error(`sky.wgsl has no ${name}`);
    return found[1]!.split(',').map(Number) as [number, number, number, number];
};
const [AIRS_WIDE, AIRS_HIGH] = placeOf('AIRS');
/** The entries of air-tables.wgsl that make them, and how many places along each side one group of threads does. */
const TABLES = [
    { entry: 'pass_through', at: placeOf('AIRS_THROUGH'), reads: false, does: 8 }, { entry: 'pass_inside', at: placeOf('AIRS_INSIDE'), reads: false, does: 8 },
    { entry: 'scatter_again', at: placeOf('AIRS_MANY'), reads: false, does: 1 }, { entry: 'scatter_inside', at: placeOf('AIRS_MANY_IN'), reads: true, does: 1 },     // it needs the first two
] as const;
const WHOLE_SKY = [128, 16] as const;
type Table = { readonly program: GPUComputePipeline; readonly group: GPUBindGroup; readonly does: number; readonly picture: GPUTexture; readonly at: readonly [number, number, number, number] };

interface Programs { whole: GPUComputePipeline; haze: GPUComputePipeline; sky: GPUComputePipeline; shade: GPUComputePipeline; letIn: GPUComputePipeline }

/**
 * Kilometres above the sea, as the air counts them (`HOLLOW`, air.wgsl): on all land there ever was at least a metre, and in a hole that was dug further down below zero, from `HOLLOWER` on as it is. Where the thick air has
 * run out through great holes (`drained`, 0 to 1) it is as it is everywhere: or on the way down one nothing changed for 14 km, and then it was all made up for within 16.
 */
export function highOf(away: number, drained = 0): number {
    const high = away / 1000 - SEA, land = high > -HOLLOW ? Math.max(0.001, high) : Math.max(high, (high + HOLLOW) * HOLLOWER / (HOLLOWER - HOLLOW));
    return land + (high - land) * drained;
}

/** How far the air matters, in kilometres from an eye this high: to the last mountain behind the horizon. */
export function hazeRange(high: number, top = AIR_TOP): [number, number] {
    const h = Math.max(0.001, high);
    return [Math.max(0, h - top), Math.sqrt(h * (2 * SEA + h)) + Math.sqrt(PEAK * (2 * SEA + PEAK))];
}

/**
 * The part of a picture that the ball of air takes up, for `air_box` in common.wgsl: all of it from inside, and from far out no more than there is something to see in. What rock lets in is worked out for so many looks
 * and no more. Spread over the whole screen a cell was 150 km wide from 17,000 km away, and the shade along the edge of the world had steps. `eye`: metres from the middle.
 */
export function airBox(eye: readonly number[], view: { readonly right: readonly number[]; readonly up: readonly number[]; readonly ahead: readonly number[] }, focal: number, size: readonly [number, number], shift: readonly number[], top: number): number[] {
    const r = (SEA + top) * 1000, to = (way: readonly number[]): number => -way.reduce((sum, v, k) => sum + v * eye[k]!, 0), z = to(view.ahead);
    if (z < 1.001 * r) return [0, 0, 1, 1];
    const side = (a: number, k: number): [number, number] => {
        const d = z * z - r * r, half = r * Math.sqrt(a * a + d), middle = size[k]! / 2 + shift[k]!;
        const [from, till] = [(a * z - half) / d, (a * z + half) / d].map((v) => Math.min(1, Math.max(0, (middle + focal * v) / size[k]!))) as [number, number];
        return till - from > 0.001 ? [from, till - from] : [0, 1];
    };
    const [x, wide] = side(to(view.right), 0), [y, tall] = side(-to(view.up), 1);
    return [x, y, wide, tall];
}

/**
 * Eyes get used to the dark, though not wholly: evening stays darker than noon. `sine`: of the sun's height above the
 * horizon. Worked out, not measured, so the picture never drifts by itself. `through`: how much of the sun is seen through what is missing of the world, 0 to 1. Then it is day below the edge of the world too.
 * `gas`: how bright the gas is that it sees in the sun where the world is missing, 0 to 1 (lit-gas.ts).
 */
export function exposureFor(sine_: number, high: number, through = 0, gas = 0): number {
    const sine = sine_ + (Math.max(sine_, 0.5) - sine_) * through;
    const day = (s: number): number => {
        const up = Math.max(0, s);
        const twilight = Math.min(1, Math.max(0, (s + 0.2) / 0.42));
        return 3 * up * Math.exp(-0.1 / (up + 0.04)) + 0.42 * twilight ** 3 + 0.004;
    };
    // The brighter of the two, and no edge between them.
    const near = (day(0.7) / (day(sine) ** 4 + (GAS_SEEN * gas) ** 4) ** 0.25) ** 0.72;
    // From far out one sees day and night at once.
    const far = Math.min(1, Math.max(0, (high - 60) / 1500));
    // Deep in the world it is never day nor night: by and by the eye goes by the glow of the rock.
    const x = Math.min(1, Math.max(0, Math.log(Math.max(1, -high) / 20) / Math.log(400 / 20))), deep = x * x * (3 - 2 * x);
    return Math.exp(Math.log(Math.max(0.85, Math.min(30, near))) * (1 - far) * (1 - deep) + Math.log(DOWN_THERE) * deep);
}

const DOWN_THERE = 1.25;
const GAS_SEEN = 2;             // against the light of the day, as `day` counts it

export class Air {
    /** What shade.wgsl binds, in its order. */
    readonly looks: GPUTextureView[];
    /** The open sky from here, which it binds last. */
    readonly sky: GPUTextureView;
    /** What the air is made of now. It follows the land by and by. */
    readonly settling = new Settling();
    private readonly gpu: Gpu;
    private readonly smooth: GPUSampler;
    private readonly airs: GPUTexture;
    private readonly added: GPUTextureView;
    private readonly left: GPUTextureView;
    private openings: GPUTextureView | null = null;
    private programs: Programs | null = null;
    private tables: Table[] = [];
    private groups: { whole: GPUBindGroup; sky: GPUBindGroup; seen: { haze: GPUBindGroup; letIn: GPUBindGroup }[] } | null = null;
    private made = '';
    private here: { eye: number[]; sun: number[]; round: boolean } | null = null;
    /** Cells of what rock hides from the gas, made the first time a world has great holes. Until then there is one dark one. */
    private readonly none: GPUTexture;
    /** Two of them: one is made anew out of the other. */
    private cells: GPUTexture[] = [];
    private shown = 0;
    /** When they are made. */
    readonly gas = new GasShade();

    constructor(gpu: Gpu) {
        this.gpu = gpu;
        const { STORAGE_BINDING, TEXTURE_BINDING, COPY_DST } = GPUTextureUsage, usage = STORAGE_BINDING | TEXTURE_BINDING;
        const table = (label: string, size: number[], dimension: GPUTextureDimension = '2d', more = usage): GPUTexture => gpu.device.createTexture({ label, size, dimension, format: 'rgba16float', usage: more });
        this.airs = table('tables of the air', [AIRS_WIDE, AIRS_HIGH], '2d', TEXTURE_BINDING | COPY_DST);
        const whole = table('whole sky', [...WHOLE_SKY, 3]).createView({ dimension: '2d-array' });
        this.added = table('haze', [...HAZE], '3d').createView();
        this.left = table('left by haze', [...HAZE], '3d').createView();
        this.looks = [this.airs.createView(), table('let in by rock', [...LET_IN], '3d').createView(), whole, this.added, this.left];
        this.sky = table('sky from here', [...SKY, 6]).createView({ dimension: '2d-array' });
        this.none = gpu.device.createTexture({ label: 'no shade in the gas', size: [1, 1, 1], dimension: '3d', format: 'rgba8unorm', usage: TEXTURE_BINDING });
        this.smooth = gpu.device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    }

    /** `openings`: how much of the sky is seen round the eye (sky-cones.wgsl). Where none is, the air has no blue: air-shelter.wgsl. */
    async load(frame: GPUBuffer, openings: GPUTextureView): Promise<void> {
        const { gpu, smooth } = this, [airs, , wholeSky] = this.looks as [GPUTextureView, GPUTextureView, GPUTextureView];
        const [whole, haze, sky, shade, let_, ...tables] = await Promise.all([
            computeProgram(gpu, 'air-tables', { entry: 'whole_sky' }), computeProgram(gpu, 'haze'), computeProgram(gpu, 'haze', { entry: 'sky_from_here' }),
            computeProgram(gpu, 'gas-shade'), computeProgram(gpu, 'haze', { entry: 'let_in_from_here' }),
            ...TABLES.map(({ entry }) => computeProgram(gpu, 'air-tables', { entry })),
        ]);
        this.openings = openings;
        this.programs = { whole: whole!, haze: haze!, sky: sky!, shade: shade!, letIn: let_! };
        this.tables = TABLES.map(({ entry, at, reads, does }, k) => {
            const picture = gpu.device.createTexture({ label: entry, size: [at[2], at[3]], format: 'rgba16float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC });
            return { program: tables[k]!, picture, at, does, group: bind(gpu, tables[k]!, frame, reads ? airs : null, null, reads ? smooth : null, picture.createView()) };
        });
        this.groups = {
            whole: bind(gpu, whole!, frame, airs, null, smooth, null, wholeSky),
            sky: bind(gpu, sky!, frame, airs, null, smooth, null, null, this.sky),
            seen: [this.through(frame, this.none)],
        };
    }
    /** What reads the cells. */
    private through(frame: GPUBuffer, cells: GPUTexture): { haze: GPUBindGroup; letIn: GPUBindGroup } {
        const { gpu, smooth } = this, p = this.programs!, [airs, letIn] = this.looks as [GPUTextureView, GPUTextureView], view = cells.createView();
        return { haze: bind(gpu, p.haze, frame, airs, view, smooth, this.added, this.left, null, null, this.openings), letIn: bind(gpu, p.letIn, frame, airs, view, smooth, null, null, null, letIn) };
    }

    /** The land is as `hold` says, `seconds` after the last frame. `lights`: what the shade in the gas hangs on, if there are great holes and anybody asks for shadows. */
    follow(hold: Hold | null, seconds: number, lights: Lights | null = null): void {
        this.settling.follow(hold ?? WHOLE, seconds);
        this.gas.follow(lights, seconds);
    }
    /** Another world is shown: its air does not come out of that of the last one. */
    forget(): void { this.settling.forget(); this.gas.forget(); }

    private shadeCells(pass: GPUComputePassEncoder, frame: GPUBuffer, [levels, table, store]: SunMap['looks']): void {
        const { gpu, cells } = this, p = this.programs!;
        if (cells.length === 0) {
            for (const label of ['shade in the gas', 'shade in the gas before']) cells.push(gpu.device.createTexture({ label, size: [CELLS, CELLS, CELLS], dimension: '3d', format: 'rgba8unorm', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING }));
            this.groups!.seen = cells.map((one) => this.through(frame, one));
        }
        const last = cells[this.shown]!;
        this.shown = 1 - this.shown;
        pass.setPipeline(p.shade);
        pass.setBindGroup(0, bind(gpu, p.shade, frame, levels, table, store, last.createView(), cells[this.shown]!.createView()));
        pass.dispatchWorkgroups(CELLS / 8, CELLS / 8);
    }

    /**
     * `kind`: what the tables hang on beside the land, in words: how much dust there is in the air, and which air. They are made again when it changes.
     * `sunMap`: for a world with great holes, the sun's own view of it, as it was drawn for this frame.
     */
    draw(encoder: GPUCommandEncoder, frame: GPUBuffer, kind: string, eye: readonly number[], high: number, sun: readonly number[], round: boolean, sunMap: Pick<SunMap, 'looks'> | null, named: (label: string) => GPUComputePassDescriptor): void {
        const { programs: p, groups: g } = this;
        if (!p || !g) return;
        const all = `${kind} ${this.settling.version} ${sunMap !== null}`, sameAir = all === this.made;
        if (!sameAir) {
            // One after the other, since the later ones read the first.
            for (const { program, group, picture, does, at: [x, y, width, height] } of this.tables) {
                const pass = encoder.beginComputePass(named('air'));
                pass.setPipeline(program);
                pass.setBindGroup(0, group);
                pass.dispatchWorkgroups(width / does, height / does);
                pass.end();
                encoder.copyTextureToTexture({ texture: picture }, { texture: this.airs, origin: [x, y] }, [width, height]);
            }
        }
        const pass = encoder.beginComputePass(named('air'));
        const run = (program: GPUComputePipeline, group: GPUBindGroup, x: number, y: number): void => {
            pass.setPipeline(program);
            pass.setBindGroup(0, group);
            pass.dispatchWorkgroups(x, y);
        };
        if (!sameAir) run(p.whole, g.whole, ...WHOLE_SKY);
        this.made = all;
        if (sunMap && this.gas.due) { this.shadeCells(pass, frame, sunMap.looks); this.gas.due = false; }
        const { haze, letIn } = g.seen[this.shown]!;
        // From 7 km up or down each pixel adds up its own air: `behind_air`, air-before.wgsl.
        if (Math.abs(high) < 7) run(p.haze, haze, Math.ceil(HAZE[0] / 8), Math.ceil(HAZE[1] / 8));
        if (sunMap) run(p.letIn, letIn, Math.ceil(LET_IN[0] / 8), Math.ceil(LET_IN[1] / 8));
        // Haze follows each shifted pixel ray. The sky table only uses height and the sun's elevation.
        const h = this.here;
        if (!sameAir || !h || h.round !== round || eye.some((v, i) => v !== h.eye[i]) || sun.some((v, i) => v !== h.sun[i])) {
            run(p.sky, g.sky, SKY[0] / 8, SKY[1] / 8);
            this.here = { eye: [...eye], sun: [...sun], round };
        }
        pass.end();
    }
}
