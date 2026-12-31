// WHY: what the air is made of: gas that scatters blue light most, dust close to the ground that scatters all
// colours forward, and ozone that swallows some. Everything the sky, the haze and a red evening sun look like
// follows from these few numbers. Lengths are kilometres here, heights are above the sea.
// The air is round, whatever there is of the land: docs/air-plan.md.

const SEA = 6371.0;             // from the middle of the world to the sea
const SUN_POWER = vec3f(3.75, 3.55, 3.25);
const PI = 3.14159265;

// The air can also be worked out as it was before, for red, green and blue alone (`mote.air`), to compare the two by hand: all that is different is asked here.
fn three_colours() -> bool { return (F.flags & THREE_COLOURS) != 0u; }
fn high_dust() -> f32 { return select(0.025, 0.0, three_colours()); }      // a thin veil far above the clouds, which lights up after sunset
fn dust_profile(h: f32) -> f32 { return (exp(-h / 1.2) + high_dust() * exp(-h / 14.0)) * F.haze; }

struct Medium { gas : vec3f, dust : vec3f, lost : vec3f }   // scattered by each, and lost altogether, for each kilometre
// No land that was always there lies deeper than this. A look or a place further down is in a hole that somebody dug, and from HOLLOWER on nothing of it is as on open land.
const HOLLOW = 14.0;
const HOLLOWER = 30.0;

// What there is of gas, dust, ozone and ember at a height, each in parts of what the lines under `medium` say. Two things make it up. One is the layer that weight presses together over the sea: with
// less land it is taller and thinner, and through holes it goes on down a little way. The other is the thin gas that fills a world that is hollow, in levels: blue further out, then one of
// ozone, then pale, and round the middle ember, the vapour of rock and iron.
// Of the layer over the sea so much runs down great holes, and is gone after some hundred kilometres. Without it whoever went down a shaft came out below a blue ceiling within 30 km, and there was no air.
const RUNS_DOWN = 0.03;
fn drained() -> f32 { return (14.0 - F.air_sag) / 13.0; }     // how far it has: src/world/gas.ts
fn gas_level(r: f32, middle: f32, wide: f32) -> f32 { let x = (r - middle) / wide; return exp(-x * x); }
fn stuff(high: f32) -> vec4f {
    let h = high / F.air_tall;
    let up = max(h, 0.0);
    var press = F.air_much;
    let under = -h - F.air_sag;
    if (under > 0.0) {
        let thick = exp(-under * under / (6.0 * (6.0 + under)));
        press *= thick + (1.0 - thick) * RUNS_DOWN * drained() * exp(-under / 140.0);
    }
    var it = vec4f(exp(-up / 8.0), dust_profile(up), max(0.0, 1.0 - abs(h - 25.0) / 15.0), 0.0) * press;
    let r = SEA + high;
    let inside = 1.0 - (r / F.air_out) * (r / F.air_out);
    if (inside > 0.0) {
        let thin = F.air_ball * inside;
        let gas = 0.0038 * thin * (1.7 * gas_level(r, 5700.0, 1500.0) + 0.9 * gas_level(r, 3000.0, 1000.0) + 0.3);
        it += vec4f(gas, 0.2 * F.haze * gas, 0.055 * thin * gas_level(r, 4600.0, 900.0), 0.055 * thin * gas_level(r, 300.0, 1700.0));
    }
    return it;
}
const EMBER_GAS = vec3f(0.004870, 0.003310, 0.001900);         // what a kilometre of it takes out of the light,
const EMBER_KEEPS = 0.93;                                       // and the part it throws on: three quarters of that all round, the rest forward as dust does
fn medium(high: f32) -> Medium {
    let it = stuff(high);
    // CIE 1931 flux-weighted RGB centroids matching the 12-band spectral tables (Bodhaine Rayleigh, Angstrom alpha=0.85 Mie, Chappuis Ozone).
    let three = three_colours();
    let gas = select(vec3f(0.006116, 0.011853, 0.028292), THREE_GAS, three) * it.x;
    let dust = select(vec3f(0.003524, 0.004025, 0.004825), vec3f(THREE_DUST), three) * it.y;
    let ozone = select(vec3f(0.001597, 0.000707, 0.000040), THREE_OZONE, three) * it.z;
    let ember = EMBER_GAS * it.w;
    return Medium(gas + 0.75 * EMBER_KEEPS * ember, dust + 0.25 * EMBER_KEEPS * ember, gas + dust * 1.11 + ozone + ember);
}
fn gas_phase(nu: f32) -> f32 { return 3.0 / (16.0 * PI) * (1.0 + nu * nu); }
fn hg_phase(nu: f32, g: f32) -> f32 {
    let g2 = g * g;
    let d = max(1.0 + g2 - 2.0 * g * nu, 1e-4);
    return (1.0 - g2) / (4.0 * PI * d * sqrt(d));
}
fn draine_phase(nu: f32, g: f32, a: f32) -> f32 {
    return hg_phase(nu, g) * (1.0 + a * nu * nu) / (1.0 + a * (1.0 + 2.0 * g * g) * (1.0 / 3.0));
}
// HG + Draine Mie phase (Jendersie & d'Eon, SIGGRAPH 2023) tuned for tropospheric aerosols: sharp aureole + smooth wide scatter.
fn dust_phase(nu: f32) -> f32 {
    if (three_colours()) {
        let g = 0.78;
        return 3.0 / (8.0 * PI) * (1.0 - g * g) * (1.0 + nu * nu) / ((2.0 + g * g) * pow(max(1.0 + g * g - 2.0 * g * nu, 1e-4), 1.5));
    }
    return 0.65 * hg_phase(nu, 0.82) + 0.35 * draine_phase(nu, 0.55, 1.0);
}

// What the air is made of for three colours, and not twelve bands (air-bands.wgsl).
const THREE_GAS = vec3f(0.005802, 0.013558, 0.0331);
const THREE_DUST = 0.003996;
const THREE_OZONE = vec3f(0.00065, 0.001881, 0.000085);

// Along a ray from height `high` whose direction has the cosine `mu` with straight up. Differences of squares of
// 6371 km are written out, or 32 bits would lose the metres.
fn height_after(high: f32, mu: f32, t: f32) -> f32 {
    let r = SEA + high;
    let more = t * t + 2.0 * r * t * mu + high * (2.0 * SEA + high);
    return more / (sqrt(max(more + SEA * SEA, 0.0)) + SEA);
}
fn to_sea(high: f32, mu: f32) -> f32 {         // -1: never
    let b = (SEA + high) * mu;
    let c = max(high, 0.0) * (2.0 * SEA + high);
    let d = b * b - c;
    if (mu >= 0.0 || d < 0.0) { return -1.0; }
    return c / (-b + sqrt(d));
}
// Where the ray is inside the air. x > y: nowhere.
fn in_air(high: f32, mu: f32) -> vec2f {
    let b = (SEA + high) * mu;
    let d = b * b + (F.air_top - high) * (2.0 * SEA + F.air_top + high);
    if (d < 0.0) { return vec2f(1.0, 0.0); }
    let root = sqrt(d);
    return vec2f(max(0.0, -b - root), -b + root);
}
// How deep a ray comes under the sea on its first `t` kilometres.
fn deepest(high: f32, mu: f32, t: f32) -> f32 {
    let r = SEA + high;
    let turn = -r * mu;             // where it is closest to the middle
    if (turn > 0.0 && turn < t) { return SEA - r * sqrt(max(1.0 - mu * mu, 0.0)); }
    return -min(high, height_after(high, mu, t));
}

// A look, from where it comes near the air: `ahead` kilometres from the eye, which is none unless that is out in space. All of the above squares how far away the eye is, and in 32 bits that put the ground
// 100 m too high or too low from 60,000 km away, and 3 km from as far as a moon: grain in the air over the whole disc. From here it is a few metres.
struct Look { high : f32, mu : f32, sun_mu : f32, ahead : f32 }
fn come_near(eye: vec3f, high: f32, view: vec3f, sun: vec3f) -> Look {
    let ahead = max(-dot(eye, view) - (SEA + F.air_top), 0.0);
    let at = eye + view * ahead;
    let r = length(at);
    return Look(select(r - SEA, high, ahead == 0.0), dot(view, at) / r, dot(sun, at) / r, ahead);
}
fn look_along(view: vec3f) -> Look { return come_near(-0.001 * F.middle, F.high, view, F.sun); }

// From the sea to where the air ends, level: sqrt(100 * (2 * 6371 + 100)) over a whole world.
fn air_horizon() -> f32 { return sqrt(F.air_top * (2.0 * SEA + F.air_top)); }
// The table of what is left of a ray that comes in from space: by height, and by the cosine with straight up.
fn through_place(high: f32, mu: f32) -> vec2f {
    let h = clamp(high, 0.0, F.air_top);
    let rho = sqrt(h * (2.0 * SEA + h));
    let d = in_air(h, mu).y;
    let least = F.air_top - h;
    let all_ = air_horizon();
    return vec2f((d - least) / (rho + all_ - least), rho / all_);
}
