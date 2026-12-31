//! uses field curve forest march sun-map sun open-sky sky-grid sky-access
// WHY: for `npm run check` only. Shadows come from the sun's own view of the world. Here the same
// question is asked of the ground itself, by marching a ray to the sun. And points on the ground are remembered, so
// that the light on them can be followed while the eye or the sun moves.

@group(0) @binding(3) var<uniform> levels : array<SunLevel, SUN_MAPS>;
@group(0) @binding(4) var sun_table : texture_2d_array<u32>;
@group(0) @binding(5) var sun_store : texture_2d_array<u32>;
@group(0) @binding(6) var sun_roofs : texture_2d_array<u32>;
@group(0) @binding(7) var texels_ : sampler;
@group(0) @binding(8) var level_ : sampler;
@group(0) @binding(10) var picture : texture_2d<f32>;                   // nearness in the fourth channel
@group(0) @binding(11) var offsets : texture_2d<u32>;                   // and which way the ground faces
@group(0) @binding(12) var<storage, read_write> points : array<Point>;
@group(0) @binding(13) var<storage, read_write> answers : array<vec4f>;  // sun by the sun's view, sun by ray, sky by probes, sky by rays
struct Point { at : vec3i, there : u32, rest : vec3f, cell : f32, n : vec3f, px : u32 }

override TRUSTS : bool = false;        // true for the rays that stand against the sun's view: that is drawn from splats, and an empty brick has none
const TALLEST = 0.0;
const PATIENCE = 3000u;
fn exact(leaf: Leaf, p: vec3f) -> vec4f { return coarse(leaf, p); }
const APART = 8u;       // pixels between points across the whole view
// For a small patch of penumbra use the same buffer for adjacent pixels.
override step_px: u32 = APART;
override left_px: u32 = APART / 2u;
override top_px: u32 = APART / 2u;

// The ground a pixel shows.
fn shown_at(p: vec2u) -> Point {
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
        r.px = p.x | (p.y << 16u);
    }
    return r;
}

@compute @workgroup_size(8, 8)
fn remember(@builtin(global_invocation_id) id: vec3u) {
    let across = u32(F.width) / APART;
    if (id.x >= across || id.y >= u32(F.height) / APART) { return; }
    points[id.y * across + id.x] = shown_at(id.xy * step_px + vec2u(left_px, top_px));
}

@compute @workgroup_size(64)
fn ask(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= arrayLength(&points)) { return; }
    let p = points[id.x];
    if (p.there == 0u) { answers[id.x] = vec4f(-1.0); return; }
    let rel = from_eye(F, p.at) + p.rest;
    var free = 0.0;
    if (dot(p.n, F.sun) > 0.0) { free = sun_free(rel, p.n); }
    let sky = sky_on(rel, p.n, vec3f(1.0, 0.0, 0.0), OpenSky(vec3f(1.0), vec3f(0.0), vec3f(0.0), vec3f(0.0)));
    answers[id.x] = vec4f(free, answers[id.x].y, sky.share, answers[id.x].w);
}
// Light on each remembered point in the picture (`r + g + b`, `r`, `b`), and how much of the sun is free, so a check can
// compare shaded snow close to a boulder with shaded snow further out.
@compute @workgroup_size(64)
fn lit_at(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= arrayLength(&points)) { return; }
    let p = points[id.x];
    if (p.there == 0u) { answers[id.x] = vec4f(-1.0); return; }
    let rel = from_eye(F, p.at) + p.rest;
    var free = 0.0;
    if (dot(p.n, F.sun) > 0.0) { free = sun_free(rel, p.n); }
    let xy = vec2i(i32(p.px & 0xffffu), i32(p.px >> 16u));
    let c = textureLoad(picture, xy, 0);
    answers[id.x] = vec4f(free, c.r + c.g + c.b, c.r, c.b);
}

// Ambient, normal elevation, visible sky and sun bounce at each remembered point.
@compute @workgroup_size(64)
fn bounce_at(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= arrayLength(&points)) { return; }
    let p = points[id.x];
    if (p.there == 0u) { answers[id.x] = vec4f(-1.0); return; }
    let rel = from_eye(F, p.at) + p.rest;
    let up = normalize(rel - F.middle);
    let sunward = normalize(F.sun - up * dot(up, F.sun) + up * 1e-5);
    let sky = sky_on(rel, p.n, sunward, OpenSky(vec3f(1.0), vec3f(0.0), vec3f(0.0), vec3f(0.0)));
    answers[id.x] = vec4f(sky.ambient, dot(p.n, up), sky.share, sky.bounce);
}

fn sun_at(p: vec2i) -> f32 {
    if (any(p < vec2i(0)) || any(p >= vec2i(i32(F.width), i32(F.height)))) { return 1.0; }
    let q = shown_at(vec2u(p));
    if (q.there == 0u) { return 1.0; }
    if (dot(q.n, F.sun) <= 0.0) { return 0.0; }
    return sun_free(from_eye(F, q.at) + q.rest, q.n);
}

// Specks of sun in a shadow, in the box `part` (x0, y0, x1, y1) of the picture: pixels that are given sun, while those
// twelve pixels off have none on at least seven of eight sides, and a ray to the sun is blocked however it is lifted. They
// are pinholes between steep or thinned splats. Judged by the sun and not by how bright the pixel is, which
// changes with the sky and with what the ground throws back.
const SPECK = 0.05;     // of the sun: less than this nobody sees
@group(0) @binding(14) var<uniform> part : vec4u;
@compute @workgroup_size(8, 8)
fn specks(@builtin(global_invocation_id) id: vec3u) {
    let p = vec2i(id.xy + part.xy);
    if (any(p >= vec2i(part.zw))) { return; }
    let here = shown_at(vec2u(p));
    if (here.there == 0u || dot(here.n, F.sun) <= 0.0 || sun_at(p) < SPECK) { return; }
    let steps = array<vec2i, 8>(
        vec2i(12, 0), vec2i(-12, 0), vec2i(0, 12), vec2i(0, -12),
        vec2i(9, 9), vec2i(-9, 9), vec2i(9, -9), vec2i(-9, -9)
    );
    var dark = 0;
    for (var k = 0; k < 8; k++) {
        if (sun_at(p + steps[k]) < 0.01) { dark++; }
        if (k - dark >= 1) { return; }
    }
    let rel = from_eye(F, here.at) + here.rest;
    let cell = leaf_at(rel).edge / 16.0;
    let off_it = march(rel + here.n * (3.0 * cell), F.sun, 0.0, 1e6, 1.0).t;
    let ahead = march(rel + F.sun * (3.0 * cell / max(dot(here.n, F.sun), 0.01)), F.sun, 0.0, 1e6, 1.0).t;
    if (off_it < 0.0 || ahead < 0.0) { return; }
    // The sun is a disc: in the soft edge of a shadow what stands up a little has the upper rim of it, and rightly.
    let up = normalize(rel - F.middle);
    let rim = normalize(F.sun + normalize(up - F.sun * dot(up, F.sun)) * (LAND_SOFT * F.sun_wide));
    if (march(rel + here.n * (3.0 * cell), rim, 0.0, 1e6, 1.0).t < 0.0) { return; }
    let slot = ((u32(p.y) / 4u) * (u32(F.width) / 4u) + u32(p.x) / 4u) % arrayLength(&answers);
    // In a cleft or under a lip hardly wider than the rays are lifted they begin inside the other side, and cannot say anything. And on rough ground the edge of a shadow is
    // rough too, by a texel. Such places are counted apart: a hole is what has the shade all round it.
    var shaded = 0;
    for (var k = 0; k < 8; k++) { if (sun_at(p + steps[k] * 3) < 0.01) { shaded++; } }
    if (shaded < 7 || min(off_it, ahead) < 6.0 * cell) { answers[slot].y = 1.0; } else { answers[slot].x = 1.0; }
}

// The share of all a place faces that is sky, by 48 rays, for one point in each group of part.y.
@compute @workgroup_size(64)
fn march_all(@builtin(global_invocation_id) id: vec3u) {
    let index = id.x * part.y + part.x / 6u;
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

// How much of the sun's disc is free over a place, by 32 rays, of which a call sends eight: `part.x` says which, `part.y` for one point in how many. And how far off the nearest thing in the way is, in cells of the
// ground there: the stored field knows the ground to about one of them, and what stands closer than a few cannot be judged. How large such a cell is it says too.
@compute @workgroup_size(64)
fn march_sun(@builtin(global_invocation_id) id: vec3u) {
    let index = id.x * part.y;
    if (index >= arrayLength(&points)) { return; }
    let p = points[index];
    if (part.x == 0u) { answers[index] = vec4f(answers[index].x, 0.0, answers[index].z, 1e30); }
    if (p.there == 0u || dot(p.n, F.sun) <= 0.0) { return; }
    let rel = from_eye(F, p.at) + p.rest;
    let cell = max(leaf_at(rel).edge / 16.0, p.cell);
    let b = beside(F.sun);
    var free = 0.0;
    var nearest = answers[index].w;
    for (var k = part.x % 4u; k < 32u; k += 4u) {
        let r = sqrt((f32(k) + 0.5) / 32.0) * LAND_SOFT * F.sun_wide;
        let turn = f32(k) * 2.39996;
        let hit = march(rel + p.n * (1.5 * cell), normalize(F.sun + b * (r * vec2f(cos(turn), sin(turn)))), 0.0, 4e7, 1.0);
        if (hit.t < 0.0) { free += 1.0; } else { nearest = min(nearest, hit.t / cell); }
    }
    answers[index] = vec4f(answers[index].x, answers[index].y + free / 32.0, cell, nearest);
}
