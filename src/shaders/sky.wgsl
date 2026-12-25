// WHY: light in the air, looked up and added along a ray. Used for the sky, for the haze before far mountains, and for
// the tables. Whoever uses this file declares `through` (what is left of a ray from space), `many` (light scattered
// more than once) and `level_` (a linear sampler).

fn inset(x: vec2f, size: vec2f) -> vec2f { return (clamp(x, vec2f(0.0), vec2f(1.0)) * (size - 1.0) + 0.5) / size; }

// One sheet holds two tables: sunlight by height and angle above, and below it, from CLOUD_ROW on, the map of what the clouds
// leave of the sun (cloud-cast.wgsl). Whoever holds the first has the second too.
const SUN_TABLE = vec2f(256.0, 64.0);
const SUN_SHEET = vec2f(CLOUD_MAP.x, CLOUD_ROW + CLOUD_MAP.y);

// The sky a plant stands in, from the table of `whole_sky`. On a clear day the sky near the horizon is what lights leaf and blade. A closed layer is
// dimmest there and three times as bright overhead: what lies open to all of it gets the mean, or plants stood black on bright sand.
fn sky_upon(table: texture_2d_array<f32>, smooth_: sampler, at: vec2f) -> vec3f {
    let low = textureSampleLevel(table, smooth_, at, 0, 0.0).rgb + NIGHT;
    let shut = cloud_shut(F);
    if (shut <= 0.0) { return low; }
    return low + textureSampleLevel(table, smooth_, at, 1, 0.0).rgb * (2.0 / 3.0 * shut);
}

// What a closed layer gives from low down, for an eye below it.
fn grey_low(table: texture_2d_array<f32>, smooth_: sampler, sun_mu: f32) -> vec3f {
    let at = inset(vec2f((sun_mu + 0.3) / 1.3, sqrt(clamp(F.high / AIR, 0.0, 1.0))), vec2f(128.0, 16.0));
    return textureSampleLevel(table, smooth_, at, 0, 0.0).rgb + 0.1 * textureSampleLevel(table, smooth_, at, 1, 0.0).rgb;
}

fn cloud_uv(at: vec2f) -> vec2f {
    let q = clamp((at * 0.5 + 0.5) * CLOUD_MAP, vec2f(0.5), CLOUD_MAP - 0.5) + vec2f(0.0, CLOUD_ROW);
    return q / SUN_SHEET;
}

// How much of the sun the clouds let through to a place, 0 to 1. `rel` is seen from the eye, metres.
// Three nested cascades (48, 168 and 560 km wide) share one sheet in .rg, .b and .a so shadows reach the horizon.
fn cloud_free(rel: vec3f) -> f32 {
    if (F.clouds.x <= 0.0) { return 1.0; }
    let fade_high = 1.0 - smoothstep(140.0, 300.0, F.high);
    var free = F.clouds.w;
    var floor_ = F.clouds.y;
    if (fade_high > 0.0) {
        let at0 = vec2f(dot(rel, F.cloud_s.xyz) + F.cloud_s.w, dot(rel, F.cloud_t.xyz) + F.cloud_t.w);
        let at1 = at0 * (CLOUD_HALF_0 / CLOUD_HALF_1) + F.cloud_far.xy;
        let at2 = at0 * (CLOUD_HALF_0 / CLOUD_HALF_2) + F.cloud_far.zw;
        let r0 = max(abs(at0.x), abs(at0.y));
        let r1 = max(abs(at1.x), abs(at1.y));
        let r2 = max(abs(at2.x), abs(at2.y));
        let w2 = (1.0 - smoothstep(0.84, 0.98, r2)) * fade_high;
        if (w2 > 0.0) {
            var cascaded = free;
            if (r0 <= 0.76) {
                let m0 = textureSampleLevel(through, level_, cloud_uv(at0), 0.0);
                cascaded = m0.r;
                floor_ = mix(floor_, m0.g, fade_high);
            } else if (r0 < 0.96) {
                let t0 = smoothstep(0.76, 0.96, r0);
                let m0 = textureSampleLevel(through, level_, cloud_uv(at0), 0.0);
                let m1 = textureSampleLevel(through, level_, cloud_uv(at1), 0.0).b;
                cascaded = mix(m0.r, m1, t0);
                floor_ = mix(floor_, m0.g, (1.0 - t0) * fade_high);
            } else if (r1 <= 0.76) {
                cascaded = textureSampleLevel(through, level_, cloud_uv(at1), 0.0).b;
            } else if (r1 < 0.96) {
                let t1 = smoothstep(0.76, 0.96, r1);
                let m1 = textureSampleLevel(through, level_, cloud_uv(at1), 0.0).b;
                let m2 = textureSampleLevel(through, level_, cloud_uv(at2), 0.0).a;
                cascaded = mix(m1, m2, t1);
            } else {
                cascaded = textureSampleLevel(through, level_, cloud_uv(at2), 0.0).a;
            }
            free = mix(free, cascaded, w2);
        }
    }
    // A peak that stands among the clouds has fewer of them above it, and one above them none.
    let high = length(rel - F.middle) * 0.001 - SEA;
    // A closed layer has no disc of the sun in it, however thin the picture draws it: no shadow is thrown under one.
    let shut = cloud_shut(F);
    return mix(1.0, free * (1.0 - shut), mix(F.clouds.x, 1.0, shut) * (1.0 - smoothstep(floor_, floor_ + F.clouds.z - F.clouds.y, high)));
}

// The sky a wave mirrors, with the clouds in it. The map of their shadows says where they are: a place among the clouds lies on
// the same ray of the sun as its shadow. Too coarse for a still pond, but no water here is still. `cone` is how far the facets too small
// to see throw the ray about: with a single look the hard rims of that map cut the sea near the eye into flat patches.
fn cloud_mirrored(rel: vec3f, mirror: vec3f, cone: f32, up: vec3f, sun_mu: f32, around: vec3f, sky: vec3f) -> vec3f {
    let fade = 1.0 - smoothstep(12.0, 40.0, F.high);
    if (F.clouds.x <= 0.0 || fade <= 0.0) { return sky; }
    let rise = max(dot(mirror, up), 0.03);
    let middle = mix(F.clouds.y, F.clouds.z, 0.3);
    let away = middle * 1000.0 / rise;
    let p = rel + mirror * away;
    let at0 = vec2f(dot(p, F.cloud_s.xyz) + F.cloud_s.w, dot(p, F.cloud_t.xyz) + F.cloud_t.w);
    let at1 = at0 * (CLOUD_HALF_0 / CLOUD_HALF_1) + F.cloud_far.xy;
    let at2 = at0 * (CLOUD_HALF_0 / CLOUD_HALF_2) + F.cloud_far.zw;
    let r0 = max(abs(at0.x), abs(at0.y));
    let r1 = max(abs(at1.x), abs(at1.y));
    let r2 = max(abs(at2.x), abs(at2.y));
    // Low over the horizon one cloud stands before the next: what they cover on the whole. Clear sky there gave every ripple
    // whose mirror crossed the horizon a thin bright rim, and the bay looked like oil.
    let sure = smoothstep(0.06, 0.45, rise) * (1.0 - smoothstep(0.75, 0.98, r2));
    var there = min(1.0, 2.2 * (1.0 - F.clouds.w));
    if (sure > 0.0) {
        let wide = cone * away * vec2f(length(F.cloud_s.xyz), length(F.cloud_t.xyz));
        let t01 = smoothstep(0.72, 0.94, r0);
        let t12 = smoothstep(0.72, 0.94, r1);
        var covered = 0.0;
        for (var i = 0u; i < 5u; i++) {
            let turn = f32(i) * 2.399963;
            let off = wide * sqrt((f32(i) + 0.3) / 5.0) * vec2f(cos(turn), sin(turn));
            var left_s = 1.0;
            if (t01 <= 0.0) {
                left_s = textureSampleLevel(through, level_, cloud_uv(at0 + off), 0.0).r;
            } else if (t12 <= 0.0) {
                let s1 = textureSampleLevel(through, level_, cloud_uv(at1 + off * (CLOUD_HALF_0 / CLOUD_HALF_1)), 0.0).b;
                left_s = select(s1, mix(textureSampleLevel(through, level_, cloud_uv(at0 + off), 0.0).r, s1, t01), t01 < 1.0);
            } else {
                let s2 = textureSampleLevel(through, level_, cloud_uv(at2 + off * (CLOUD_HALF_0 / CLOUD_HALF_2)), 0.0).a;
                left_s = select(s2, mix(textureSampleLevel(through, level_, cloud_uv(at1 + off * (CLOUD_HALF_0 / CLOUD_HALF_1)), 0.0).b, s2, t12), t12 < 1.0);
            }
            covered += smoothstep(0.0, 0.9, 1.0 - left_s) / 5.0;
        }
        there = mix(there, covered, sure);
    }
    // Under a closed layer the sky's own table is that of the cloud (`whole_sky`), and the sunny side of a cloud is out of sight.
    return mix(sky, SUN_POWER * sun_through(middle, sun_mu) * 0.17 + around * 0.6, 0.85 * there * (1.0 - cloud_shut(F)) * fade);
}

// What is left of sunlight at a height, where the sun's cosine with straight up is `mu`. The world itself is in the
// way of a sun that has set, half of its disc at a time.
fn horizon(h: f32) -> f32 { return -sqrt(h * (2.0 * SEA + h)) / (SEA + h); }
fn risen(high: f32, mu: f32) -> f32 { return smoothstep(-0.00465, 0.00465, mu - horizon(max(high, 0.0))); }
fn sun_through(high: f32, mu: f32) -> vec3f {
    let h = max(high, 0.0);
    let level = horizon(h);
    let part = risen(h, mu);
    if (part <= 0.0) { return vec3f(0.0); }
    let left = textureSampleLevel(through, level_, inset(through_place(h, max(mu, level + 1e-4)), SUN_TABLE) * SUN_TABLE / SUN_SHEET, 0.0).rgb;
    return left * part;
}
fn many_at(high: f32, mu: f32) -> vec3f {
    return textureSampleLevel(many, level_, inset(vec2f(mu * 0.5 + 0.5, sqrt(clamp(high / AIR, 0.0, 1.0))), vec2f(32.0)), 0.0).rgb;
}

// Sunlight that met gas and dust on its way, light that had been scattered before, and what is left of the light behind.
struct Glow { gas : vec3f, dust : vec3f, many : vec3f, left : vec3f }
// What an eye sees of it: gas and dust throw the sun's light on by the angle, which is the same all along a ray.
fn light_of(r: Glow, nu: f32) -> vec3f { return SUN_POWER * (r.gas * gas_phase(nu) + r.dust * dust_phase(nu) + r.many); }
// The same from below the clouds. Under a closed layer the air has no sun to throw on, but the grey sky from every side, `around` (its light low down,
// from the table of `whole_sky`): it adds exactly as much of that as it takes from what lies behind, so far things fade to grey and turn no colour.
fn light_under(r: Glow, nu: f32, around: vec3f) -> vec3f {
    return mix(light_of(r, nu), around * (1.0 - r.left), under_shut(F));
}
// The air along a piece of a ray, added to what lies before it. `mu`, `sun_mu`: cosines of the ray and the sun with
// straight up where the ray begins; `nu`: of the two with each other. `close`: where the steps are short, since the air is
// thickest there: 1 at the eye, -1 at the far end, 0 nowhere.
fn air_along_at(high: f32, mu: f32, perp: f32, sun_mu: f32, nu: f32, from_: f32, to: f32, steps: u32, before: Glow, close: i32) -> Glow {
    var r = before;
    var last = from_;
    for (var i = 0u; i < steps; i++) {
        let s = f32(i + 1u) / f32(steps);
        let next = mix(from_, to, select(select(s, s * s, close > 0), 1.0 - (1.0 - s) * (1.0 - s), close < 0));
        let t = 0.5 * (last + next);
        let h = height_after_perp(high, mu, perp, t);
        let m = medium(h);
        let sun_here = ((SEA + high) * sun_mu + t * nu) / (SEA + max(h, 0.0));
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
fn air_along(high: f32, mu: f32, sun_mu: f32, nu: f32, from_: f32, to: f32, steps: u32, before: Glow, close: i32) -> Glow {
    return air_along_at(high, mu, -1.0, sun_mu, nu, from_, to, steps, before, close);
}
const NO_GLOW = Glow(vec3f(0.0), vec3f(0.0), vec3f(0.0), vec3f(1.0));

// The whole sky as it looks from the eye, for a table of directions (haze.wgsl) that every pixel of sky asks. Across it: the
// way round from the sun's side, half a turn, since the other half mirrors it. Down it: the height above the edge of the world,
// with the rows closest together there, where the air is seen on edge and changes most: first what lies below the edge, down to
// straight below, then what lies above it, up to where the air ends. How strongly the angle to the sun counts is left to the
// pixel: that is sharp round the sun.
const SKY = vec2f(128.0, 256.0);
const SKY_EDGE = 64.0;          // the row of the edge
struct SkyEnds { edge : f32, up : f32, down : f32 }     // angles: of the edge over level, and from it each way to the last row
fn sky_ends(high: f32) -> SkyEnds {
    if (high > SEA) {
        let down = asin(clamp(SEA / (SEA + high), 0.0, 1.0));
        let up = asin(clamp((SEA + AIR) / (SEA + high), 0.0, 1.0)) - down;
        return SkyEnds(down - 0.5 * PI, up, down);
    }
    let edge = asin(horizon(max(high, 0.0)));
    var top = 0.5 * PI;
    if (high > AIR) { top = -asin(sqrt((high - AIR) * (2.0 * SEA + AIR + high)) / (SEA + high)); }
    return SkyEnds(edge, top - edge, 0.5 * PI + edge);
}
fn sky_place(high: f32, mu: f32, sun_mu: f32, nu: f32) -> vec2f {
    let ends = sky_ends(high);
    let above = asin(clamp(mu, -1.0, 1.0)) - ends.edge;
    let row = SKY_EDGE + select(-SKY_EDGE * sqrt(clamp(-above / ends.down, 0.0, 1.0)),
        (SKY.y - 1.0 - SKY_EDGE) * sqrt(clamp(above / ends.up, 0.0, 1.0)), above > 0.0);
    let round_ = acos(clamp((nu - mu * sun_mu) / sqrt(max((1.0 - mu * mu) * (1.0 - sun_mu * sun_mu), 1e-12)), -1.0, 1.0));
    return (vec2f(round_ / PI * (SKY.x - 1.0), row) + 0.5) / SKY;
}
fn sky_place_ray(high: f32, view: vec3f, up: vec3f, sun_mu: f32, nu: f32) -> vec2f {
    let mu = dot(view, up);
    if (high <= SEA) { return sky_place(high, mu, sun_mu, nu); }
    let ends = sky_ends(high);
    let side = length(view - up * mu);
    let above = atan2(side, -mu) - ends.down;
    let row = SKY_EDGE + select(-SKY_EDGE * sqrt(clamp(-above / ends.down, 0.0, 1.0)),
        (SKY.y - 1.0 - SKY_EDGE) * sqrt(clamp(above / ends.up, 0.0, 1.0)), above > 0.0);
    let round_ = acos(clamp((nu - mu * sun_mu) / max(side * sqrt(max(1.0 - sun_mu * sun_mu, 0.0)), 1e-6), -1.0, 1.0));
    return (vec2f(round_ / PI * (SKY.x - 1.0), row) + 0.5) / SKY;
}
