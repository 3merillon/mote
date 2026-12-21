// WHY: after the short ripples disappear, the last two plane waves would leave a
// regular lattice in the sun. Wind roughens patches at many scales in world space.
// The footprint chooses a continuous blend between them, even from a high flight.
fn wind_band(p: Spot, bits: u32, seed: u32) -> vec3f {
    return vec3f(noise_in(p, bits, seed), noise_in(p, bits, seed + 71u), noise_in(p, bits, seed + 31u));
}

const DRIFT = vec3f(-0.52, 1.37, 0.63);

// A longer group travels further in a second. Choose the velocity for each
// band separately so a change of footprint cannot move an existing crest.
fn moving_band(at: Spot, bits: u32) -> vec3f {
    let wavelength = f32(1u << bits) * STEP;
    let speed = min(14.0, sqrt(9.81 * wavelength / TAU));
    let travel = sea.clock * mix(DRIFT, vec3f(-0.36, 0.83, 0.41) * speed, sea.offshore);
    return wind_band(Spot(at.at, at.rest - travel), bits, 113u);
}

fn wind(rel: vec3f, up: vec3f, footprint: f32) -> vec4f {
    let at = Spot(F.eye_at, F.eye_rest + rel);
    let fade = 1.0 - smoothstep(4500.0, 15000.0, footprint);
    if (fade <= 0.0 || sea.waves <= 0.0) { return vec4f(0.0); }
    if (!FAST_WIND) {
        let gust = noise_in(at, 17u, 47u) * 0.65 * (1.0 - smoothstep(120.0, 480.0, footprint))
                 + noise_in(at, 14u, 197u) * 0.35 * (1.0 - smoothstep(16.0, 60.0, footprint));
        let place = Spot(at.at, at.rest - sea.clock * mix(DRIFT, vec3f(-4.0, 6.1, 2.3), sea.offshore));
        let band = clamp(log2(max(footprint, 0.5)) + 10.0, 9.0, 21.0);
        let bits = u32(floor(band));
        let t = smoothstep(0.0, 1.0, fract(band));
        let small = moving_band(at, bits);
        let large = moving_band(at, bits + 1u);
        let broad = wind_band(place, 15u, 29u);
        let chop = mix(small, large, t) * (1.0 + 1.5 * t * (1.0 - t))
                 + 0.34 * broad * (1.0 - smoothstep(10.0, 60.0, footprint));
        let slope = chop - up * dot(chop, up);
        let strength = fade * sea.waves * sea.wind * (1.0 + 0.65 * gust);
        return vec4f(slope * strength * 0.091 * inverseSqrt(1.0 + 0.09 * footprint), strength * gust);
    }
    var gust = 0.0;
    let g1 = 1.0 - smoothstep(120.0, 480.0, footprint);
    if (g1 > 0.0) { gust += noise_in(at, 17u, 47u) * (0.65 * g1); }
    let g2 = 1.0 - smoothstep(16.0, 60.0, footprint);
    if (g2 > 0.0) { gust += noise_in(at, 14u, 197u) * (0.35 * g2); }
    let band = clamp(log2(max(footprint, 0.5)) + 10.0, 9.0, 21.0);
    let bits = u32(floor(band));
    let t = smoothstep(0.0, 1.0, fract(band));
    let boost = 1.0 + 1.5 * t * (1.0 - t);
    let bw = 1.0 - smoothstep(10.0, 60.0, footprint);
    // Keep one compact noise_in body across the active bands instead of unrolling 9 copies.
    var chop = vec3f(0.0);
    let band_count = 1u + u32(t > 0.0) + u32(bw > 0.0);
    let has_large = t > 0.0;
    for (var b = 0u; b < band_count; b++) {
        var b_bits = bits;
        var b_seed = 113u;
        var b_weight = (1.0 - t) * boost;
        var travel = vec3f(0.0);
        if (b == 1u && has_large) {
            b_bits = bits + 1u;
            b_weight = t * boost;
        } else if (b > 0u) {
            b_bits = 15u;
            b_seed = 29u;
            b_weight = 0.34 * bw;
            travel = sea.clock * mix(DRIFT, vec3f(-4.0, 6.1, 2.3), sea.offshore);
        }
        if (b_seed == 113u) {
            let wavelength = f32(1u << b_bits) * STEP;
            let speed = min(14.0, sqrt(9.81 * wavelength / TAU));
            travel = sea.clock * mix(DRIFT, vec3f(-0.36, 0.83, 0.41) * speed, sea.offshore);
        }
        let spot = Spot(at.at, at.rest - travel);
        let seeds = vec3u(b_seed, b_seed + 71u, b_seed + 31u);
        var val = vec3f(0.0);
        for (var c = 0u; c < 3u; c++) {
            val[c] = noise_in(spot, b_bits, seeds[c]);
        }
        chop += val * b_weight;
    }
    let slope = chop - up * dot(chop, up);
    let strength = fade * sea.waves * sea.wind * (1.0 + 0.65 * gust);
    return vec4f(slope * strength * 0.091 * inverseSqrt(1.0 + 0.09 * footprint), strength * gust);
}

// A single hash gives three independent components at each corner. The
// larger patches bend the finer ones so their axes do not line up.
fn ripple_band(p: Spot, bits: u32, seed: u32) -> vec3f {
    let wave = f32(1u << bits) * STEP;
    let f = (vec3f(p.at & vec3i((1 << bits) - 1)) * STEP + p.rest) / wave;
    let whole = floor(f);
    let cell = (p.at >> vec3u(bits)) + vec3i(whole);
    let t = f - whole;
    let w = t * t * (3.0 - 2.0 * t);
    if (FAST_WIND) {
        let r0 = mix(unpack4x8snorm(corner_hash(cell, seed)).xyz,
                     unpack4x8snorm(corner_hash(cell + vec3i(1, 0, 0), seed)).xyz, w.x);
        let r1 = mix(unpack4x8snorm(corner_hash(cell + vec3i(0, 1, 0), seed)).xyz,
                     unpack4x8snorm(corner_hash(cell + vec3i(1, 1, 0), seed)).xyz, w.x);
        let z0 = mix(r0, r1, w.y);
        let r2 = mix(unpack4x8snorm(corner_hash(cell + vec3i(0, 0, 1), seed)).xyz,
                     unpack4x8snorm(corner_hash(cell + vec3i(1, 0, 1), seed)).xyz, w.x);
        let r3 = mix(unpack4x8snorm(corner_hash(cell + vec3i(0, 1, 1), seed)).xyz,
                     unpack4x8snorm(corner_hash(cell + vec3i(1, 1, 1), seed)).xyz, w.x);
        return mix(z0, mix(r2, r3, w.y), w.z);
    }
    var row: array<vec3f, 4>;
    for (var i = 0; i < 4; i++) {
        let c = cell + vec3i(0, i & 1, i >> 1);
        let a = unpack4x8snorm(corner_hash(c, seed)).xyz;
        let b = unpack4x8snorm(corner_hash(c + vec3i(1, 0, 0), seed)).xyz;
        row[i] = mix(a, b, w.x);
    }
    return mix(mix(row[0], row[1], w.y), mix(row[2], row[3], w.y), w.z);
}

// Break up the long, regular ripple trains with patches of moving water.
// Vary the heading over several metres and the strength down to a hand span.
// Each scale travels at its own speed and fades before it falls between pixels.
struct Ripples {
    drift : vec3f,
    chop : vec3f,
    gain : f32,
}

fn ripples(p: vec3f, footprint: f32) -> Ripples {
    if (sea.wind == 0.0 || footprint >= 0.95) { return Ripples(vec3f(0.0), vec3f(0.0), 1.0); }
    let rest = F.eye_rest + p;
    let flow = sea.clock * vec3f(-0.36, 0.79, 0.38);
    let strength = min(1.0, sea.wind) * (1.0 - smoothstep(0.25, 0.95, footprint));
    let roll = ripple_band(Spot(F.eye_at, rest - flow * 1.52), 10u, 231u);
    let bent = rest + roll * 0.54;
    var chop = vec3f(0.0);
    if (!FAST_WIND || footprint < 0.25) {
        chop = ripple_band(Spot(F.eye_at, bent - flow * 0.68), 7u, 357u)
             * (1.0 - smoothstep(0.08, 0.25, footprint));
    }
    var fine = vec3f(0.0);
    if (footprint < 0.06) {
        fine = ripple_band(Spot(F.eye_at, bent + chop * 0.10 - flow * 0.36), 5u, 179u)
             * (1.0 - smoothstep(0.018, 0.06, footprint));
    }
    let drift = roll * 1.02 + chop * 0.138 + fine * 0.032;
    let gain = clamp(0.78 + roll.y * 0.57 + chop.x * 0.30, 0.36, 1.35);
    return Ripples(drift * strength, (0.048 * chop + 0.075 * fine) * strength, mix(1.0, gain, strength));
}
