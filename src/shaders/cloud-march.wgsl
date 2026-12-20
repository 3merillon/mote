//! uses air sky light cloud-record clouds
// WHY: gather the light and depth of both cloud layers, front to back. Each ray covers two by two ground pixels.
// Near the eye the steps resolve the edges of a billow. From orbit the same field takes a few steps across the shell.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> C : CloudFrame;
@group(0) @binding(2) var cloud_cells : texture_3d<f32>;
@group(0) @binding(3) var cloud_detail : texture_3d<f32>;
@group(0) @binding(4) var cloud_light0 : texture_3d<f32>;
@group(0) @binding(5) var cloud_light1 : texture_3d<f32>;
@group(0) @binding(6) var through : texture_2d<f32>;
@group(0) @binding(7) var many : texture_2d<f32>;
@group(0) @binding(8) var whole : texture_2d_array<f32>;
@group(0) @binding(9) var depth_mm : texture_2d<f32>;
@group(0) @binding(10) var cloud_repeat : sampler;
@group(0) @binding(11) var level_ : sampler;
@group(0) @binding(12) var out_rad : texture_storage_2d<rgba16float, write>;
@group(0) @binding(13) var out_depth : texture_storage_2d<r32float, write>;

const FAR_KM = 1e9;
const NIGHT_SKY = vec3f(0.0013, 0.0019, 0.0034);

fn edge_blend(uv: vec2f) -> f32 {
    let m = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    return smoothstep(0.02, 0.14, m);
}

// The larger lobes bend the smaller ones. Each octave adds relief around its mean, rather than
// eating into the whole bank as the eye comes closer. Whole multiples survive a wrap of the tile.
fn erode_boundary(rel_km: vec3f, h_norm: f32, t_km: f32, shape_in: f32) -> f32 {
    if (t_km >= 34.0 || shape_in <= -0.18 || shape_in >= 0.50 || C.erosion <= 0.001) { return shape_in; }
    let scroll = vec3f(0.0, -C.wind_time * 0.08, 0.0);
    let uv = C.phase_detail + (rel_km - C.wind_dir * (0.18 * h_norm)) / CLOUD_DETAIL_KM + scroll;
    let a = textureSampleLevel(cloud_detail, cloud_repeat, uv, 0.0) - 0.5;
    var detail = dot(a, vec4f(0.42, 0.25, 0.12, 0.21));
    if (t_km < 18.0) {
        let curls = uv.yzx * 4.0 + a.arg * 0.32;
        let b = textureSampleLevel(cloud_detail, cloud_repeat, curls, 0.0) - 0.5;
        detail += dot(b, vec4f(0.26, 0.15, 0.07, 0.12)) * (1.0 - smoothstep(5.0, 18.0, t_km));
        if (t_km < 6.0) {
            let c = textureSampleLevel(cloud_detail, cloud_repeat, curls.zxy * 3.0 + b.gar * 0.25, 0.0) - 0.5;
            let d = textureSampleLevel(cloud_detail, cloud_repeat, curls.yzx * 8.0 + c.arg * 0.18, 0.0) - 0.5;
            let tufts = dot(c, vec4f(0.23, 0.15, 0.08, 0.10)) + dot(d, vec4f(0.105, 0.075, 0.035, 0.08));
            detail += tufts * (1.0 - smoothstep(1.0, 6.0, t_km));
        }
    }
    let fade = (1.0 - smoothstep(14.0, 34.0, t_km)) * C.erosion;
    let skin = smoothstep(-0.18, 0.02, shape_in) * (1.0 - smoothstep(0.22, 0.50, shape_in));
    return shape_in + detail * mix(0.54, 0.86, h_norm) * fade * skin;
}

// Reads the nested 3D light cache (inner -> outer -> analytic fallback) plus mip-2/3 neighbouring illuminated mass.
// Returns: cache0 (r=packed tau, g=open_sky, b=indirect bounce, a=lower_vis).
fn sample_light_cache(rel_km: vec3f, h_km: f32, cached: bool, ext: f32) -> vec4f {
    let share = cloud_cache_share();
    var w0 = 0.0;
    var c0 = vec4f(1.0, 0.85, 0.0, 0.85);
    var b0 = 0.0;
    if (cached) {
        let uv0 = cloud_cascade_uv(rel_km, C.inner_off, C.inner_half, h_km);
        w0 = edge_blend(uv0.xz) * share;
        if (w0 > 0.0) {
            let cl0 = clamp(uv0, vec3f(0.005), vec3f(0.995));
            c0 = textureSampleLevel(cloud_light0, level_, cl0, 0.0);
            let loc = textureSampleLevel(cloud_light0, level_, cl0, 1.8).b;
            let wide = textureSampleLevel(cloud_light0, level_, clamp(cl0 + vec3f(0.0, 0.06, 0.0), vec3f(0.005), vec3f(0.995)), 2.8).b;
            b0 = loc * 0.32 + wide * 0.48;
        }
        if (w0 >= 0.999) { return vec4f(c0.r, c0.g, b0, c0.a); }
    }

    var w1 = 0.0;
    var c1 = vec4f(1.0, 0.85, 0.0, 0.85);
    var b1 = 0.0;
    if (cached) {
        let uv1 = cloud_cascade_uv(rel_km, C.outer_off, C.outer_half, h_km);
        w1 = edge_blend(uv1.xz) * share;
        if (w1 > 0.0) {
            let cl1 = clamp(uv1, vec3f(0.005), vec3f(0.995));
            c1 = textureSampleLevel(cloud_light1, level_, cl1, 0.0);
            let loc = textureSampleLevel(cloud_light1, level_, cl1, 1.8).b;
            let wide = textureSampleLevel(cloud_light1, level_, clamp(cl1 + vec3f(0.0, 0.06, 0.0), vec3f(0.005), vec3f(0.995)), 2.8).b;
            b1 = loc * 0.32 + wide * 0.48;
        }
        if (w1 >= 0.999) {
            let r = mix(vec4f(c1.r, c1.g, b1, c1.a), vec4f(c0.r, c0.g, b0, c0.a), w0);
            return r;
        }
    }

    // Far horizon or orbit thin-layer fallback: 2-tap sun optical depth + height-based sky aperture.
    let p1 = rel_km + F.sun * 0.45;
    let p2 = rel_km + F.sun * 1.55;
    let tau_far = (0.45 * cloud_macro_density(p1, cloud_altitude(p1))
                 + 1.10 * cloud_macro_density(p2, cloud_altitude(p2))) * ext;
    let h_norm = clamp((h_km - C.base) / max(C.thick, 0.1), 0.0, 1.0);
    let far_c = vec4f(cloud_pack_tau(tau_far), mix(0.25, 0.95, h_norm), 0.18 * exp(-0.18 * tau_far), mix(0.85, 0.35, h_norm));
    let out_c = mix(far_c, vec4f(c1.r, c1.g, b1, c1.a), w1);
    return mix(out_c, vec4f(c0.r, c0.g, b0, c0.a), w0);
}

// Physically unified cloud scattering at `rel_km` (Wrenninge multi-scattering + multi-lobe HG + mote's air tables).
fn cloud_scatter(rel_km: vec3f, h_km: f32, t_km: f32, k: f32, nu: f32, phase: f32, cached: bool, ext: f32) -> vec3f {
    let h_norm = clamp((h_km - C.base) / max(C.thick, 0.1), 0.0, 1.0);
    // Read the cache beyond the part of the sun ray that we resolve here. Reading it at the sample
    // counted its own shadow twice and flattened the fine relief on the lit side.
    let local = 1.0 - smoothstep(9.0, 18.0, t_km);
    let beyond = rel_km + F.sun * (0.14 * local);
    let lc = sample_light_cache(beyond, cloud_altitude(beyond), cached, ext);
    var tau = cloud_unpack_tau(lc.r);

    if (local > 0.0) {
        let near_p = rel_km + F.sun * 0.065;
        let near_h = cloud_altitude(near_p);
        let nd = cloud_macro_shape(near_p, near_h, weather_at(near_p));
        let k1 = cloud_mask(erode_boundary(near_p, (near_h - C.base) / C.thick, t_km, nd));
        tau += local * ext * (0.016 * k + 0.124 * k1);
        // A coarse texel straddling a rim averages sunny and shaded air. Use the density towards
        // the sun to tell which side of that rim the sample is on.
        let rim = smoothstep(0.05, 0.75, k1);
        tau *= mix(1.0, 0.58 + rim * 0.68, local);
    }

    let up_here = normalize(rel_km - F.middle * 0.001);
    let sun_mu = dot(F.sun, up_here);
    let sun_col = SUN_POWER * sun_through(h_km, sun_mu);

    let at = inset(vec2f((sun_mu + 0.3) / 1.3, sqrt(clamp(h_km / AIR, 0.0, 1.0))), vec2f(128.0, 16.0));
    let base_sky = textureSampleLevel(whole, level_, at, 0, 0.0).rgb + NIGHT_SKY;
    let rise_sky = textureSampleLevel(whole, level_, at, 1, 0.0).rgb;
    let side_sky = textureSampleLevel(whole, level_, at, 2, 0.0).rgb;
    let sky_top = max(base_sky + rise_sky * 0.72 + side_sky * 0.22, vec3f(0.0));
    let sky_mid = max(base_sky + rise_sky * 0.25, vec3f(0.0));
    let ground_bounce = vec3f(0.28, 0.25, 0.21) * (sun_col * max(sun_mu, 0.0) / PI + sky_mid * 0.65) * F.bounce;

    // Single-scatter silver-lining peak + three Wrenninge multi-scattering octaves.
    let beam = phase * exp(-tau);
    let multiple = (0.42 + 0.11 * nu) * exp(-0.28 * tau)
                 + (0.25 + 0.03 * nu) * exp(-0.088 * tau)
                 + 0.095 * exp(-0.030 * tau);
    let indirect = lc.b;
    let open_sky = lc.g;
    let lower_vis = lc.a;

    // Cool blue sky dome illuminates shadowed cloud bellies; subtle neutral-warm ground bounce lifts only the lowest rims.
    let fill = (sky_top * (0.20 + 0.22 * h_norm + (0.23 + 0.28 * h_norm) * open_sky)
              + sky_mid * (0.19 * lower_vis)
              + ground_bounce * (0.09 + 0.07 * (1.0 - h_norm)) * (0.30 + 0.70 * lower_vis)) / PI;

    // Frontal-light relief shoulder keeps sun-facing ridges sculpted rather than flat white.
    let back = smoothstep(0.04, 0.90, -nu);
    let shoulder = mix(1.0, 0.56 + 0.44 * open_sky, back * 0.60);
    let direct_term = (sun_col / PI) * (beam * 0.44 + multiple * 0.53 + indirect * 0.36);
    return (direct_term + fill) * shoulder;
}

// Marches one ray interval [t_start, t_end] through the cloud shell, updating transmittance, radiance and depth weight.
struct MarchState {
    rad   : vec3f,
    T     : f32,
    w_t   : f32,
    w_sum : f32,
}

// Between two samples of the large shape, resolve the skin more finely than the light. Return
// the mean density and the first moment along the step so that the lit surface is not a stack of slices.
fn cloud_skin(view: vec3f, start: f32, ds: f32, from_: vec2f, to: vec2f) -> vec2f {
    if (min(from_.x, to.x) >= 0.50) { return vec2f(1.0, 0.5); }
    const offsets = vec4f(0.125, 0.375, 0.625, 0.875);
    var shape = mix(vec4f(from_.x), vec4f(to.x), offsets);
    if (start < 34.0 && C.erosion > 0.0) {
        for (var j = 0u; j < 4u; j++) {
            let f = offsets[j];
            let t = start + f * ds;
            let h = mix(from_.y, to.y, f);
            shape[j] = erode_boundary(view * t, (h - C.base) / C.thick, t, shape[j]);
        }
    }
    let k = smoothstep(vec4f(CLOUD_EDGE), vec4f(CLOUD_CORE), shape);
    return vec2f(dot(k, vec4f(0.25)), dot(k, offsets) * 0.25);
}

fn shape_at(view: vec3f, mu: f32, t: f32) -> vec2f {
    let h = height_after(F.high, mu, t);
    let p = view * t;
    return vec2f(cloud_macro_shape(p, h, weather_at(p)), h);
}

fn march_segment(
    st_in: MarchState,
    view: vec3f,
    mu: f32,
    nu: f32,
    phase: f32,
    t_start: f32,
    t_end: f32,
    stagger: f32,
    cached: bool,
    ext: f32,
) -> MarchState {
    var st = st_in;
    if (t_end <= t_start + 1e-4 || st.T < 0.005) { return st; }

    // An empty sample is not a distance bound. Skipping ahead changed every later sample when a
    // single wisp came into view. Only the distance sets the spacing, including through clear air.
    let max_ds = max((t_end - t_start) / 12.0, 0.045);
    var start = t_start;
    var last = shape_at(view, mu, start);
    for (var i = 0u; i < 160u; i++) {
        if (start >= t_end || st.T < 0.005) { break; }
        let spacing = min(0.045 + start * (0.016 + 0.00072 * start), max_ds);
        let left = t_end - start;
        // Stagger neighbouring rays once, not once per frame. Integrate even the first partial step.
        // Reserve the last twelve samples for the far end of long grazing rays.
        let step = spacing * select(1.0, mix(1.0, stagger, 0.48 + 0.52 * smoothstep(1.0, 5.0, start)), i == 0u);
        let ds = select(min(left, step), left / f32(160u - i), i >= 148u);
        let first = last;
        let begin = start;
        start += ds;
        last = shape_at(view, mu, start);
        if (max(first.x, last.x) < -0.18) { continue; }

        let mass = cloud_skin(view, begin, ds, first, last);
        let k = mass.x;
        if (k > 0.001) {
            let t = begin + ds * (mass.y / k);
            let h = height_after(F.high, mu, t);
            let p = view * t;
            let light = cloud_scatter(p, h, t, k, nu, phase, cached, ext);
            let w = st.T * (1.0 - exp(-k * ext * ds));
            st.rad += w * light;
            st.w_t += w * t;
            st.w_sum += w;
            st.T -= w;
        }
    }
    return st;
}

// Marches one ray interval [t_start, t_end] through the thin 3D volumetric cirrus ice layer.
fn march_cirrus_segment(
    st_in: MarchState,
    view: vec3f,
    mu: f32,
    nu: f32,
    t_start: f32,
    t_end: f32,
) -> MarchState {
    var st = st_in;
    if (C.cirrus <= 0.001 || C.cover <= 0.001 || t_end <= t_start + 1e-4 || st.T < 0.008) { return st; }

    let span = t_end - t_start;
    let steps = 8u;
    let ds = span / f32(steps);
    let cir_phase = 0.22 + 0.42 * hg_lobe(nu, 0.52) + 0.14 * hg_lobe(nu, 0.82) + 0.22 * hg_lobe(nu, -0.20);
    // Low ice extinction keeps cirrus translucent, silvery and feathery even at grazing angles.
    let ext_cir = 0.48 * (0.65 + 0.35 * C.density);

    for (var i = 0u; i < steps; i++) {
        if (st.T < 0.008) { break; }
        let t = t_start + (f32(i) + 0.5) * ds;
        let h = height_after(F.high, mu, t);
        let p = view * t;
        let k = cirrus_density(p, h);
        if (k <= 0.002) { continue; }
        let q_sun = p + F.sun * 0.45;
        let tau_s = (0.30 * k + 0.70 * cirrus_density(q_sun, cloud_altitude(q_sun))) * ext_cir * 1.6;
        let up_here = normalize(p - F.middle * 0.001);
        let sun_mu = dot(F.sun, up_here);
        let sun_col = SUN_POWER * sun_through(h, sun_mu);
        let at = inset(vec2f((sun_mu + 0.3) / 1.3, sqrt(clamp(h / AIR, 0.0, 1.0))), vec2f(128.0, 16.0));
        let sky_fill = textureSampleLevel(whole, level_, at, 0, 0.0).rgb
                     + textureSampleLevel(whole, level_, at, 1, 0.0).rgb * 0.55
                     + NIGHT_SKY;
        let atten = exp(-tau_s) * 0.78 + exp(-0.22 * tau_s) * 0.22;
        let cir_light = (sun_col / PI) * (cir_phase * atten * 0.68) + sky_fill * (0.32 / PI);
        let w = st.T * (1.0 - exp(-k * ext_cir * ds));
        st.rad += w * cir_light;
        st.w_t += w * t;
        st.w_sum += w;
        st.T -= w;
    }
    return st;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let hw = u32(C.half_width);
    let hh = u32(C.half_height);
    if (id.x >= hw || id.y >= hh) { return; }
    let hp = id.xy;

    let out_pos = id.xy;
    if (C.cover <= 0.001 || (F.flags & (PLAIN_LIGHT | MAGENTA_SKY)) != 0u) {
        textureStore(out_rad, out_pos, vec4f(0.0, 0.0, 0.0, 1.0));
        textureStore(out_depth, out_pos, vec4f(FAR_KM, 0.0, 0.0, 0.0));
        return;
    }

    let ray = ray_of(cloud_pixel(F, hp));
    let view = normalize(ray);
    let mu = dot(view, C.eye_up);
    let nu = clamp(dot(view, F.sun), -1.0, 1.0);
    let mm = textureLoad(depth_mm, vec2i(hp), 0).rg;
    let t_ground = mm.y;

    let top_alt = C.base + C.thick;
    let sea_t = to_sea(F.high, mu);
    let cached = (C.flags & CLOUD_FLAG_CACHED) != 0u;

    let cum = shell_intervals(F.high, mu, C.base, top_alt, sea_t, t_ground);
    let cir = shell_intervals(F.high, mu, CLOUD_CIRRUS_BOT, CLOUD_CIRRUS_TOP, sea_t, t_ground);

    let phase = cloud_phase(nu);
    let ext = CLOUD_EXTINCTION * C.density;
    let stagger = 0.5 + fract(52.9829189 * fract(dot(vec2f(hp), vec2f(0.06711056, 0.00583715))));
    var st = MarchState(vec3f(0.0), 1.0, 0.0, 0.0);

    // Front-to-back order across both volumetric layers for every altitude from sea level to orbit.
    if (F.high >= CLOUD_CIRRUS_BOT) { st = march_cirrus_segment(st, view, mu, nu, cir.a.x, cir.a.y); }
    st = march_segment(st, view, mu, nu, phase, cum.a.x, cum.a.y, stagger, cached, ext);
    if (cum.b.y > cum.b.x) { st = march_segment(st, view, mu, nu, phase, cum.b.x, cum.b.y, stagger, cached, ext); }
    if (F.high < CLOUD_CIRRUS_BOT) { st = march_cirrus_segment(st, view, mu, nu, cir.a.x, cir.a.y); }
    if (cir.b.y > cir.b.x) { st = march_cirrus_segment(st, view, mu, nu, cir.b.x, cir.b.y); }

    // Smoothly snap tiny residual transmittance to 0 to match opaque cloud cores cleanly.
    st.T *= smoothstep(0.004, 0.010, st.T);
    let cloud_t = select(FAR_KM, st.w_t / max(st.w_sum, 1e-5), st.w_sum > 1e-4);

    // Clear-air volumetric sun shafts (crepuscular rays) through cloud breaks, read directly from the 3D light cache.
    if (C.shafts > 0.001 && cached && F.high < 10.0 && nu > 0.25 && F.haze > 0.01) {
        let shaft_end = min(min(t_ground, cloud_t), 24.0);
        if (shaft_end > 0.3) {
            let sun_mu_eye = dot(F.sun, C.eye_up);
            if (sun_mu_eye > 0.02) {
                var lit_path = 0.0;
                var occ_path = 0.0;
                let n_s = 10u;
                for (var i = 0u; i < n_s; i++) {
                    let s_t = shaft_end * ((f32(i) + 0.5) / f32(n_s));
                    let q = view * s_t;
                    let hq = height_after(F.high, mu, s_t);
                    var hit_q = q;
                    var hit_h = hq;
                    if (hq < C.base + 0.06) {
                        let up_hit = in_shell_sphere(hq, sun_mu_eye, C.base + 0.06);
                        hit_q = q + F.sun * max(up_hit.y, 0.0);
                        hit_h = C.base + 0.06;
                    }
                    let uv0 = cloud_cascade_uv(hit_q, C.inner_off, C.inner_half, hit_h);
                    var vis = 1.0;
                    if (all(uv0.xz > vec2f(0.02)) && all(uv0.xz < vec2f(0.98))) {
                        vis = textureSampleLevel(cloud_light0, level_, clamp(uv0, vec3f(0.005), vec3f(0.995)), 0.0).r;
                    } else {
                        let uv1 = cloud_cascade_uv(hit_q, C.outer_off, C.outer_half, hit_h);
                        if (all(uv1.xz > vec2f(0.02)) && all(uv1.xz < vec2f(0.98))) {
                            vis = textureSampleLevel(cloud_light1, level_, clamp(uv1, vec3f(0.005), vec3f(0.995)), 0.0).r;
                        }
                    }
                    let v2 = vis * vis;
                    lit_path += v2;
                    occ_path += 1.0 - v2;
                }
                let mean_lit = lit_path / f32(n_s);
                let mean_occ = occ_path / f32(n_s);
                // Shafts appear where bright rays slice beside cloud shadows, never washing out a clear sky.
                let contrast = mean_lit * smoothstep(0.06, 0.45, mean_occ);
                let fwd = pow(max(nu, 0.0), 6.0);
                let sun_col = SUN_POWER * sun_through(F.high, sun_mu_eye);
                let beam_glow = sun_col * (0.0045 * C.shafts * F.haze * fwd * contrast * min(shaft_end, 18.0) / 18.0);
                st.rad += beam_glow;
            }
        }
    }

    textureStore(out_rad, out_pos, vec4f(max(st.rad, vec3f(0.0)), clamp(st.T, 0.0, 1.0)));
    textureStore(out_depth, out_pos, vec4f(cloud_t, 0.0, 0.0, 0.0));
}
