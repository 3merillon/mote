//! uses air cloud-record clouds cloud-shadow
// WHY: compares the fast nested 3D light-cache cloud shadow against an independent 64-step brute-force raymarch
// toward the sun through the exact same cloud density field, for src/check/clouds.ts.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> C : CloudFrame;
@group(0) @binding(2) var cloud_cells : texture_3d<f32>;
@group(0) @binding(3) var cloud_light0 : texture_3d<f32>;
@group(0) @binding(4) var cloud_light1 : texture_3d<f32>;
@group(0) @binding(5) var cloud_repeat : sampler;
@group(0) @binding(6) var level_ : sampler;
@group(0) @binding(7) var<storage, read_write> out : array<vec2f>;      // x: cached shadow, y: 64-step reference
@group(0) @binding(8) var<uniform> origin : vec3f;

// Sample the same two patches before and after a flight. Only their offset from the eye changes.
@compute @workgroup_size(64)
fn density(@builtin(global_invocation_id) id: vec3u) {
    let xy = (vec2f(f32(id.x % 64u), f32(id.x / 64u)) - 31.5) * 0.5;
    let low = origin + C.c_right * xy.x + C.c_fwd * xy.y;
    let high = low + C.c_up * 6.2;
    out[id.x] = vec2f(cloud_macro_density(low, cloud_altitude(low)), cirrus_density(high, cloud_altitude(high)));
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let n = arrayLength(&out);
    if (id.x >= n) { return; }
    // Sample a 16 x 16 grid of ground points spanning +-10 km around the eye (inside the crisp inner cascade).
    let gx = f32(id.x % 16u) / 15.0 * 2.0 - 1.0;
    let gz = f32(id.x / 16u) / 15.0 * 2.0 - 1.0;
    let rel_km = C.c_right * (gx * 10.0) + C.c_fwd * (gz * 10.0);
    let h_km = cloud_altitude(rel_km);
    let fast = cloud_shadow(rel_km * 1000.0);

    // Independent brute-force 64-step sun raymarch through [C.base, C.base + C.thick].
    var truth = 1.0;
    if (C.cover > 0.001 && h_km < C.base + C.thick) {
        let up = normalize(rel_km - F.middle * 0.001);
        let sun_mu = dot(F.sun, up);
        if (sun_mu > 0.01) {
            let enter = select(in_shell_sphere(h_km, sun_mu, C.base).y, 0.0, h_km >= C.base);
            let exit_ = in_shell_sphere(h_km, sun_mu, C.base + C.thick).y;
            let span = min(max(exit_ - enter, 0.0), 22.0);
            if (span > 0.01) {
                let ds = span / 64.0;
                var tau = 0.0;
                for (var i = 0u; i < 64u; i++) {
                    let t = enter + (f32(i) + 0.5) * ds;
                    let q = rel_km + F.sun * t;
                    let hq = cloud_altitude(q);
                    tau += ds * cloud_macro_density(q, hq);
                }
                tau *= CLOUD_EXTINCTION * C.density;
                truth = mix(0.10, 1.0, exp(-tau * 0.48));
            }
        }
    }
    out[id.x] = vec2f(fast, truth);
}
