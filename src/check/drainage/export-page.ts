/**
 * WHY: E0 must route water over the ground the engine has stored, not over a formula that is meant to make it. The
 * field lives only on the card and only where the eye has asked for it, so this page flies over each site looking
 * straight down, lets the ground settle, and marches columns down through what is stored (check-drainage.wgsl).
 * Each column says how coarse the field was where it landed, so nothing coarser than asked is passed off as fine.
 * A whole site is read from one level, the one whose cells are the spacing: read wherever each view had reached,
 * neighbouring tiles came from different levels and stood up to hundreds of metres apart.
 *
 * For scripts/drainage-export.ts only, through `window.drainage`. It is a check page: nothing of the game imports it.
 * The settling below follows `settle` in src/check/check.ts.
 */
import { Camera, type Vec3 } from '../../camera.ts';
import { openGpu, type Gpu } from '../../gpu/device.ts';
import { Renderer } from '../../gpu/frame.ts';
import { bind, computeProgram, shaderText } from '../../gpu/programs.ts';
import { RADIUS, buildGround, type Ground } from '../../world/ground.ts';
import { COARSE, FORMULA, NO_DATA, ONE, ROOF } from './grid.ts';

/** What the driver asks for: a square of columns round a place, `spacing` metres apart, rows from north to south. */
export interface Spec {
    name: string;
    place: Vec3;                // any vector from the world's middle towards the site
    spacing: number;
    nx: number;
    ny: number;
    /** Metres under the first ground in which more layers are looked for. */
    layerDepth?: number;
}

export interface Summary { name: string; base: number; views: number; unsettled: number; notes: Record<string, number | string> }

const SIZE = 1024;              // pixels, square, so the footprint is the same either way
const START = 15000;            // metres above the sea where the first pass starts its columns
const BELOW_SEA = 3000;         // and how far under the sea a column may go
const PER_CELL = 3;             // pixels to a cell of the field read, a first guess: each column reports the truth
const DEEPEST_SPLIT = 3;        // times a tile may halve where the field is still too coarse
const SKY_FLAG = 1, FORMULA_FLAG = 2, INSIDE_FLAG = 4, OUTSIDE_FLAG = 8;
const HALF_VIEW = Math.tan(Math.PI / 6);    // the camera's fov is a third of pi
/** Metres to a cell at the coarsest level, read where the engine keeps it, as RADIUS is. */
const ROOT_CELL = Number(/const ROOT_CELL\s*=\s*([\d.]+)/.exec(shaderText('field'))![1]);

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const along = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const idle = (gpu: Gpu): Promise<undefined> => gpu.device.queue.onSubmittedWorkDone();
const pause = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

interface Frame { up: Vec3; east: Vec3; north: Vec3 }

/** East along the latitude (the world's pole is +y, as in `arid_at`), north square to it. */
export function frameAt(place: Vec3): Frame {
    const up = unit(place);
    const pole: Vec3 = Math.abs(up[1]) > 0.999 ? [1, 0, 0] : [0, 1, 0];
    const east = unit(cross(pole, up));
    return { up, east, north: cross(up, east) };
}

interface Rect { x0: number; y0: number; x1: number; y1: number }

class Site {
    readonly frame: Frame;
    readonly count: number;
    readonly cell: Float32Array;
    readonly flags: Float32Array;
    readonly arid: Float32Array;
    readonly layers: Uint8Array;
    readonly alt: Float64Array;
    /** Two good answers for one column: read from fields of the same level (they must agree), or of different levels
     * (how much the stored surface changes from one level to the next), and from columns of one layer or more. */
    readonly sameLevel: number[] = [];
    readonly otherLevel: number[] = [];
    readonly layered: number[] = [];

    readonly spec: Spec;

    constructor(spec: Spec) {
        this.spec = spec;
        this.frame = frameAt(spec.place);
        this.count = spec.nx * spec.ny;
        this.alt = new Float64Array(this.count).fill(NaN);
        this.cell = new Float32Array(this.count).fill(Infinity);
        this.flags = new Float32Array(this.count).fill(SKY_FLAG);
        this.arid = new Float32Array(this.count);
        this.layers = new Uint8Array(this.count);
    }

    /** The column's direction from the world's middle. Rows go from north to south, so pictures have north up. */
    direction(i: number): Vec3 {
        const { nx, ny, spacing } = this.spec;
        const u = (i % nx - (nx - 1) / 2) * spacing;
        const v = ((ny - 1) / 2 - Math.floor(i / nx)) * spacing;
        const { up, east, north } = this.frame;
        return unit([up[0] * RADIUS + east[0] * u + north[0] * v, up[1] * RADIUS + east[1] * u + north[1] * v, up[2] * RADIUS + east[2] * u + north[2] * v]);
    }

    /** A column is good when it read a stored field no coarser than the spacing and had no trouble. */
    good(i: number): boolean { return this.flags[i] === 0 && 2 * this.cell[i]! <= this.spec.spacing * 1.0001; }
}

class Exporter {
    /** One program for each finest level read (`MOST` in check-drainage.wgsl). */
    private readonly programs = new Map<number, GPUComputePipeline>();
    private readonly camera = new Camera();
    readonly done = new Map<string, Record<string, Uint8Array>>();
    views = 0;
    unsettled = 0;

    private readonly gpu: Gpu;
    private readonly renderer: Renderer;
    private readonly ground: Ground;

    constructor(gpu: Gpu, renderer: Renderer, ground: Ground) {
        this.gpu = gpu;
        this.renderer = renderer;
        this.ground = ground;
        this.camera.round = true;
    }

    /** Draws until every brick this view asks for is there and has finished sliding in. Never throws: an export
     * that could not settle says so in its notes, and its columns still report the cells they read. */
    private async settle(): Promise<void> {
        const { renderer, ground, gpu, camera } = this;
        renderer.moving = false;
        let quiet = 0, made = -1;
        for (let i = 0; i < 900 && quiet < 24; i++) {
            renderer.frame(camera.view(), null);
            await idle(gpu);
            quiet = ground.stats.waiting === 0 && ground.stats.made === made && renderer.drawn.late === 0 ? quiet + 1 : 0;
            made = ground.stats.made;
        }
        if (quiet < 24) this.unsettled++;
        await pause(200);
        renderer.frame(camera.view(), null);
        await idle(gpu);
        this.views++;
    }

    /** Puts the eye `height` metres above the sea over `at`, looking straight down with north at the top. */
    private async look(site: Site, at: Vec3, height: number, above: number): Promise<void> {
        const up = unit(at);
        this.camera.look(along(up, RADIUS + height), [0, 0, 0]);
        const n = site.frame.north, rise = dot(n, up);
        this.camera.heading = unit([n[0] - up[0] * rise, n[1] - up[1] * rise, n[2] - up[2] * rise]);
        this.camera.pitch = -Math.PI / 2;
        this.renderer.deep = Math.max(0.1, above);
        await this.settle();
    }

    /** Marches the listed columns from `start` metres above the sea, from where the eye is now. */
    private async march(site: Site, list: number[], start: number): Promise<Float32Array> {
        const { gpu } = this;
        // The level whose parent's cells are the spacing: the whole site is read from it, or marked coarser.
        const most = Math.ceil(Math.log2(2 * ROOT_CELL / site.spec.spacing) - 1e-9);
        let program = this.programs.get(most);
        if (!program) {
            program = await computeProgram(gpu, 'check-drainage', { constants: { MOST: most } });
            this.programs.set(most, program);
        }
        const eye = this.camera.eye;
        const depth = site.spec.layerDepth ?? 500;
        const columns = new Float32Array(list.length * 8);
        list.forEach((i, k) => {
            const d = site.direction(i);
            for (let a = 0; a < 3; a++) {
                columns[k * 8 + a] = d[a]! * (RADIUS + start) - eye[a]!;      // both large, taken from each other in 64 bits
                columns[k * 8 + 4 + a] = -d[a]!;
            }
            columns[k * 8 + 3] = start + BELOW_SEA;
            columns[k * 8 + 7] = depth;
        });
        const { STORAGE, COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage;
        const input = gpu.device.createBuffer({ size: columns.byteLength, usage: STORAGE | COPY_DST });
        const output = gpu.device.createBuffer({ size: columns.byteLength, usage: STORAGE | COPY_SRC });
        const back = gpu.device.createBuffer({ size: columns.byteLength, usage: MAP_READ | COPY_DST });
        gpu.device.queue.writeBuffer(input, 0, columns);
        const g = this.ground.ground!;
        const group = bind(gpu, program, this.renderer.uniform, g.nodes, g.field, input, output);
        const encoder = gpu.device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(program);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(Math.ceil(list.length / 64));
        pass.end();
        encoder.copyBufferToBuffer(output, 0, back, 0, columns.byteLength);
        gpu.device.queue.submit([encoder.finish()]);
        await back.mapAsync(GPUMapMode.READ);
        const answers = new Float32Array(back.getMappedRange().slice(0));
        for (const b of [input, output, back]) b.destroy();
        return answers;
    }

    /** Keeps an answer where it read a finer field than the one before; two good answers for one column are compared. */
    private keep(site: Site, list: number[], answers: Float32Array): void {
        list.forEach((i, k) => {
            const [alt, cell, flags] = [answers[k * 8]!, answers[k * 8 + 1]!, answers[k * 8 + 2]!];
            const wasGood = site.good(i);
            const before = site.alt[i]!;
            const cellBefore = site.cell[i]!, layersBefore = site.layers[i]!;
            // A clean answer beats one with trouble or a coarser cell; any answer beats knowing nothing, if only to say why.
            const better = flags === 0 ? site.flags[i] !== 0 || cell < site.cell[i]! : Number.isNaN(before);
            if (better) {
                site.alt[i] = flags & (SKY_FLAG | INSIDE_FLAG | OUTSIDE_FLAG) ? NaN : alt;
                site.cell[i] = flags === 0 ? cell : Infinity;
                site.flags[i] = flags;
                site.arid[i] = answers[k * 8 + 4]!;
                site.layers[i] = answers[k * 8 + 5]!;
            }
            if (wasGood && flags === 0 && 2 * cell <= site.spec.spacing * 1.0001) {
                const apart = Math.abs(alt - before);
                const roofed = layersBefore > 1 || answers[k * 8 + 5]! > 1;
                (roofed ? site.layered : cell === cellBefore ? site.sameLevel : site.otherLevel).push(apart);
            }
        });
    }

    private columnsIn(site: Site, r: Rect): number[] {
        const list: number[] = [];
        for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) list.push(y * site.spec.nx + x);
        return list;
    }

    /** One view over a part of the site, then smaller views lower down over whatever is still too coarse. */
    private async tile(site: Site, r: Rect, depth: number): Promise<void> {
        const { spacing, nx } = site.spec;
        const list = this.columnsIn(site, r);
        const known = list.map((i) => site.alt[i]!).filter(Number.isFinite).sort((a, b) => a - b);
        if (known.length === 0) return;
        const low = known[Math.floor(known.length * 0.1)]!;
        const high = known.at(-1)!;
        const tall = spacing * SIZE / (2 * HALF_VIEW * PER_CELL) / 2 ** depth;
        const eye = Math.max(low + tall, high + 0.5 * tall);
        const half = 0.5 * Math.max(r.x1 - r.x0, r.y1 - r.y0) * spacing;
        if ((eye - high) * HALF_VIEW * 0.9 < half && Math.max(r.x1 - r.x0, r.y1 - r.y0) > 8) {
            for (const part of quarters(r)) await this.tile(site, part, depth);
            return;
        }
        const middle = Math.floor((r.y0 + r.y1) / 2) * nx + Math.floor((r.x0 + r.x1) / 2);
        await this.look(site, site.direction(middle), eye, eye - high);
        // A margin round the tile is measured too: it is where neighbouring views overlap, and they must agree.
        const m = 4;
        const wide = { x0: Math.max(0, r.x0 - m), y0: Math.max(0, r.y0 - m), x1: Math.min(nx, r.x1 + m), y1: Math.min(site.spec.ny, r.y1 + m) };
        const all = this.columnsIn(site, wide);
        this.keep(site, all, await this.march(site, all, Math.min(START, high + 2000)));
        const coarse = new Set(list.filter((i) => !site.good(i) && !(site.flags[i]! & (INSIDE_FLAG | OUTSIDE_FLAG))));
        if (coarse.size > 0.01 * list.length && depth < DEEPEST_SPLIT && Math.max(r.x1 - r.x0, r.y1 - r.y0) > 8) {
            for (const part of quarters(r)) {
                if (this.columnsIn(site, part).some((i) => coarse.has(i))) await this.tile(site, part, depth + 1);
            }
        }
    }

    async measure(spec: Spec): Promise<Summary> {
        const site = new Site(spec);
        const views = this.views, unsettled = this.unsettled;
        // First from high enough to see it all: coarse heights everywhere, to know how low each view may go.
        const span = Math.max(spec.nx, spec.ny) * spec.spacing;
        const all = Array.from({ length: site.count }, (_, i) => i);
        await this.look(site, site.frame.up, Math.max(START, span / HALF_VIEW), START);
        for (let from = 0; from < all.length; from += 65535 * 64) {
            const part = all.slice(from, from + 65535 * 64);
            this.keep(site, part, await this.march(site, part, START));
        }
        await this.tile(site, { x0: 0, y0: 0, x1: spec.nx, y1: spec.ny }, 0);

        const known = Array.from(site.alt).filter(Number.isFinite).sort((a, b) => a - b);
        const base = known.length ? Math.round(known[known.length >> 1]!) : 0;
        const top = new Float32Array(site.count), cell = new Float32Array(site.count), kind = new Uint8Array(site.count);
        const census = [0, 0, 0, 0, 0];
        let finest = Infinity, coarsest = 0;
        for (let i = 0; i < site.count; i++) {
            const f = site.flags[i]!;
            top[i] = Number.isFinite(site.alt[i]!) ? site.alt[i]! - base : NaN;
            cell[i] = Number.isFinite(site.cell[i]!) ? 2 * site.cell[i]! : NaN;     // the field read has its parent's cells
            kind[i] = f & (SKY_FLAG | INSIDE_FLAG | OUTSIDE_FLAG) ? NO_DATA : f & FORMULA_FLAG ? FORMULA
                : site.layers[i]! > 1 ? ROOF : !site.good(i) ? COARSE : ONE;
            census[kind[i]!]!++;
            if (Number.isFinite(cell[i]!)) { finest = Math.min(finest, cell[i]!); coarsest = Math.max(coarsest, cell[i]!); }
        }
        const told = (list: number[]): string => {
            const o = list.sort((a, b) => a - b);
            return o.length ? `${o.length}: median ${o[o.length >> 1]!.toFixed(3)} m, 99 % within ${o[Math.floor(o.length * 0.99)]!.toFixed(3)} m, most ${o.at(-1)!.toFixed(3)} m` : 'none';
        };
        const notes: Record<string, number | string> = {
            finest, coarsest, one: census[ONE]!, roof: census[ROOF]!, coarse: census[COARSE]!, formula: census[FORMULA]!, noData: census[NO_DATA]!,
            overlap: `measured twice from one level ${told(site.sameLevel)}; from two levels ${told(site.otherLevel)}; with more than one layer ${told(site.layered)}`,
            sameLevelMost: site.sameLevel.at(-1) ?? 0,
            views: this.views - views, unsettled: this.unsettled - unsettled,
            frame: `up ${site.frame.up.map((v) => v.toFixed(9)).join(' ')}`,
        };
        const bytes = (a: ArrayBufferView): Uint8Array => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
        this.done.set(spec.name, { top: bytes(top), kind, arid: bytes(Float32Array.from(site.arid)), cell: bytes(cell), layers: site.layers });
        return { name: spec.name, base, views: this.views - views, unsettled: this.unsettled - unsettled, notes };
    }

    /** A part of an exported array, as base64, so that the driver can take megabytes a piece at a time. */
    take(name: string, part: string, from: number, to: number): string {
        const bytes = this.done.get(name)?.[part]?.subarray(from, to);
        if (!bytes) throw new Error(`nothing exported as ${name} ${part}`);
        let text = '';
        for (let k = 0; k < bytes.length; k += 32768) text += String.fromCharCode(...bytes.subarray(k, k + 32768));
        return btoa(text);
    }

    size(name: string, part: string): number { return this.done.get(name)?.[part]?.length ?? 0; }
    forget(name: string): void { this.done.delete(name); }
}

function quarters(r: Rect): Rect[] {
    const mx = Math.floor((r.x0 + r.x1) / 2), my = Math.floor((r.y0 + r.y1) / 2);
    return [
        { x0: r.x0, y0: r.y0, x1: mx, y1: my }, { x0: mx, y0: r.y0, x1: r.x1, y1: my },
        { x0: r.x0, y0: my, x1: mx, y1: r.y1 }, { x0: mx, y0: my, x1: r.x1, y1: r.y1 },
    ].filter((q) => q.x1 > q.x0 && q.y1 > q.y0);
}

async function main(): Promise<void> {
    const gpu = await openGpu(() => undefined);
    const renderer = new Renderer(gpu, navigator.gpu.getPreferredCanvasFormat());
    renderer.resize(SIZE, SIZE);
    renderer.look.plain = true;         // light does not change where the ground is, and plain light is quicker
    renderer.round = true;
    const ground = await buildGround(gpu);
    await renderer.setScene(ground);
    const exporter = new Exporter(gpu, renderer, ground);
    Object.assign(window, {
        drainage: {
            measure: (spec: Spec) => exporter.measure(spec),
            take: (name: string, part: string, from: number, to: number) => exporter.take(name, part, from, to),
            size: (name: string, part: string) => exporter.size(name, part),
            forget: (name: string) => exporter.forget(name),
            errors: () => gpu.errors.slice(0, 5),
        },
    });
}

main().then(() => {
    document.documentElement.dataset.ready = 'true';
}, (error: unknown) => {
    document.getElementById('trouble')!.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
    document.documentElement.dataset.ready = 'failed';
});
