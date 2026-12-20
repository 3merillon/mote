//! uses air sky light cloud-record
// WHY: upsamples the half-res clouds to full internal resolution with depth-aware bilateral weights (keeping
// mountain ridges razor-sharp) and blends them onto the filtered picture with exact aerial perspective from
// mote's haze volume (or `air_along` from orbit), preserving `nearness` in `.w` for the upscaler.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> C : CloudFrame;
@group(0) @binding(2) var src_pic : texture_2d<f32>;
@group(0) @binding(3) var cloud_rad : texture_2d<f32>;
@group(0) @binding(4) var cloud_depth : texture_2d<f32>;        // r: weighted cloud distance, km
@group(0) @binding(5) var depth_mm : texture_2d<f32>;           // rg: min/max ground distance, km
@group(0) @binding(6) var added : texture_3d<f32>;              // haze.wgsl
@group(0) @binding(7) var left_ : texture_3d<f32>;
@group(0) @binding(8) var through : texture_2d<f32>;
@group(0) @binding(9) var many : texture_2d<f32>;
@group(0) @binding(10) var level_ : sampler;
@group(0) @binding(11) var dst_pic : texture_storage_2d<rgba16float, write>;

const FAR_KM = 1e9;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= u32(F.width) || id.y >= u32(F.height)) { return; }
    let own = textureLoad(src_pic, vec2i(id.xy), 0);
    if (C.cover <= 0.001 || (F.flags & (PLAIN_LIGHT | MAGENTA_SKY)) != 0u) {
        textureStore(dst_pic, id.xy, own);
        return;
    }

    let at = vec2f(id.xy) + 0.5;
    let ray = ray_of(at);
    let ray_len = length(ray);
    let view = ray / ray_len;
    let is_sky = own.w == 0.0;
    let t_ground = select(ray_len * (F.deep / max(own.w, 1e-30)) * 0.001, FAR_KM, is_sky);

    // Depth-aware bilateral upsample over the 4 nearest half-res cloud texels.
    let hf = (at - F.shift) * 0.5 - 0.5;
    let base = vec2i(floor(hf));
    let frac_ = hf - vec2f(base);
    let hlast = vec2i(i32(C.half_width) - 1, i32(C.half_height) - 1);

    // If a ground pixel lies strictly in front of the cloud shell entry along its own ray (below deck),
    // no cloud can stand in front of it: pass through unchanged so mountain ridges never get a bright rim.
    if (!is_sky && F.high < C.base) {
        let mu_here = dot(view, C.eye_up);
        let b_s = (SEA + F.high) * mu_here;
        let c_s = (F.high - C.base) * (2.0 * SEA + F.high + C.base);
        let d_s = b_s * b_s - c_s;
        let enter_t = select(-1.0, max(0.0, -b_s + sqrt(max(d_s, 0.0))), d_s >= 0.0);
        if (enter_t <= 0.0 || t_ground < enter_t * 0.995) {
            textureStore(dst_pic, id.xy, own);
            return;
        }
    }

    var sum_rad = vec4f(0.0);
    var sum_d = 0.0;
    var w_all = 0.0;
    var w_d = 0.0;
    for (var k = 0; k < 4; k++) {
        let o = vec2i(k & 1, k >> 1);
        let q = clamp(base + o, vec2i(0), hlast);
        let bw = select(1.0 - frac_.x, frac_.x, o.x == 1) * select(1.0 - frac_.y, frac_.y, o.y == 1);
        var cr = textureLoad(cloud_rad, q, 0);
        let cd = textureLoad(cloud_depth, q, 0).r;
        let mm = textureLoad(depth_mm, q, 0).rg;

        // For foreground ground pixels, any tap whose cloud lies behind `t_ground` contributes clear air
        // rather than letting a small weight divide back up to full sky brightness along a ridge.
        var dw = 1.0;
        var has_valid_d = cd < 1e8;
        if (!is_sky) {
            if (!has_valid_d || t_ground < cd * 0.95) {
                cr = vec4f(0.0, 0.0, 0.0, 1.0);
                has_valid_d = false;
            } else {
                let ref_t = min(mm.y, 1e6);
                let rel_diff = abs(t_ground - ref_t) / max(t_ground, 0.2);
                // A cloud well in front of both surfaces crosses the ridge without changing its weight.
                let behind = smoothstep(0.65, 1.0, cd / max(min(t_ground, mm.x), 1e-5));
                dw = mix(1.0, 1.0 / (1.0 + rel_diff * rel_diff * 24.0), behind);
            }
        } else if (mm.y < 1e8) {
            // The pixel's own two by two block always includes sky. Renormalise over that side only.
            continue;
        }
        let w = bw * dw;
        sum_rad += cr * w;
        w_all += w;
        if (has_valid_d) {
            let mass = (1.0 - cr.a) * w;
            sum_d += cd * mass;
            w_d += mass;
        }
    }

    let cloud = sum_rad / max(w_all, 1e-5);
    let t_cloud = select(FAR_KM, sum_d / max(w_d, 1e-5), w_d > 1e-5);

    if (!is_sky && (t_cloud >= 1e8 || t_ground < t_cloud * 0.92)) {
        textureStore(dst_pic, id.xy, own);
        return;
    }

    let T = clamp(cloud.a, 0.0, 1.0);
    let inscatter = max(cloud.rgb, vec3f(0.0));
    if (T >= 0.9995 && dot(inscatter, inscatter) < 1e-10) {
        textureStore(dst_pic, id.xy, own);
        return;
    }

    // Intervening air between the eye and the cloud (`t_cloud`), matching shade.wgsl's aerial perspective exactly.
    let away = min(t_cloud, t_ground);
    var haze_add = vec3f(0.0);
    var haze_left = vec3f(1.0);
    if (away < 1e8) {
        if (F.high > 40.0) {
            let mu = dot(view, C.eye_up);
            let air = in_air(F.high, mu);
            if (air.y > air.x) {
                let r = air_along(F.high, mu, dot(F.sun, C.eye_up), dot(view, F.sun), air.x, clamp(away, air.x, air.y), 8u, NO_GLOW, -1);
                haze_add = r.light;
                haze_left = r.left;
            }
        } else {
            let s = sqrt(clamp((away - F.haze_near) / max(F.haze_far - F.haze_near, 1e-3), 0.0, 1.0)) * 32.0;
            let uv = at / vec2f(F.width, F.height);
            let w3 = vec3f(uv, (max(s, 1.0) - 0.5) / 32.0);
            let first = min(s, 1.0);
            haze_left = mix(vec3f(1.0), textureSampleLevel(left_, level_, w3, 0.0).rgb, first);
            haze_add = textureSampleLevel(added, level_, w3, 0.0).rgb * first;
        }
    }

    // Exact physical composite: `own.rgb` already includes front-air `haze_add`, so only the light behind the cloud
    // (`own.rgb - haze_add`) is attenuated by `T`:  final = own * T + (1 - T) * haze_add + haze_left * inscatter.
    let final_rgb = own.rgb * T + (1.0 - T) * haze_add + haze_left * inscatter;
    textureStore(dst_pic, id.xy, vec4f(max(final_rgb, vec3f(0.0)), own.w));
}
