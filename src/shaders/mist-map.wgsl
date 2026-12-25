//! uses field chart sun air mist
// WHY: where fog lies. On clear nights the ground cools the air upon it; cold air is heavy, runs downhill and gathers in the low places,
// where it fogs. So for each place of a square of land around the eye this asks for the lowest ground nearby, water counting as ground, and
// how far the land around rises over it: a deep valley holds a deep bank, a plain a thin veil, and a hill none. The banks have a level top because it
// is one body of air. Read from the charts from above, which already know the ground's mean height. A few rows are asked anew in each frame,
// and each answer comes in slowly, so nothing jumps when a chart is drawn anew.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> mist : Mist;
@group(0) @binding(2) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(3) var depths : texture_depth_2d_array;
@group(0) @binding(4) var tiles : texture_2d_array<f32>;
@group(0) @binding(5) var tops : texture_2d_array<f32>;
@group(0) @binding(6) var level_ : sampler;
@group(0) @binding(7) var nearer : sampler_comparison;
@group(0) @binding(10) var<storage, read_write> lain : array<vec4f>;
@group(0) @binding(11) var lies_ : texture_storage_2d<rgba16float, write>;
@group(0) @binding(12) var sun_rows : texture_2d<u32>;      // sun.wgsl

const CHART = 16u;          // its texels are 64 m wide, and it reaches 32 km
const NEAR = 330.0;         // metres to the two rings of places asked
const WIDE_RING = 880.0;
const DEEP_BANK = 58.0;       // metres

// Height of the ground or the water over the sea, metres. y: 1 if it is known. z: 1 for the open sea.
fn ground_at(rel: vec3f) -> vec3f {
    let level = max(CHART, F.charts_from);
    let k = SUN_CHARTS + level % TOP_CHARTS;
    let c = charts[k];
    if (c.half_ == 0.0 || level_of(c) != level) { return vec3f(0.0); }
    let p = on_chart(c, rel);
    if (any(p.xy < vec2f(0.004)) || any(p.xy > vec2f(0.996))) { return vec3f(0.0); }
    let t = textureSampleLevel(tops, level_, p.xy, layer_of(c), 0.0);
    if (t.y < 0.5) { return vec3f(0.0); }
    let q = vec3f(p.xy - 0.5, t.x / t.y) * 2.0 * c.half_;
    let there = c.right * q.x + c.up * q.y + c.towards * q.z - c.offset;
    let away = max(length(there), 1.0);
    let high = 1000.0 * height_after(F.high, dot(there, normalize(-F.middle)) / away, away * 0.001);
    let lake = lake_level(normalize(there - F.middle));
    return vec3f(max(high, lake), 1.0, select(0.0, 1.0, high < -1.5 && lake <= 0.0));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let at = vec2u(id.x, id.y + mist.row);
    if (at.y >= MIST_SIDE) { return; }
    let s = ((vec2f(at) + 0.5) / f32(MIST_SIDE) * 2.0 - 1.0) * mist.half_;
    let rel = mist.x * s.x + mist.z * s.y - mist.off;
    let up = normalize(rel - F.middle);
    let own = ground_at(rel);
    var low = exp(-(own.x - mist.base) / 14.0);
    var mean = own.x;
    var known = own.y;
    for (var i = 0u; i < 16u; i++) {
        let turn = (f32(i) + select(0.0, 0.5, i >= 8u)) * TAU / 8.0;
        let g = ground_at(rel + (mist.x * cos(turn) + mist.z * sin(turn)) * select(NEAR, WIDE_RING, i >= 8u));
        known *= g.y;
        // Not the very lowest, or a single ditch would let the bank down: the least of all, softly.
        low += exp(-(g.x - mist.base) / 14.0);
        mean += g.x;
    }
    var now = vec4f(-3000.0, 0.0, 0.0, 0.0);
    if (known > 0.0) {
        let floor_ = mist.base - 14.0 * log(max(low / 17.0, 1e-30));
        mean /= 17.0;
        let place = Spot(F.eye_at, F.eye_rest + rel - mist.drift);
        // Banks and gaps, a few hundred metres to a kilometre and more wide. They drift with what little wind there is.
        let broad = noise_in(place, 19u, 911u);
        let small = noise_in(place, 17u, 912u);
        let deep = (5.0 + min(0.34 * max(mean - floor_, 0.0), DEEP_BANK)) * mist.amount;
        let bank = smoothstep(-0.30, 0.26, broad + 0.6 * small + 0.008 * deep);
        let damp = 1.0 - smoothstep(0.30, 0.66, arid_at(Spot(F.eye_at, F.eye_rest + rel)));
        let top = floor_ + deep * (1.0 + 0.6 * small) + 3.0;
        var lit = 0.0;
        if (dot(up, F.sun) > -0.02) {
            lit = sun_free(rel + up * (top - mist.base), up, 40.0, 4u);
        }
        now = vec4f(top - mist.base, bank * damp * mix(1.0, 0.30, own.z) * (1.0 - smoothstep(2200.0, 3000.0, top)), lit, 0.0);
    }
    let k = at.y * MIST_SIDE + at.x;
    let was = lain[k];
    var next = now;
    if (mist.fresh == 0.0) {
        // A bank thins out before its top may go far: one that has none yet takes the new top at once.
        let there = select(mix(was.x, now.x, 0.0216), now.x, was.y < 0.004);
        next = vec4f(select(was.x, there, known > 0.0), mix(was.y, now.y, 0.0216), mix(was.z, now.z, 0.083), 0.0);
    }
    lain[k] = next;
    textureStore(lies_, at, next);
}
