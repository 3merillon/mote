//! uses air chart cloud
// WHY: how high the land under the clouds lies, as a whole. Damp air rising off a high plain turns to drops a kilometre and more
// above that plain, not above the sea: with one height for the whole layer, clouds lay on every highland. So the layer's floor follows
// the land, but only its broad shape, tens of kilometres wide: single peaks still stand among the clouds, as they do. Read from the
// chart from above, which knows the mean height of the ground, and slow to change, so nothing jumps when a chart is drawn anew.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> C : Clouds;
@group(0) @binding(2) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(3) var tops : texture_2d_array<f32>;
@group(0) @binding(4) var level_ : sampler;
@group(0) @binding(5) var past : texture_2d<f32>;
@group(0) @binding(6) var out : texture_storage_2d<rgba16float, write>;
@group(0) @binding(7) var<storage, read_write> told : array<f32, 6>;
// Only cloud.wgsl asks for these two, and nothing here asks that of it.
@group(0) @binding(8) var noise_ : texture_3d<f32>;
@group(0) @binding(9) var again : sampler;

const TAPS = 40u;
const REACH = 26.0;         // km around a place that count

// Kilometres above the sea, never below it. y: 1 if it is known.
fn ground_at(p: vec3f) -> vec2f {
    let level = min(F.charts_from + TOP_CHARTS - 1u, 18u);
    let k = SUN_CHARTS + level % TOP_CHARTS;
    let c = charts[k];
    if (c.half_ == 0.0 || c.level != level) { return vec2f(0.0); }
    // Beyond the chart its rim stands in.
    var at = on_chart(c, p * 1000.0).xy - 0.5;
    at *= min(1.0, 0.49 / max(max(abs(at.x), abs(at.y)), 1e-6));
    let t = textureSampleLevel(tops, level_, at + 0.5, level % TOP_CHARTS, 0.0);
    if (t.y < 0.5) { return vec2f(0.0); }
    let q = vec3f(at, t.x / t.y) * 2.0 * c.half_;
    let there = c.right * q.x + c.up * q.y + c.towards * q.z - c.offset;
    let away = max(length(there), 1.0);
    let mu = dot(there, normalize(-F.middle)) / away;
    let d = away * 0.001;
    let r = SEA + F.high;
    // As in height_after: the small difference of two large numbers, taken apart.
    let high = F.high + (d * d + 2.0 * r * mu * d) / (sqrt(max(r * r + 2.0 * r * mu * d + d * d, 0.0)) + r);
    return vec2f(max(high, 0.0), 1.0);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let s = ((vec2f(id.xy) + 0.5) / FLOOR_SIDE * 2.0 - 1.0) * FLOOR_HALF + C.floor_off;
    let p = C.map_x * s.x + C.map_z * s.y;
    var sum = 0.0;
    var weight = 0.0;
    var known = 1.0;
    for (var i = 0u; i < TAPS; i++) {
        let away = sqrt((f32(i) + 0.5) / f32(TAPS));
        let turn = 2.3999632 * f32(i);
        let g = ground_at(p + (C.map_x * cos(turn) + C.map_z * sin(turn)) * away * REACH);
        let w = 1.0 - away * away * 0.8;
        // High ground counts for more than low: clouds clear the range, not its valleys.
        sum += w * g.x * g.x * g.x;
        weight += w;
        known *= g.y;
    }
    var next = vec2f(pow(sum / weight, 1.0 / 3.0), known);
    if (C.fresh == 0u) {
        let q = p + C.moved;
        let at = (vec2f(dot(q, C.floor_was_x), dot(q, C.floor_was_z)) - C.floor_was_off) / FLOOR_HALF;
        let was = textureSampleLevel(past, level_, clamp(at * 0.5 + 0.5, vec2f(0.5 / FLOOR_SIDE), vec2f(1.0 - 0.5 / FLOOR_SIDE)), 0.0).xy;
        if (was.y > 0.5) { next = vec2f(mix(was.x, next.x, 0.03 * known), 1.0); }
    }
    textureStore(out, id.xy, vec4f(next, 0.0, 0.0));
}

// What the whole layer spans, for the frame's own numbers: copied there by the host, unread.
@compute @workgroup_size(1)
fn tell() {
    var least = 1e9;
    var most = 0.0;
    for (var y = 0; y < i32(FLOOR_SIDE); y++) {
        for (var x = 0; x < i32(FLOOR_SIDE); x++) {
            let g = textureLoad(past, vec2i(x, y), 0).x * C.floor_share;
            least = min(least, g);
            most = max(most, g);
        }
    }
    let here = textureSampleLevel(past, level_, 0.5 - C.floor_off / FLOOR_HALF * 0.5, 0.0).x * C.floor_share;
    told[0] = C.low + here;
    told[1] = C.high + here;
    told[2] = C.low + least;
    told[3] = least;
    told[4] = most;
}
