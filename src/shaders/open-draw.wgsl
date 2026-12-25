// WHY: what the eye sees of the open sea: how high it stands along a ray, which way it faces, how rough it is within a pixel, and
// how white. Used by water.wgsl alone. A far pixel is a long, thin strip of water, so the looks are taken along that strip.

@group(0) @binding(31) var laid : texture_2d_array<f32>;
@group(0) @binding(32) var tiled : sampler;
@group(0) @binding(33) var<uniform> open : Open;

struct OpenWater { share : f32, height : f32, slope : vec3f, rough : f32, hidden : f32, foam : f32 }

// How much of the open sea there is at a place, 0 to 1, by the depth of the water and how fine the view is.
fn open_share(rel: vec3f, width: f32) -> f32 {
    if (open.amount <= 0.0 || width >= 40.0) { return 0.0; }
    let p = vec2f(dot(rel, open.map_x), dot(rel, open.map_y));
    var depth = 500.0;
    let far = (p + open.far_off) / (2.0 * FAR_HALF);
    let off = max(abs(far.x), abs(far.y));
    if (off < 0.5) {
        depth = mix(textureSampleLevel(laid, level_, far + 0.5, 2u * OPEN_SQUARES + 1u, 0.0).x, depth, smoothstep(0.42, 0.495, off));
        let near = (p + open.near_off) / (2.0 * NEAR_HALF);
        let edge = max(abs(near.x), abs(near.y));
        if (edge < 0.5) {
            depth = mix(textureSampleLevel(laid, level_, near + 0.5, 2u * OPEN_SQUARES, 0.0).x, depth, smoothstep(0.40, 0.495, edge));
        }
    }
    return open.amount * smoothstep(open.shoal, open.deep, depth) * (1.0 - smoothstep(6.0, 40.0, width));
}

fn on_open(rel: vec3f) -> vec2f { return vec2f(dot(rel, open.x), dot(rel, open.y)); }

fn open_height(p: vec2f, width: f32) -> f32 {
    var high = 0.0;
    for (var i = 0u; i < 3u; i++) {
        let level = log2(max(width * f32(OPEN_SIDE) / open.size[i], 1.0));
        if (level < 6.0) { high += textureSampleLevel(laid, tiled, open_uv(p, i, open), i, level).z; }
    }
    return clamp(high, -open.peak, open.peak);
}

// As crossing() in swell.wgsl, with both seas in it. Water this deep has no overhanging lips, and a wave is never steeper than so
// much, so a step may be as long as the gap allows.
fn open_crossing(at: vec3f, view: vec3f, mu: f32, scale: f32, share: f32, limit: f32, width: f32) -> f32 {
    let reach = (scale * sea.peak + share * open.peak) / mu;
    let ray = wave_ray(at, view, scale, -reach, reach);
    let from_ = on_open(at);
    let along = on_open(view);
    var t = -reach;
    var last = t;
    var gap = 0.0;
    var before = 1.0;
    for (var i = 0; i < 28; i++) {
        gap = clearance(ray, mu, t) - share * open_height(from_ + t * along, width);
        if (gap <= 0.0) { break; }
        if (t >= limit) { return limit + 1e-4; }
        last = t;
        before = gap;
        t += max(gap / (mu + 0.42 * share + 0.25), 0.03 + 0.4 * width);
    }
    if (gap > 0.0) { return min(t, reach); }
    var lo = last;
    var hi = t;
    for (var j = 0; j < 4; j++) {
        let mid = mix(lo, hi, clamp(before / max(before - gap, 1e-8), 0.1, 0.9));
        let g = clearance(ray, mu, mid) - share * open_height(from_ + mid * along, width);
        if (g > 0.0) { lo = mid; before = g; } else { hi = mid; gap = g; }
    }
    return mix(lo, hi, clamp(before / max(before - gap, 1e-8), 0.0, 1.0));
}

fn open_water(rel: vec3f, up: vec3f, view: vec3f, long_side: f32, width: f32, share: f32) -> OpenWater {
    if (share <= 0.0) { return OpenWater(); }
    let p = on_open(rel);
    let ahead = on_open(normalize(view - up * dot(view, up)));
    let along = ahead * long_side * 0.8;
    let across = vec2f(-ahead.y, ahead.x) * width * 0.8;
    // Gusts darken patches of a few dozen metres: more small waves here, fewer there. They also keep the squares from showing.
    let blown = Spot(F.eye_at, F.eye_rest + rel - sea.clock * 3.0 * open.x);
    let gust = noise_in(blown, 14u, 811u) + 0.6 * noise_in(blown, 12u, 812u) * (1.0 - smoothstep(4.0, 16.0, width));
    var slope = vec2f(0.0);
    var hidden = 0.0;
    var high = 0.0;
    var foam = 0.0;
    for (var i = 0u; i < OPEN_SQUARES; i++) {
        let size = open.size[i];
        let gain = select(1.0, clamp(1.0 + 0.7 * gust, 0.35, 1.7), i >= 2u);
        let uv = open_uv(p, i, open);
        // Where even its longest waves are narrower than a pixel, only how rough they make it is left: one look for the whole square.
        let seen = 1.0 - smoothstep(0.6, 1.0, width / open.longest[i]);
        if (seen <= 0.0) {
            let whole = textureLoad(laid, vec2u(0u), i + OPEN_SQUARES, 8);
            hidden += (whole.x + whole.y) * gain * gain;
            continue;
        }
        let a = textureSampleGrad(laid, tiled, uv, i, along / size, across / size);
        let b = textureSampleGrad(laid, tiled, uv, i + OPEN_SQUARES, along / size, across / size);
        slope += a.xy * gain * seen;
        high += a.z;
        hidden += max(0.0, b.x + b.y - dot(a.xy, a.xy) * seen * seen) * gain * gain;
        // A short wave breaks where a long one lifts it, seldom in its trough.
        foam += a.w * select(smoothstep(-0.10, 0.16, high / open.peak), 1.0, i == 0u);
    }
    hidden += open.fine * clamp(1.0 + 0.7 * gust, 0.35, 1.7);
    return OpenWater(share, share * high, share * (slope.x * open.x + slope.y * open.y), hidden, clamp(hidden / max(open.all_, 1e-5), 0.0, 1.0), min(1.0, foam));
}

// Air beaten in: white and dense where a crest has just broken, then torn into lace as it thins. The squares know foam only to half a
// metre, and drawn as they are the caps were soft round spots. So noise tears their rims, drawn out along the crests, and lies still on
// the water: it is counted on the largest square. Far off only what it covers is left.
fn open_foam(rel: vec3f, w: OpenWater, width: f32) -> f32 {
    if (w.foam < 0.01 || sea.foam <= 0.0) { return 0.0; }
    let q = fract(open_uv(on_open(rel), 0u, open)) * open.size.x;
    let place = Spot(vec3i(0), vec3f(q.x, q.y * 0.34, 0.0));
    let broad = noise_in(place, 9u, 821u) * (1.0 - smoothstep(0.7, 2.2, width));
    let small = noise_in(place, 7u, 822u) * (1.0 - smoothstep(0.2, 0.6, width));
    let fine = noise_in(place, 5u, 823u) * (1.0 - smoothstep(0.05, 0.16, width));
    let torn_by = 0.34 * broad + 0.34 * small + 0.26 * fine;
    let cut = 0.13 - torn_by;
    // Where it is and how thick: a dense lip, and behind it a veil in streaks through which the water shows.
    let there = smoothstep(cut, cut + 0.30, w.foam) * smoothstep(0.02, 0.2, w.foam);
    let thick = 0.30 + 0.62 * smoothstep(0.30, 0.95, w.foam + 1.1 * torn_by);
    let dense = there * mix(0.62, thick, 1.0 - smoothstep(0.7, 2.2, width));
    let near = 1.0 - smoothstep(0.06, 0.28, width);
    var torn = dense;
    if (near > 0.0) {
        let lace = whitewater(rel, vec3f(0.0), min(1.0, dense + 0.5 * w.foam), width) / max(sea.foam, 0.01);
        torn = mix(dense, clamp(lace * 0.95 + 0.62 * dense * dense, 0.0, 1.0), near);
    }
    return w.share * min(0.97, sea.foam * torn);
}
