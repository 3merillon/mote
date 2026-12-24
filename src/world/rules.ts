/**
 * WHY: what may grow and lie where, said once, in numbers one can look up: the warmth of a place over the year and in its warmest month,
 * in degrees at the height it lies, and its rain in millimetres. Ecologists sort the living world by just these (Whittaker's diagram).
 * Nothing says "this is the Amazon": a place has 28 degrees and plenty of rain, and what bears that is there. Flowers, ferns and bushes have
 * rows of their own in flora.ts, asked by the same numbers. The table is written out for the card as `climate_of` and its kin (biome.wgsl).
 *
 * Rain is counted as far as plants feel it: 1,500 and more is all one, and in cold land, where little dries up, less goes a long way.
 * So the taiga counts as wet with 400 mm. `scripts/earth.py` works that out (Koeppen's measure of dryness).
 */
import { placeOf } from './earth.ts';

type Span = readonly [number, number];

/** From the first number to the second a thing comes in; so [12, 8.5] goes out as it grows warmer. */
export const RULES = {
    /** Trees need more rain where it is cool: there grass wins on what still feeds a savanna's thorn trees. */
    treesHot: [334, 1155] as Span,
    treesCool: [830, 1230] as Span,
    /** Between these the year counts as cool or hot. */
    cool: [10, 20] as Span,
    /** The tree line: no wood where the warmest month stays below ten degrees, in the north as on a mountain. */
    treesSummer: [8.5, 12] as Span,
    /** Closed forest without a gap, tall and dark below: hot all year, and rain in nearly every month. */
    closedWarm: [19, 22] as Span,
    closedRain: [1090, 1260] as Span,
    /** How little of the grass is left below it. */
    closedGrass: 0.10,
    /** Grass thins out into desert, and ends below the snow. */
    grassRain: [146, 521] as Span,
    grassSummer: [0.5, 5] as Span,
    /** Needles instead of leaves: none at the first, needles alone at the second. */
    needles: [14, 0.4] as Span,
};

export interface Soil {
    readonly name: string;
    /** Warmth of the year and rain, from and to. Without them it lies only `at` its place. */
    readonly warm: Span;
    readonly rain: Span;
    /** Dry and in the sun, in linear light. */
    readonly colour: readonly [number, number, number];
    /** Degrees north and east, and kilometres: ground that its climate does not tell. */
    readonly at?: readonly [number, number, number];
}

/** What shows where nothing covers it. Colours from photographs; the names are what a farmer would say, with a soil scientist's behind them. */
export const SOILS: readonly Soil[] = [
    { name: 'red earth of the wet tropics (ferralsol)', warm: [19, 45], rain: [930, 1600], colour: [0.290, 0.105, 0.046] },
    { name: 'red-brown earth of the savanna (lixisol)', warm: [17, 45], rain: [420, 930], colour: [0.300, 0.158, 0.078] },
    { name: 'hot desert', warm: [17, 45], rain: [0, 420], colour: [0.500, 0.330, 0.175] },
    { name: 'black earth of the grasslands (chernozem)', warm: [2, 17], rain: [720, 1190], colour: [0.066, 0.047, 0.034] },
    { name: 'chestnut earth of the dry steppe (kastanozem)', warm: [2, 17], rain: [420, 720], colour: [0.235, 0.160, 0.092] },
    { name: 'cool desert', warm: [2, 17], rain: [0, 420], colour: [0.375, 0.280, 0.178] },
    { name: 'brown forest earth (cambisol)', warm: [5, 19], rain: [1190, 1600], colour: [0.138, 0.090, 0.054] },
    { name: 'grey earth below conifers (podzol)', warm: [-5, 5], rain: [720, 1600], colour: [0.090, 0.070, 0.053] },
    { name: 'gravel of high and cold plains (leptosol)', warm: [-14, 2], rain: [0, 720], colour: [0.262, 0.208, 0.152] },
    { name: 'peat over frozen ground (cryosol)', warm: [-40, -5], rain: [720, 1600], colour: [0.082, 0.064, 0.047] },
    { name: 'the red centre of Australia', warm: [14, 45], rain: [0, 700], colour: [0.420, 0.145, 0.052], at: [-25, 132, 1900] },
];

/** Every row written out: an array walked by a loop lies in slow memory on the card. */
export function rulesText(turned: boolean): string {
    const n = (x: number): string => { const s = String(Number(x.toFixed(6))); return /[.e]/.test(s) ? s : s + '.0'; };
    const lines = Object.entries(RULES).map(([name, v]) => `const RULE_${name.replace(/[A-Z]/g, (c) => '_' + c).toUpperCase()} = ${typeof v === 'number' ? n(v) : `vec2f(${v.map(n).join(', ')})`};`);
    const rows = turned ? SOILS.map((s) => {
        let w = `between_(c.warm, ${n(s.warm[0])}, ${n(s.warm[1])}, 2.0) * between_(c.rain, ${n(s.rain[0])}, ${n(s.rain[1])}, 110.0)`;
        if (s.at) {
            const far = 2 * Math.sin(s.at[2] / 6371 / 2);
            w += ` * 30.0 * (1.0 - smoothstep(${n(0.75 * far)}, ${n(far)}, distance(up, vec3f(${placeOf(s.at[0], s.at[1]).up.map(n).join(', ')}))))`;
        }
        return `    sum += vec4f(${s.colour.map(n).join(', ')}, 1.0) * (${w});`;
    }) : [];
    return `${lines.join('\n')}
fn between_(x: f32, a: f32, b: f32, soft: f32) -> f32 { return smoothstep(a - soft, a + soft, x) * (1.0 - smoothstep(b - soft, b + soft, x)); }
fn soil_by(c: Climate, up: vec3f) -> vec3f {
    var sum = vec4f(0.155, 0.100, 0.060, 1.0) * 0.001;
${rows.join('\n')}
    return sum.rgb / sum.a;
}
`;
}
