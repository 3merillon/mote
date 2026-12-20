//! uses light cloud-record
// WHY: accumulates full half-res cloud samples over time using each pixel's own weighted cloud depth and the
// eye+wind step (`C.moved_km`). A 3x3 variance box limits how far the old light may stray.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> C : CloudFrame;
@group(0) @binding(2) var raw_rad : texture_2d<f32>;
@group(0) @binding(3) var raw_depth : texture_2d<f32>;
@group(0) @binding(4) var prev_rad : texture_2d<f32>;
@group(0) @binding(5) var prev_depth : texture_2d<f32>;         // r: cloud_t_km, g: age (1..16)
@group(0) @binding(6) var depth_mm : texture_2d<f32>;
@group(0) @binding(7) var level_ : sampler;
@group(0) @binding(8) var next_rad : texture_storage_2d<rgba16float, write>;
@group(0) @binding(9) var next_depth : texture_storage_2d<rg32float, write>;

const MAX_AGE = 16.0;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let hw = u32(C.half_width);
    let hh = u32(C.half_height);
    if (id.x >= hw || id.y >= hh) { return; }

    let p = vec2i(id.xy);
    let own = textureLoad(raw_rad, p, 0);
    let depth = textureLoad(raw_depth, p, 0).r;
    let ground = textureLoad(depth_mm, p, 0).y;

    // 3x3 statistical neighbourhood box from this frame's full half-res march (tight in motion, relaxed at rest).
    let last = vec2i(i32(hw) - 1, i32(hh) - 1);
    var m1 = vec4f(0.0);
    var m2 = vec4f(0.0);
    var lo = vec4f(1e5);
    var hi = vec4f(-1e5);
    var near_d = depth;
    var moment = 0.0;
    var count = 0.0;
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let q = clamp(p + vec2i(dx, dy), vec2i(0), last);
            // A ray stopped by a ridge did not see clear air behind it. Including it in the
            // sky's mean or history bounds drew a pale line along the last row of cloud.
            if (ground > 1e8 && textureLoad(depth_mm, q, 0).y < 1e8) { continue; }
            let nr = textureLoad(raw_rad, q, 0);
            let d = textureLoad(raw_depth, q, 0).r;
            if (d < 1e8) {
                if (d > ground && any(q != p)) { continue; }
                moment += d * (1.0 - nr.a);
                near_d = min(near_d, d);
            }
            count += 1.0;
            m1 += nr;
            m2 += nr * nr;
            lo = min(lo, nr);
            hi = max(hi, nr);
        }
    }
    // Far from the eye adjacent rays sample different parts of a long step. Combine their light
    // and opacity together. A clear ray has no weight in the distance, not a distance of infinity.
    let mean = m1 / count;
    let spread = smoothstep(2.0, 12.0, near_d);
    let fresh_r = mix(own, mean, spread);
    let weighted = mix(depth * (1.0 - own.a), moment / count, spread);
    let fresh_d = select(depth, weighted / max(1.0 - fresh_r.a, 1e-5), fresh_r.a < 0.99999);

    if ((C.flags & CLOUD_FLAG_RESET) != 0u) {
        textureStore(next_rad, id.xy, fresh_r);
        textureStore(next_depth, id.xy, vec4f(fresh_d, 1.0, 0.0, 0.0));
        return;
    }
    let sigma = sqrt(max(m2 / count - mean * mean, vec4f(0.0)));

    // Reproject using this pixel's own cloud depth (or nearest 3x3 cloud depth on clear rim pixels so edges track smoothly).
    let ray = ray_of(cloud_pixel(F, id.xy));
    let view = normalize(ray);
    let track_d = select(select(ground, near_d, near_d < 1e8), fresh_d, fresh_d < 1e8);
    let has_depth = track_d < 1e8;
    let rel_km = select(view, view * track_d, has_depth);
    let was_rel = select(rel_km, rel_km + C.moved_km, has_depth);
    let was_z = dot(was_rel, C.was_ahead);
    let was_px = 0.5 * vec2f(C.was_width, C.was_height)
               + vec2f(dot(was_rel, C.was_right), -dot(was_rel, C.was_up)) * C.was_focal / max(was_z, 1e-6);
    let was_uv = was_px / (2.0 * vec2f(C.half_width, C.half_height));
    let valid = was_z > 1e-5 && all(was_uv >= vec2f(0.002)) && all(was_uv <= vec2f(0.998));

    if (!valid) {
        textureStore(next_rad, id.xy, fresh_r);
        textureStore(next_depth, id.xy, vec4f(fresh_d, 1.0, 0.0, 0.0));
        return;
    }

    let prev = textureSampleLevel(prev_rad, level_, was_uv, 0.0);
    let prev_pos = clamp(vec2i(floor(was_uv * vec2f(C.half_width, C.half_height))), vec2i(0), last);
    let pd = textureLoad(prev_depth, prev_pos, 0).rg;
    let prev_t = pd.x;
    let prev_age = clamp(pd.y, 1.0, MAX_AGE);

    let uv_now = (vec2f(id.xy) + 0.5) / vec2f(C.half_width, C.half_height);
    let moved_px = length((was_uv - uv_now) * vec2f(C.half_width, C.half_height));
    let still = 1.0 - smoothstep(0.05, 0.50, moved_px);

    // Variance clip holds reprojected clouds tight during motion and lets converged samples settle completely at rest.
    let gamma = mix(1.35, 2.50, still);
    let pad = vec4f(0.008) * still;
    let box_lo = max(lo - pad, mean - sigma * gamma);
    let box_hi = min(hi + pad, mean + sigma * gamma);
    let clamped = clamp(prev, box_lo, box_hi);

    let age = min(prev_age + 1.0, MAX_AGE);
    let alpha = max(1.0 / age, mix(0.45, 0.16, spread) * (1.0 - still));
    let blended = mix(clamped, fresh_r, alpha);
    // Bring the old distance into this frame before blending. Reusing last frame's distance directly
    // left the cloud behind as the eye approached.
    let old_d = max(0.0, prev_t + track_d - length(was_rel));
    let out_d = select(fresh_d, mix(old_d, fresh_d, alpha), prev_t < 1e8 && fresh_d < 1e8);
    textureStore(next_rad, id.xy, blended);
    textureStore(next_depth, id.xy, vec4f(out_d, age, 0.0, 0.0));
}
