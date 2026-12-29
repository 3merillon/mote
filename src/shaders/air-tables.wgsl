//! uses air sky open-sky
// WHY: the parts of the air's light that are the same every day, worked out once at the start (and when the haze
// or the kind of air is changed): how much sunlight gets through, light scattered more than once, and the light of the whole sky on the
// ground. After S. Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique" (2020).

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var through : texture_2d<f32>;
@group(0) @binding(2) var many : texture_2d<f32>;
@group(0) @binding(3) var level_ : sampler;
@group(0) @binding(4) var out : texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var outs : texture_storage_2d_array<rgba16float, write>;

// Ren & MacKenzie (2007) asymptotic-exact erfcx(z): exact at z = 0 (1.0) and z -> inf (1 / (sqrt(pi) * z)).
fn erfcx(z: f32) -> f32 {
    let a = 2.911;
    return a / ((a - 1.0) * 1.77245385 * z + sqrt(PI * z * z + a * a));
}

// Finite-top analytical Chapman column density (<= 0.36 % error vs 1000-step integral across h in 0..60 km).
fn chapman_half(h: f32, mu: f32, scale_h: f32) -> f32 {
    let r = SEA + h;
    let x = r / scale_h;
    let inf_col = scale_h * exp(-h / scale_h) * sqrt(0.5 * PI * x) * erfcx(sqrt(0.5 * x) * mu);
    let sin_t = sqrt(max(0.0, 1.0 - mu * mu));
    let mu_top = sqrt(max(0.0, 1.0 - pow(r * sin_t / (SEA + AIR), 2.0)));
    let x_top = (SEA + AIR) / scale_h;
    let top_col = scale_h * exp(-AIR / scale_h) * sqrt(0.5 * PI * x_top) * erfcx(sqrt(0.5 * x_top) * mu_top);
    return max(0.0, inf_col - top_col);
}

fn chapman_col(h: f32, mu: f32, scale_h: f32) -> f32 {
    if (mu >= 0.0) { return chapman_half(h, mu, scale_h); }
    let sin_t = sqrt(max(0.0, 1.0 - mu * mu));
    let h_min = (SEA + h) * sin_t - SEA;
    if (h_min < 0.0) { return 1e6; }
    return 2.0 * chapman_half(h_min, 0.0, scale_h) - chapman_half(h, -mu, scale_h);
}

// 4-point Gauss-Legendre column density of the triangular ozone shell [10 km, 40 km] for mu >= 0.
fn ozone_half(h: f32, mu: f32) -> f32 {
    if (h >= 40.0) { return 0.0; }
    let r = SEA + h;
    let b = r * mu;
    let d40 = b * b + (40.0 - h) * (2.0 * SEA + 40.0 + h);
    if (d40 <= 0.0) { return 0.0; }
    let t_hi = -b + sqrt(d40);
    var t_lo = 0.0;
    if (h < 10.0) {
        let d10 = b * b + (10.0 - h) * (2.0 * SEA + 10.0 + h);
        t_lo = select(0.0, -b + sqrt(max(d10, 0.0)), d10 > 0.0);
    }
    if (t_hi <= t_lo) { return 0.0; }
    let mid = 0.5 * (t_lo + t_hi);
    let half = 0.5 * (t_hi - t_lo);
    const GX = vec4f(-0.86113631, -0.33998104, 0.33998104, 0.86113631);
    const GW = vec4f(0.34785485, 0.65214515, 0.65214515, 0.34785485);
    var sum = 0.0;
    for (var i = 0u; i < 4u; i++) {
        let hi = height_after(h, mu, mid + half * GX[i]);
        sum += GW[i] * max(0.0, 1.0 - abs(hi - 25.0) / 15.0);
    }
    return sum * half;
}

fn ozone_col(h: f32, mu: f32) -> f32 {
    if (mu >= 0.0) { return ozone_half(h, mu); }
    let sin_t = sqrt(max(0.0, 1.0 - mu * mu));
    let h_min = (SEA + h) * sin_t - SEA;
    if (h_min < 0.0 || h_min >= 40.0) { return 0.0; }
    return 2.0 * ozone_half(h_min, 0.0) - ozone_half(h, -mu);
}

// 12-band transmittance for a 3-component column density (Rayleigh, Mie * haze, Ozone) with 2nd-order cumulant correction.
fn band_trans(col: vec3f, band: u32) -> vec4f {
    let dr = col.x;
    let tau = dr * gas_in(band) + col.y * dust_in(band) * 1.11 + col.z * ozone_in(band);
    let cum = min(0.5 * dr * dr * spread_in(band), 0.25 * dr * gas_in(band));
    return exp(cum - tau);
}

@compute @workgroup_size(8, 8)
fn pass_through(@builtin(global_invocation_id) id: vec3u) {
    let x = vec2f(id.xy) / vec2f(255.0, 63.0);
    let all_ = sqrt(AIR * (2.0 * SEA + AIR));
    let rho = x.y * all_;
    let high = rho * rho / (sqrt(rho * rho + SEA * SEA) + SEA);
    let least = AIR - high;
    let d = least + x.x * (rho + all_ - least);
    let mu = clamp(select((all_ * all_ - rho * rho - d * d) / (2.0 * (SEA + high) * d), 1.0, d < 1e-5), -1.0, 1.0);
    // Integrate only the 3 physical column densities (Rayleigh, Mie, Ozone), then evaluate all 12 spectral bands once.
    var col = vec3f(0.0);
    var last = 0.0;
    for (var i = 0u; i < 60u; i++) {
        let s = f32(i + 1u) / 60.0;
        let next = d * s * s;
        let h = max(height_after(high, mu, 0.5 * (last + next)), 0.0);
        col += vec3f(exp(-h / 8.0), dust_profile(h), max(0.0, 1.0 - abs(h - 25.0) / 15.0)) * (next - last);
        last = next;
    }
    let rgb = spectral_to_rgb(band_trans(col, 0u), band_trans(col, 1u), band_trans(col, 2u));
    textureStore(out, id.xy, vec4f(rgb, 1.0));
}

fn over_sphere(i: u32, n: u32) -> vec3f {      // y is up
    let z = 1.0 - (2.0 * f32(i) + 1.0) / f32(n);
    let turn = f32(i) * 2.39996323;
    return vec3f(sqrt(1.0 - z * z) * cos(turn), z, sqrt(1.0 - z * z) * sin(turn));
}

@compute @workgroup_size(8, 8)
fn scatter_again(@builtin(global_invocation_id) id: vec3u) {
    let sun_mu = f32(id.x) / 31.0 * 2.0 - 1.0;
    let y = f32(id.y) / 31.0;
    let high = max(y * y * AIR, 0.001);
    let sun = vec3f(sqrt(max(0.0, 1.0 - sun_mu * sun_mu)), sun_mu, 0.0);
    var once0 = vec4f(0.0); var once1 = vec4f(0.0); var once2 = vec4f(0.0);
    var share0 = vec4f(0.0); var share1 = vec4f(0.0); var share2 = vec4f(0.0);
    for (var k = 0u; k < 64u; k++) {
        let d = over_sphere(k, 64u);
        let sea = to_sea(high, d.y);
        let end = select(in_air(high, d.y).y, sea, sea > 0.0);
        var left0 = vec4f(1.0); var left1 = vec4f(1.0); var left2 = vec4f(1.0);
        var last = 0.0;
        for (var i = 0u; i < 20u; i++) {
            let s = f32(i + 1u) / 20.0;
            let next = end * s * s;
            let dt = next - last;
            let t = 0.5 * (last + next);
            let h = max(height_after(high, d.y, t), 0.0);
            let d_r = exp(-h / 8.0);
            let d_m = dust_profile(h);
            let d_o = max(0.0, 1.0 - abs(h - 25.0) / 15.0);
            let scat0 = d_r * gas_in(0u) + d_m * dust_in(0u);
            let scat1 = d_r * gas_in(1u) + d_m * dust_in(1u);
            let scat2 = d_r * gas_in(2u) + d_m * dust_in(2u);
            let lost0 = scat0 + d_m * 0.11 * dust_in(0u) + d_o * ozone_in(0u);
            let lost1 = scat1 + d_m * 0.11 * dust_in(1u) + d_o * ozone_in(1u);
            let lost2 = scat2 + d_m * 0.11 * dust_in(2u) + d_o * ozone_in(2u);
            let l0 = exp(-lost0 * dt); let l1 = exp(-lost1 * dt); let l2 = exp(-lost2 * dt);
            let part0 = left0 * scat0 * (1.0 - l0) / max(lost0, vec4f(1e-7));
            let part1 = left1 * scat1 * (1.0 - l1) / max(lost1, vec4f(1e-7));
            let part2 = left2 * scat2 * (1.0 - l2) / max(lost2, vec4f(1e-7));
            let sun_here = ((SEA + high) * sun_mu + t * dot(d, sun)) / (SEA + h);
            let level = -sqrt(h * (2.0 * SEA + h)) / (SEA + h);
            let risen = smoothstep(-0.00465, 0.00465, sun_here - level);
            if (risen > 0.0) {
                let sm = max(sun_here, level + 1e-4);
                let col_s = vec3f(chapman_col(h, sm, 8.0), (chapman_col(h, sm, 1.2) + high_dust() * chapman_col(h, sm, 14.0)) * F.haze, ozone_col(h, sm));
                let scale = risen / (4.0 * PI);
                once0 += part0 * band_trans(col_s, 0u) * scale;
                once1 += part1 * band_trans(col_s, 1u) * scale;
                once2 += part2 * band_trans(col_s, 2u) * scale;
            }
            share0 += part0; share1 += part1; share2 += part2;
            left0 *= l0; left1 *= l1; left2 *= l2;
            last = next;
        }
        if (sea > 0.0) {
            let sun_here = ((SEA + high) * sun_mu + sea * dot(d, sun)) / SEA;
            let risen = smoothstep(-0.00465, 0.00465, sun_here);
            if (risen > 0.0 && sun_here > 0.0) {
                let col_g = vec3f(chapman_col(0.0, sun_here, 8.0), (chapman_col(0.0, sun_here, 1.2) + high_dust() * chapman_col(0.0, sun_here, 14.0)) * F.haze, ozone_col(0.0, sun_here));
                let g_fac = risen * sun_here * 0.25 / PI;
                once0 += left0 * band_trans(col_g, 0u) * g_fac;
                once1 += left1 * band_trans(col_g, 1u) * g_fac;
                once2 += left2 * band_trans(col_g, 2u) * g_fac;
            }
        }
    }
    let m0 = (once0 / 64.0) / max(1.0 - share0 / 64.0, vec4f(0.05));
    let m1 = (once1 / 64.0) / max(1.0 - share1 / 64.0, vec4f(0.05));
    let m2 = (once2 / 64.0) / max(1.0 - share2 / 64.0, vec4f(0.05));
    textureStore(out, id.xy, vec4f(spectral_to_rgb(m0, m1, m2), 1.0));
}

// The sky over the ground, boiled down to four colours: see open-sky.wgsl. They are chosen so that level ground, an upright wall and the side towards the sun get just what the sky gives them.
@compute @workgroup_size(8, 8)
fn whole_sky(@builtin(global_invocation_id) id: vec3u) {
    let sun_mu = f32(id.x) / 127.0 * 1.3 - 0.3;
    let y = f32(id.y) / 15.0;
    let high = max(y * y * AIR, 0.001);
    let sun = vec3f(sqrt(max(0.0, 1.0 - sun_mu * sun_mu)), sun_mu, 0.0);
    const N = 400u;
    var top = vec4f(0.0);           // with how many looks it is made of
    var on_floor = vec3f(0.0);
    var on_wall = vec3f(0.0);
    var sideways = vec3f(0.0);
    var of_floor = vec3f(0.0);      // the same sums of the two shapes themselves, and of 1
    var of_wall = vec3f(0.0);
    var of_side = 0.0;
    for (var k = 0u; k < N / 2u; k++) {
        let d = over_sphere(k, N);
        let end = in_air(high, d.y).y;
        let light = light_of(air_along(high, d.y, sun_mu, dot(d, sun), 0.0, end, 24u, NO_GLOW, 1), dot(d, sun));
        let shape = vec3f(falls_off(d.y), 1.0);
        let level = sqrt(1.0 - d.y * d.y);
        if (d.y > 0.75) { top += vec4f(light, 1.0); }
        on_floor += light * d.y;
        on_wall += light * level;
        sideways += light * d.x;
        of_floor += shape * d.y;
        of_wall += shape * level;
        of_side += shape.x * d.x * d.x;
    }
    let overhead = top.rgb / top.w;
    let floor_ = on_floor - overhead * of_floor.z;
    let wall = on_wall - overhead * of_wall.z;
    let one = 1.0 / (of_floor.x * of_wall.y - of_floor.y * of_wall.x);
    let low = (floor_ * of_wall.y - wall * of_floor.y) * one;
    let rim = (wall * of_floor.x - floor_ * of_wall.x) * one;
    textureStore(outs, id.xy, 0, vec4f(overhead, rim.r));
    textureStore(outs, id.xy, 1, vec4f(low, rim.g));
    textureStore(outs, id.xy, 2, vec4f(sideways / of_side, rim.b));
}
