//! uses cloud-record
// WHY: bakes two seamless periodic 3D cloud noise tiles once on the card at start-up, with zero external assets:
// `cells` (96 cubed, R = 4-octave periodic fBm, GBA = 3 octaves of inverted Worley billows) and `detail` (48 cubed,
// RGB = 3 octaves of high-frequency Worley erosion, A = fine wispy fBm).

@group(0) @binding(0) var out3d : texture_storage_3d<rgba8unorm, write>;

fn wrap_cell(c: vec3i, period: i32) -> vec3u {
    let m = c % vec3i(period);
    return vec3u(select(m, m + vec3i(period), m < vec3i(0)));
}

fn lattice_hash(c: vec3u, seed: u32) -> u32 {
    return hash((c.x * 73856093u) ^ (c.y * 19349663u) ^ (c.z * 83492791u) ^ (seed * 2654435761u));
}

fn value_at(c: vec3i, period: i32, seed: u32) -> f32 {
    return unit(lattice_hash(wrap_cell(c, period), seed));
}

fn periodic_value(p: vec3f, period: i32, seed: u32) -> f32 {
    let q = p * f32(period);
    let i = vec3i(floor(q));
    let f = q - vec3f(i);
    let u = f * f * (3.0 - 2.0 * f);
    let c000 = value_at(i + vec3i(0, 0, 0), period, seed);
    let c100 = value_at(i + vec3i(1, 0, 0), period, seed);
    let c010 = value_at(i + vec3i(0, 1, 0), period, seed);
    let c110 = value_at(i + vec3i(1, 1, 0), period, seed);
    let c001 = value_at(i + vec3i(0, 0, 1), period, seed);
    let c101 = value_at(i + vec3i(1, 0, 1), period, seed);
    let c011 = value_at(i + vec3i(0, 1, 1), period, seed);
    let c111 = value_at(i + vec3i(1, 1, 1), period, seed);
    let x00 = mix(c000, c100, u.x);
    let x10 = mix(c010, c110, u.x);
    let x01 = mix(c001, c101, u.x);
    let x11 = mix(c011, c111, u.x);
    return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
}

fn periodic_worley(p: vec3f, period: i32, seed: u32) -> f32 {
    let q = p * f32(period);
    let cell = vec3i(floor(q));
    let f = q - vec3f(cell);
    var best = 1.0;
    for (var z = -1; z <= 1; z++) {
        for (var y = -1; y <= 1; y++) {
            for (var x = -1; x <= 1; x++) {
                let o = vec3i(x, y, z);
                let h0 = lattice_hash(wrap_cell(cell + o, period), seed);
                let h1 = hash(h0 ^ 0x68bc21ebu);
                let h2 = hash(h1 ^ 0x02e5be93u);
                let pt = vec3f(o) + vec3f(unit(h0), unit(h1), unit(h2)) - f;
                best = min(best, dot(pt, pt));
            }
        }
    }
    return clamp(1.0 - sqrt(best), 0.0, 1.0);
}

@compute @workgroup_size(4, 4, 4)
fn make_cells(@builtin(global_invocation_id) id: vec3u) {
    if (any(id >= vec3u(CLOUD_NOISE_SIZE))) { return; }
    let p = (vec3f(id) + 0.5) / f32(CLOUD_NOISE_SIZE);
    let fbm_raw = 0.58 * periodic_value(p, 4, 101u)
                + 0.25 * periodic_value(p, 8, 102u)
                + 0.12 * periodic_value(p, 16, 103u)
                + 0.05 * periodic_value(p, 32, 104u);
    // Stretch 3D fBm and Worley out to full 0..1 contrast so clouds carve crisp billows and open sky gaps.
    let fbm = smoothstep(0.24, 0.76, fbm_raw);
    let w0 = smoothstep(0.10, 0.80, periodic_worley(p, 5, 201u));
    let w1 = smoothstep(0.10, 0.80, periodic_worley(p, 11, 202u));
    let w2 = smoothstep(0.10, 0.80, periodic_worley(p, 23, 203u));
    textureStore(out3d, id, vec4f(fbm, w0, w1, w2));
}

@compute @workgroup_size(4, 4, 4)
fn make_detail(@builtin(global_invocation_id) id: vec3u) {
    if (any(id >= vec3u(CLOUD_DETAIL_SIZE))) { return; }
    let p = (vec3f(id) + 0.5) / f32(CLOUD_DETAIL_SIZE);
    let w0 = smoothstep(0.10, 0.80, periodic_worley(p, 4, 301u));
    let w1 = smoothstep(0.10, 0.80, periodic_worley(p, 8, 302u));
    let w2 = smoothstep(0.10, 0.80, periodic_worley(p, 16, 303u));
    let wisp_raw = 0.55 * periodic_value(p, 4, 401u)
                 + 0.30 * periodic_value(p, 8, 402u)
                 + 0.15 * periodic_value(p, 16, 403u);
    let wisp = smoothstep(0.24, 0.76, wisp_raw);
    textureStore(out3d, id, vec4f(w0, w1, w2, wisp));
}
