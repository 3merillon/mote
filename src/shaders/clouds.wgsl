// WHY: one unified procedural cloud field for the whole Earth, shared by the thin planetary layer, the local 3D
// lighting caches, the full volumetric march and ground cloud shadows. Whoever uses this file declares `C : CloudFrame`,
// `cloud_cells : texture_3d<f32>` and `cloud_repeat : sampler` (after `air` and `cloud-record`).

const CLOUD_EXTINCTION = 18.0;      // km^-1 at full normalised density (tau ~ 15..25 across cumulus towers)
const CLOUD_TAU_SCALE  = 0.24;      // compresses sun optical depth into 0..1 as 1 / (1 + k * tau)
const CLOUD_CIRRUS_BOT = 9.2;       // km above sea: bottom of the thin volumetric ice layer
const CLOUD_CIRRUS_TOP = 10.4;      // km above sea: top of the thin volumetric ice layer

// The local light volumes are not drawn above 30 km. Let their detail go before then.
fn cloud_cache_share() -> f32 { return 1.0 - smoothstep(22.0, 30.0, F.high); }

// Exact spherical altitude above the sea at eye-relative `rel_km`, written without 6371 km cancellation.
fn cloud_altitude(rel_km: vec3f) -> f32 {
    let r = SEA + F.high;
    let more = dot(rel_km, rel_km) + 2.0 * r * dot(rel_km, C.eye_up) + F.high * (2.0 * SEA + F.high);
    return more / (sqrt(max(more + SEA * SEA, 0.0)) + SEA);
}

// Interval (t_near, t_far) in km where a ray from height `high` with upward cosine `mu` lies inside the sphere at `alt` km.
// When x >= y the ray misses or lies wholly behind the sphere.
fn in_shell_sphere(high: f32, mu: f32, alt: f32) -> vec2f {
    let b = (SEA + high) * mu;
    let c = (high - alt) * (2.0 * SEA + high + alt);
    let d = b * b - c;
    if (d < 0.0) { return vec2f(1.0, 0.0); }
    let root = sqrt(d);
    let t0 = max(0.0, -b - root);
    let t1 = max(0.0, -b + root);
    return select(vec2f(1.0, 0.0), vec2f(t0, t1), t1 > t0);
}

// Up to two forward ray intervals [a.x, a.y] and [b.x, b.y] through the spherical shell [bot_alt, top_alt].
// Every miss returns x >= y, so callers can never read a sentinel distance as a real intersection.
struct ShellHits { a : vec2f, b : vec2f }
fn shell_intervals(high: f32, mu: f32, bot_alt: f32, top_alt: f32, sea_t: f32, t_stop: f32) -> ShellHits {
    let base_hit = in_shell_sphere(high, mu, bot_alt);
    let top_hit = in_shell_sphere(high, mu, top_alt);
    let hits_base = base_hit.x < base_hit.y;
    let hits_top = top_hit.x < top_hit.y;
    var a = vec2f(1.0, 0.0);
    var b = vec2f(1.0, 0.0);
    if (high < bot_alt) {
        if (hits_base && hits_top && (sea_t < 0.0 || base_hit.y < sea_t)) {
            a = vec2f(base_hit.y, min(top_hit.y, t_stop));
        }
    } else if (high <= top_alt) {
        if (hits_top) {
            a = vec2f(0.0, min(select(top_hit.y, base_hit.x, hits_base), t_stop));
            if (hits_base && sea_t < 0.0 && base_hit.y < t_stop) {
                b = vec2f(base_hit.y, min(top_hit.y, t_stop));
            }
        }
    } else if (hits_top) {
        if (hits_base) {
            a = vec2f(top_hit.x, min(base_hit.x, t_stop));
            if (sea_t < 0.0 && base_hit.y < t_stop) {
                b = vec2f(base_hit.y, min(top_hit.y, t_stop));
            }
        } else {
            a = vec2f(top_hit.x, min(top_hit.y, t_stop));
        }
    }
    return ShellHits(a, b);
}

// Three octaves of cauliflower Worley combined, matching the periodic cellular structure.
fn cloud_cell_fbm(a: vec4f) -> f32 { return dot(a.gba, vec3f(0.64, 0.265, 0.095)); }

// Maps a 3D eye-relative point `rel_km` at spherical altitude `h_km` into a world-locked light cascade's 0..1 UV.
fn cloud_cascade_uv(rel_km: vec3f, offset_km: vec3f, half_km: f32, h_km: f32) -> vec3f {
    let p = rel_km + offset_km;
    let u = dot(p, C.c_right) / (2.0 * half_km) + 0.5;
    let w = dot(p, C.c_fwd) / (2.0 * half_km) + 0.5;
    let v = (h_km - C.base) / max(C.thick, 0.1);
    return vec3f(u, v, w);
}

// Planetary weather field (pole-free, globally continuous in 3D world space with host-wrapped phases):
// x = local cloud presence 0..1, y = cloud type (0 stratocumulus .. 1 towering cumulus), z = top fraction of deck.
fn weather_at(rel_km: vec3f) -> vec3f {
    if (C.cover <= 0.001) { return vec3f(0.0); }
    // Synoptic planetary wave (4200 km) for sweeping weather bands and broad clear continental belts.
    let seed_off = vec3f(0.11, 0.27, 0.63);
    let a = textureSampleLevel(cloud_cells, cloud_repeat, C.phase_macro_a + rel_km / CLOUD_MACRO_A_KM + seed_off, 0.0);

    // Mesoscale cumulus fields (240 km) swirled by the synoptic flow.
    let u_b = C.phase_macro_b + rel_km / CLOUD_MACRO_B_KM + (a.gbr - 0.5) * 0.36 + seed_off * 0.5;
    let b = textureSampleLevel(cloud_cells, cloud_repeat, u_b, 0.0);

    // Local cumulus cluster cells (30 km = exact 1/8th harmonic of MACRO_B so phase wraps seamlessly everywhere on Earth)
    // break active fronts into distinct sunlit clouds separated by wide blue-sky gaps, merging only past cover > 0.65.
    let u_c = C.phase_macro_b * 8.0 + rel_km / (CLOUD_MACRO_B_KM / 8.0) + (b.brg - 0.5) * 0.16;
    let c_cell = textureSampleLevel(cloud_cells, cloud_repeat, u_c, 0.0);
    let cluster = smoothstep(0.20, 0.82, mix(c_cell.r, cloud_cell_fbm(c_cell), 0.58));

    let fronts = smoothstep(0.16, 0.84, mix(a.r, cloud_cell_fbm(a), 0.28));
    let field = smoothstep(0.16, 0.84, mix(b.r, cloud_cell_fbm(b), 0.55));
    let regional = smoothstep(0.15, 0.85, 0.52 * fronts + 0.48 * field);

    let overcast = smoothstep(0.66, 1.0, C.cover);
    let moisture = mix(regional * mix(0.29, 1.25, cluster), regional * 0.65 + 0.35 * cluster, overcast);

    // Calibrated coverage: 0 = clear, 0.45 = ~40-48% broken sunlit cumulus with crisp ground shadows, 1.0 = solid overcast.
    let lo = clamp(0.86 - C.cover * 0.94, 0.0, 0.90);
    let hi = min(1.0, lo + 0.28);
    let cover = smoothstep(lo, hi, moisture);
    let kind = smoothstep(0.15, 0.85, 0.45 * a.g + 0.35 * b.b + 0.20 * c_cell.g);
    let top_share = mix(0.45, 1.0, smoothstep(0.16, 0.84, kind * (0.60 + 0.50 * cover)));
    return vec3f(cover, kind, top_share);
}

// Vertical condensation profile: crisp flat cloud base, rounded dome top shaped by cloud type.
fn height_profile(h_norm: f32, kind: f32, top_share: f32) -> f32 {
    if (h_norm <= 0.0 || h_norm >= top_share) { return 0.0; }
    let bot = smoothstep(0.0, 0.14, h_norm);
    let top = 1.0 - smoothstep(top_share * mix(0.38, 0.58, kind), top_share, h_norm);
    return bot * top;
}

// Signed-like macro cloud shape (positive inside, negative in clear air).
// Keeps individual cumulus towers separated by blue-sky gaps until high overcast coverage (> 0.7).
fn cloud_macro_shape(rel_km: vec3f, h_km: f32, weather: vec3f) -> f32 {
    let h_norm = (h_km - C.base) / max(C.thick, 0.1);
    let prof = height_profile(h_norm, weather.y, weather.z);
    if (prof <= 0.002 || weather.x <= 0.002) { return -0.5; }
    // Tops lean slightly downwind under vertical shear, like real cumulus towers.
    let shear = C.wind_dir * (0.55 * h_norm * h_norm);
    let swirl = vec3f(sin(C.wind_time * 0.7 + h_norm * 3.1), 0.0, cos(C.wind_time * 0.5 + h_norm * 2.7)) * 0.02;
    let uv = C.phase_shape + (rel_km - shear) / CLOUD_SHAPE_KM + swirl;
    let n = textureSampleLevel(cloud_cells, cloud_repeat, uv, 0.0);
    let n2 = textureSampleLevel(cloud_cells, cloud_repeat, uv * 2.0 + (n.gbr - 0.5) * 0.12 + vec3f(0.37, 0.19, 0.61), 0.0);
    // Stretch combined billows back to full 0..1 contrast so cauliflower lobes carve cleanly.
    let billow_raw = 0.40 * n.r + 0.42 * cloud_cell_fbm(n) + 0.18 * cloud_cell_fbm(n2);
    let billow = smoothstep(0.24, 0.76, billow_raw);
    let overcast = smoothstep(0.68, 1.0, C.cover);
    let carve = mix(0.82, 0.36, overcast);
    let base = weather.x * prof;
    return base - (1.0 - billow) * carve;
}

// Use the same feathered edge for the light, the ground shadow and the four samples of the view ray.
const CLOUD_EDGE = -0.025;
const CLOUD_CORE = 0.32;
fn cloud_mask(shape: f32) -> f32 { return smoothstep(CLOUD_EDGE, CLOUD_CORE, shape); }

fn cloud_macro_density(rel_km: vec3f, h_km: f32) -> f32 {
    let w = weather_at(rel_km);
    if (w.x <= 0.002) { return 0.0; }
    return cloud_mask(cloud_macro_shape(rel_km, h_km, w));
}

// Falling ice trails behind the upper air. The layer thins at both faces.
fn cirrus_density(rel_km: vec3f, h_km: f32) -> f32 {
    let thick = CLOUD_CIRRUS_TOP - CLOUD_CIRRUS_BOT;
    let h_n = (h_km - CLOUD_CIRRUS_BOT) / thick;
    if (h_n <= 0.0 || h_n >= 1.0) { return 0.0; }
    let vert = 4.0 * h_n * (1.0 - h_n);
    let fall_shear = C.wind_dir * (1.8 * (1.0 - h_n) * (1.0 - h_n));
    let q = rel_km - fall_shear;
    let along_w = dot(q, C.wind_dir);
    let stretched = q - C.wind_dir * (0.72 * along_w);
    let uv0 = C.phase_cirrus + stretched / CLOUD_CIRRUS_KM + vec3f(0.0, h_n * 0.14, 0.0);
    let a0 = textureSampleLevel(cloud_cells, cloud_repeat, uv0, 0.0);
    let uv1 = uv0 * 3.0 + (a0.gbr - 0.5) * 0.26 + vec3f(0.41, 0.23, 0.71);
    let a1 = textureSampleLevel(cloud_cells, cloud_repeat, uv1, 0.0);
    let macro_m = textureSampleLevel(cloud_cells, cloud_repeat, C.phase_macro_a + rel_km / CLOUD_MACRO_A_KM + vec3f(0.37, 0.19, 0.61), 0.0).r;

    let wisps = textureSampleLevel(cloud_cells, cloud_repeat, uv0 * 12.0 + (a1.abr - 0.5) * 0.24, 0.0);
    let fibres = 0.43 * a0.r + 0.27 * a1.r + 0.14 * a1.g + 0.16 * wisps.r;
    let raw = smoothstep(0.45, 0.86, fibres)
            * smoothstep(0.34, 0.72, macro_m)
            * smoothstep(0.0, 0.35, C.cover)
            * C.cirrus;
    return raw * vert;
}

// Multi-lobe Henyey-Greenstein phase function (Henyey & Greenstein 1941; silver lining + forward halo + subtle backscatter).
// Returns phase * (4 * PI) so isotropic scattering equals 1.0 in irradiance units.
fn hg_lobe(nu: f32, g: f32) -> f32 {
    let d = max(1.0 + g * g - 2.0 * g * nu, 1e-3);
    return (1.0 - g * g) / (d * sqrt(d));
}
fn cloud_phase(nu: f32) -> f32 {
    return 0.16 + 0.46 * hg_lobe(nu, 0.58) + 0.11 * hg_lobe(nu, 0.86) + 0.27 * hg_lobe(nu, -0.26);
}

// Unpacks directional optical depth stored in the 3D light cache's R channel.
fn cloud_unpack_tau(r: f32) -> f32 { return (1.0 / max(r, 0.015) - 1.0) / CLOUD_TAU_SCALE; }
fn cloud_pack_tau(tau: f32) -> f32 { return 1.0 / (1.0 + CLOUD_TAU_SCALE * max(tau, 0.0)); }

// Fast analytic cloud shadow transmittance for places outside the local 3D light caches (far horizon & orbit).
fn cloud_shadow_analytic(rel_km: vec3f, h_km: f32) -> f32 {
    if (C.cover <= 0.001) { return 1.0; }
    let up = normalize(rel_km - F.middle * 0.001);
    let sun_mu = dot(F.sun, up);
    if (sun_mu <= 0.01) { return 1.0; }
    let mid_h = C.base + C.thick * 0.36;
    if (h_km >= C.base + C.thick) { return 1.0; }
    let rise = max(0.0, mid_h - h_km);
    let step_km = min(rise / max(sun_mu, 0.12), 140.0);
    let hit = rel_km + F.sun * step_km;
    let d = cloud_macro_density(hit, max(h_km, mid_h));
    let tau = d * CLOUD_EXTINCTION * C.density * C.thick * 0.16 / max(sun_mu, 0.25);
    return mix(0.10, 1.0, exp(-tau * 0.48));
}
