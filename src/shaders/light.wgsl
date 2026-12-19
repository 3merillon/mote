// WHY: how a surface looks in the light. Shared by the splats and the exact view, so a difference between the two
// pictures is never a difference in lighting. `sky` and `lit` are the plain light of the first steps: a sun that
// is never hidden and a painted sky. The marbles and the checks of shape and colour still use it.

const SUNLIGHT = vec3f(3.1, 2.85, 2.45);

fn sky(d: vec3f) -> vec3f { return sky_seen(d, 1.0); }
fn sky_seen(d: vec3f, sun: f32) -> vec3f {       // `sun`: how much of the sun's disc and its glow
    if ((F.flags & MAGENTA_SKY) != 0u) { return vec3f(2.0, 0.0, 2.0); }
    let height = clamp(0.5 - 0.5 * dot(d, F.down), 0.0, 1.0);
    let base = mix(vec3f(0.030, 0.034, 0.045), vec3f(0.085, 0.125, 0.215), smoothstep(0.35, 0.95, height));
    let glow = max(dot(d, F.sun), 0.0);
    return base + sun * vec3f(0.55, 0.42, 0.28) * (pow(glow, 24.0) * 0.18 + pow(glow, 900.0) * 6.0);
}

fn ray_of(at: vec2f) -> vec3f {     // length 1 along the view
    let axis = axis_of(F);
    return F.ahead + (F.right * (at.x - axis.x) + F.up * (axis.y - at.y)) / F.focal;
}

// `up` is away from the ground there.
fn lit(colour: vec3f, n: vec3f, roughness: f32, view: vec3f, up: vec3f) -> vec3f {
    let around = mix(vec3f(0.10, 0.09, 0.08), vec3f(0.30, 0.38, 0.52), dot(n, up) * 0.5 + 0.5);
    return lit_by(colour, n, roughness, view, SUNLIGHT, around, sky_seen(reflect(view, n), 1.0 - smoothstep(0.1, 0.4, max(roughness, 0.05))));
}

// `sun`: what arrives on ground that faces it. `around`: what arrives from everywhere else, over pi. `mirrored`: what
// a mirror would show there.
fn lit_by(colour: vec3f, n: vec3f, roughness: f32, view: vec3f, sun: vec3f, around: vec3f, mirrored: vec3f) -> vec3f {
    let rough = max(roughness, 0.05);
    let v = -view;
    let l = F.sun;
    let h = normalize(l + v);
    let nl = max(dot(n, l), 0.0);
    let nv = max(dot(n, v), 1e-3);
    let nh = max(dot(n, h), 0.0);
    let a2 = rough * rough * rough * rough;
    let denom = nh * nh * (a2 - 1.0) + 1.0;
    let k = (rough + 1.0) * (rough + 1.0) / 8.0;
    let shape = a2 / (3.14159 * denom * denom) / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
    // Right opposite the sun rounding makes this cosine a hair more than 1. A power of a negative number is
    // not a number, and the limit below turned it into a blinding white dot.
    let edge = 0.04 + 0.96 * pow(clamp(1.0 - dot(v, h), 0.0, 1.0), 5.0);
    let rim = (0.04 + (1.0 - rough) * 0.5 * pow(clamp(1.0 - nv, 0.0, 1.0), 5.0)) * (1.0 - smoothstep(0.7, 0.9, rough));
    return colour * (sun * nl * 0.3183 + around) + sun * nl * min(shape * edge, 40.0) + select(vec3f(0.0), mirrored * rim, rim > 0.0);
}
