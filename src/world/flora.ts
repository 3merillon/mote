/**
 * WHY: which plant is allowed where, said once and in numbers one can look up. Ecologists sort the living world by warmth and rain
 * (Whittaker's diagram of biomes), so each kind has its span of mean yearly temperature and rainfall, how much shade
 * it bears and whether it wants its feet wet. A place knows its own climate (`climate_at` in flora.wgsl) and only those that would grow there
 * are asked. Whatever world the climate comes from, the rules stay.
 *
 * Sizes are those of the real plants, in metres.
 */
export type Form = 'disc' | 'cup' | 'umbel' | 'spike' | 'ball' | 'fern' | 'shrub';
export const FORMS: readonly Form[] = ['disc', 'cup', 'umbel', 'spike', 'ball', 'fern', 'shrub'];

export interface Kind {
    readonly name: string;
    readonly form: Form;
    /** Mean temperature of the year, degrees, and rain in a year, mm: from and to. */
    readonly warm: readonly [number, number];
    readonly rain: readonly [number, number];
    /** Under how closed a wood: 0 open land, 1 no sky left. */
    readonly shade: readonly [number, number];
    /** 0: keeps away from the waterside. 1: grows only there. */
    readonly wet: number;
    /** How common it is among those that could grow. */
    readonly share: number;
    readonly high: number;
    /** Width of a shrub for its height; for the rest how far its stalks spread. */
    readonly wide: number;
    /** Stalks of a herb, fronds of a fern, or how many flowers a spray of a bush has room for. */
    readonly stalks: number;
    /** Length of a leaf of a bush. */
    readonly blade?: number;
    /** Radius of a flower, how many petals, and the colours of petals, heart and leaf. */
    readonly head: number;
    readonly petals: number;
    readonly petal: readonly [number, number, number];
    readonly heart: readonly [number, number, number];
    readonly leaf: readonly [number, number, number];
}

const green = [0.080, 0.128, 0.042] as const, deep = [0.044, 0.078, 0.030] as const, olive = [0.130, 0.134, 0.055] as const;
const white = [0.78, 0.78, 0.74] as const, yellow = [0.80, 0.52, 0.02] as const, black = [0.02, 0.015, 0.02] as const;

export const KINDS: readonly Kind[] = [
    // Meadows of the cool, wet middle latitudes.
    { name: 'oxeye daisy', form: 'disc', warm: [3, 16], rain: [500, 1700], shade: [0, 0.45], wet: 0.2, share: 1.0, high: 0.50, wide: 0.9, stalks: 7, head: 0.024, petals: 17, petal: white, heart: [0.78, 0.44, 0.015], leaf: green },
    { name: 'meadow buttercup', form: 'cup', warm: [1, 14], rain: [600, 2200], shade: [0, 0.4], wet: 0.5, share: 1.0, high: 0.45, wide: 1.0, stalks: 7, head: 0.0135, petals: 5, petal: [0.85, 0.60, 0.01], heart: [0.55, 0.45, 0.03], leaf: green },
    { name: 'common poppy', form: 'cup', warm: [8, 18], rain: [350, 950], shade: [0, 0.15], wet: 0, share: 0.6, high: 0.50, wide: 0.9, stalks: 5, head: 0.040, petals: 4, petal: [0.62, 0.022, 0.010], heart: black, leaf: green },
    { name: 'cornflower', form: 'disc', warm: [6, 17], rain: [400, 1000], shade: [0, 0.2], wet: 0, share: 0.6, high: 0.55, wide: 0.8, stalks: 6, head: 0.019, petals: 9, petal: [0.055, 0.105, 0.66], heart: [0.10, 0.03, 0.30], leaf: [0.090, 0.140, 0.075] },
    { name: 'dandelion', form: 'disc', warm: [-1, 17], rain: [450, 1900], shade: [0, 0.4], wet: 0.2, share: 0.8, high: 0.20, wide: 0.8, stalks: 6, head: 0.020, petals: 24, petal: yellow, heart: [0.74, 0.40, 0.01], leaf: green },
    { name: 'red campion', form: 'cup', warm: [3, 14], rain: [650, 2200], shade: [0.1, 0.8], wet: 0.4, share: 0.7, high: 0.55, wide: 1.0, stalks: 7, head: 0.012, petals: 5, petal: [0.62, 0.085, 0.32], heart: [0.70, 0.50, 0.55], leaf: green },
    { name: 'cow parsley', form: 'umbel', warm: [3, 13], rain: [600, 1800], shade: [0.1, 0.75], wet: 0.4, share: 0.7, high: 0.85, wide: 1.1, stalks: 5, head: 0.045, petals: 5, petal: white, heart: white, leaf: green },
    { name: 'lupin', form: 'spike', warm: [0, 12], rain: [450, 1500], shade: [0, 0.4], wet: 0.3, share: 0.5, high: 0.65, wide: 0.8, stalks: 5, head: 0.025, petals: 9, petal: [0.135, 0.075, 0.38], heart: [0.45, 0.30, 0.62], leaf: green },
    // Under the trees.
    { name: 'bluebell', form: 'spike', warm: [6, 13], rain: [700, 1900], shade: [0.35, 1], wet: 0.2, share: 1.1, high: 0.32, wide: 0.9, stalks: 7, head: 0.018, petals: 5, petal: [0.17, 0.13, 0.60], heart: [0.25, 0.20, 0.64], leaf: deep },
    { name: 'bracken and wood fern', form: 'fern', warm: [2, 31], rain: [750, 4000], shade: [0.3, 1], wet: 0.4, share: 2.0, high: 0.72, wide: 1.3, stalks: 10, head: 0.09, petals: 0, petal: green, heart: green, leaf: [0.074, 0.112, 0.034] },
    // Cold land.
    { name: 'cotton grass', form: 'ball', warm: [-14, 4], rain: [150, 1500], shade: [0, 0.3], wet: 0.6, share: 1.2, high: 0.28, wide: 0.9, stalks: 7, head: 0.017, petals: 0, petal: [0.80, 0.79, 0.75], heart: white, leaf: olive },
    { name: 'arctic poppy', form: 'cup', warm: [-16, 2], rain: [80, 900], shade: [0, 0.1], wet: 0.1, share: 0.8, high: 0.16, wide: 0.8, stalks: 6, head: 0.018, petals: 4, petal: [0.80, 0.66, 0.14], heart: [0.35, 0.40, 0.05], leaf: olive },
    { name: 'moss campion', form: 'shrub', warm: [-16, 3], rain: [80, 1500], shade: [0, 0.1], wet: 0.1, share: 0.7, high: 0.07, wide: 4.0, stalks: 45, head: 0.0065, blade: 0.011, petals: 5, petal: [0.58, 0.11, 0.33], heart: white, leaf: [0.066, 0.100, 0.038] },
    { name: 'dwarf birch', form: 'shrub', warm: [-10, 3], rain: [200, 1200], shade: [0, 0.6], wet: 0.4, share: 1.0, high: 0.42, wide: 1.8, stalks: 0, head: 0, blade: 0.022, petals: 0, petal: green, heart: green, leaf: [0.085, 0.080, 0.024] },
    { name: 'heather', form: 'shrub', warm: [1, 11], rain: [700, 2800], shade: [0, 0.35], wet: 0.2, share: 0.8, high: 0.38, wide: 1.9, stalks: 130, head: 0.006, blade: 0.016, petals: 5, petal: [0.36, 0.10, 0.34], heart: [0.42, 0.17, 0.40], leaf: [0.050, 0.075, 0.034] },
    // The waterside.
    { name: 'purple loosestrife', form: 'spike', warm: [4, 19], rain: [300, 3000], shade: [0, 0.4], wet: 1, share: 0.8, high: 1.05, wide: 0.5, stalks: 4, head: 0.017, petals: 15, petal: [0.22, 0.046, 0.18], heart: [0.31, 0.10, 0.26], leaf: green },
    { name: 'yellow flag', form: 'cup', warm: [6, 19], rain: [300, 3000], shade: [0, 0.6], wet: 1, share: 1.0, high: 0.90, wide: 0.5, stalks: 5, head: 0.040, petals: 3, petal: [0.84, 0.62, 0.03], heart: [0.45, 0.22, 0.02], leaf: green },
    // Shrubs of the mild coast, the dry steppe, the savanna and the wet tropics.
    { name: 'gorse', form: 'shrub', warm: [6, 15], rain: [550, 1700], shade: [0, 0.3], wet: 0, share: 0.8, high: 1.15, wide: 1.2, stalks: 60, head: 0.012, blade: 0.03, petals: 5, petal: [0.82, 0.52, 0.01], heart: yellow, leaf: [0.044, 0.068, 0.026] },
    { name: 'hawthorn', form: 'shrub', warm: [4, 15], rain: [450, 1700], shade: [0, 0.7], wet: 0.2, share: 0.7, high: 1.60, wide: 1.0, stalks: 30, head: 0.011, blade: 0.045, petals: 5, petal: white, heart: white, leaf: [0.050, 0.080, 0.027]},
    { name: 'sagebrush', form: 'shrub', warm: [2, 19], rain: [90, 430], shade: [0, 0.2], wet: 0, share: 1.2, high: 0.85, wide: 1.2, stalks: 0, head: 0, blade: 0.032, petals: 0, petal: green, heart: green, leaf: [0.150, 0.158, 0.105] },
    { name: 'raisin bush', form: 'shrub', warm: [18, 32], rain: [220, 1000], shade: [0, 0.5], wet: 0, share: 0.8, high: 1.35, wide: 1.2, stalks: 0, head: 0, blade: 0.055, petals: 0, petal: green, heart: green, leaf: [0.078, 0.092, 0.042] },
    { name: 'savanna daisy', form: 'disc', warm: [18, 30], rain: [350, 1200], shade: [0, 0.4], wet: 0.1, share: 0.5, high: 0.45, wide: 0.9, stalks: 6, head: 0.022, petals: 8, petal: [0.82, 0.40, 0.01], heart: [0.30, 0.10, 0.01], leaf: olive },
    { name: 'hibiscus', form: 'shrub', warm: [20, 32], rain: [1100, 5000], shade: [0, 0.7], wet: 0.2, share: 0.9, high: 1.70, wide: 1.0, stalks: 1.1, head: 0.052, blade: 0.075, petals: 5, petal: [0.70, 0.045, 0.025], heart: [0.28, 0.01, 0.01], leaf: [0.044, 0.074, 0.025] },
];
