//! uses air air-bands sky air-inside open-sky deep
// WHY: the parts of the air's light that are the same every day, worked out once at the start (and when the haze,
// the kind of air or the amount of land is changed): how much sunlight gets through, light scattered more than once, both over land and where there is none left (air-inside.wgsl), and the light of the whole sky on the
// ground. After S. Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique" (2020).

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var airs : texture_2d<f32>;           // those that are done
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
    let mu_top = sqrt(max(0.0, 1.0 - pow(r * sin_t / (SEA + F.air_top), 2.0)));
    let x_top = (SEA + F.air_top) / scale_h;
    let top_col = scale_h * exp(-F.air_top / scale_h) * sqrt(0.5 * PI * x_top) * erfcx(sqrt(0.5 * x_top) * mu_top);
    return max(0.0, inf_col - top_col);
}

fn chapman_col(h: f32, mu: f32, scale_h: f32) -> f32 {
    if (mu >= 0.0) { return chapman_half(h, mu, scale_h); }
    let sin_t = sqrt(max(0.0, 1.0 - mu * mu));
    let h_min = (SEA + h) * sin_t - SEA;
    if (h_min < 0.0) { return 1e6; }
    return 2.0 * chapman_half(h_min, 0.0, scale_h) - chapman_half(h, -mu, scale_h);
}

// 4-point Gauss-Legendre column density of the triangular ozone shell [10 km, 40 km], times how tall the air is, for mu >= 0.
fn ozone_half(h: f32, mu: f32) -> f32 {
    let lo = 10.0 * F.air_tall;
    let hi_ = 40.0 * F.air_tall;
    if (h >= hi_) { return 0.0; }
    let r = SEA + h;
    let b = r * mu;
    let d40 = b * b + (hi_ - h) * (2.0 * SEA + hi_ + h);
    if (d40 <= 0.0) { return 0.0; }
    let t_hi = -b + sqrt(d40);
    var t_lo = 0.0;
    if (h < lo) {
        let d10 = b * b + (lo - h) * (2.0 * SEA + lo + h);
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
        sum += GW[i] * max(0.0, 1.0 - abs(hi / F.air_tall - 25.0) / 15.0);
    }
    return sum * half;
}

fn ozone_col(h: f32, mu: f32) -> f32 {
    if (mu >= 0.0) { return ozone_half(h, mu); }
    let sin_t = sqrt(max(0.0, 1.0 - mu * mu));
    let h_min = (SEA + h) * sin_t - SEA;
    if (h_min < 0.0 || h_min >= 40.0 * F.air_tall) { return 0.0; }
    return 2.0 * ozone_half(h_min, 0.0) - ozone_half(h, -mu);
}
// What lies between a place over land and the sun. The thin gas inside the world reaches up here too when much land is gone, and is left out: it is a hundredth of the rest.
fn column_to_sun(h: f32, mu: f32) -> vec4f {
    let tall = F.air_tall;
    return F.air_much * vec4f(chapman_col(h, mu, 8.0 * tall), (chapman_col(h, mu, 1.2 * tall) + high_dust() * chapman_col(h, mu, 14.0 * tall)) * F.haze, ozone_col(h, mu), 0.0);
}

@compute @workgroup_size(8, 8)
fn pass_through(@builtin(global_invocation_id) id: vec3u) {
    let x = vec2f(id.xy) / vec2f(255.0, 63.0);
    let all_ = air_horizon();
    let rho = x.y * all_;
    let high = rho * rho / (sqrt(rho * rho + SEA * SEA) + SEA);
    let least = F.air_top - high;
    let d = least + x.x * (rho + all_ - least);
    let mu = clamp(select((all_ * all_ - rho * rho - d * d) / (2.0 * (SEA + high) * d), 1.0, d < 1e-5), -1.0, 1.0);
    // Integrate only the 4 physical column densities (Rayleigh, Mie, Ozone, ember), then evaluate all 12 spectral bands once.
    var col = vec4f(0.0);
    var last = 0.0;
    for (var i = 0u; i < 60u; i++) {
        let s = f32(i + 1u) / 60.0;
        let next = d * s * s;
        let h = max(height_after(high, mu, 0.5 * (last + next)), 0.0);
        col += stuff(h) * (next - last);
        last = next;
    }
    let rgb = spectral_to_rgb(band_trans(col, 0u), band_trans(col, 1u), band_trans(col, 2u));
    textureStore(out, id.xy, vec4f(rgb, 1.0));
}

// The same for lines that come through where there was land: `sun_inside`, air-inside.wgsl.
@compute @workgroup_size(8, 8)
fn pass_inside(@builtin(global_invocation_id) id: vec3u) {
    let x = vec2f(id.xy) / (AIRS_INSIDE.zw - 1.0);
    let sea = x.x * SEA;
    let l = line_through(sea * sea);
    let off2 = SEA * SEA - sea * sea;
    let far = abs(2.0 * x.y - 1.0);
    // From the place to the sun; if it lies beyond the middle, from there to both sides.
    const STEPS = 96u;
    var col = vec4f(0.0);
    for (var half = 0u; half < 2u; half++) {
        if (half == 1u && x.y >= 0.5) { break; }
        let a = mix(l.first, l.last, select(0.0, far, half == 0u && x.y >= 0.5));
        let b = mix(l.first, l.last, select(1.0, far, half == 1u));
        for (var i = 0u; i < STEPS; i++) {
            let from_ = max(l.sea + l.wide * sinh(mix(a, b, f32(i) / f32(STEPS))), 0.0);
            let till = max(l.sea + l.wide * sinh(mix(a, b, f32(i + 1u) / f32(STEPS))), 0.0);
            let z = max(l.sea + l.wide * sinh(mix(a, b, (f32(i) + 0.5) / f32(STEPS))), 0.0);
            col += stuff((z - l.sea) * (z + l.sea) / (sqrt(z * z + off2) + SEA)) * (till - from_);
        }
    }
    textureStore(out, id.xy, vec4f(spectral_to_rgb(band_trans(col, 0u), band_trans(col, 1u), band_trans(col, 2u)), 1.0));
}

// Three of the tables add up looks all round a place, for few places. With a thread for each place the card had next to nothing to do, and each thread a long row of looks to go through: 5.5 ms for the three, however
// few places were asked. So the 64 threads of a group share the looks of one place, and the first of them adds up what all have found.
const THREADS = 64u;
var<workgroup> found : array<array<vec4f, 6>, THREADS>;
fn all_found() -> array<vec4f, 6> {
    var all_ = found[0];
    for (var i = 1u; i < THREADS; i++) { for (var j = 0u; j < 6u; j++) { all_[j] += found[i][j]; } }
    return all_;
}

fn over_sphere(i: u32, n: u32) -> vec3f {      // y is up
    let z = 1.0 - (2.0 * f32(i) + 1.0) / f32(n);
    let turn = f32(i) * 2.39996323;
    return vec3f(sqrt(1.0 - z * z) * cos(turn), z, sqrt(1.0 - z * z) * sin(turn));
}

@compute @workgroup_size(THREADS)
fn scatter_again(@builtin(workgroup_id) id: vec3u, @builtin(local_invocation_index) thread: u32) {
    let sun_mu = f32(id.x) / 31.0 * 2.0 - 1.0;
    let y = f32(id.y) / 31.0;
    let high = max(y * y * F.air_top, 0.001);
    let sun = vec3f(sqrt(max(0.0, 1.0 - sun_mu * sun_mu)), sun_mu, 0.0);
    var once0 = vec4f(0.0); var once1 = vec4f(0.0); var once2 = vec4f(0.0);
    var share0 = vec4f(0.0); var share1 = vec4f(0.0); var share2 = vec4f(0.0);
    for (var k = thread; k < 64u; k += THREADS) {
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
            let it = stuff(h);
            let d_r = it.x;
            let d_m = it.y;
            let d_o = it.z;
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
                let col_s = column_to_sun(h, sm);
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
                let col_g = column_to_sun(0.0, sun_here);
                let g_fac = risen * sun_here * 0.25 / PI * F.air_land;
                once0 += left0 * band_trans(col_g, 0u) * g_fac;
                once1 += left1 * band_trans(col_g, 1u) * g_fac;
                once2 += left2 * band_trans(col_g, 2u) * g_fac;
            }
        }
    }
    found[thread] = array<vec4f, 6>(once0, once1, once2, share0, share1, share2);
    workgroupBarrier();
    if (thread != 0u) { return; }
    let sum = all_found();
    let m0 = (sum[0] / 64.0) / max(1.0 - sum[3] / 64.0, vec4f(0.05));
    let m1 = (sum[1] / 64.0) / max(1.0 - sum[4] / 64.0, vec4f(0.05));
    let m2 = (sum[2] / 64.0) / max(1.0 - sum[5] / 64.0, vec4f(0.05));
    textureStore(out, id.xy, vec4f(spectral_to_rgb(m0, m1, m2), 1.0));
}

// Light that has been scattered before, inside a world without any land: from everywhere round a place, also from below.
@compute @workgroup_size(THREADS)
fn scatter_inside(@builtin(workgroup_id) id: vec3u, @builtin(local_invocation_index) thread: u32) {
    let x = vec2f(id.xy) / (AIRS_MANY_IN.zw - 1.0);
    let sun_mu = 2.0 * x.x - 1.0;
    let high = max(inside_high(x.y), 1.0 - SEA);
    let sun = vec3f(sqrt(max(0.0, 1.0 - sun_mu * sun_mu)), sun_mu, 0.0);
    only_once = true;
    var once = vec3f(0.0);
    var share = vec3f(0.0);
    for (var k = thread; k < 64u; k += THREADS) {
        let d = over_sphere(k, 64u);
        let r = air_through(high, d.y, sun_mu, dot(d, sun), 20000.0);
        once += r.gas + r.dust + r.in_gas + r.in_dust;
        share += r.many;
    }
    found[thread][0] = vec4f(once, 0.0);
    found[thread][1] = vec4f(share, 0.0);
    workgroupBarrier();
    if (thread != 0u) { return; }
    let sum = all_found();
    textureStore(out, id.xy, vec4f(sum[0].rgb / (64.0 * 4.0 * PI) / max(1.0 - sum[1].rgb / 64.0, vec3f(0.05)), 1.0));
}

// The sky over the ground, boiled down to four colours: see open-sky.wgsl. They are chosen so that level ground, an upright wall and the side towards the sun get just what the sky gives them.
@compute @workgroup_size(THREADS)
fn whole_sky(@builtin(workgroup_id) id: vec3u, @builtin(local_invocation_index) thread: u32) {
    let sun_mu = f32(id.x) / 127.0 * 1.3 - 0.3;
    let y = f32(id.y) / 15.0;
    let high = max(y * y * F.air_top, 0.001);
    let sun = vec3f(sqrt(max(0.0, 1.0 - sun_mu * sun_mu)), sun_mu, 0.0);
    const N = 400u;
    var top = vec4f(0.0);           // with how many looks it is made of
    var on_floor = vec3f(0.0);
    var on_wall = vec3f(0.0);
    var sideways = vec3f(0.0);
    var of_floor = vec3f(0.0);      // the same sums of the two shapes themselves, and of 1
    var of_wall = vec3f(0.0);
    var of_side = 0.0;
    for (var k = thread; k < N / 2u; k += THREADS) {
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
    found[thread] = array<vec4f, 6>(top, vec4f(on_floor, of_side), vec4f(on_wall, 0.0), vec4f(sideways, 0.0), vec4f(of_floor, 0.0), vec4f(of_wall, 0.0));
    workgroupBarrier();
    if (thread != 0u) { return; }
    let sum = all_found();
    top = sum[0]; on_floor = sum[1].rgb; of_side = sum[1].a; on_wall = sum[2].rgb; sideways = sum[3].rgb; of_floor = sum[4].xyz; of_wall = sum[5].xyz;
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
