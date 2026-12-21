// WHY: a lens crossing a wave sees both air and water. Begin each ray on a small
// dome in front of the eye. Its intersection with the sea moves with the wave,
// including the underside of a breaking lip. Distances are in metres.
struct Port {
    start : f32,
    gap : f32,
    ripple : f32,
}

fn on_lens(view: vec3f, up: vec3f, rock: f32) -> Port {
    let radius = min(sea.port, 0.9 * rock);
    let at = view * radius;
    let gap = above_sea(at, up) - elevation(at, sea.swell);
    // Recover a few millimetres of surface relief from the short wave slopes.
    // Blend it out beyond the lens, where the same waves only tilt the light.
    var ripple = 0.0;
    if (radius > 0.0 && abs(gap) < 0.10 && sea.waves > 0.0) {
        let gusts = ripples(at, 0.001);
        for (var i = 6u; i < 12u; i++) {
            let train = trains[i];
            ripple += train.slope / train.k * sin(train.phase + train.k * dot(at, train.direction)
                + dot(gusts.drift, train.direction) * min(train.k, 32.0));
        }
        ripple *= gusts.gain * min(sea.waves, 1.5) * (1.0 - smoothstep(0.04, 0.10, abs(gap)));
    }
    return Port(radius, gap - ripple, ripple);
}

// A curved film turns the view rapidly from the sky to the bed. Pull the
// colours on either side into the rim, keeping the sun and shore in place.
fn meniscus(port: Port, view: vec3f, up: vec3f, at: vec2f, colour: vec4f) -> vec4f {
    if (port.start <= 0.0 || sea.rim <= 0.0) { return colour; }
    let width = port.start * max(0.013 * sea.rim, 1.6 / F.focal);
    if (abs(port.gap) >= 3.2 * width) { return colour; }
    let size = vec2f(F.width, F.height);
    let uv = at / size;
    let here = view * port.start;
    let front = breaker(here, up, sea.swell);
    let wave = surface(here, up, sea.swell, front);
    let n = wave_normal(here, up, sea.swell, wave, slopes(here, up, 0.001).xyz, front.tilt);
    let normal = n - view * dot(view, n);
    let slope = vec2f(dot(F.right, normal), -dot(F.up, normal));
    let bead = noise_in(Spot(F.eye_at, F.eye_rest + here - wave.drift), 4u, 119u);
    let d = port.gap / (width * clamp(length(slope) + 0.32 * bead, 0.36, 1.28));
    let direction = slope / max(0.15, length(slope));
    let spread = F.focal * direction / size;
    let sky = textureSampleLevel(ground, level_, uv + spread * (0.09 + 0.16 * exp(-d*d)), 0.0).rgb;
    let below = textureSampleLevel(ground, level_, uv - spread * (0.12 + 0.24 * exp(-d*d)), 0.0).rgb;
    let tint = vec3f(0.065, 0.45, 0.57);
    let glass = mix(below * tint, sky * vec3f(0.73, 0.94, 0.98), smoothstep(-0.27, 1.1, d));
    let band = 1.0 - smoothstep(0.17, 2.5, abs(d));
    let edge = exp(-6.0 * d * d);
    let crest = d - 0.49 - 0.14 * bead;
    let shine = exp(-24.0 * crest * crest);
    let glow = exp(-10.0 * (d + 0.72) * (d + 0.72));
    let light = max(dot(up, F.sun), 0.0);
    let facing = clamp(dot(view, F.sun), 0.0, 1.0);
    let sparkle = pow(facing, 18.0) * light * sea.glint;
    let rim = glass * (1.0 - 0.64 * edge) + sky * tint * (0.38 + 0.3 * bead) * glow
            + sky * (0.40 + light + 0.52 * bead + 2.4 * sparkle) * shine;
    let depth = min(60000.0, F.deep / (port.start * dot(view, F.ahead)));
    return vec4f(mix(colour.rgb, rim, band), select(colour.w, -depth, band > 0.05));
}
