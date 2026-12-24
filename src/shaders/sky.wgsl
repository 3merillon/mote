// WHY: light in the air, looked up and added along a ray. Used for the sky, for the haze before far mountains, and for
// the tables. Whoever uses this file declares `through` (what is left of a ray from space), `many` (light scattered
// more than once) and `level_` (a linear sampler).

fn inset(x: vec2f, size: vec2f) -> vec2f { return (clamp(x, vec2f(0.0), vec2f(1.0)) * (size - 1.0) + 0.5) / size; }

// One sheet holds two tables: sunlight by height and angle above, and below it, from CLOUD_ROW on, the map of what the clouds
// leave of the sun (cloud-cast.wgsl). Whoever holds the first has the second too.
const SUN_TABLE = vec2f(256.0, 64.0);
const SUN_SHEET = vec2f(CLOUD_MAP.x, CLOUD_ROW + CLOUD_MAP.y);

// How much of the sun the clouds let through to a place, 0 to 1. `rel` is seen from the eye, metres.
fn cloud_free(rel: vec3f) -> f32 {
    if (F.clouds.x <= 0.0) { return 1.0; }
    let at = vec2f(dot(rel, F.cloud_s.xyz) + F.cloud_s.w, dot(rel, F.cloud_t.xyz) + F.cloud_t.w);
    // Seen from high up the whole map is a small square on the sea, brighter or darker than the mean around it.
    let rim = (1.0 - smoothstep(0.86, 0.99, max(abs(at.x), abs(at.y)))) * (1.0 - smoothstep(20.0, 70.0, F.high));
    var free = F.clouds.w;
    var floor_ = F.clouds.y;
    if (rim > 0.0) {
        let q = clamp((at * 0.5 + 0.5) * CLOUD_MAP, vec2f(0.5), CLOUD_MAP - 0.5) + vec2f(0.0, CLOUD_ROW);
        let map = textureSampleLevel(through, level_, q / SUN_SHEET, 0.0);
        free = mix(free, map.r, rim);
        floor_ = mix(floor_, map.g, rim);
    }
    // A peak that stands among the clouds has fewer of them above it, and one above them none.
    let high = length(rel - F.middle) * 0.001 - SEA;
    return mix(1.0, free, F.clouds.x * (1.0 - smoothstep(floor_, floor_ + F.clouds.z - F.clouds.y, high)));
}

// The sky a wave mirrors, with the clouds in it. The map of their shadows says where they are: a place among the clouds lies on
// the same ray of the sun as its shadow. Too coarse for a still pond, but no water here is still. `cone` is how far the facets too small
// to see throw the ray about: with a single look the hard rims of that map cut the sea near the eye into flat patches.
fn cloud_mirrored(rel: vec3f, mirror: vec3f, cone: f32, up: vec3f, sun_mu: f32, around: vec3f, sky: vec3f) -> vec3f {
    if (F.clouds.x <= 0.0 || F.high > F.clouds.y) { return sky; }
    let rise = max(dot(mirror, up), 0.03);
    let middle = mix(F.clouds.y, F.clouds.z, 0.3);
    let away = middle * 1000.0 / rise;
    let p = rel + mirror * away;
    let at = vec2f(dot(p, F.cloud_s.xyz) + F.cloud_s.w, dot(p, F.cloud_t.xyz) + F.cloud_t.w);
    // Low over the horizon one cloud stands before the next: what they cover on the whole. Clear sky there gave every ripple
    // whose mirror crossed the horizon a thin bright rim, and the bay looked like oil.
    let sure = smoothstep(0.10, 0.60, rise) * (1.0 - smoothstep(0.60, 0.98, max(abs(at.x), abs(at.y))));
    var there = min(1.0, 2.2 * (1.0 - F.clouds.w));
    if (sure > 0.0) {
        let wide = cone * away * vec2f(length(F.cloud_s.xyz), length(F.cloud_t.xyz));
        var covered = 0.0;
        for (var i = 0u; i < 5u; i++) {
            let turn = f32(i) * 2.399963;
            let to = at + wide * sqrt((f32(i) + 0.3) / 5.0) * vec2f(cos(turn), sin(turn));
            let q = clamp((to * 0.5 + 0.5) * CLOUD_MAP, vec2f(0.5), CLOUD_MAP - 0.5) + vec2f(0.0, CLOUD_ROW);
            covered += smoothstep(0.0, 0.9, 1.0 - textureSampleLevel(through, level_, q / SUN_SHEET, 0.0).r) / 5.0;
        }
        there = mix(there, covered, sure);
    }
    return mix(sky, SUN_POWER * sun_through(middle, sun_mu) * 0.17 + around * 0.6, 0.85 * there);
}

// What is left of sunlight at a height, where the sun's cosine with straight up is `mu`. The world itself is in the
// way of a sun that has set, half of its disc at a time.
fn sun_through(high: f32, mu: f32) -> vec3f {
    let h = max(high, 0.0);
    let level = -sqrt(h * (2.0 * SEA + h)) / (SEA + h);
    let risen = smoothstep(-0.00465, 0.00465, mu - level);
    if (risen <= 0.0) { return vec3f(0.0); }
    let at = inset(through_place(h, max(mu, level + 1e-4)), SUN_TABLE) * SUN_TABLE / SUN_SHEET;
    let left = textureSampleLevel(through, level_, at, 0.0).rgb;
    return left * risen;
}
fn many_at(high: f32, mu: f32) -> vec3f {
    return textureSampleLevel(many, level_, inset(vec2f(mu * 0.5 + 0.5, sqrt(clamp(high / AIR, 0.0, 1.0))), vec2f(32.0)), 0.0).rgb;
}

struct Glow { light : vec3f, left : vec3f }
// Light that the air sends back along a piece of a ray, and what it leaves of the light behind. `mu`, `sun_mu`: cosines
// of the ray and the sun with straight up where the ray begins; `nu`: of the two with each other. `close`: where the
// steps are short, since the air is thickest there: 1 at the eye, -1 at the far end, 0 nowhere.
fn air_along(high: f32, mu: f32, sun_mu: f32, nu: f32, from_: f32, to: f32, steps: u32, before: Glow, close: i32) -> Glow {
    var r = before;
    let gas = gas_phase(nu);
    let dust = dust_phase(nu);
    var last = from_;
    for (var i = 0u; i < steps; i++) {
        let s = f32(i + 1u) / f32(steps);
        let next = mix(from_, to, select(select(s, s * s, close > 0), 1.0 - (1.0 - s) * (1.0 - s), close < 0));
        let t = 0.5 * (last + next);
        let h = height_after(high, mu, t);
        let m = medium(h);
        let sun_here = ((SEA + high) * sun_mu + t * nu) / (SEA + h);
        let lit_ = sun_through(h, sun_here) * (m.gas * gas + m.dust * dust) + many_at(h, sun_here) * (m.gas + m.dust);
        let left = exp(-m.lost * (next - last));
        r.light += r.left * SUN_POWER * lit_ * (1.0 - left) / max(m.lost, vec3f(1e-7));
        r.left *= left;
        last = next;
    }
    return r;
}
const NO_GLOW = Glow(vec3f(0.0), vec3f(1.0));
