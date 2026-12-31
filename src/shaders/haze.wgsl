//! uses air sky air-inside gas-look light deep sky-grid air-shelter
// WHY: the air as seen from the eye, worked out anew in every frame. Between the eye and the ground it is kept as a small solid
// picture: 160 x 90 rays, 64 steps deep (with 32 it was off by up to 1 of 255 between two steps, which shows in smooth shade). Each step holds the light the air has added up to there, and what it has left of the
// light behind. And the open sky is kept as a table of directions, 128 x 256: a pixel of sky took 20 steps through the air of
// its own before, and neighbours all found the same. For a world with great holes there is a third picture, of what the rock that is left keeps from the gas in them.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var airs : texture_2d<f32>;           // air-tables.wgsl
@group(0) @binding(2) var sunlit : texture_3d<f32>;         // gas-shade.wgsl
@group(0) @binding(3) var level_ : sampler;
@group(0) @binding(4) var added : texture_storage_3d<rgba16float, write>;
@group(0) @binding(5) var left : texture_storage_3d<rgba16float, write>;
@group(0) @binding(6) var skies : texture_storage_2d_array<rgba16float, write>;     // see `sky_place`
@group(0) @binding(8) var openings : texture_3d<f32>;       // sky-cones.wgsl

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
    let g_ph = gas_phase(nu);
    let d_ph = dust_phase(nu);
    var r = NO_GLOW;
    var last = F.haze_near;
    for (var k = 0u; k < size.z; k++) {
        let s = f32(k + 1u) / f32(size.z);
        let next = mix(F.haze_near, F.haze_far, s * s);
        let a = max(last, air.x);
        let b = min(next, air.y);
        if (b > a) {
            let before = r;
            r = air_along(F.high, mu, sun_mu, nu, a, b, 3u, r, 0);
            let day = day_there(ray * (500.0 * (a + b)));
            if (day < 1.0) {
                r.gas = mix(before.gas, r.gas, day);
                r.dust = mix(before.dust, r.dust, day);
                r.many = mix(before.many, r.many, day);
            }
            if (F.great_count > 0u) {
                let there = sun_reaches(-0.001 * F.middle + ray * (0.5 * (a + b)));
                r.gas += r.in_gas * there.x;
                r.dust += r.in_dust * there.x;
                r.many += r.in_many * there.y;
                r.in_gas = vec3f(0.0); r.in_dust = vec3f(0.0); r.in_many = vec3f(0.0);
            }
        }
        textureStore(added, vec3u(id.xy, k), vec4f(SUN_POWER * (r.gas * g_ph + r.dust * d_ph + r.many), 1.0));
        textureStore(left, vec3u(id.xy, k), vec4f(r.left, 1.0));
        last = next;
    }
}

@compute @workgroup_size(8, 8)
fn sky_from_here(@builtin(global_invocation_id) id: vec3u) {
    let ends = sky_ends(F.high);
    let row = f32(id.y) - SKY_EDGE;
    let part = select(row / SKY_EDGE, row / (SKY.y - 1.0 - SKY_EDGE), row > 0.0);
    let above = ends.edge + part * abs(part) * select(ends.down, ends.up, row > 0.0);
    let sun_mu = dot(F.sun, normalize(-F.middle));
    let turn = f32(id.x) / (SKY.x - 1.0) * PI;
    let sun = vec3f(sqrt(max(1.0 - sun_mu * sun_mu, 0.0)) * vec2f(cos(turn), sin(turn)), sun_mu);
    let view = vec3f(cos(above), 0.0, sin(above));
    let nu = dot(view, sun);
    let eye = come_near(vec3f(0.0, 0.0, SEA + F.high), F.high, view, sun);
    let air = in_air(eye.high, eye.mu);
    // Straight on through a great hole, if that is where the ray goes: nobody sees the open sky down there but through one.
    let r = all_along(eye.high, eye.mu, eye.sun_mu, nu, air.x, air.y, deepest(eye.high, eye.mu, air.y), 20u, select(0, 1, air.x + eye.ahead == 0.0));
    textureStore(skies, id.xy, 0, vec4f(r.gas, r.left.r));
    textureStore(skies, id.xy, 1, vec4f(r.dust, r.left.g));
    textureStore(skies, id.xy, 2, vec4f(r.many, r.left.b));
    if (F.great_count == 0u) { return; }
    textureStore(skies, id.xy, 3, vec4f(r.in_gas, 1.0));
    textureStore(skies, id.xy, 4, vec4f(r.in_dust, 1.0));
    textureStore(skies, id.xy, 5, vec4f(r.in_many, 1.0));
}

// How much of the light that comes through the world is left when what still stands of it is in the way, for each look and as far as each step: `let_in_at`, air-before.wgsl. The light itself changes within
// a few kilometres of height, and each pixel adds that up for itself. What stands in the way changes far more slowly, but along the whole of a look: so it is found here, in many steps for few looks.
@group(0) @binding(7) var let_in : texture_storage_3d<rgba16float, write>;
const FINER = 3u;           // steps for each that is kept
@compute @workgroup_size(8, 8)
fn let_in_from_here(@builtin(global_invocation_id) id: vec3u) {
    let ray = normalize(ray_of((F.air_box.xy + (vec2f(id.xy) + 0.5) / vec2f(textureDimensions(let_in).xy) * F.air_box.zw) * vec2f(F.width, F.height)));
    let nu = dot(ray, F.sun);
    let eye = look_along(ray);
    let p = parts_of(eye.high, eye.mu);
    let gas = gas_phase(nu);
    let dust = dust_phase(nu);
    var left = vec3f(1.0);
    var all_ = vec3f(0.0);
    var got = vec3f(0.0);
    var there = vec2f(0.0);
    var k = 0u;
    for (var part = 0u; part < 5u; part++) {
        let from_ = max(p.marks[part], p.begin);
        let till = max(p.marks[part + 1u], p.begin);
        let a = part_of(p, part, from_, till);
        let many = LET_IN_PARTS[part + 1u] - LET_IN_PARTS[part];
        var last = from_;
        for (var j = 0u; j < u32(many); j++) {
            for (var i = 0u; i < FINER; i++) {
                let s = f32(j * FINER + i);
                let next = place_in(p, a, (s + 1.0) / (many * f32(FINER)));
                let z = clamp(place_in(p, a, (s + 0.5) / (many * f32(FINER))), from_, till);
                there = sun_reaches(-0.001 * F.middle + ray * (z - p.begin + eye.ahead));
                var r = NO_GLOW;
                r.left = left;
                through_step(&r, p, eye.high, eye.sun_mu, nu, z, max(next - last, 0.0));
                left = r.left;
                last = next;
                let once = r.in_gas * gas + r.in_dust * dust;
                // A trace of light everywhere, or there is no saying what part of none is left.
                all_ += once + r.in_many + 1e-9;
                got += once * there.x + r.in_many * there.y + 1e-9 * there.x;
            }
            textureStore(let_in, vec3u(id.xy, k), vec4f(got / all_, there.y));
            k++;
        }
    }
}
