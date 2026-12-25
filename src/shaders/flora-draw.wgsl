//! uses meadow flora sprig
// WHY: a plant is a handful of flat splats: heads, stalks and leaves, fronds, or the sprays of a bush. Each is three rows of two
// corners, enough to bend, and its outline is cut out in the fragment. Fewer are drawn farther off, and those that go shrink first.
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> herbs: array<Herb>;
@group(0) @binding(2) var<storage, read> lists: array<u32>;
@group(0) @binding(4) var<uniform> kinds: array<Kind, KINDS>;
@group(0) @binding(5) var ground: texture_2d<f32>;

const STALK = 10u; const LEAF = 11u; const NOTHING = 12u;
struct Tip {
    @builtin(position) p: vec4f,
    @location(0) uv: vec2f,
    @location(1) @interpolate(flat) shape: vec2u,       // what it is, and of which kind
    @location(2) light: vec3f,
    @location(3) @interpolate(flat) haze: vec3f,
    @location(4) @interpolate(flat) own: vec4f,         // chance, width in pixels, share of petal colour or length in metres, width in metres
    @location(5) sky: vec4f,                            // on a bush: light from the sky, and what of a bough is bare
}
fn none() -> Tip { return Tip(vec4f(2, 2, 2, 1), vec2f(0), vec2u(NOTHING, 0u), vec3f(0), vec3f(0), vec4f(0), vec4f(0)); }

@vertex
fn part(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Tip {
    let lod = vertex / 6u;
    let parts = PARTS[lod];
    let herb = herbs[lists[list_of(lod) + instance / parts]];
    let i = instance % parts;
    let k = kinds[herb.kind];
    let row = f32((vertex % 6u) / 2u) * 0.5;
    let side = f32(vertex % 2u) * 2.0 - 1.0;
    let near_ = length(herb.root);
    let ray = herb.root / max(near_, 0.01);
    let wind = unpack2x16float(herb.bend);
    let sway = grass_vector(vec3f(wind.x, 0.0, wind.y));
    let back = pow(clamp(dot(ray, F.sun), 0.0, 1.0), 4.0);
    let high_sun = max(dot(F.sun, grass.up), 0.0);

    var what = NOTHING;
    var middle = vec3f(0.0);            // of this row
    var out_ = vec3f(0.0);              // half its width, sideways
    var light = vec3f(0.0);
    var dilute = 1.0;
    var sky = vec4f(0.0);
    var h = unpack4x8unorm(hash2(herb.identity, i));

    if (k.form < FERN) {
        // Close by: head, stalk, head, stalk, and leaves with what is left. Far off heads alone.
        let far = lod == 2u;
        let stalks = u32(k.stalks);
        var n = i;
        var head = true;
        if (!far) {
            head = i < 2u * min(stalks, select(7u, 4u, lod == 1u));
            n = select(i, i / 2u, head);
        }
        if (far && i >= stalks) { return none(); }
        h = unpack4x8unorm(hash2(herb.identity, n + select(40u, 0u, head)));
        let g = unpack4x8unorm(hash(hash2(herb.identity, n + 9u)));
        let many = 4.0 + 3.0 * (1.0 - smoothstep(6.0, 12.0, near_));
        let share = select(clamp(herb.count - f32(i), 0.0, 1.0), clamp(many - f32(n), 0.0, 1.0), head);
        if (share <= 0.0) { return none(); }
        let turn = 6.2831853 * h.x;
        let fan = grass_vector(vec3f(cos(turn), 0.0, sin(turn)));
        let spread = 0.26 * k.wide * sqrt(h.y) * herb.stands;
        let foot = herb.root + fan * spread * select(0.35, 1.0, herb.stands > 1.0);
        let tall = herb.high * (0.70 + 0.42 * h.z) * share;
        let lean = fan * 0.20 * h.w + sway * (0.75 + 0.4 * g.x) + grass.wind * 0.03 * sin(grass.time * 4.1 + 6.3 * g.y) * fan;
        let bow = inverseSqrt(1.0 + dot(lean, lean));
        let top = foot + tall * bow * (grass.up + lean);
        light = herb.sky * 0.62 + herb.sun * (0.09 + 0.17 * high_sun + 0.18 * back * THROUGH);
        if (head && (far || (i & 1u) == 0u)) {
            what = k.form;
            // No smaller than a pixel: what it is too large then goes out of its colour.
            let true_ = k.head * (0.80 + 0.40 * g.z) * share * herb.stands * select(1.0, 1.22, far);
            let least = 0.62 * near_ / F.focal;
            let r = max(true_, least);
            dilute = min(1.0, (true_ * true_) / (r * r) * 1.6);
            let sunny = F.sun - grass.up * dot(F.sun, grass.up);
            let n_ = normalize(grass.up + 0.55 * sunny + 0.5 * lean + 0.35 * (grass_vector(vec3f(g.x - 0.5, 0.0, g.y - 0.5))) * 2.0);
            if (k.form == SPIKE) {
                let along = normalize(grass.up + 1.6 * lean);
                let tip = max(0.42 * tall, 2.0 * r);
                middle = top + along * tip * (row - 0.72);
                out_ = normalize(cross(along, ray)) * r;
            } else if (k.form == BALL) {
                middle = top + F.up * r * (2.0 * row - 1.0);
                out_ = F.right * r;
            } else {
                let x = normalize(cross(n_, F.ahead + 0.01 * F.up));
                middle = top + cross(x, n_) * r * (2.0 * row - 1.0);
                out_ = x * r;
                // Light comes through petals.
                let faces = dot(n_, F.sun);
                light = herb.sky * 0.95 + herb.sun * (0.05 + 0.27 * max(faces, 0.0) + 0.12 * back);
            }
        } else if (head) {
            what = STALK;
            let t = row;
            middle = foot + tall * bow * (grass.up * t + lean * t * (0.3 + 0.7 * t));
            out_ = normalize(cross(grass.up + lean, ray)) * max(0.0016 + 0.0012 * k.high, 0.42 * near_ / F.focal);
            light *= 0.45 + 0.55 * t;
        } else {
            what = LEAF;
            let long = (0.10 + 0.13 * h.z) * (0.6 + 0.8 * min(1.0, k.high)) * share;
            let from_ = foot + grass.up * tall * 0.42 * h.w * h.w;
            middle = from_ + long * (fan * row * 1.1 + grass.up * row * (1.15 - 0.75 * row)) + sway * 0.05 * row;
            out_ = normalize(cross(fan, grass.up)) * long * (0.13 + 0.10 * g.x);
            light *= 0.55 + 0.45 * row;
        }
    } else {
        let turf = mat3x3f(grass.side, grass.up, grass.forward);
        what = k.form;
        if (k.form == FERN) {
            let c = frond(herb, k, i, row, ray, turf, sway, f32(PARTS.x));
            if (c.shown == 0.0) { return none(); }
            middle = c.middle; out_ = c.half_;
            light = herb.sky * (0.25 + 0.45 * row) + herb.sun * (0.05 + 0.18 * high_sun + 0.27 * back * THROUGH) * (0.5 + 0.5 * row);
        } else {
            let c = spray(herb, k, i, row, ray, turf, sway, f32(PARTS.x));
            if (c.shown == 0.0) { return none(); }
            middle = c.middle; out_ = c.half_;
            dilute = c.long;
            // No two bushes of a kind have quite the same green, and the young ends of shoots are lighter.
            let t = unpack4x8unorm(hash(herb.identity ^ 0x2f1bu));
            let tint = mix(vec3f(0.82, 0.86, 0.86), vec3f(1.24, 1.10, 0.96), t.x) * (0.88 + 0.24 * t.y) * (0.90 + 0.26 * row * c.level);
            let open = within_bush(herb, k, middle + side * out_, F.sun, grass.up);
            light = herb.sun * tint * open.x;
            sky = vec4f(herb.sky * tint * open.y, c.bare);
        }
    }

    let p = middle + side * out_;
    let z = dot(p, F.ahead);
    if (z < 0.06) { return none(); }
    let shift = (axis_of(F) - 0.5 * vec2f(F.width, F.height)) * vec2f(1, -1);
    let xy = 2.0 * (vec2f(dot(p, F.right), dot(p, F.up)) * F.focal + shift * z) / vec2f(F.width, F.height);
    return Tip(vec4f(xy, z - 0.045, z), vec2f(side, 2.0 * row - 1.0), vec2u(what, herb.kind), light, herb.haze,
        vec4f(unit(hash2(herb.identity, i + 300u)), length(out_) * F.focal / z, dilute, length(out_)), sky);
}


@fragment
fn paint(t: Tip) -> @location(0) vec4f {
    let depth = F.deep * t.p.w;
    let bed = textureLoad(ground, vec2i(t.p.xy), 0);
    if (bed.w >= depth) { discard; }
    let k = kinds[t.shape.y];
    let fine = smoothstep(2.0, 5.0, t.own.y);          // too small on screen for its outline
    var dye = k.leaf * (0.78 + 0.50 * t.own.x);
    var shade = 1.0;
    switch t.shape.x {
        case STALK { dye = k.leaf * 0.85; }
        case LEAF {
            let u = 0.5 + 0.5 * t.uv.y;
            if (abs(t.uv.x) > 2.6 * sqrt(u) * (1.0 - u) + 0.06) { discard; }
            shade = 0.86 + 0.20 * abs(t.uv.x) + 0.22 * exp(-90.0 * t.uv.x * t.uv.x);
        }
        case FERN {
            let u = 0.5 + 0.5 * t.uv.y;
            let x = abs(t.uv.x);
            let wide = 1.9 * (1.0 - u) * smoothstep(0.02, 0.24, u) + 0.03;
            let tooth = abs(fract(u * 21.0 - x * 1.6) - 0.5) * 2.0;
            // Each leaflet has leaflets of its own, seen from close by.
            let lace = 0.20 * smoothstep(25.0, 70.0, t.own.y) * abs(fract(x * 11.0) - 0.5) * 2.0;
            if (x > min(1.0, wide) || (x > 0.05 && tooth > mix(1.1, 0.86 - 0.45 * x / wide - lace, fine))) { discard; }
            shade = (0.74 + 0.40 * (1.0 - tooth) * fine) * (0.72 + 0.42 * u);
        }
        case SHRUB {
            let pixel = t.own.w / max(t.own.y, 0.1);
            let size = vec2f(t.own.w, t.own.z);
            let at = vec2f(t.uv.x, 0.5 + 0.5 * t.uv.y);
            let found = leafage(at, size, t.sky.w, k.blade, pixel, t.own.x);
            var bright = found.y;
            var leaf = found.x == 2.0;
            // Here and there one is on its way out.
            dye = k.leaf * mix(vec3f(0.86, 0.90, 0.92), vec3f(1.20, 1.12, 1.0), found.z);
            dye = mix(dye, vec3f(0.26, 0.17, 0.05), 0.75 * smoothstep(0.955, 0.985, found.z));
            if (found.x == 1.0) { dye = vec3f(0.095, 0.074, 0.055); }
            if (k.stalks > 0.0 && at.y > t.sky.w) {
                // Its flowers, each in a cell of its own.
                let head = max(k.head, 2.4 * pixel);
                let spot = turned(vec2f(at.x * size.x, at.y * size.y), 9.0 * t.own.x) / (3.0 * head) + 40.0;
                let c = unpack4x8unorm(hash2(u32(spot.x) ^ 3571u, u32(spot.y) ^ u32(t.own.x * 65535.0)));
                let q = (fract(spot) - 0.5 - 0.30 * (c.xy - 0.5)) * 3.0;
                let rooms = 2.0 * size.x * size.y / (9.0 * k.head * k.head);
                let rim = abs(at.x) < 0.8 * sqrt(max(0.0, 4.0 * at.y * (1.0 - at.y)));
                if (rim && c.w < k.stalks / rooms && dot(q, q) < 1.0) {
                    let l = length(q);
                    let lobes = 0.5 + 0.5 * cos(atan2(q.y, q.x) * k.petals + 6.3 * c.z);
                    if (l < 0.72 + 0.28 * lobes) {
                        dye = mix(k.heart, k.petal, smoothstep(0.16, 0.34, l));
                        bright = (0.86 + 0.14 * lobes) * (0.85 + 0.2 * l);
                        leaf = true;
                    }
                }
            }
            if (bright == 0.0) { discard; }
            // Each leaf is turned its own way: some take the sun full, some edge on, and some have it behind them.
            let ray = normalize(F.ahead + ((t.p.x - axis_of(F).x) * F.right - (t.p.y - axis_of(F).y) * F.up) / F.focal);
            let behind = clamp(dot(ray, F.sun), 0.0, 1.0);
            let face = fract(7.3 * found.z + 3.1 * t.own.x);
            var lit = dye * (t.sky.rgb + t.light * (0.07 + 0.42 * face * face + 0.12 * face));
            if (leaf) { lit += dye * THROUGH * t.light * (0.05 + 0.30 * behind * behind * behind) * (1.0 - 0.6 * face); }
            return vec4f(lit * bright + t.haze, select(depth, -depth, grass.moving != 0u));
        }
        case SPIKE {
            let u = 0.5 + 0.5 * t.uv.y;
            // Whorls of flowers round a stem, some of them over, and the stem between.
            let whorl = u * k.petals;
            let bud = unpack4x8unorm(hash2(u32(max(whorl, 0.0)) + 31u * u32(t.uv.x > 0.0), u32(t.own.x * 65535.0)));
            let round_ = sqrt(max(0.0, 1.0 - 3.5 * pow(fract(whorl) - 0.5, 2.0)));
            let body = (1.0 - 0.66 * u) * mix(0.50, select(0.0, 0.40 + 0.60 * bud.x, bud.z > 0.16) * round_, fine);
            let x = abs(t.uv.x);
            if (x > max(body, 0.13)) { discard; }
            let bloom = smoothstep(0.0, 0.05, body - x) * (1.0 - smoothstep(0.80, 1.0, u));
            dye = mix(k.leaf, mix(k.petal, k.heart, 0.7 * bud.w * x), bloom);
            shade = 0.52 + 0.40 * bud.y + 0.22 * round_;
        }
        case BALL {
            let r = length(t.uv);
            if (r > 0.97) { discard; }
            let a = atan2(t.uv.y, t.uv.x);
            if (r > 0.80 + 0.17 * sin(a * 7.0 + 9.0 * t.own.x) * fine) { discard; }
            dye = k.petal; shade = 0.80 + 0.20 * t.uv.y;
        }
        case UMBEL {
            let r = length(t.uv);
            if (r > 0.98) { discard; }
            // Small umbels in an umbel, each a tuft of its own size, with stalks and gaps between.
            let spot = turned(t.uv * 2.9, 7.0 * t.own.x) + 40.0;
            let c = unpack4x8unorm(hash2(u32(spot.x) ^ 811u, u32(spot.y) ^ u32(t.own.x * 65535.0)));
            let q = fract(spot) - 0.5 - 0.34 * (c.xy - 0.5);
            let a = atan2(q.y, q.x);
            let most = (0.34 + 0.16 * c.z) * (0.84 + 0.16 * sin(7.0 * a + 6.0 * c.w) * smoothstep(9.0, 20.0, t.own.y));
            if (fine > 0.5 && length(q) > most) { discard; }
            dye = mix(k.petal, vec3f(0.42, 0.46, 0.22), 0.22 * c.w); shade = 0.74 + 0.36 * (0.5 - length(q)) + 0.16 * c.y;
        }
        default {
            let r = length(t.uv);
            if (r > 0.99) { discard; }
            let a = atan2(t.uv.y, t.uv.x) + 6.2831853 * t.own.x;
            let lobes = 0.5 + 0.5 * cos(a * k.petals);
            let cup = t.shape.x == CUP;
            let edge = mix(0.88, select(0.68 + 0.31 * sqrt(lobes), 0.80 + 0.19 * sqrt(lobes), cup), fine);
            if (r > edge) { discard; }
            let heart = select(0.30, 0.22, cup);
            dye = mix(k.heart, k.petal, smoothstep(heart, heart + 0.06, r));
            shade = mix(1.0, (0.80 + 0.20 * lobes) * (0.82 + 0.20 * r), fine);
        }
    }
    if (t.shape.x < FERN) { dye = mix(k.leaf, dye, t.own.z); }
    return vec4f(dye * shade * t.light + t.haze, select(depth, -depth, grass.moving != 0u));
}

// The dark under a bush, laid on the ground that is there.
struct Dark { @builtin(position) p: vec4f, @location(0) @interpolate(flat) root: vec3f, @location(1) @interpolate(flat) wide: vec2f }
@vertex
fn below(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Dark {
    let herb = herbs[lists[list_of(3u) + instance]];
    let k = kinds[herb.kind];
    let wide = 0.62 * k.wide * herb.stands * herb.high + 0.05;
    let corner = 2.0 * vec2f(vec2u(vertex & 1u, vertex >> 1u)) - 1.0;
    let z = dot(herb.root, F.ahead);
    if (z < wide + 0.1) { return Dark(vec4f(2, 2, 2, 1), vec3f(0), vec2f(1)); }
    let shift = (axis_of(F) - 0.5 * vec2f(F.width, F.height)) * vec2f(1, -1);
    let xy = 2.0 * ((vec2f(dot(herb.root, F.right), dot(herb.root, F.up)) + 1.5 * wide * corner) * F.focal / (z - wide) + shift) / vec2f(F.width, F.height);
    let lim = select(300.0, 88.0, k.form == FERN);
    let shadow_fade = (1.0 - smoothstep(0.65 * lim, lim, length(herb.root))) * smoothstep(0.05, 0.25, herb.high / max(k.high, 0.1));
    return Dark(vec4f(xy, 1, 1), herb.root, vec2f(wide, shadow_fade));
}
@fragment
fn darken(d: Dark) -> @location(0) vec4f {
    let near_ = textureLoad(ground, vec2i(d.p.xy), 0).w;
    if (near_ <= 0.0) { discard; }
    let pixel = (d.p.xy - axis_of(F)) / F.focal;
    let off = ((F.ahead + pixel.x * F.right - pixel.y * F.up) * (F.deep / max(near_, 1e-6)) - d.root) / d.wide.x;
    return vec4f(0, 0, 0, 0.45 * d.wide.y * exp(-2.4 * dot(off, off)));
}
