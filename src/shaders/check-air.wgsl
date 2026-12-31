//! uses air air-bands sky air-inside deep
// WHY: for `npm run check` only. The air of a world with holes is added up along a look in a few steps that lie where the air is thick, and what it leaves of the sun comes from a table with a bent
// scale. Both are held here against the same thing done the slow way, in thousands of even steps, on flights from space through the middle of the world and out on the other side.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read_write> told : array<vec4f>;         // for each place how it is done, then the slow way
@group(0) @binding(2) var airs : texture_2d<f32>;
@group(0) @binding(3) var level_ : sampler;

const PLACES = 512u;            // along each flight, as in src/check/air.ts
const WAYS = 8u;                // and in so many directions
const EVEN = 24000u;
const FAR_OFF = 16000.0;        // kilometres from the middle, where a flight begins and ends

// What gas leaves of the sun inside the world: places spread through all of it.
@compute @workgroup_size(8)
fn suns(@builtin(global_invocation_id) id: vec3u) {
    let i = id.x;
    if (i >= PLACES * WAYS) { return; }
    let sea = SEA * sqrt(fract(f32(i) * 0.7548777 + 0.31));
    let off2 = SEA * SEA - sea * sea;
    let end = sqrt(sea * sea + F.air_top * (2.0 * SEA + F.air_top));
    let at = mix(-end, end, fract(f32(i) * 0.5698403 + 0.17));
    let high = (at * at - sea * sea) / (sqrt(at * at + off2) + SEA);
    var col = vec4f(0.0);
    let long = (end - at) / f32(EVEN);
    for (var k = 0u; k < EVEN; k++) {
        let z = at + (f32(k) + 0.5) * long;
        col += stuff((z - sea) * (z + sea) / (sqrt(z * z + off2) + SEA)) * long;
    }
    told[2u * i] = vec4f(sun_inside(high, at / (SEA + high)), high);
    told[2u * i + 1u] = vec4f(spectral_to_rgb(band_trans(col, 0u), band_trans(col, 1u), band_trans(col, 2u)), at);
}

// Light and what is left behind it, for looks that go on through the world and for some that end at a rock in it.
@compute @workgroup_size(8)
fn flights(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= PLACES || id.y >= WAYS) { return; }
    let along = mix(-FAR_OFF, FAR_OFF, (f32(id.x) + 0.5) / f32(PLACES));
    let eye = vec3f(along, 600.0, -350.0);
    let k = f32(id.y);
    let look = normalize(vec3f(1.0, 0.0, 0.0) * select(-1.0, 1.0, along < 0.0 || id.y >= 6u) + 0.32 * vec3f(0.0, cos(k * 2.399), sin(k * 2.399)) * (k / f32(WAYS)));
    // Every second one ends somewhere on its way.
    compare(2u * (id.y * PLACES + id.x), eye, look, select(-1.0, 0.35 + 0.05 * k, (id.y & 1u) == 1u), 0.0);
}
// The same where the air changes fastest, every 160 m through the height of the sea: for four looks the eye goes down through it into a hole, and for four it is the rock where they end.
@compute @workgroup_size(8)
fn crossings(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= PLACES || id.y >= WAYS) { return; }
    let away = SEA + mix(20.0, -60.0, (f32(id.x) + 0.5) / f32(PLACES));
    let k = f32(id.y & 3u);
    let there = away * normalize(vec3f(1.0, 0.3 * k - 0.4, 0.25));
    let at = 2u * (id.y * PLACES + id.x);
    if (id.y < 4u) { compare(at, there, normalize(vec3f(-600.0 + 400.0 * k, 500.0, 900.0) - there), 0.8, 0.0); return; }
    let eye = vec3f(-900.0, 700.0 * k, 300.0);
    compare(at, eye, normalize(there - eye), 1.0, length(there - eye));
}
// `share`: of its way through the air, or all of it if there is none; `until`: or so many kilometres from the eye.
fn compare(at: u32, eye: vec3f, look: vec3f, share: f32, until: f32) {
    let seen = come_near(eye, length(eye) - SEA, look, F.sun);
    let high = seen.high;
    let mu = seen.mu;
    let sun_mu = seen.sun_mu;
    let nu = dot(look, F.sun);
    let air = in_air(high, mu);
    if (air.y <= air.x) { told[at] = vec4f(0.0); told[at + 1u] = vec4f(0.0); return; }
    let to = select(select(air.y, mix(air.x, air.y, share), share > 0.0), until, until > 0.0);
    let low = deepest(high, mu, to);
    let fast = all_along(high, mu, sun_mu, nu, air.x, to, low, 20u, select(0, 1, air.x + seen.ahead == 0.0));
    let slow = air_along(high, mu, sun_mu, nu, air.x, to, EVEN, NO_GLOW, 0);
    told[at] = vec4f(light_of(fast, nu) + light_inside(fast, nu), fast.left.g);
    told[at + 1u] = vec4f(light_of(slow, nu) + light_inside(slow, nu), slow.left.g);
}

// The haze along the looks of one row of its picture, as haze.wgsl has made it: `airSheltered`, src/check/air.ts.
@group(0) @binding(4) var added : texture_3d<f32>;
@compute @workgroup_size(8, 8)
fn hazed(@builtin(global_invocation_id) id: vec3u) {
    let size = textureDimensions(added);
    if (id.x >= size.x || id.y >= size.z) { return; }
    told[id.y * size.x + id.x] = textureLoad(added, vec3u(id.x, size.y / 2u, id.y), 0);
}
