/**
 * WHY: how rough a wind makes the sea, in numbers one can hold against what was measured. open-start.wgsl draws the waves themselves
 * from the same laws; here they are only added up: how high the waves stand, and how steep they are down to a given length. Whatever
 * is too short to draw must still roughen the mirror, or the far sea shines like glass.
 */
const G = 9.81;

export interface Weather {
    /** Metres a second, ten metres up. */
    readonly wind: number;
    /** Metres of water it has blown over. */
    readonly fetch: number;
    /** Significant height and length of the waves come from far away, metres. */
    readonly swell: number;
    readonly swellLength: number;
}

const peaked = (w: number, top: number, peaking: number): number =>
    Math.exp(-1.25 * (top / w) ** 4) * peaking ** Math.exp(-((w - top) ** 2) / (2 * ((w <= top ? 0.07 : 0.09) * top) ** 2)) / w ** 5;

/** Energy at one frequency (radians a second), m²s: JONSWAP, no further grown than Pierson and Moskowitz found. */
export function energyAt(w: number, { wind, fetch, swell, swellLength }: Weather): number {
    let e = 0;
    if (wind > 0.1) {
        const run = Math.min(G * fetch / wind ** 2, 22000);
        e += 0.076 * run ** -0.22 * G * G * peaked(w, 22 * G / wind * run ** -0.33, 3.3);
    }
    if (swell > 0) {
        const top = Math.sqrt(G * 2 * Math.PI / swellLength);
        e += swell ** 2 / 16 * top ** 4 / 0.409 * peaked(w, top, 6);
    }
    return e;
}

/** Variance of the height (m²) and of the slope, of all waves between two lengths (metres). */
export function between(weather: Weather, longest: number, shortest: number): { height: number; slope: number } {
    const from = Math.log(Math.sqrt(G * 2 * Math.PI / longest)), to = Math.log(Math.sqrt(G * 2 * Math.PI / shortest));
    const steps = 600, step = (to - from) / steps;
    let height = 0, slope = 0;
    for (let i = 0; i < steps; i++) {
        const w = Math.exp(from + (i + 0.5) * step);
        const part = energyAt(w, weather) * w * step;
        height += part;
        slope += part * (w * w / G) ** 2;
    }
    return { height, slope };
}

/** The share of the sea that is white under a wind (Monahan and O'Muircheartaigh, 1980). */
export const whiteShare = (wind: number): number => Math.min(0.2, 3.84e-6 * wind ** 3.41);

/** How many deviations above the mean leave a share `p` of a bell curve beyond them (Abramowitz and Stegun 26.2.23). */
export function beyond(p: number): number {
    const t = Math.sqrt(-2 * Math.log(Math.min(0.5, Math.max(1e-9, p))));
    return t - (2.515517 + t * (0.802853 + t * 0.010328)) / (1 + t * (1.432788 + t * (0.189269 + t * 0.001308)));
}

/** Variance of the slope of a real sea, down to its smallest ripple, seen in the glitter of the sun from the air (Cox and Munk, 1954). */
export const coxMunk = (wind: number): number => 0.003 + 0.00512 * wind;
