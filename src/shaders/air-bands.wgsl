// WHY: air takes the colours out of light unevenly, and red, green and blue are too few to say how: evening skies came out wrong. So what is left of sunlight on a long way is worked out for twelve bands of light and
// then made into three colours. Used by the tables of the air (air-tables.wgsl) and by their check.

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
// Ember: 0.0034 a kilometre at 550 nm, by the wavelength to the power of 2.5.
const SIG_E = array<vec4f, 3>(
    vec4f(0.001486, 0.001785, 0.002116, 0.002483),
    vec4f(0.002885, 0.003323, 0.003800, 0.004315),
    vec4f(0.004870, 0.005465, 0.006103, 0.006783),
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
fn ember_in(k: u32) -> vec4f { if (three_colours()) { return vec4f(EMBER_GAS[2u - k]); } return SIG_E[k]; }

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

// 12-band transmittance for a 4-component column density (Rayleigh, Mie * haze, Ozone, ember) with 2nd-order cumulant correction.
fn band_trans(col: vec4f, band: u32) -> vec4f {
    let dr = col.x;
    let tau = dr * gas_in(band) + col.y * dust_in(band) * 1.11 + col.z * ozone_in(band) + col.w * ember_in(band);
    let cum = min(0.5 * dr * dr * spread_in(band), 0.25 * dr * gas_in(band));
    return exp(cum - tau);
}
