/**
 * WHY: a shape that is dug out of the world or put into it, as a person or a show gives it, and as the card reads it (`Edit`, edits.wgsl). All that can be said of one without the card
 * stands here, so that the checks can ask it too.
 */
import type { Vec3 } from '../camera.ts';
import { fromHalf, halfOf } from '../gpu/half.ts';
import { constant, structLayout, wordsOf } from '../gpu/layout.ts';
import { shaderText } from '../gpu/programs.ts';

const text = shaderText('edits');
export const SHAPE_BYTES = structLayout(text, 'Edit').size;
export const LEVELS_IN = constant(text, 'LEVELS_IN'), CHANGED = constant(text, 'CHANGED');
export const ROUGHEST = constant(text, 'ROUGHEST');
const at_ = wordsOf(structLayout(text, 'Edit'));
const AT = at_.at!, RADIUS = at_.radius!, TO = at_.to!, END = at_.end!, FIRST = at_.first!, SEED = at_.seed!;
/** The words of a shape that say what kind it is, and how wide. */
export const KIND = at_.kind!, WIDE = RADIUS;
const WORDS = SHAPE_BYTES / 4;
const STEP = constant(shaderText('field'), 'STEP'), ROOT_CELL = constant(shaderText('field'), 'ROOT_CELL');

/** A ball, or two and all between them: a stroke. */
export interface Edit {
    /** The middle of one end, metres from the middle of the world. */
    readonly at: Vec3;
    /** From there to the other end, metres. Without it there is one ball. */
    readonly to?: Vec3;
    readonly radius: number;
    /** The radius at the other end, if it is another. */
    readonly end?: number;
    /** Ground is put there. Without it, it is taken away. */
    readonly ground?: boolean;
    /** How far its face goes in and out, 0 to 0.5 of the radius. */
    readonly rough?: number;
    /** How much of its radius the hardest ground keeps from it, 0 to 1: firm.wgsl. 0 takes all alike, and the stones with it. */
    readonly hold?: number;
    /** What ground that is put there is made of: `STUFFS`. */
    readonly stuff?: number;
    readonly seed?: number;
    /** Metres: how deep `at` lies under the ground as it was before anybody dug there, for its colours. Without it, it is taken to lie on the ground. */
    readonly deep?: number;
    /** It belongs to a show, and is not kept for the next visit. */
    readonly passing?: boolean;
    /** When somebody asked for it, `performance.now()`, if that was before it was handed in: src/world/works.ts. */
    readonly asked?: number;
    /** The other way round: all that lies outside it is taken away. So a piece that was cut out of the world is given back: src/world/pieces.ts. */
    readonly keeps?: boolean;
    /** The hollow round a ruin in the World Tree, and `seed` says which: src/world/ruins.ts. */
    readonly ruin?: boolean;
    /** It leaves the stones of ruins as they are. `Edits.add` sees to that for whatever takes only what gives way. */
    readonly halls?: boolean;
}
export const PASSING = 2;
const KEEPS = constant(text, 'KEEPS'), RUIN = constant(text, 'RUIN'), HALLS = constant(text, 'HALLS');

const BROAD = constant(text, 'BROAD');
export const LEAST_RADIUS = 0.15, MOST_RADIUS = 4e6;
/** Metres from the middle of the world, along any axis: nothing is heaped up further out. There a heap is cut off, src/shaders/edits.wgsl. */
export const WORLD_ENDS = constant(text, 'WORLD_ENDS');
/** A stroke is no longer than so many of its larger radius. A longer one lies in too many cells of the table: one of a planet's length and a spade's width kept the card busy until the system gave it up. */
export const LONGEST = 6;
/** The same stroke in pieces that are short enough, end to end. */
export function inPieces(edit: Edit): Edit[] {
    const { to } = edit, end = edit.end ?? edit.radius, most = LONGEST * Math.max(LEAST_RADIUS, Math.min(edit.radius, end)), long = to ? Math.hypot(...to) : 0;
    const count = Math.min(MOST_PIECES, Math.ceil(long / most));
    if (!to || count <= 1) return [edit];
    const part = (k: number): number => edit.radius + (end - edit.radius) * k / count;
    return Array.from({ length: count }, (_, k) => ({
        ...edit, at: edit.at.map((v, i) => v + to[i]! * k / count) as unknown as Vec3, to: to.map((v) => v / count) as unknown as Vec3, radius: part(k), end: part(k + 1),
    }));
}
const MOST_PIECES = 1024;
/** Can the card be given what is written there? Asked of all that comes from outside. */
export function sound(from: ArrayBuffer, index: number): boolean {
    const s = read(from, index), round = (r: number): boolean => r >= 0.99 * LEAST_RADIUS && r <= 1.01 * MOST_RADIUS;
    return round(s.radius) && round(s.end) && Math.hypot(...s.to) <= 1.01 * LONGEST * Math.max(s.radius, s.end) && begins(s.first, Math.max(s.radius, s.end));
}
/** Is that the first level of one so wide? Of one that begins to be too wide for a level the older ones say the next, for it was reckoned before the radius was rounded. */
const begins = (first: number, radius: number): boolean => first === firstOf(radius) || first === firstOf(radius * (1 - 1e-6)) || first === firstOf(radius * (1 + 1e-6));
/** The thickest layers that show in a hole of this size: `layers_of`, edits.wgsl. */
export function layersOf(radius: number): number {
    return Math.max(-4, Math.min(8, Math.floor(Math.log(LAYERS_FIT * radius / THICKEST) / Math.log(LAYERS_BY))));
}
/** Beside a hole as wide as a continent even the thickest layers are thin. What hard ground keeps is as much less there, or its ledges would be deeper than they are thick, and the bricks do not reckon with that. */
export const holdOf = (hold: number, radius: number): number => hold * Math.min(1, HOLDS_ALL / radius);
export const HOLDS_ALL = 2.8e6;
const LAYERS_BY = constant(text, 'LAYERS_BY'), LAYERS_FIT = constant(text, 'LAYERS_FIT');
const THICKEST = 46;            // metres, of the beds in the colours: `thickness`, field.wgsl
/** The first level that has a shape: `begins_at`, edits.wgsl. */
export function firstOf(radius: number): number {
    return Math.max(1, Math.min(22, Math.ceil(Math.log2(ROOT_CELL * BROAD / radius))));
}

/** `Edit.kind`, edits.wgsl. */
export const kindOf = (edit: Pick<Edit, 'ground' | 'passing' | 'keeps' | 'rough' | 'stuff' | 'hold' | 'ruin' | 'halls'>): number =>
    (edit.ground ? 1 : 0) | (edit.passing ? PASSING : 0) | (edit.keeps ? KEEPS : 0) | (edit.ruin ? RUIN : 0) | (edit.halls ? HALLS : 0) | Math.round(Math.max(0, Math.min(1, (edit.rough ?? 0) / ROUGHEST)) * 255) << 8 | (edit.stuff ?? 0) << 16
        | (edit.ground || edit.keeps ? 0 : edit.ruin ? 255 : Math.round(Math.max(0, Math.min(1, edit.hold ?? 0)) * 255)) << 24;       // a stone can stand anywhere in a hollow

/** `Edit.first`, edits.wgsl, of a shape so large and so deep in the ground as it was. */
export const firstWord = (radius: number, deep = 0): number => (firstOf(radius) | (layersOf(radius) + 8) << 8 | halfOf(deep / 64) << 16) >>> 0;
export const stepsOf = (at: Vec3): Vec3 => at.map((v) => Math.max(-0x7fffffff, Math.min(0x7fffffff, Math.round(v / STEP)))) as unknown as Vec3;

/** Of one that goes by no layers of the ground, so that nobody takes them for the same as another's. */
const NO_LAYERS = 255 << 8;

/** Writes one down as the card has it. */
export function pack(edit: Edit, into: ArrayBuffer, index: number): void {
    const i = new Int32Array(into, index * SHAPE_BYTES, WORDS), f = new Float32Array(into, index * SHAPE_BYTES, WORDS), u = new Uint32Array(into, index * SHAPE_BYTES, WORDS);
    // As the card will have them. Reckoned from the number before it was rounded, the level could be another than that of the radius that is written down, and such a shape was not let in again at the next visit.
    const wide = (r: number): number => Math.fround(Math.min(MOST_RADIUS, Math.max(LEAST_RADIUS, r))), radius = wide(edit.radius), end = wide(edit.end ?? edit.radius);
    stepsOf(edit.at).forEach((v, k) => { i[AT + k] = v; });
    f[RADIUS] = radius;
    const long = Math.hypot(...(edit.to ?? [0])), short_ = Math.min(1, LONGEST * Math.max(radius, end) / Math.max(long, 1e-9));
    (edit.to ?? [0, 0, 0]).forEach((v, k) => { f[TO + k] = v * short_; });
    f[END] = end;
    u[KIND] = kindOf({ ...edit, hold: holdOf(edit.hold ?? 0, Math.max(radius, end)) }) >>> 0;
    u[FIRST] = (firstWord(Math.max(radius, end), edit.deep) | (edit.ruin ? NO_LAYERS : 0)) >>> 0;
    u[SEED] = (edit.seed ?? Math.floor(Math.random() * 2 ** 32)) >>> 0;
}

/** Several of them, one behind the other. */
export function packed(edits: readonly Edit[]): ArrayBuffer {
    const all = edits.flatMap(inPieces), bytes = new ArrayBuffer(all.length * SHAPE_BYTES);
    all.forEach((edit, k) => pack(edit, bytes, k));
    return bytes;
}

/** What the host asks of one that is written down. */
export interface Written { readonly at: Vec3; readonly to: Vec3; readonly radius: number; readonly end: number; readonly ground: boolean; readonly passing: boolean; readonly keeps: boolean; readonly first: number; readonly rough: number; readonly hold: number; readonly deep: number; readonly ruin: boolean; readonly halls: boolean; readonly seed: number }
export function read(from: ArrayBuffer, index: number): Written {
    const i = new Int32Array(from, index * SHAPE_BYTES, WORDS), f = new Float32Array(from, index * SHAPE_BYTES, WORDS);
    const kind = i[KIND]!;
    return {
        at: [i[AT]! * STEP, i[AT + 1]! * STEP, i[AT + 2]! * STEP], to: [f[TO]!, f[TO + 1]!, f[TO + 2]!], radius: f[RADIUS]!, end: f[END]!,
        ground: (kind & 1) !== 0, passing: (kind & PASSING) !== 0, keeps: (kind & KEEPS) !== 0, first: i[FIRST]! & 255, rough: ((kind >> 8) & 255) / 255 * ROUGHEST, hold: (kind >>> 24) / 255, deep: 64 * fromHalf(i[FIRST]! >>> 16), ruin: (kind & RUIN) !== 0, halls: (kind & HALLS) !== 0, seed: i[SEED]! >>> 0,
    };
}

/** Those of the first `count` that come near a ball, in their order. All of them are gone through each time, so only what tells that is read of most. */
export function touching(from: ArrayBuffer, count: number, middle: Vec3, reach: number): Written[] {
    const i = new Int32Array(from), f = new Float32Array(from), found: Written[] = [];
    for (let n = 0; n < count; n++) {
        const o = n * WORDS, broad = Math.max(f[o + RADIUS]!, f[o + END]!) * (1 + ROUGHEST) + Math.hypot(f[o + TO]!, f[o + TO + 1]!, f[o + TO + 2]!);
        if (Math.hypot(i[o + AT]! * STEP - middle[0], i[o + AT + 1]! * STEP - middle[1], i[o + AT + 2]! * STEP - middle[2]) < reach + broad) found.push(read(from, n));
    }
    return found;
}

/** A ball round so many of them, from `from` on. */
export function ballRound(bytes: ArrayBuffer, from: number, to: number): { middle: Vec3; reach: number } {
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity], all: [Vec3, number][] = [];
    for (let n = from; n < to; n++) {
        const s = read(bytes, n), more = 1 + s.rough;
        for (const [p, r] of [[s.at, s.radius * more], [s.at.map((v, k) => v + s.to[k]!) as Vec3, s.end * more]] as [Vec3, number][]) {
            all.push([p, r]);
            p.forEach((v, k) => { low[k] = Math.min(low[k]!, v - r); high[k] = Math.max(high[k]!, v + r); });
        }
    }
    const middle = low.map((v, k) => (v + high[k]!) / 2) as Vec3;
    return { middle, reach: all.reduce((most, [p, r]) => Math.max(most, Math.hypot(p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]) + r), 0) };
}

/** Two rows of them, one behind the other. */
export function joined(a: ArrayBuffer, b: ArrayBuffer): ArrayBuffer {
    const all = new Uint8Array(a.byteLength + b.byteLength);
    all.set(new Uint8Array(a));
    all.set(new Uint8Array(b), a.byteLength);
    return all.buffer;
}
