/** WHY: how each kind of ground gives way: how far a foot sinks into it, how much of what it presses down comes up again
 * at the rim and how much is packed for good, how steep a cut stands, and what water does to all three. The shader
 * says which kind lies underfoot (`soil_at` in grounds.wgsl), by its place in this list, counted from 1. */

/** The lever: what a ground is set to, after changing what is given. Only numbers of the same shape are taken. */
export function soil(name: string, change: Partial<Record<keyof Soil, number | Wet>> = {}): Soil | undefined {
    const found = SOILS.find((s) => s.name === name);
    const sound = (v: unknown): boolean => Number.isFinite(v) && Number(v) >= 0;
    if (found) {
        const now = found as unknown as Record<string, unknown>;
        for (const [key, value] of Object.entries(change)) {
            if (Array.isArray(now[key]) ? Array.isArray(value) && value.length === 2 && value.every(sound) : typeof now[key] === 'number' && sound(value)) { now[key] = value; }
        }
    }
    return found && { ...found };
}

/** Two numbers: dry, and soaked. */
type Wet = readonly [number, number];
export interface Soil {
    readonly name: string;
    /** Metres that a foot sinks at its heaviest point. */
    readonly sink: Wet;
    /** Feet pack it no deeper than this, metres: each step after the first finds firmer ground. */
    readonly pack: number;
    /** Share of the volume pressed down that is pushed up around the foot. The rest is squeezed out of the pores. */
    readonly rim: Wet;
    /** Slope that a cut or a pile holds. */
    readonly repose: Wet;
    /** 1: a print as round as the foot. More: flatter below, with a sharper edge. */
    readonly crisp: number;
    /** Metres above the water where it is dry, and how damp it is even there. */
    readonly dries: number; readonly damp: number;
    /** Light lost where it is pressed, and how rough it is there. */
    readonly dark: number; readonly rough: number;
}

export const SOILS: readonly Soil[] = [
    // The beach, as it always was. Water fills its pores and holds the grains together.
    { name: 'sand', sink: [0.016, 0.012], pack: Infinity, rim: [0.19, 0.30], repose: [0.64, 0.96], crisp: 1, dries: 0.625, damp: 0, dark: 0.40, rough: 0.57 },
    // Round grains laid down by wind: loose, deep, and never still at the rim.
    { name: 'dune sand', sink: [0.030, 0.014], pack: 0.09, rim: [0.42, 0.30], repose: [0.58, 0.96], crisp: 1, dries: 0.625, damp: 0, dark: 0.24, rough: 0.80 },
    // Sharp grains that lock.
    { name: 'black sand', sink: [0.021, 0.013], pack: 0.07, rim: [0.22, 0.30], repose: [0.74, 1.02], crisp: 1.1, dries: 0.625, damp: 0, dark: 0.34, rough: 0.50 },
    // Mostly air: nearly all of it packs, and what is left stands like a wall.
    { name: 'snow', sink: [0.070, 0.045], pack: 0.13, rim: [0.05, 0.12], repose: [2.10, 1.10], crisp: 2.4, dries: 0.625, damp: 0, dark: 0.13, rough: 0.55 },
    // Hard as a tile when dry. Wet, no air is left in it to give way, so most of it comes up between the toes.
    { name: 'clay', sink: [0.002, 0.034], pack: 0.06, rim: [0.10, 0.60], repose: [2.40, 1.30], crisp: 1.7, dries: 1.2, damp: 0, dark: 0.22, rough: 0.42 },
    // Roots hold it together, and it springs back.
    { name: 'damp soil', sink: [0.005, 0.017], pack: 0.03, rim: [0.08, 0.30], repose: [1.30, 1.00], crisp: 1.2, dries: 1.6, damp: 0.35, dark: 0.30, rough: 0.72 },
];
export const mix = (pair: Wet, wet: number): number => pair[0] + (pair[1] - pair[0]) * wet;
/** 0 to 1, at a height above the water. */
export const wetness = (soil: Soil, high: number): number => Math.min(1, Math.max(soil.damp, 1.1 - high / soil.dries));
