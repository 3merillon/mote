// WHY: a steep front moves faster at the top than at the foot. Evaluate the wave
// in coordinates sheared by height. A vertical ray can then cross a curling lip,
// the air pocket and the water below. The same field works from either side.
// The grid's depth is a clearance proxy. Fade out in deep water and at the edge
// of the solver. The upper bound on the crest height is unchanged by the shear.
struct Breaker {
    tilt : vec3f,
    amount : f32,
    back : vec4f,
}

// A single lookup supplies depth for the curl and foam at this point. Only the
// curling part of the wave needs a second lookup for the displaced water.
fn breaking_at(uv: vec2f, height: f32, scale: f32) -> Breaker {
    let r2 = dot(uv, uv);
    if (r2 >= 0.47 * 0.47) { return Breaker(); }
    let r = sqrt(r2);
    let tex = textureSampleLevel(scatter, level_, uv + 0.5, 0.0);
    let back = sea.surf * (1.0 - smoothstep(0.32, 0.47, r)) * tex;
    var amount = 0.0;
    if (sea.breakers > 0.0 && scale > 0.0 && r < 0.46) {
        let y = height / scale;
        if (y > 0.045) {
            let fade = 1.0 - smoothstep(0.32, 0.46, r);
            let push = min(1.55, scale) * sea.breakers * sea.surf * fade * shallow(tex.z, scale);
            amount = push * smoothstep(0.045, 0.285, y);
        }
    }
    return Breaker(vec3f(0.0), amount, back);
}

fn breaker(p: vec3f, up: vec3f, scale: f32) -> Breaker {
    if (sea.surf <= 0.0) { return Breaker(); }
    var front = breaking_at(grid_at(p), sea.height + dot(p, up), scale);
    if (dot(p, p) <= 6400.0) { front.tilt = approach(up) * front.amount; }
    return front;
}

fn displaced(p: vec3f, front: Breaker) -> vec4f {
    if (any(front.tilt != vec3f(0.0))) { return scattered(p - front.tilt); }
    return front.back;
}

fn elevation(p: vec3f, scale: f32) -> f32 {
    let extra = wake_at(p).x;
    if (scale <= 0.0) { return extra; }
    let front = breaker(p, normalize(-F.middle), scale);
    let q = p - front.tilt;
    let rise = dot(amplitudes(0u), sin(wave_start(q, 0u))) + dot(amplitudes(4u), sin(wave_start(q, 4u)));
    return extra + scale * (rise + sea.shape * (rise * rise - sea.power) + displaced(p, front).x);
}

// The gradient can point down beneath a lip. Differentiate the actual field where
// the breaking profile is active, leaving the analytic derivative elsewhere.
fn wave_normal(p: vec3f, up: vec3f, scale: f32, wave: Surface, ripple: vec3f, tilt: vec3f) -> vec3f {
    if (dot(tilt, tilt) < 1e-8) { return normalize(up - wave.gradient - ripple); }
    if (FAST_WAVENORM) {
        let axes = array<vec3f, 3>(sea.across * 0.018, sea.along * 0.018, up * 0.018);
        var diff = vec3f(0.0);
        for (var k = 0u; k < 6u; k++) {
            let s = select(1.0, -1.0, (k & 1u) != 0u);
            diff[k >> 1u] += s * elevation(p + s * axes[k >> 1u], scale);
        }
        return normalize(up * (0.036 - diff.z) - diff.x * sea.across - diff.y * sea.along - 0.036 * ripple);
    }
    let u = sea.across * 0.018;
    let v = sea.along * 0.018;
    let w = up * 0.018;
    let dx = elevation(p + u, scale) - elevation(p - u, scale);
    let dy = elevation(p + v, scale) - elevation(p - v, scale);
    let dz = elevation(p + w, scale) - elevation(p - w, scale);
    return normalize(up * (0.036 - dz) - dx * sea.across - dy * sea.along - 0.036 * ripple);
}
