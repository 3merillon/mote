// WHY: every cloud is cut from one small solid of noise that repeats without a seam. It is baked here once, at the start,
// and read at several sizes: whole skies from the same picture as the wisps on one edge.
//   r: billows, the body of a cloud    g: the same without its smallest bulges, for shadows    b: curls that eat its rim
//   a: broad patches, where clouds gather and where the sky is clear

struct Slab { from_: u32, wide: u32, pad0: u32, pad1: u32 }
@group(0) @binding(0) var<uniform> slab: Slab;
@group(0) @binding(1) var out: texture_storage_3d<rgba8unorm, write>;
@group(0) @binding(2) var finer: texture_3d<f32>;

fn wrap(p: vec3i, n: i32) -> vec3u { return vec3u(((p % n) + n) % n); }
fn corner(p: vec3i, n: i32, seed: u32) -> u32 { let q = wrap(p, n); return hash2(q.x, hash2(q.y, hash2(q.z, seed))); }

// Slopes at the corners of a grid, blended: soft, without cells to be seen.
fn soft(p: vec3f, n: i32, seed: u32) -> f32 {
    let q = p * f32(n);
    let c = vec3i(floor(q));
    let f = q - floor(q);
    let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    var r = 0.0;
    for (var i = 0; i < 8; i++) {
        let o = vec3i(i & 1, (i >> 1) & 1, i >> 2);
        let h = corner(c + o, n, seed);
        let slope = vec3f(unit(h), unit(hash(h)), unit(hash(h ^ 0x5bd1e995u))) * 2.0 - 1.0;
        let w = mix(1.0 - u, u, vec3f(o));
        r += w.x * w.y * w.z * dot(slope, f - vec3f(o));
    }
    return r;
}
// Round bulges: 1 at a scattered point, 0 far from all of them.
fn round_(p: vec3f, n: i32, seed: u32) -> f32 {
    let q = p * f32(n);
    let c = vec3i(floor(q));
    let f = q - floor(q);
    var near_ = 1.0;
    for (var i = 0; i < 27; i++) {
        let o = vec3i(i % 3, (i / 3) % 3, i / 9) - 1;
        let h = corner(c + o, n, seed);
        let d = vec3f(o) + vec3f(unit(h), unit(hash(h)), unit(hash(h ^ 0x5bd1e995u))) - f;
        near_ = min(near_, dot(d, d));
    }
    return 1.0 - sqrt(near_);
}
fn soft_sum(p: vec3f, n: i32, seed: u32, octaves: u32) -> f32 {
    var r = 0.0; var a = 1.0; var m = n;
    for (var i = 0u; i < octaves; i++) { r += a * soft(p, m, seed + i); a *= 0.52; m *= 2; }
    return r;
}
fn between(x: f32, a: f32, b: f32) -> f32 { return clamp((x - a) / (b - a), 0.0, 1.0); }

@compute @workgroup_size(4, 4, 4)
fn bake(@builtin(global_invocation_id) id_: vec3u) {
    let id = id_ + vec3u(0u, 0u, slab.from_);
    let p = (vec3f(id) + 0.5) / f32(slab.wide);
    let haze = between(soft_sum(p, 4, 11u, 4u), -0.62, 0.62);
    let big = round_(p, 4, 21u); let mid = round_(p, 8, 22u); let small = round_(p, 16, 23u); let least = round_(p, 32, 24u);
    // Billows hang on the soft noise where it is dense, and cut into it where it is thin.
    let round_low = 0.62 * big + 0.27 * mid + 0.11 * small;
    let body = between(haze, 0.86 * (1.0 - round_low), 1.0);
    let smooth_ = between(haze, 0.86 * (1.0 - (0.7 * big + 0.3 * mid)), 1.0);
    let curl = 0.56 * mid + 0.29 * small + 0.15 * least;
    let broad = between(soft_sum(p, 3, 31u, 4u), -0.52, 0.52);
    textureStore(out, id, vec4f(body, smooth_, curl, broad));
}

// Half as large again, for clouds far off: read at full size there they would glitter.
@compute @workgroup_size(4, 4, 4)
fn halve(@builtin(global_invocation_id) id: vec3u) {
    var sum = vec4f(0.0);
    for (var i = 0u; i < 8u; i++) { sum += textureLoad(finer, id * 2u + vec3u(i & 1u, (i >> 1u) & 1u, i >> 2u), 0); }
    textureStore(out, id, sum / 8.0);
}
