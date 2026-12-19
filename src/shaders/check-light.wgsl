//! uses light
// WHY: for `npm run check` only. Once in many frames a small white dot flickered on rough ground. It came from
// the light formula looking exactly away from the sun, where rounding made a cosine a hair more than 1. So the
// formula is tried here on millions of splats, most of them seen from near that one direction.

struct Tally { tried : atomic<u32>, broken : atomic<u32>, glaring : atomic<u32>, brightest : atomic<u32> }
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read_write> tally : Tally;

// Asked of the bits: a compiler may assume that no number is broken.
fn broken(v: vec3f) -> bool {
    return any((bitcast<vec3u>(v) & vec3u(0x7f800000u)) == vec3u(0x7f800000u));
}
fn anywhere(a: u32, b: u32) -> vec3f {
    let z = unit(a) * 2.0 - 1.0;
    let t = unit(b) * 6.2831853;
    return vec3f(sqrt(max(0.0, 1.0 - z * z)) * vec2f(cos(t), sin(t)), z);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    var s = id.x + id.y * 65536u;
    for (var k = 0u; k < 64u; k++) {
        s = hash2(s, k + 7u);
        let own = unpack_normal(pack_normal(anywhere(s, hash(s)), 0.92));
        let colour = vec3f(unit(hash(s + 5u)), unit(hash(s + 6u)), unit(hash(s + 9u)));
        let elder = pack_elder(own, colour, anywhere(hash(s + 3u), hash(s + 4u)), colour * 0.5);
        let n = normalize(mix(elder_normal(elder, own), own, unit(hash(s + 11u))));
        let off = anywhere(hash(s + 1u), hash(s + 2u)) * exp2(-f32(s % 24u)) * select(1.0, 0.0, k == 0u);
        let light = lit(mix(elder_colour(elder, colour), colour, 0.5), n, 0.92, normalize(off - F.sun), vec3f(0.0, 1.0, 0.0));
        atomicAdd(&tally.tried, 1u);
        if (broken(light)) { atomicAdd(&tally.broken, 1u); continue; }
        let most = max(light.x, max(light.y, light.z));
        if (most > 9.0) { atomicAdd(&tally.glaring, 1u); }
        atomicMax(&tally.brightest, bitcast<u32>(max(most, 0.0)));
    }
}
