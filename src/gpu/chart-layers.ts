/**
 * WHY: land shadows and sky lighting share the same layer lifetime. A new drawing has its own layer until the previous one has faded away.
 */
import type { Vec3 } from '../camera.ts';
import { along, dot, further } from '../vectors.ts';
import { constant, structLayout, wordsOf, type Records } from './layout.ts';
import { shaderText } from './programs.ts';

const text = shaderText('chart'), FIRST_HALF = constant(text, 'FIRST_HALF');
export const CHART = structLayout(text, 'Chart'), ROW = structLayout(text, 'SunRow');
const { right: RIGHT, half_: HALF, up: UP, texel: TEXEL, towards: TOWARDS, room: ROOM, offset: OFFSET, lies: LIES, shown: SHOWN } = wordsOf(CHART) as Record<string, number>;
const { right: ROW_RIGHT, up: ROW_UP, shown: ROW_SHOWN, high: ROW_HIGH, layer: ROW_LAYER } = wordsOf(ROW) as Record<string, number>;
const NOT_DUE = 0xffffffff;
export const ANCHORED = 5000;       // metres the eye may go before the grid is counted from a new point
export const SNAP = 0.02;           // radians: a sun turned further than this since the one before shows the new one at once
const ALL_BUT = 0.5;                // so far one must have come in before the one before it may be taken away
const SOON = 45;                    // frames: no further ahead of a flying eye than it comes in so many is a chart laid

/** What every chart is: `from` the place it would have been laid round then for an eye at rest, that of the eye or lower, `at` the one it was laid round, a little ahead of that, `middle` the same on the grid, `towards` the way it looks from, and `sun` the sun it was drawn for. */
export interface Laid { readonly level: number; readonly middle: Vec3; readonly at: Vec3; readonly from: Vec3; readonly right: Vec3; readonly up: Vec3; readonly towards: Vec3; readonly sun: Vec3; readonly turn: number }

/** Half the edge of a chart, metres. */
export const halfOf = (level: number): number => FIRST_HALF * 2 ** level;

/** Where a chart is laid round an eye on its `course` (metres a frame): a little ahead of one that flies, `most` metres, and it serves longer. */
export function ahead(eye: Vec3, course: Vec3, most: number): Vec3 {
    const pace = Math.hypot(...course);
    return along(eye, 1, course, pace > 0 ? Math.min(SOON, most / pace) : 0);
}

/** The place nearest to `at` on a grid that is fixed to the world, counted from `anchor` along the three axes of a chart: the eye may move, the texels do not. */
export function onGrid(at: Vec3, anchor: Vec3, right: Vec3, up: Vec3, towards: Vec3, grid: number, depth = grid): Vec3 {
    const off = (axis: Vec3, step: number): number => { const a = further(at, anchor, axis); return Math.round(a / step) * step - a; };
    return along(along(along(at, 1, right, off(right, grid)), 1, up, off(up, grid)), 1, towards, off(towards, depth));
}

/** How far one has strayed from the stretch between where it was when a chart was drawn and the place that was laid round, metres. */
export function strayed(c: Laid, now: Vec3): number {
    const x = c.at[0] - c.from[0], y = c.at[1] - c.from[1], z = c.at[2] - c.from[2];
    const share = Math.max(0, Math.min(1, (x * (now[0] - c.from[0]) + y * (now[1] - c.from[1]) + z * (now[2] - c.from[2])) / Math.max(1e-9, x * x + y * y + z * z)));
    return Math.sqrt((now[0] - c.from[0] - x * share) ** 2 + (now[1] - c.from[1] - y * share) ** 2 + (now[2] - c.from[2] - z * share) ** 2);
}

/** Writes down for the shaders where a chart lies, as the k-th of `r`. `size`: texels along its edge. Until someone gives it a room it is not drawn in this frame. */
export function writeChart(r: Records, k: number, c: Laid | null, layer: number, shown: number, eye: Vec3, size: number): void {
    const { f32, u32 } = r, at = k * r.words;
    f32[at + HALF!] = c ? halfOf(c.level) : 0;
    u32[at + ROOM!] = NOT_DUE;
    if (!c) return;
    for (let j = 0; j < 3; j++) {
        f32[at + RIGHT! + j] = c.right[j]!;
        f32[at + UP! + j] = c.up[j]!;
        f32[at + TOWARDS! + j] = c.towards[j]!;
        f32[at + OFFSET! + j] = eye[j]! - c.middle[j]!;
    }
    f32[at + TEXEL!] = 2 * halfOf(c.level) / size;
    u32[at + LIES!] = c.level | layer << 8;
    f32[at + SHOWN!] = shown;
}

/** And what it is looked up with: worked out in full precision here, so a place on it is as good as its own numbers. */
export function writeRow(r: Records, k: number, c: Laid, layer: number, shown: number, eye: Vec3): void {
    const { f32, u32 } = r, at = k * r.words, s = 0.5 / halfOf(c.level);
    for (let j = 0; j < 3; j++) { f32[at + ROW_RIGHT! + j] = c.right[j]! * s; f32[at + ROW_UP! + j] = c.up[j]! * s; }
    f32[at + ROW_RIGHT! + 3] = further(eye, c.middle, c.right) * s + 0.5;
    f32[at + ROW_UP! + 3] = further(eye, c.middle, c.up) * s + 0.5;
    f32[at + ROW_SHOWN!] = shown;
    f32[at + ROW_HIGH!] = further(eye, c.middle, c.towards) * s + 0.5;
    u32[at + ROW_LAYER!] = layer;
}

/** Start afresh on reversal. Counting the outward leg against the return
 * made a fast eye look almost still and called for fine charts behind it. */
export const evened = (mean: Vec3, step: Vec3): Vec3 => dot(step, mean) < 0 ? step : along(mean, 0.75, step, 0.25);
/** Is `sun` still on its way, along `swing`, to where it was drawn for? */
export const onItsWay = (sun: Vec3, drawnFor: Vec3, swing: Vec3): boolean => dot(sun, swing) < dot(drawnFor, swing);

/** Charts of one kind, `count` of them, and `spare` layers more: they hold the ones going out while new ones come in. */
export class Layers<Chart extends Laid> {
    readonly count: number;
    /** All there are of both. */
    readonly size: number;
    readonly now: (Chart | null)[];
    /** Each as it was before it was last drawn, while the new one comes in. */
    readonly was: (Chart | null)[];
    /** The layers in which the pictures of both lie. A new one is drawn into a free layer: the ones before were copied aside instead, a tenth of a millisecond a frame in flight and over two tenths
     * in the slowest. */
    readonly layer: number[];
    readonly slot: number[];
    /** One that nothing shows yet and that is being drawn into over more than one frame, or -1. */
    held = -1;
    /** How far each has come in, 0 to 1, by how much each frame, and whether it comes in over nothing. */
    private readonly come: number[];
    private readonly pace: number[];
    private readonly born: boolean[];
    private readonly taken: Uint8Array;

    constructor(count: number, spare: number) {
        const each = <T>(value: T): T[] => Array.from({ length: count }, () => value);
        this.count = count;
        this.size = count + spare;
        [this.now, this.was, this.slot, this.come, this.pace, this.born] = [each(null), each(null), each(0), each(1), each(1), each(false)];
        this.layer = Array.from({ length: count }, (_, i) => i);
        this.taken = new Uint8Array(this.size);
    }

    /** What they show is of another world now. */
    forget(): void { this.now.fill(null); this.was.fill(null); this.born.fill(false); this.held = -1; }
    drop(i: number): void { this.now[i] = null; this.was[i] = null; }

    /** One frame on. All the way in when next to nothing is missing: the shaders see a share as 32 bits, where that is 1 already. */
    step(): void { for (let i = 0; i < this.count; i++) { const c = this.come[i]! + this.pace[i]!; this.come[i] = c > 0.999 ? 1 : c; } }
    /** How far it has come in. */
    shown(i: number): number { return this.was[i] || this.born[i] ? this.come[i]! : 1; }
    /** The same in the next frame. */
    soon(i: number): number { return this.shown(i) + this.pace[i]!; }
    /** It is all the way in after so many frames at the latest: from where it is, for a share that jumps is seen. */
    hasten(i: number, frames: number): void { this.pace[i] = Math.max(this.pace[i]!, (1 - this.shown(i)) / frames); }

    /** Marks the layers in which something lies that shows; how many. */
    private mark(): number {
        const { taken, now, was, layer, slot, count } = this;
        let found = 0;
        const mark = (k: number): void => { if (taken[k] === 0) found++; taken[k] = 1; };
        taken.fill(0);
        for (let i = 0; i < count; i++) {
            if (now[i]) mark(layer[i]!);
            if (was[i] && this.shown(i) < 1) mark(slot[i]!);
        }
        if (this.held >= 0) mark(this.held);
        return found;
    }
    /** A layer in which nothing lies that shows, or -1. */
    free(): number { this.mark(); return this.taken.indexOf(0); }
    /** One that is free, or else that of the chart that has all but gone out, which goes out now: its last tenth is a smaller step than the whole of a chart that finds no layer. */
    freed(): number {
        const free = this.free();
        if (free >= 0) return free;
        let last = -1;
        for (let k = 0; k < this.count; k++) if (this.was[k] && this.shown(k) < 1 && (last < 0 || this.shown(k) > this.shown(last))) last = k;
        if (last < 0 || this.shown(last) < ALL_BUT) return -1;
        this.was[last] = null;
        return this.slot[last]!;
    }
    /** How many such layers there are, beside one for each chart that is not there yet. */
    spares(): number { return this.size - this.mark() - this.now.reduce((n, c) => n + Number(!c), 0); }

    /**
     * Puts a new one in the i-th place. With `room`, a free layer, it comes in over the one before it; with -1 it shows at once, or, `born`, comes in over nothing. `frames`: over how many.
     */
    put(i: number, chart: Chart, room: number, frames: number, born = false): void {
        const old = this.now[i]!;
        this.was[i] = room >= 0 ? old : null;
        if (old && room >= 0) { this.slot[i] = this.layer[i]!; this.layer[i] = room; }
        // One that was not there has no layer of its own any more: another may have come into it since.
        if (!old) { const own = this.own(i); if (own >= 0) this.layer[i] = own; }
        this.born[i] = born;
        this.come[i] = this.pace[i] = 1 / frames;
        this.now[i] = chart;
    }
    /** Its own layer if nothing lies there, or any other. */
    private own(i: number): number {
        this.mark();
        return this.taken[this.layer[i]!] === 0 ? this.layer[i]! : this.freed();
    }
    /** Takes the place of one that is still coming in, in its layer and at its share. */
    renew(i: number, chart: Chart): void { this.now[i] = chart; }
}
