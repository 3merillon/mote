//! uses air sky light
// WHY: the air as seen from the eye, worked out anew in every frame. Between the eye and the ground it is kept as a small solid
// picture: 160 x 90 rays, 32 steps deep. Each step holds the light the air has added up to there, and what it has left of the
// light behind. And the open sky is kept as a table of directions, 128 x 256: a pixel of sky took 20 steps through the air of
// its own before, and neighbours all found the same.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var through : texture_2d<f32>;
@group(0) @binding(2) var many : texture_2d<f32>;
@group(0) @binding(3) var level_ : sampler;
@group(0) @binding(4) var added : texture_storage_3d<rgba16float, write>;
@group(0) @binding(5) var left : texture_storage_3d<rgba16float, write>;
@group(0) @binding(7) var whole : texture_2d_array<f32>;
@group(0) @binding(6) var skies : texture_storage_2d_array<rgba16float, write>;     // see `sky_place`

// The sun's rays between the clouds. The air is lit where the map of shadows lets the sun through and dark where it does not, so this adds
// the light under a gap and takes it from under a cloud. Under clouds the air is damp and full of drops too small to see: they
// throw the sun's light forwards, which is why the rays show best with the sun ahead. Taken against the mean of the map, or the
// air would only grow whiter. The last number is the same without colour, for the open sky (shade.wgsl).
fn rays(ray: vec3f, mu: f32, sun_mu: f32, nu: f32, gas: f32, dust: f32, from_: f32, to: f32, left: vec3f) -> vec4f {
    var sum = vec4f(0.0);
    let usual = beam(F.clouds.w);
    let steps = 10u;
    let width = (to - from_) / f32(steps);
    for (var i = 0u; i < steps; i++) {
        let t = from_ + (f32(i) + 0.5) * width;
        let h = height_after(F.high, mu, t);
        if (h > F.clouds.z) { continue; }
        let open = beam(cloud_free(ray * (t * 1000.0)));
        let m = medium(h);
        let damp = max(-1.0, (1.0 + F.beams) * open - F.beams * usual - 1.0);
        let here = ((SEA + F.high) * sun_mu + t * nu) / (SEA + h);
        let sent = m.dust * dust * damp + m.gas * gas * (open - 1.0);
        let white = m.dust.g * dust * damp + m.gas.g * gas * (open - 1.0);
        sum += vec4f(SUN_POWER * sun_through(h, here) * sent * left, white * left.g) * width;
    }
    return sum;
}
fn air_slice(high: f32, mu: f32, sun_mu: f32, nu: f32, from_: f32, to: f32, before: Glow) -> Glow {
    var r = before;
    var last = from_;
    for (var i = 0u; i < 3u; i++) {
        let s = f32(i + 1u) / 3.0;
        let next = mix(from_, to, s);
        let t = 0.5 * (last + next);
        let h = height_after(high, mu, t);
        let m = medium(h);
        let sun_here = ((SEA + high) * sun_mu + t * nu) / (SEA + h);
        let left = exp(-m.lost * (next - last));
        let part = r.left * (1.0 - left) / max(m.lost, vec3f(1e-7));
        let sun = part * sun_through(h, sun_here);
        r.gas += sun * m.gas;
        r.dust += sun * m.dust;
        r.many += part * many_at(h, sun_here) * (m.gas + m.dust);
        r.left *= left;
        last = next;
    }
    return r;
}
// Under a cloud there is grey light still, thrown out of its floor from all sides: no ray.
fn beam(free: f32) -> f32 { return clamp((free - 0.36) / 0.64, 0.0, 1.0); }
const RAYS_END = 48.0;      // km: past the map of shadows there is nothing to tell

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let size = textureDimensions(added);
    let ray = normalize(ray_of((vec2f(id.xy) + 0.5) / vec2f(size.xy) * vec2f(F.width, F.height)));
    let up = normalize(-F.middle);
    let mu = dot(ray, up);
    let sun_mu = dot(F.sun, up);
    let nu = dot(ray, F.sun);
    let air = in_air(F.high, mu);
    // Behind the edge of the world the ray goes on as if there were none: mountains may stand there.
    var r = NO_GLOW;
    var last = F.haze_near;
    var beams = vec4f(0.0);
    var grey = vec3f(0.0);
    if (under_shut(F) > 0.0) { grey = grey_low(whole, level_, sun_mu); }
    let cloudy = F.clouds.x > 0.0 && F.beams > 0.0 && F.high < F.clouds.z && (F.flags & NO_SHADOWS) == 0u && sun_mu > -0.05 && cloud_shut(F) < 1.0;
    let gas = gas_phase(nu);
    let dust = dust_phase(nu);
    for (var k = 0u; k < size.z; k++) {
        let s = f32(k + 1u) / f32(size.z);
        let next = mix(F.haze_near, F.haze_far, s * s);
        let a = max(last, air.x);
        let b = min(next, air.y);
        if (cloudy && b > a && a < RAYS_END && !(mu >= 0.0 && height_after(F.high, mu, a) > F.clouds.z)) {
            beams += rays(ray, mu, sun_mu, nu, gas, dust, a, min(b, RAYS_END), r.left) * (1.0 - cloud_shut(F));
        }
        if (b > a) { r = air_slice(F.high, mu, sun_mu, nu, a, b, r); }
        // By night the air glows as dimly as the sky behind it, or far hills and clouds would stand there brown.
        textureStore(added, vec3u(id.xy, k), vec4f(max(light_under(r, nu, grey) + beams.rgb, vec3f(0.0)) + NIGHT * (1.0 - r.left), beams.a));
        textureStore(left, vec3u(id.xy, k), vec4f(r.left, 1.0));
        last = next;
    }
}

@compute @workgroup_size(8, 8)
fn sky_from_here(@builtin(global_invocation_id) id: vec3u) {
    let ends = sky_ends(F.high);
    let row = f32(id.y) - SKY_EDGE;
    let part = select(row / SKY_EDGE, row / (SKY.y - 1.0 - SKY_EDGE), row > 0.0);
    let nadir = ends.down + part * abs(part) * select(-ends.down, ends.up, row > 0.0);
    let above = ends.edge + part * abs(part) * select(ends.down, ends.up, row > 0.0);
    let deep_space = F.high > SEA;
    let mu = select(sin(above), -cos(nadir), deep_space);
    let side = select(cos(above), sin(nadir), deep_space);
    let perp = select(-1.0, (SEA + F.high) * side, deep_space);
    let sun_mu = dot(F.sun, normalize(-F.middle));
    let nu = mu * sun_mu + side * sqrt(max(1.0 - sun_mu * sun_mu, 0.0)) * cos(f32(id.x) / (SKY.x - 1.0) * PI);
    let air = in_air_perp(F.high, mu, perp);
    var r = NO_GLOW;
    if (air.y > air.x) { r = air_along_at(F.high, mu, perp, sun_mu, nu, air.x, air.y, 20u, r, select(0, 1, air.x == 0.0)); }
    textureStore(skies, id.xy, 0, vec4f(r.gas, r.left.r));
    textureStore(skies, id.xy, 1, vec4f(r.dust, r.left.g));
    textureStore(skies, id.xy, 2, vec4f(r.many, r.left.b));
}
