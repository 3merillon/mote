// WHY: light in the air, looked up and added along a ray. Used for the sky, for the haze before far mountains, and for
// the tables. Whoever uses this file declares `through` (what is left of a ray from space), `many` (light scattered
// more than once) and `level_` (a linear sampler).

fn inset(x: vec2f, size: vec2f) -> vec2f { return (clamp(x, vec2f(0.0), vec2f(1.0)) * (size - 1.0) + 0.5) / size; }

// What is left of sunlight at a height, where the sun's cosine with straight up is `mu`. The world itself is in the
// way of a sun that has set, half of its disc at a time.
fn horizon(h: f32) -> f32 { return -sqrt(h * (2.0 * SEA + h)) / (SEA + h); }
fn risen(high: f32, mu: f32) -> f32 { return smoothstep(-0.00465, 0.00465, mu - horizon(max(high, 0.0))); }
fn sun_through(high: f32, mu: f32) -> vec3f {
    let h = max(high, 0.0);
    let level = horizon(h);
    let part = risen(h, mu);
    if (part <= 0.0) { return vec3f(0.0); }
    let left = textureSampleLevel(through, level_, inset(through_place(h, max(mu, level + 1e-4)), vec2f(256.0, 64.0)), 0.0).rgb;
    return left * part;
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
