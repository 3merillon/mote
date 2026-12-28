//! uses light chart sun open-sky sky-chart dome air sky
// WHY: for `npm run check` only. Shade gets its light from the sky, and that is kept in four colours for each height of the sun (open-sky.wgsl). Here pits, clefts and slopes of every
// kind get it once that way and once from the sky itself, summed over a thousand ways. With the sky as a straight line from the horizon to straight up they got a quarter of their red.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read_write> told : array<vec4f>;         // for each place what dome.wgsl gives it, then what the sky does
@group(0) @binding(2) var through : texture_2d<f32>;
@group(0) @binding(3) var many : texture_2d<f32>;
@group(0) @binding(4) var whole : texture_2d_array<f32>;
@group(0) @binding(5) var level_ : sampler;
// What the files above read besides, though nothing here asks for it.
@group(0) @binding(12) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(13) var shades : texture_2d_array<f32>;
@group(0) @binding(14) var lands : texture_2d_array<f32>;
@group(0) @binding(15) var tops : texture_2d_array<f32>;
@group(0) @binding(16) var skylines : texture_2d_array<f32>;
@group(0) @binding(24) var sun_rows : texture_2d<u32>;

const PLACES = 64u;         // of each height of the sun, as in src/check/open-sky.ts
const LOOKS_UP = 1024u;
fn on_axes(v: vec3f) -> vec3f { return F.tops_right * v.x + F.tops_up * v.y + F.tops_towards * v.z; }

@compute @workgroup_size(1)
fn main(@builtin(global_invocation_id) id: vec3u) {
    const HIGH = 0.4;
    let mu = array<f32, 8>(0.95, 0.7, 0.45, 0.25, 0.12, 0.05, 0.02, -0.02)[id.y];
    // The first are level, with the same height all round. The others lean, and every way has a height of its own.
    var seed = hash2(id.x, 77u);
    let level = id.x < 16u;
    let z = select(unit(seed), 1.0, level);
    let turn = 6.2831853 * unit(hash(seed + 1u));
    let n = vec3f(sqrt(1.0 - z * z) * vec2f(cos(turn), sin(turn)), z);
    var heights : array<f32, 8>;
    for (var k = 0u; k < 8u; k++) { heights[k] = select(1.3 * unit(hash(seed + 10u + k)) * unit(hash(seed + 30u)), 1.3 * f32(id.x) / 15.0, level); }
    // From the right round against the clock, two that follow each other to a word: as `gather_dome` takes them apart.
    let q = vec4u(vec4f(heights[0], heights[1], heights[2], heights[3]) * (65535.0 / (0.25 * TAU)));
    let r = vec4u(vec4f(heights[4], heights[5], heights[6], heights[7]) * (65535.0 / (0.25 * TAU)));
    var h = Horizon(vec4u(0u), NO_EDGE, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0);
    h.ways = vec4u(q.x | (q.y << 16u), q.z | (q.w << 16u), r.x | (r.y << 16u), r.z | (r.w << 16u));
    let from_ = inset(vec2f((mu + 0.3) / 1.3, sqrt(HIGH / AIR)), vec2f(128.0, 16.0));
    let open = told_sky(textureSampleLevel(whole, level_, from_, 0, 0.0), textureSampleLevel(whole, level_, from_, 1, 0.0), textureSampleLevel(whole, level_, from_, 2, 0.0));
    let sunward = vec3f(1.0, 0.0, 0.0);
    let got = gather_dome(h, on_axes(n), on_axes(sunward), open).light;
    var sum = vec3f(0.0);
    let sun = vec3f(sqrt(1.0 - mu * mu), 0.0, mu);
    for (var i = 0u; i < LOOKS_UP; i++) {
        let up = 1.0 - (f32(i) + 0.5) / f32(LOOKS_UP);
        let a = f32(i) * 2.39996323;
        let d = vec3f(sqrt(1.0 - up * up) * vec2f(cos(a), sin(a)), up);
        let on = dot(n, d);
        let way = u32(floor((atan2(d.y, d.x) + TAU) / (TAU / 8.0) + 0.5)) % 8u;
        if (on <= 0.0 || asin(up) < heights[way]) { continue; }
        sum += on * light_of(air_along(HIGH, up, mu, dot(d, sun), 0.0, in_air(HIGH, up).y, 24u, NO_GLOW, 1), dot(d, sun));
    }
    let at = 2u * (id.y * PLACES + id.x);
    told[at] = vec4f(got, 1.0);
    told[at + 1u] = vec4f(sum * TAU / f32(LOOKS_UP), 1.0);
}
