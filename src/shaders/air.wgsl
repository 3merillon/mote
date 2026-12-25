// WHY: what the air is made of: gas that scatters blue light most, dust close to the ground that scatters all
// colours forward, and ozone that swallows some. Everything the sky, the haze and a red evening sun look like
// follows from these few numbers. Lengths are kilometres here, heights are above the sea.

const SEA = 6371.0;             // from the middle of the world to the sea
const AIR = 100.0;              // above it there is none
const SUN_POWER = vec3f(3.75, 3.55, 3.25);
const PI = 3.14159265;
const NIGHT = vec3f(0.00072, 0.00096, 0.00155);    // starlight and the glow of the high air, from all sides: it is never quite dark

// The air is worked out for red, green and blue alone, or for twelve bands of light (`mote.bands`, key Y): all that is different is asked here.
fn three_colours() -> bool { return (F.flags & TWELVE_BANDS) == 0u; }
fn high_dust() -> f32 { return select(0.025, 0.0, three_colours()); }      // a thin veil far above the clouds, which lights up after sunset
fn dust_profile(h: f32) -> f32 { return (exp(-h / 1.2) + high_dust() * exp(-h / 14.0)) * F.haze; }

struct Medium { gas : vec3f, dust : vec3f, lost : vec3f }   // scattered by each, and lost altogether, for each kilometre
fn medium(high: f32) -> Medium {
    let h = max(high, 0.0);
    // CIE 1931 flux-weighted RGB centroids matching the 12-band spectral tables (Bodhaine Rayleigh, Angstrom alpha=0.85 Mie, Chappuis Ozone).
    let three = three_colours();
    let gas = select(vec3f(0.006116, 0.011853, 0.028292), THREE_GAS, three) * exp(-h / 8.0);
    let dust = select(vec3f(0.003524, 0.004025, 0.004825), vec3f(THREE_DUST), three) * dust_profile(h);
    let ozone = select(vec3f(0.001597, 0.000707, 0.000040), THREE_OZONE, three) * max(0.0, 1.0 - abs(h - 25.0) / 15.0);
    return Medium(gas, dust, gas + dust * 1.11 + ozone);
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

// What scatters and swallows red, green and blue alone.
const THREE_GAS = vec3f(0.005802, 0.013558, 0.0331);
const THREE_DUST = 0.003996;
const THREE_OZONE = vec3f(0.00065, 0.001881, 0.000085);

// 12 bin-integrated spectral bands across [380, 740] nm (30 nm bins, 3 x vec4f SIMD) with 2nd-order Rayleigh cumulant
// variance (<= 0.32 % max RGB error vs 1 nm continuous reference across airmass 1..38).
const SIG_R = array<vec4f, 3>(
    vec4f(0.041804, 0.032081, 0.025507, 0.020002),
    vec4f(0.015108, 0.012052, 0.009735, 0.007971),
    vec4f(0.006615, 0.005533, 0.004653, 0.003931),
);
const VAR_R = array<vec4f, 3>(
    vec4f(0.000009, 0.000005, 0.000004, 0.000002),
    vec4f(0.000001, 0.000001, 0.000000, 0.000000),
    vec4f(0.000000, 0.000000, 0.000000, 0.000000),
);
const SIG_O = array<vec4f, 3>(
    vec4f(0.000000, 0.000000, 0.000000, 0.000018),
    vec4f(0.000196, 0.000547, 0.001520, 0.001578),
    vec4f(0.000767, 0.000131, 0.000006, 0.000000),
);
const SIG_M = array<vec4f, 3>(
    vec4f(0.005215, 0.004935, 0.004705, 0.004473),
    vec4f(0.004219, 0.004025, 0.003850, 0.003693),
    vec4f(0.003553, 0.003423, 0.003302, 0.003188),
);
const W_R = array<vec4f, 3>(
    vec4f(0.001356, 0.037214, 0.021088, -0.097683),
    vec4f(-0.214583, -0.086107, 0.326493, 0.579428),
    vec4f(0.348024, 0.078167, 0.006466, 0.000138),
);
const W_G = array<vec4f, 3>(
    vec4f(-0.001558, -0.038949, -0.040666, 0.087028),
    vec4f(0.318816, 0.428226, 0.256499, 0.028269),
    vec4f(-0.031757, -0.006598, 0.000519, 0.000170),
);
const W_B = array<vec4f, 3>(
    vec4f(0.015630, 0.314802, 0.555150, 0.222592),
    vec4f(0.007239, -0.049626, -0.042109, -0.018067),
    vec4f(-0.004316, -0.001041, -0.000229, -0.000026),
);

// What each band has, `k` of 0 to 2 for four of them. With three colours the first four all are blue, the next green, the last red.
fn gas_in(k: u32) -> vec4f { if (three_colours()) { return vec4f(THREE_GAS[2u - k]); } return SIG_R[k]; }
fn spread_in(k: u32) -> vec4f { if (three_colours()) { return vec4f(0.0); } return VAR_R[k]; }
fn dust_in(k: u32) -> vec4f { if (three_colours()) { return vec4f(THREE_DUST); } return SIG_M[k]; }
fn ozone_in(k: u32) -> vec4f { if (three_colours()) { return vec4f(THREE_OZONE[2u - k]); } return SIG_O[k]; }

// Luminance-preserving sRGB gamut projection for out-of-gamut deep-red twilight spectra (delta Y = 0).
fn gamut_fix(rgb: vec3f) -> vec3f {
    let mn = min(rgb.r, min(rgb.g, rgb.b));
    if (mn >= 0.0) { return rgb; }
    let y = max(dot(rgb, vec3f(0.2126, 0.7152, 0.0722)), 0.0);
    if (y <= 1e-7) { return vec3f(0.0); }
    let t = y / (y - mn);
    return vec3f(y) + t * (rgb - vec3f(y));
}

fn spectral_to_rgb(s0: vec4f, s1: vec4f, s2: vec4f) -> vec3f {
    if (three_colours()) { return vec3f(s2.x, s1.x, s0.x); }
    return gamut_fix(vec3f(
        dot(s0, W_R[0]) + dot(s1, W_R[1]) + dot(s2, W_R[2]),
        dot(s0, W_G[0]) + dot(s1, W_G[1]) + dot(s2, W_G[2]),
        dot(s0, W_B[0]) + dot(s1, W_B[1]) + dot(s2, W_B[2]),
    ));
}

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
    let d = b * b + (AIR - high) * (2.0 * SEA + AIR + high);
    if (d < 0.0) { return vec2f(1.0, 0.0); }
    let root = sqrt(d);
    return vec2f(max(0.0, -b - root), -b + root);
}
// Far out in space `b * b - c` subtracts two squares of 600,000 km in 32 bits, where one step is 32,768 km^2.
// Taking the ray's miss distance from the world's middle before squaring keeps it true to tens of metres.
fn ray_perp(high: f32, view: vec3f, up: vec3f) -> f32 {
    return (SEA + high) * length(view - up * dot(view, up));
}
fn height_after_perp(high: f32, mu: f32, perp: f32, t: f32) -> f32 {
    if (high <= SEA || perp < 0.0) { return height_after(high, mu, t); }
    let u = t + (SEA + high) * mu;
    return sqrt(perp * perp + u * u) - SEA;
}
fn to_sea_perp(high: f32, mu: f32, perp: f32) -> f32 {
    if (high <= SEA || perp < 0.0) { return to_sea(high, mu); }
    let d = (SEA - perp) * (SEA + perp);
    if (mu >= 0.0 || d < 0.0) { return -1.0; }
    return high * (2.0 * SEA + high) / (-(SEA + high) * mu + sqrt(d));
}
fn in_air_perp(high: f32, mu: f32, perp: f32) -> vec2f {
    if (high <= SEA || perp < 0.0) { return in_air(high, mu); }
    let rt = SEA + AIR;
    let d = (rt - perp) * (rt + perp);
    let b = (SEA + high) * mu;
    if (b >= 0.0 || d < 0.0) { return vec2f(1.0, 0.0); }
    let far_t = -b + sqrt(d);
    return vec2f(max(0.0, (high - AIR) * (2.0 * SEA + AIR + high) / far_t), far_t);
}

const AIR_HORIZON = 1133.225485;        // sqrt(AIR * (2 * SEA + AIR))
// The table of what is left of a ray that comes in from space: by height, and by the cosine with straight up.
fn through_place(high: f32, mu: f32) -> vec2f {
    let h = clamp(high, 0.0, AIR);
    let rho = sqrt(h * (2.0 * SEA + h));
    let d = in_air(h, mu).y;
    let least = AIR - h;
    return vec2f((d - least) / (rho + AIR_HORIZON - least), rho / AIR_HORIZON);
}
