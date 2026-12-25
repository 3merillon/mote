//! uses field chart open
// WHY: how deep the water is around the eye. Waves of the open sea belong where they do not feel the bottom; nearer in, the shore has
// its own. The answer must hang on the place and not on what a ray happens to hit, or a boulder under water would cut an edge into the
// waves above it. So it is read from the charts from above into two square maps, a few rows a frame, and each answer comes in slowly.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> open : Open;
@group(0) @binding(2) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(3) var tops : texture_2d_array<f32>;
@group(0) @binding(4) var level_ : sampler;
@group(0) @binding(5) var<storage, read_write> depths_kept : array<f32>;
@group(0) @binding(6) var laid : texture_storage_2d_array<rgba16float, write>;

fn sample_chart(c: Chart, rel: vec3f) -> vec2f {
    if (c.half_ <= 0.0) { return vec2f(0.0); }
    let p = on_chart(c, rel);
    if (any(p.xy < vec2f(0.008)) || any(p.xy > vec2f(0.992))) { return vec2f(0.0); }
    let t = textureSampleLevel(tops, level_, p.xy, layer_of(c), 0.0);
    if (t.y < 0.5) { return vec2f(0.0); }
    let q = vec3f(p.xy - 0.5, t.x / t.y) * 2.0 * c.half_;
    let there = c.right * q.x + c.up * q.y + c.towards * q.z - c.offset;
    let y = dot(there, normalize(-F.middle));
    return vec2f(-(open.height + y + 0.5 * (dot(there, there) - y * y) / open.radius), 1.0);
}

// Metres of water at a place. y: 1 if a chart knows it.
fn deep_at(rel: vec3f, wanted: u32) -> vec2f {
    let end = min(F.charts_from + TOP_CHARTS, 28u);
    for (var lv = max(select(7u, 11u, wanted >= 15u), F.charts_from); lv < end; lv++) {
        let k = SUN_CHARTS + lv % TOP_CHARTS;
        let c = charts[k];
        if (c.half_ == 0.0 || level_of(c) != lv) { continue; }
        var now_d = sample_chart(c, rel);
        if (now_d.y > 0.0) {
            if (c.shown < 1.0) {
                let old_d = sample_chart(charts[ALL_CHARTS + k], rel);
                if (old_d.y > 0.0) { now_d.x = mix(old_d.x, now_d.x, c.shown); }
            }
            return now_d;
        }
    }
    return vec2f(0.0);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let at = vec2u(id.x, id.y + open.row);
    let far = id.z == 1u;
    let s = (vec2f(at) + 0.5) / f32(OPEN_SIDE) * 2.0 - 1.0;
    let p = s * select(NEAR_HALF, FAR_HALF, far) - select(open.near_off, open.far_off, far);
    let up = normalize(-F.middle);
    let rel = open.map_x * p.x + open.map_y * p.y - up * (open.height + 0.5 * dot(p, p) / open.radius);
    // One texel of the map holds four of the chart's, or a stone would count for the ground around it.
    let r = select(NEAR_HALF, FAR_HALF, far) / f32(OPEN_SIDE) * 0.5;
    var sum = vec2f(0.0);
    for (var n = 0u; n < 4u; n++) {
        let o = vec2f(f32(n & 1u) * 2.0 - 1.0, f32(n >> 1u) * 2.0 - 1.0) * r;
        sum += deep_at(rel + open.map_x * o.x + open.map_y * o.y, select(11u, 15u, far));
    }
    let k = (id.z * OPEN_SIDE + at.y) * OPEN_SIDE + at.x;
    // Nobody knows: take it for deep. That is so over all oceans, whose floors the charts do not always hold.
    var now = 500.0;
    if (sum.y > 0.0) { now = clamp(sum.x / sum.y, -50.0, 500.0); }
    depths_kept[k] = now;
    textureStore(laid, at, 2u * OPEN_SQUARES + id.z, vec4f(now, 0.0, 0.0, 0.0));
}
