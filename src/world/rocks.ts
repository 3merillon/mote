/**
 * WHY: the kinds of rock, as figures. What a hillside, a cliff and the stones at their foot look like follows from what they are made
 * of, and this is the one place that says so: colour, grain, how a rock splits, how it wears, what grows on it. All of it was chosen by
 * eye beside photographs. `rocks.wgsl` says what is made of each figure, `mote.rocks(...)` turns them while the page runs.
 */
import { Records, structLayout } from '../gpu/layout.ts';
import { shaderText } from '../gpu/programs.ts';

type Rgb = readonly [number, number, number];
type Range = readonly [number, number];
export interface Rock {
    /** Of its light and its dark parts, and where it has weathered. Linear light, as all colours here. */
    readonly light: Rgb; readonly dark: Rgb; readonly stain: Rgb;
    /** How much of the light and dark lies in grains; in beds, bands or whatever marks this rock has; and how far it is stained. */
    readonly speckle: number; readonly marks: number; readonly stained: number;
    /** What grows on it, 0 to 1: map lichen, pale crusts, orange ones. */
    readonly crust: Rgb;
    /** How dark its joints are. */
    readonly joints: number;
    /** Of a loose stone, from the most worn to the freshest: 2 is as round as an egg, 5 a worn block, 18 one with sharp edges and no more. */
    readonly edges: Range;
    /** How thick and how broad it is, of its length. */
    readonly thin: Range; readonly broad: Range;
    /** How deep broken faces cut into it, 0 to 1: from the most worn to the freshest. */
    readonly cut: Range;
    /** How far out of the level it may lie: 1 is 45 degrees. */
    readonly tilt: number;
    /** How many small stones it breaks into, and how many large ones, of the most there may be. */
    readonly small: number; readonly large: number;
    /** How the ground breaks where it is of this rock. */
    readonly breaks: Shape;
}
/** The pieces that broken rock is made of: `Shape`, blocks.wgsl. */
export interface Shape {
    /** How wide a mean piece is, in cells of its size: along the two families of joints that stand upright, and along the one that lies level. */
    readonly wide: Rgb;
    /** How far that one leans, along the other two, and how much each size of piece differs in it: 1 is 45 degrees. */
    readonly lean: Rgb;
    /** How many of the large blocks have fallen out of a face or stand out of it, 0 to 1, and how far each leans its own way: 0 as if laid by a mason, 0.6 as frost leaves them. */
    readonly gone: number; readonly fold: number;
    /** How far the face of a splinter stands out or lies back, in the same cells, and how far it leans at random. */
    readonly out: number; readonly tilt: number;
    /** How sharp its edges come out at the finer levels, 0 to 1; how many joints stand open; and how much of the rock is whole, more than 0, or less, less than 0. */
    readonly sharp: number; readonly crack: number; readonly calm: number;
    /** How much of it stands in columns a metre across, as thick lava does that has cooled slowly, 0 to 1. */
    readonly columns: number;
}

/** In the order of the constants in rocks.wgsl. */
export const ROCKS = {
    /** Grey to pinkish, speckled; rounded blocks that have come out of their joints, and few small stones. */
    granite: {
        light: [0.395, 0.366, 0.336], dark: [0.150, 0.143, 0.139], stain: [0.320, 0.230, 0.165], speckle: 0.75, marks: 0.25, stained: 0.30,
        crust: [0.55, 0.80, 0.05], joints: 0.62, edges: [3.2, 13.0], thin: [0.62, 0.92], broad: [0.72, 0.98], cut: [0.30, 0.80], tilt: 0.45, small: 0.65, large: 1.0,
        breaks: { wide: [5.6, 4.8, 3.8], lean: [0.10, 0.06, 0.12], gone: 0.25, fold: 0.55, out: 0.80, tilt: 0.10, sharp: 0.94, crack: 0.22, calm: 0.02, columns: 0 },
    },
    /** Black and white bands, folded. */
    gneiss: {
        light: [0.400, 0.388, 0.365], dark: [0.080, 0.080, 0.086], stain: [0.300, 0.200, 0.110], speckle: 0.30, marks: 0.95, stained: 0.25,
        crust: [0.55, 0.60, 0.05], joints: 0.50, edges: [4.0, 16.0], thin: [0.42, 0.72], broad: [0.62, 0.95], cut: [0.40, 0.90], tilt: 0.55, small: 0.8, large: 0.9,
        breaks: { wide: [5.6, 4.4, 2.4], lean: [0.45, 0.20, 0.12], gone: 0.25, fold: 0.55, out: 0.75, tilt: 0.10, sharp: 1.00, crack: 0.15, calm: 0.0, columns: 0 },
    },
    /** Thin plates, silvery grey to rusty, that lie every way. */
    slate: {
        light: [0.225, 0.238, 0.262], dark: [0.080, 0.085, 0.095], stain: [0.250, 0.155, 0.085], speckle: 0.15, marks: 0.80, stained: 0.45,
        crust: [0.45, 0.45, 0.05], joints: 0.45, edges: [8.0, 18.0], thin: [0.14, 0.30], broad: [0.50, 0.90], cut: [0.50, 0.95], tilt: 0.95, small: 1.0, large: 0.6,
        breaks: { wide: [8.0, 6.5, 2.0], lean: [1.55, 0.50, 0.05], gone: 0.25, fold: 0.35, out: 0.95, tilt: 0.03, sharp: 0.94, crack: 0.10, calm: -0.05, columns: 0 },
    },
    /** Pale, in clean beds, furrowed by rain. */
    limestone: {
        light: [0.540, 0.535, 0.505], dark: [0.270, 0.272, 0.265], stain: [0.390, 0.320, 0.215], speckle: 0.18, marks: 0.60, stained: 0.22,
        crust: [0.0, 0.60, 0.36], joints: 0.50, edges: [5.0, 18.0], thin: [0.50, 0.85], broad: [0.62, 0.95], cut: [0.50, 0.95], tilt: 0.60, small: 1.0, large: 0.7,
        breaks: { wide: [5.0, 4.2, 2.8], lean: [0.05, 0.03, 0.04], gone: 0.25, fold: 0.40, out: 0.80, tilt: 0.08, sharp: 1.00, crack: 0.20, calm: 0.0, columns: 0 },
    },
    /** Warm, in slanting layers as thin as a finger; slabs with worn edges. */
    sandstone: {
        light: [0.500, 0.355, 0.225], dark: [0.300, 0.165, 0.098], stain: [0.430, 0.290, 0.140], speckle: 0.20, marks: 0.70, stained: 0.35,
        crust: [0.25, 0.40, 0.20], joints: 0.50, edges: [3.4, 13.0], thin: [0.30, 0.62], broad: [0.66, 0.98], cut: [0.30, 0.80], tilt: 0.40, small: 0.7, large: 0.85,
        breaks: { wide: [7.0, 6.0, 2.6], lean: [0.06, -0.04, 0.05], gone: 0.20, fold: 0.40, out: 0.90, tilt: 0.06, sharp: 0.54, crack: 0.12, calm: 0.03, columns: 0 },
    },
    /** Dark; broken columns and sharp rubble. */
    basalt: {
        light: [0.125, 0.117, 0.110], dark: [0.038, 0.036, 0.037], stain: [0.175, 0.105, 0.062], speckle: 0.35, marks: 0.45, stained: 0.30,
        crust: [0.55, 0.45, 0.10], joints: 0.75, edges: [6.0, 18.0], thin: [0.55, 0.92], broad: [0.55, 0.95], cut: [0.50, 0.95], tilt: 0.85, small: 1.0, large: 0.9,
        breaks: { wide: [4.4, 4.0, 3.2], lean: [0.10, 0.08, 0.05], gone: 0.35, fold: 0.60, out: 0.80, tilt: 0.08, sharp: 1.00, crack: 0.30, calm: 0.0, columns: 0.6 },
    },
} as const satisfies Record<string, Rock>;
export type RockName = keyof typeof ROCKS;

/** Some of the figures of a kind, and of how it breaks. */
export type RockChange = Partial<Omit<Rock, 'breaks'>> & { readonly breaks?: Partial<Shape> };

/** What holds for all rocks. */
export interface RockRule {
    /** Where one province ends and the next begins: volcanoes, old mountain roots, folded beds, flat-lying sand. In the noise that
     * lays them out, which seldom leaves -0.8 to 0.8. */
    readonly borders: Rgb;
    /** How much lichen there is, of what each rock bears. */
    readonly lichen: number;
    /** How much of the loose stones on gentle mountain ground came from afar, carried by ice. */
    readonly carried: number;
    /** How much soil and sand take on of the rock below. */
    readonly taint: number;
    /** How far things that share the ground lie apart, turf in tussocks and rock in pieces: 0 is an even veil. And how far lines between rocks are bent. */
    readonly frayed: number;
    /** How grey rock has gone where it lies open to the sky, 0 to 1. */
    readonly patina: number;
    /** How many of the large stones lie under the soil where the ground is neither rocky nor sandy, 0 to 1: in the meadows of the plains. */
    readonly buried: number;
    /** How far loose rock runs down slopes, in tongues over what lies below: 0 not at all. */
    readonly runs: number;
    /** How much of the ground at the foot of steep mountainsides, and in their gullies, is fans of rubble: 0 is none. */
    readonly fans: number;
    /** How far turf closes, and how many of the stones lie under the soil, where the land is gentle and moist: 0, a meadow there is as bare and as stony as any other ground. */
    readonly meadows: number;
    /** How much of flat desert is dried mud, cracked into plates: 1 is a fifth of it, 0 none. */
    readonly pans: number;
    /** How much shows of the broken pieces that lie between outcrops, 0 to 1: 0 is a smooth tint there. */
    readonly gravel: number;
    /** How far the blocks of broken rock stand out and lie back, and how deep the joints between them are: 1 as it is, 0 smooth. The ground is made again. */
    readonly breaks: number;
    /** The large shape of mountainsides, 1 as it is and 0 none: how far hard beds stand up as walls over the benches; how deep the gullies are that run down through them; and how far the piers of one wall stand forward and lie
     * back. The low walls of hills go with the first and the last. The ground is made again. */
    readonly bands: number; readonly gullies: number; readonly piers: number;
    /** How high the wind has piled its ripples in sand, 1 as it is, 0 not at all. The ground is made again. */
    readonly ripples: number;
}
export const ROCK_RULE: RockRule = { borders: [-0.25, 0.02, 0.27], lichen: 1, carried: 0.35, taint: 0.45, frayed: 1, patina: 0.45, buried: 0.7, runs: 1, fans: 1, pans: 1, gravel: 1, breaks: 1, ripples: 1, meadows: 1, bands: 1, gullies: 1, piers: 1 };

const STEP_WIDE = 1.5;          // cells
/** All of it as rocks.wgsl's `Rocks` has it. */
export function rockFigures(rule: RockRule, rocks: Readonly<Record<string, Rock>>): Uint8Array<ArrayBuffer> {
    const all = Object.values(rocks), blocks = shaderText('blocks');
    const head = new Records(structLayout(blocks, 'RockRule')), shapes = new Records(structLayout(blocks, 'Shape'), all.length);
    for (const [name, value] of Object.entries(rule)) head.set(name, value as number | readonly number[]);
    const each = new Records(structLayout(shaderText('rocks'), 'Rock'), all.length);
    all.forEach(({ breaks, ...rock }, i) => {
        for (const [name, value] of Object.entries(breaks)) shapes.set(name, value as number | readonly number[], i);
        // What follows from `wide`: the largest size has cells of 2^18 of the units that joints are counted in, and the grid of pieces is a little coarser than those, for where rock is whole few lines should cross it.
        const piece = breaks.wide.map((w) => 1.1 * w), bits = piece.map((w) => Math.ceil(Math.log2(w * 2 ** 18)));
        shapes.set('piece', piece, i); shapes.set('mean', Math.cbrt(piece[0]! * piece[1]! * piece[2]!), i);
        shapes.set('fit', piece.map((w, k) => 2 ** bits[k]! / (w * 2 ** 18)), i); shapes.set('bits', bits[0]! | bits[1]! << 8 | bits[2]! << 16, i);
        // Blocks: 1, 2 or 4 steps wide, each step a little more than a cell, for that is as far as one level can move the ground. Never less: the plates of slate were a cell thick, too thin to be held by the lattice from
        // one level to the next, and what had broken off hung in the air.
        const per = breaks.wide.map((w) => Math.max(Math.round(Math.log2(w / STEP_WIDE)), 0)), step = breaks.wide.map((w, k) => w / 2 ** per[k]!), stepBits = step.map((w) => Math.ceil(Math.log2(w * 2 ** 18)));
        shapes.set('step', step, i); shapes.set('step_fit', step.map((w, k) => 2 ** stepBits[k]! / (w * 2 ** 18)), i);
        shapes.set('step_bits', stepBits[0]! | stepBits[1]! << 8 | stepBits[2]! << 16, i); shapes.set('per', per[0]! | per[1]! << 8 | per[2]! << 16, i);
        for (const [name, value] of Object.entries(rock)) each.set(name, value as number | readonly number[], i);
    });
    const parts = [head, shapes, each].map((r) => new Uint8Array(r.bytes)), bytes = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
    let at = 0;
    for (const p of parts) { bytes.set(p, at); at += p.length; }
    return bytes;
}
