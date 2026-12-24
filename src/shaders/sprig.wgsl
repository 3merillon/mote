// WHY: the boughs of a bush and the fronds of a fern, said once, so that a plant and the shadow it throws are the same plant.
// Whoever uses this file has `Herb` and `Kind` (flora.wgsl) and gives the three directions of the meadow: side, up, forward.
//
// Bushes in photographs are no hedges: some boughs rise from one root, bare below, each with side shoots, each shoot with twigs and leaves
// on them. The outline is ragged, one sees into the bush, and it is dark in there.
struct Card {
    middle: vec3f, half_: vec3f,        // of one row of two corners
    long: f32, level: f32,              // metres from end to end; how far up the plant, 0 to 1
    bare: f32, shown: f32,              // share of it without leaves, from its foot
}
const BOUGHS = 6u;

fn turned(p: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(c * p.x + s * p.y, c * p.y - s * p.x); }

fn frond(herb: Herb, k: Kind, i: u32, row: f32, ray: vec3f, turf: mat3x3f, sway: vec3f, most: f32) -> Card {
    let share = clamp(herb.count - f32(i), 0.0, 1.0);
    if (share <= 0.0 || f32(i) >= k.stalks * 1.4) { return Card(vec3f(0.0), vec3f(0.0), 0.0, 0.0, 0.0, 0.0); }
    let h = unpack4x8unorm(hash2(herb.identity, i));
    let bunch = pow(most / max(herb.count, 4.0), 0.42);
    let turn = 2.3999632 * f32(i) + 6.2831853 * unit(herb.identity);
    let fan = turf * vec3f(cos(turn), 0.0, sin(turn));
    let long = herb.high * (0.95 + 0.45 * h.x) * share;
    let steep = 0.75 + 0.6 * h.y;
    let middle = herb.root + long * (fan * row * (0.34 + 0.34 * h.z + 0.22 * row) + turf[1] * row * (1.30 * steep - 0.42 * row)) + sway * 0.30 * row * row * long;
    return Card(middle, normalize(cross(fan, turf[1])) * long * 0.20 * mix(1.0, bunch, 0.8), long, row, 0.0, 1.0);
}

// Where a bough is, `t` of the way from the root to its tip, as metres from the root.
fn bough_at(herb: Herb, wide: f32, b: u32, t: f32, turf: mat3x3f) -> vec3f {
    let h = unpack4x8unorm(hash2(herb.identity ^ 0x5bd1u, b));
    let turn = 2.3999632 * f32(b) + 6.2831853 * unit(herb.identity) + 0.9 * (h.x - 0.5);
    let far_ = wide * select(0.46 + 0.42 * h.y, 0.22 * h.y, b == 0u);
    let tall = herb.high * (0.62 + 0.30 * h.z) * (1.0 - 0.18 * far_ / max(wide, 0.001));
    return turf * vec3f(cos(turn) * far_ * t, tall * t * (1.35 - 0.35 * t), sin(turn) * far_ * t);
}

fn spray(herb: Herb, k: Kind, i: u32, row: f32, ray: vec3f, turf: mat3x3f, sway: vec3f, most: f32) -> Card {
    let share = clamp(herb.count - f32(i), 0.0, 1.0);
    if (share <= 0.0) { return Card(vec3f(0.0), vec3f(0.0), 0.0, 0.0, 0.0, 0.0); }
    let h = unpack4x8unorm(hash2(herb.identity, i));
    let g = unpack4x8unorm(hash2(herb.identity, i + 700u));
    let bunch = pow(most / max(herb.count, 4.0), 0.42);
    let wide = 0.5 * k.wide * herb.stands * herb.high;
    let reach = (0.30 * herb.high + 0.24 * wide) * (0.75 + 0.55 * h.w);
    let b = i % BOUGHS;
    var foot = vec3f(0.0);
    var tip = vec3f(0.0);
    var droop = 0.0;
    var half_ = 0.0;
    var bare = 0.0;
    if (i < BOUGHS) {
        // The bough itself, out to where its last leaves hang.
        let middle = bough_at(herb, wide, b, 0.62, turf);
        tip = bough_at(herb, wide, b, 1.0, turf) * 1.16;
        droop = 0.0;
        half_ = 0.52 * reach;
        // As few boughs stand for the whole bush far off, leaves come down to the foot.
        bare = 0.42 * smoothstep(4.0, 12.0, herb.count) * smoothstep(0.2, 0.7, herb.high);
        foot = mix(vec3f(0.0), middle, 0.0);
    } else {
        let t = 0.34 + 0.62 * fract(f32(i) * 0.6180340 + 0.3 * h.x);
        foot = bough_at(herb, wide, b, t, turf);
        let along = normalize(bough_at(herb, wide, b, t + 0.1, turf) - foot);
        let turn = 6.2831853 * h.y;
        let round_ = turf * vec3f(cos(turn), 0.15 + 0.35 * h.z, sin(turn));
        tip = foot + reach * share * normalize(0.75 * along + 1.05 * round_);
        droop = 0.10 * reach;
        half_ = 0.44 * reach;
        bare = 0.08;
    }
    // One that points at the eye would show its edge: it is turned out of the way.
    var axis = tip - foot;
    axis -= ray * (0.6 * dot(axis, ray));
    let bent = foot + axis * row - turf[1] * droop * 4.0 * row * (1.0 - row) * (row - 0.4);
    let level = clamp(dot(bent, turf[1]) / max(herb.high, 0.01), 0.0, 1.0);
    let middle = herb.root + bent + sway * herb.high * 0.35 * level;
    // Turned half towards whoever looks, so that none is seen from its edge.
    let side = normalize(cross(axis, ray + 0.9 * (vec3f(g.x, g.y, g.z) - 0.5)) + 1e-6 * turf[0]);
    return Card(middle, side * half_ * bunch * share, length(axis), level, bare, 1.0);
}

// How much of the sun is left after the leaves between a place in the bush and its rim, and how much of the sky.
fn within_bush(herb: Herb, k: Kind, p: vec3f, sun: vec3f, up: vec3f) -> vec2f {
    let high = 0.56 * herb.high;
    let wide = max(0.5 * k.wide * herb.stands * herb.high * 0.95, 0.01);
    let off = p - herb.root - up * 0.52 * herb.high;
    let y = dot(off, up);
    let sy = dot(sun, up);
    let q = vec4f((off - up * y) / wide, y / high);
    let d = vec4f((sun - up * sy) / wide, sy / high);
    let a = dot(d, d);
    let b = dot(q, d);
    let c = dot(q, q) - 1.1;
    var way = 0.0;
    if (c < 0.0) { way = (sqrt(b * b - a * c) - b) / a; }
    let rim = clamp(1.0 - dot(q, q), 0.0, 1.0);
    return vec2f(exp(-2.6 * way / max(herb.high, wide)), clamp(0.62 + 0.40 * q.w - 0.42 * rim, 0.14, 1.0));
}

// What a card of leaves shows at a place on it: 0 nothing, 1 wood, 2 a leaf. y: how bright, z: a number of the leaf's own.
// `at` runs from side to side and from foot to tip, `size` is half its width and its length in metres, `pixel` a pixel's width there.
fn leafage(at: vec2f, size: vec2f, bare: f32, blade: f32, pixel: f32, own: f32) -> vec3f {
    let u = at.y;
    let v = clamp((u - bare) / (1.0 - bare), 0.0, 1.0);
    let round_ = pow(max(4.0 * v * (1.0 - v), 0.0), 0.55) * (1.12 - 0.34 * v);
    let seed = u32(own * 65535.0);
    if (size.x < 2.2 * pixel) {                      // too small for leaves: their outline alone
        if (abs(at.x) > 0.86 * round_) { return vec3f(0.0); }
        return vec3f(2.0, 0.74, 0.5);
    }
    let x = at.x * size.x + 0.10 * size.x * sin(4.7 * u + 6.2831853 * own) * u;
    let y = u * size.y;
    // Twigs leave the stem to both sides, slanting up; along each, leaves by turns above and below it.
    let cell = max(blade, 3.0 * pixel);
    var found = vec3f(0.0);
    for (var layer = 0u; layer < 2u; layer++) {
        let c = cell * select(1.0, 0.86, layer == 1u);
        let hand = u32(x < 0.0) + 2u * layer;
        let q = vec2f(0.80 * abs(x) + 0.60 * y, 0.80 * y - 0.60 * abs(x)) / vec2f(c, 0.80 * c) + vec2f(0.0, 64.0 + 0.5 * f32(hand));
        let line = floor(q.y);
        let twig = u32(line) >> 1u;
        let t = unpack4x8unorm(hash2(twig + 131u * hand, seed));
        // Where this twig ends. Some are missing.
        let ends = size.x * round_ * (0.45 + 0.70 * t.x) * select(0.25, 1.0, t.y > 0.13);
        let slot = floor(q.x + t.z);
        let l = unpack4x8unorm(hash2(u32(slot + 40.0) + 977u * u32(line), seed ^ (hand * 7919u)));
        if (abs(x) < ends && u > bare * 0.9 && l.w > 0.10) {
            let lean = select(-0.62, 0.62, (u32(line) & 1u) == 1u) + 0.9 * (l.z - 0.5);
            let e = turned(vec2f(fract(q.x + t.z) - 0.5, (fract(q.y) - 0.5) * 0.9) - 0.10 * (l.xy - 0.5), lean);
            let r = vec2f(e.x / 0.60, e.y / (0.30 * (1.0 - 0.55 * e.x)));
            if (dot(r, r) < 1.0) {
                let rib = 0.90 + 0.22 * abs(r.y);
                found = vec3f(2.0, select(0.74 + 0.46 * l.y, 0.42 + 0.24 * l.y, layer == 1u) * rib, l.x);
                break;
            }
        }
    }
    if (found.x == 0.0) {
        let stem = size.y * 0.011 * (1.0 - 0.75 * u) + 0.30 * pixel;
        let away = abs(x);
        if (away < stem && u < 0.94) { return vec3f(1.0, 0.75 + 0.35 * (x / stem), 0.0); }
    }
    return found;
}
