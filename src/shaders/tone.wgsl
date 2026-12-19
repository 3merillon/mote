// WHY: squeezes light into what a screen can show. The pop meter must see just what the screen shows.

fn shown(c: vec3f) -> vec3f {
    let x = c * 1.15 * F.exposure;
    return pow(clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
}
