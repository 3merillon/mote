//! uses field forest stored march chart sun dome
// WHY: for `npm run check` only. Shadows come from charts, pictures of the ground as the sun sees it. Here the same
// question is asked of the ground itself, by marching a ray to the sun. And points on the ground are remembered, so
// that the light on them can be followed while the eye or the sun moves.

@group(0) @binding(3) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(4) var depths : texture_depth_2d_array;
@group(0) @binding(5) var tiles : texture_2d_array<f32>;
@group(0) @binding(6) var tops : texture_2d_array<f32>;
@group(0) @binding(7) var skylines : texture_2d_array<f32>;
@group(0) @binding(8) var level_ : sampler;
@group(0) @binding(9) var nearer : sampler_comparison;
@group(0) @binding(10) var picture : texture_2d<f32>;                   // nearness in the fourth channel
@group(0) @binding(11) var offsets : texture_2d<u32>;                   // and which way the ground faces
@group(0) @binding(12) var<storage, read_write> points : array<Point>;
@group(0) @binding(13) var<storage, read_write> answers : array<vec4f>;  // sun by chart, sun by ray, sky by chart, sky by rays
struct Point { at : vec3i, there : u32, rest : vec3f, cell : f32, n : vec3f, spare1 : u32 }

const TALLEST = 0.0;
const PATIENCE = 3000u;
fn exact(leaf: Leaf, p: vec3f) -> vec4f { return coarse(leaf, p); }
const APART = 8u;       // pixels between points

// A patch of the chart around (16,16) in texels. With the eye over the intersection of
// four texels each compass step lands halfway between two texels. Ask again above the roof.
@compute @workgroup_size(1)
fn bounce() {
    var c: Chart;
    c.right = vec3f(1.0, 0.0, 0.0);
    c.up = vec3f(0.0, 1.0, 0.0);
    c.towards = vec3f(0.0, 0.0, 1.0);
    c.half_ = 0.5 * f32(TOP_SIZE);
    let centre = vec2f(16.0 - c.half_);
    answers[0] = vec4f(glow_ring(c, 0u, vec3f(centre, 0.0)), glow_ring(c, 0u, vec3f(centre, c.half_)));
}

@compute @workgroup_size(8, 8)
fn remember(@builtin(global_invocation_id) id: vec3u) {
    let across = u32(F.width) / APART;
    if (id.x >= across || id.y >= u32(F.height) / APART) { return; }
    let p = id.xy * APART + APART / 2u;
    let near_ = textureLoad(picture, p, 0).w / F.deep;
    var r : Point;
    if (near_ > 0.0) {
        let ray = F.ahead + (F.right * (f32(p.x) + 0.5 - axis_of(F).x) + F.up * (axis_of(F).y - f32(p.y) - 0.5)) / F.focal;
        let rel = ray / near_ + F.eye_rest;
        let steps = floor(rel / F.unit);
        r.at = F.eye_at + vec3i(steps);
        r.rest = rel - steps * F.unit;
        r.there = 1u;
        let o = textureLoad(offsets, p, 0);
        r.n = normalize(unpack4x8snorm(o.y).xyz);
        r.cell = f32(o.x >> 24u) / 16.0 / (near_ * F.focal);       // the splats' spacing, as shade.wgsl stores it
    }
    points[id.y * across + id.x] = r;
}

@compute @workgroup_size(64)
fn ask(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= arrayLength(&points)) { return; }
    let p = points[id.x];
    if (p.there == 0u) { answers[id.x] = vec4f(-1.0); return; }
    let rel = from_eye(F, p.at) + p.rest;
    var free = 0.0;
    if (dot(p.n, F.sun) > 0.0) { free = sun_free(rel, p.n, p.cell, 12u); }
    let sky = sky_on(rel, p.n, vec3f(1.0, 0.0, 0.0), vec3f(1.0), vec3f(0.0), vec3f(0.0));
    answers[id.x] = vec4f(free, answers[id.x].y, sky.share, answers[id.x].w);
}

// How buried the sky light took each place to be, and how far the highest top of the four texels round it stands over
// it, in texels of the smallest chart from above that holds it, as sky_on finds that chart. Buried with nothing standing
// over it, the roof was only a larger chart's own top come down again.
@compute @workgroup_size(64)
fn buried(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= arrayLength(&points)) { return; }
    let p = points[id.x];
    if (p.there == 0u) { answers[id.x] = vec4f(-1.0); return; }
    let rel = from_eye(F, p.at) + p.rest;
    let sky = sky_on(rel, p.n, vec3f(1.0, 0.0, 0.0), vec3f(1.0), vec3f(0.0), vec3f(0.0));
    let size = log2(max(max(length(rel) * 1.3, F.deep * 1.5) / FIRST_HALF, 1.0));
    var l = max(u32(floor(size)) + 1u, F.charts_from);
    let end = min(F.charts_from + TOP_CHARTS, 27u);
    while (l < end && out_of_top(l, rel)) { l++; }
    var over = -99.0;
    if (l < end) {
        let c = chart_from_above(l, 0u);
        let q = on_chart(c, rel);
        let base = vec2i(floor(q.xy * f32(TOP_SIZE) - 0.5));
        for (var i = 0; i < 4; i++) {
            let t = textureLoad(tops, clamp(base + vec2i(i & 1, i >> 1), vec2i(0), vec2i(i32(TOP_SIZE) - 1)), layer_from_above(l, 0u), 0);
            if (t.y > 0.5) { over = max(over, (t.x / t.y + 0.5 - q.z) * f32(TOP_SIZE)); }
        }
    }
    answers[id.x] = vec4f(sky.buried, over, f32(l), sky.share);
}

// The share of all a place faces that is sky, by 48 rays, for one point in eight.
@group(0) @binding(14) var<uniform> part : vec4u;
@compute @workgroup_size(64)
fn march_all(@builtin(global_invocation_id) id: vec3u) {
    let index = id.x * 8u + part.x / 6u;
    if (index >= arrayLength(&points)) { return; }
    let p = points[index];
    if (p.there == 0u) { return; }
    if (part.x % 6u == 0u) { answers[index].w = 0.0; }
    let rel = from_eye(F, p.at) + p.rest;
    let up = normalize(rel - F.middle);
    let cell = leaf_at(rel).edge / 16.0;
    let b = beside(p.n);
    var seen_ = 0.0;
    for (var k = part.x % 6u; k < 48u; k += 6u) {
        let r = sqrt((f32(k) + 0.5) / 48.0);
        let turn = f32(k) * 2.39996;
        let ray = b * (r * vec2f(cos(turn), sin(turn))) + p.n * sqrt(1.0 - r * r);
        if (dot(ray, up) <= 0.0) { continue; }
        if (march(rel + p.n * (2.0 * cell), ray, 0.0, 2e5, 1.0).t < 0.0) { seen_ += 1.0; }
    }
    answers[index].w += seen_ / 48.0;
}

@compute @workgroup_size(64)
fn march_there(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= arrayLength(&points)) { return; }
    let p = points[id.x];
    if (p.there == 0u) { return; }
    let rel = from_eye(F, p.at) + p.rest;
    var free = 0.0;
    if (dot(p.n, F.sun) > 0.0) {
        // The march knows the ground as its bricks' parents have it, good to a cell or two. Lifted that far the way the
        // place faces, it also moves across the light and out of the thin end of a far shadow; raised as far over its
        // ground towards the sun only, it leaves out what stands close. Shut if either is.
        let cell = leaf_at(rel).edge / 16.0;
        let ahead = 3.0 * cell / max(dot(p.n, F.sun), 0.01);
        let shut = march(rel + p.n * (3.0 * cell), F.sun, 0.0, 1e6, 1.0).t > 0.0
            || march(rel + F.sun * ahead, F.sun, 0.0, 1e6, 1.0).t > 0.0;
        free = select(1.0, 0.0, shut);
    }
    answers[id.x].y = free;
}
