/**
 * WHY: the weather at a place follows its position and the hour. Rain darkens the ground and new snow whitens it.
 * Keep track of wetness and snowfall separately so both can fade when the weather changes.
 *
 * All of it hangs on the pressure of the air, a pattern of highs and lows that drifts over the world. The wind blows round them, the other way round in the south, on top
 * of what blows there on most days: trade winds towards the middle of the world, west winds further off, east winds near its ends. In a low there are clouds, and in a deep one
 * it rains, or snows where it is cold.
 *
 * It runs by itself, or stands as somebody chose it: one of `NAMED`, or single figures of it (`mote.weather`).
 */
import type { Vec3 } from '../camera.ts';
import { RADIUS } from './ground.ts';

/** What the weather is like at a place. */
export interface Sky {
    /** Wind speed in metres a second, and the compass bearing it blows to, degrees. */
    speed: number; bearing: number;
    /** How much gusts and lulls add to that and take from it: 0 blows evenly, 1 as on most days, more behind a front. */
    gusts: number;
    /** How much of the sky is under cloud, how hard it rains and how hard it snows: 0 to 1. Nothing draws clouds and what falls yet; snow that has come down lies (`fallen`). */
    cloud: number; rain: number; snowfall: number;
    /** By how many degrees it is colder than that time of year has it there; less than 0, warmer. */
    cold: number;
}
const DAY: Sky = { speed: 5, bearing: 65, gusts: 1, cloud: 0.3, rain: 0, snowfall: 0, cold: 0 };
export const NAMED: Readonly<Record<string, Partial<Sky>>> = {
    still: { speed: 0, gusts: 0, cloud: 0.1, rain: 0, snowfall: 0, cold: 0 },
    calm: { speed: 1.4, gusts: 0.8, cloud: 0.15, rain: 0, snowfall: 0, cold: 0 },
    breeze: { speed: 5, gusts: 1, cloud: 0.3, rain: 0, snowfall: 0, cold: 0 },
    fresh: { speed: 9, gusts: 1, cloud: 0.5, rain: 0, snowfall: 0, cold: 1 },
    gale: { speed: 17, gusts: 1.1, cloud: 0.8, rain: 0, snowfall: 0, cold: 3 },
    storm: { speed: 25, gusts: 1.25, cloud: 1, rain: 0.9, snowfall: 0, cold: 4 },
    overcast: { speed: 3.5, gusts: 0.7, cloud: 1, rain: 0, snowfall: 0, cold: 2 },
    rain: { speed: 5.5, gusts: 0.9, cloud: 1, rain: 0.6, snowfall: 0, cold: 3 },
    snow: { speed: 2.5, gusts: 0.7, cloud: 1, rain: 0, snowfall: 0.6, cold: 8 },
    blizzard: { speed: 18, gusts: 1.2, cloud: 1, rain: 0, snowfall: 1, cold: 12 },
};

const HOUR = 3600, PACE = 12;               // seconds; and hours of weather that go by in one of ours
const BEGINS = 31;                          // the hour the first weather is of: a day most would call fine
const HIGHS = 0.36, FRONTS = 0.055;         // how far apart highs and lows are, and the smaller waves on them, in radii of the world: 2300 and 350 km
const COMES = 0.006;                        // radians an hour they come round from the west
const MOST = 26;                            // metres a second by itself
const LAYS = 0.0035, GOES = 0.005;          // metres of snow in one of our seconds: from the hardest snowfall there is, and thawing once it is over. As fast as hours of weather go by here
const DEEPEST = 0.5;                        // and no more than that
const WETS = 1 / 12, DRIES = 1 / 150;       // of the way from dry to wet through in one of our seconds: in the hardest rain, and once it is over

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const step = (from: number, to: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t); };
/** -1 to 1, one number for each corner of a lattice. */
function corner(x: number, y: number, z: number, seed: number): number {
    let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(seed, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return ((h ^ (h >>> 15)) >>> 0) / 2147483647.5 - 1;
}
function noise(p: Vec3, seed: number): number {
    const i = p.map(Math.floor), f = p.map((v, k) => { const t = v - i[k]!; return t * t * (3 - 2 * t); });
    let sum = 0;
    for (let c = 0; c < 8; c++) {
        const on = [c & 1, (c >> 1) & 1, c >> 2] as const;
        sum += corner(i[0]! + on[0], i[1]! + on[1], i[2]! + on[2], seed) * on.reduce((w, one, k) => w * (one ? f[k]! : 1 - f[k]!), 1);
    }
    return sum;
}
/** What drifts over the world: seen from the ground it comes from the west, and as the lattice also moves through the world it is never the same again. */
function drifting(up: Vec3, hours: number, wide: number, seed: number): number {
    const a = COMES * hours, c = Math.cos(a), s = Math.sin(a);
    return noise([(up[0] * c - up[2] * s) / wide, up[1] / wide + 0.021 * hours, (up[0] * s + up[2] * c) / wide], seed);
}
const pressure = (up: Vec3, hours: number): number => 0.8 * drifting(up, hours, HIGHS, 1) + 0.13 * drifting(up, hours, FRONTS, 2);

/** The weather of a place that nobody has chosen. `up`: the place, as a direction from the middle of the world; `warm`: degrees it has there on an ordinary day. */
export function skyAt(up: Vec3, hours: number, warm: number): Sky {
    const lat = Math.asin(Math.max(-1, Math.min(1, up[1]))), flat = Math.max(Math.hypot(up[0], up[2]), 1e-6), side = Math.max(-1, Math.min(1, lat / 0.2));
    const east: Vec3 = [up[2] / flat, 0, -up[0] / flat], north: Vec3 = [-up[1] * up[0] / flat, flat, -up[1] * up[2] / flat], by = 0.006;
    const at = (e: number, n: number): number => pressure(up.map((v, k) => v + e * east[k]! + n * north[k]!) as Vec3, hours);
    const here = at(0, 0), up_east = (at(by, 0) - at(-by, 0)) / (2 * by), up_north = (at(0, by) - at(0, -by)) / (2 * by);
    // Round a low against the clock in the north, with it in the south; and right on the middle of the world straight into it.
    const e = -3.6 * Math.cos(3.6 * lat) - 1.35 * (side * up_north + 0.35 * up_east), n = -1.8 * Math.sin(7.2 * lat) + 1.35 * (side * up_east - 0.35 * up_north);
    const low = step(0.1, -0.55, here), wild = drifting(up, 1.7 * hours, FRONTS, 3);
    // It never dies down altogether by itself, and seldom blows hard but in a deep low.
    const speed = Math.min(Math.hypot(1.6, 1.25 * Math.pow(Math.hypot(e, n), 0.92) * mix(0.85, 1.9, low * low)), MOST);
    const cloud = step(-0.55, 0.75, 0.9 * wild - 1.5 * here), cold = 5 * drifting(up, hours, HIGHS, 4) + 3 * low;
    const falls = step(0.8, 1, cloud) * mix(0.35, 1, low), snows = step(2.5, -1.5, warm - cold);
    return { speed, bearing: (Math.atan2(e, n) * 180 / Math.PI + 360) % 360, gusts: mix(0.75, 1.25, step(-0.6, 0.6, wild)), cloud, rain: falls * (1 - snows), snowfall: falls * snows, cold };
}
/** Degrees an ordinary day has there: less far from the middle of the world, in winter and high up. `year`: 0 to 1 from midwinter to midwinter as the north has it. */
export function warmth(up: Vec3, high: number, year: number): number {
    const lat = Math.abs(up[1]);
    return 28 - 46 * lat * lat - 13 * lat * Math.cos(2 * Math.PI * (year - 0.05 + (up[1] < 0 ? 0.5 : 0))) - 0.0062 * Math.max(high, 0);
}

type Chosen = { [name in keyof Sky]?: number };
export class Weather {
    /** Hours of weather in one of ours. */
    private pace = PACE;
    private hours = BEGINS;
    private seconds = 0;
    private chosen: Chosen = {};
    private called = 'own';
    private lies = 0;
    private soaked = 0;
    /** One of `NAMED`, 'own' while it runs by itself, or 'as chosen'. */
    get name(): string { return this.called; }
    /**
     * Metres of snow that it has brought, for `snow.fallen` (snow.ts). That is one figure for the whole world, so only snowfall that somebody has chosen counts. By itself it snows in one place, and the desert on the other side would be white with it.
     */
    get fallen(): number { return this.lies; }
    /**
     * How wet the open ground is, 0 to 1, for `Renderer.rained`. As with snow only rain that somebody has chosen counts, for as long as nothing draws rain by itself: nobody would know
     * why the ground turns dark.
     */
    get wet(): number { return this.soaked; }
    /** What it is now, where it was last asked for. */
    now: Sky = { ...DAY };

    /** Asked once a frame. `seconds`: of any clock that runs evenly; `eye`: from the middle of the world, metres; `year`: the date, 0 to 1. */
    at(seconds: number, eye: Vec3, year = 0.5, level = RADIUS): Sky {
        const went = Math.max(0, Math.min(seconds - this.seconds, HOUR)), falls = this.chosen.snowfall ?? 0, rain = this.chosen.rain ?? 0;
        this.hours += went * this.pace / HOUR;
        this.lies = Math.max(0, Math.min(DEEPEST, this.lies + Math.min(went, 1) * (falls > 0 ? falls * LAYS : -GOES)));
        // A drizzle never soaks it: how wet it gets hangs on how hard it rains.
        const wetted = Math.min(1, 1.4 * rain), a = Math.min(went, 1);
        this.soaked = wetted > this.soaked ? Math.min(wetted, this.soaked + a * WETS * (0.3 + 0.7 * rain)) : Math.max(wetted, this.soaked - a * DRIES);
        this.seconds = seconds;
        const away = Math.hypot(...eye) || 1, up = eye.map((v) => v / away) as Vec3;
        return this.now = { ...skyAt(up, this.hours, warmth(up, away - level, year)), ...this.chosen };
    }
    /** Only the wind: metres a second, the compass bearing it blows to, degrees, and how gusty it is. What is no number stays as it is; without any this only tells. */
    blow(wanted: Partial<Record<'speed' | 'bearing' | 'gusts', number | undefined>>): { speed: number; bearing: number; gusts: number } {
        this.set(Object.fromEntries(Object.entries(wanted).filter(([, v]) => Number.isFinite(v))));
        const { speed, bearing, gusts } = this.now;
        return { speed, bearing, gusts };
    }
    /**
     * By name, one of `NAMED`, or 'own' to let it run by itself again; or single figures: { speed: 8, cloud: 1 }, and { speed: undefined } leaves that one to itself.
     * `pace`: hours of weather in one of ours. With nothing it only tells.
     */
    set(what?: string | (Chosen & { pace?: number })): Readonly<Record<string, unknown>> | string {
        if (typeof what === 'string') {
            const named = NAMED[what];
            if (!named && what !== 'own') return `There are own, ${Object.keys(NAMED).join(', ')}`;
            this.chosen = { ...named };
            this.called = what;
        } else if (what) {
            const { pace, ...figures } = what;
            if (pace !== undefined && pace >= 0) this.pace = pace;
            for (const [name, value] of Object.entries(figures) as [keyof Sky, number | undefined][]) {
                if (!(name in DAY)) return `There are ${Object.keys(DAY).join(', ')} and pace`;
                if (value === undefined) delete this.chosen[name];
                else if (Number.isFinite(value)) this.chosen[name] = name === 'speed' ? Math.max(0, Math.min(35, value)) : name === 'gusts' ? Math.max(0, value) : value;
            }
            if (Object.keys(figures).length) this.called = Object.keys(this.chosen).length ? 'as chosen' : 'own';
        }
        this.now = { ...this.now, ...this.chosen };
        return { ...this.now, name: this.called, pace: this.pace, hour: this.hours };
    }
}
