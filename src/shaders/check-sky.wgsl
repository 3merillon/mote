//! uses light chart open-sky air sky
// WHY: for `npm run check` only. Shade gets its light from the sky, and that is kept in four colours for each height of the sun (open-sky.wgsl). Here open slopes of every
// kind get it once that way and once from the sky itself, summed over a thousand ways. With the sky as a straight line from the horizon to straight up they got a quarter of their red.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read_write> told : array<vec4f>;         // for each place the open sky approximation, then what the sky does
@group(0) @binding(2) var through : texture_2d<f32>;
@group(0) @binding(3) var many : texture_2d<f32>;
@group(0) @binding(4) var whole : texture_2d_array<f32>;
@group(0) @binding(5) var level_ : sampler;

const PLACES = 64u;         // of each height of the sun, as in src/check/open-sky.ts
const LOOKS_UP = 1024u;

@compute @workgroup_size(1)
fn main(@builtin(global_invocation_id) id: vec3u) {
    const HIGH = 0.4;
    let mu = array<f32, 8>(0.95, 0.7, 0.45, 0.25, 0.12, 0.05, 0.02, -0.02)[id.y];
    // The first sixteen are level. The others lean in different directions.
    var seed = hash2(id.x, 77u);
    let level = id.x < 16u;
    let z = select(unit(seed), 1.0, level);
    let turn = 6.2831853 * unit(hash(seed + 1u));
    let n = vec3f(sqrt(1.0 - z * z) * vec2f(cos(turn), sin(turn)), z);
    let from_ = inset(vec2f((mu + 0.3) / 1.3, sqrt(HIGH / AIR)), vec2f(128.0, 16.0));
    let open = told_sky(textureSampleLevel(whole, level_, from_, 0, 0.0), textureSampleLevel(whole, level_, from_, 1, 0.0), textureSampleLevel(whole, level_, from_, 2, 0.0));
    let sunward = vec3f(sqrt(1.0 - mu * mu), 0.0, 0.0);
    let got = sky_on_open(open, n.z, dot(n, sunward)) * (0.5 + 0.5 * n.z) * 0.5 * 6.2831853;
    var sum = vec3f(0.0);
    let sun = vec3f(sqrt(1.0 - mu * mu), 0.0, mu);
    for (var i = 0u; i < LOOKS_UP; i++) {
        let up = 1.0 - (f32(i) + 0.5) / f32(LOOKS_UP);
        let a = f32(i) * 2.39996323;
        let d = vec3f(sqrt(1.0 - up * up) * vec2f(cos(a), sin(a)), up);
        let on = dot(n, d);
        if (on <= 0.0) { continue; }
        sum += on * light_of(air_along(HIGH, up, mu, dot(d, sun), 0.0, in_air(HIGH, up).y, 24u, NO_GLOW, 1), dot(d, sun));
    }
    let at = 2u * (id.y * PLACES + id.x);
    told[at] = vec4f(got, 1.0);
    told[at + 1u] = vec4f(sum * 6.2831853 / f32(LOOKS_UP), 1.0);
}
