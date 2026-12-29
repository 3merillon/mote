// WHY: squeezes light into what a screen can show. The pop meter must see just what the screen shows.
// Analytical AgX (Troy Sobotka / Benjamin Wrensch) + exact IEC 61966-2-1 sRGB OETF: preserves natural spectral
// sunset/sky hues (smooth path-to-white without ACES per-channel lemon-yellow or cyan hue twists).

const AGX_INSET = mat3x3f(
    vec3f(0.84247906, 0.04232824, 0.04237565),
    vec3f(0.07843360, 0.87846864, 0.07843360),
    vec3f(0.07922375, 0.07916613, 0.87914297),
);
const AGX_OUTSET = mat3x3f(
    vec3f(1.19687901, -0.05289685, -0.05297164),
    vec3f(-0.09802088, 1.15190313, -0.09804345),
    vec3f(-0.09902974, -0.09896118, 1.15107367),
);

fn srgb_oetf(c: vec3f) -> vec3f {
    let x = clamp(c, vec3f(0.0), vec3f(1.0));
    return select(1.055 * pow(x, vec3f(1.0 / 2.4)) - 0.055, 12.92 * x, x <= vec3f(0.0031308));
}

// The curve before it: every colour by itself, so bright ones go over into yellow, and dark ones are deeper and stronger.
fn shown_before(c: vec3f) -> vec3f {
    let x = c * 1.15 * F.exposure;
    return pow(clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
}

// AgX by itself shows ground flat and pale: what is dark comes out lighter by a third, colours a third weaker. `F.punch` gives that back, as those who
// made AgX mean it to be done, along its own axes and before the last matrix: 1 comes as near to the curve before as this shape goes, over rock,
// sand, snow and sky together. What is very bright still goes softly to white.
fn shown(light: vec3f) -> vec3f {
    let c = opened(light);
    if (F.tone <= 0.0) { return shown_before(c); }
    let film = agx(c);
    if (F.tone >= 1.0) { return film; }
    return mix(shown_before(c), film, F.tone);
}
// A camera set for sunlit ground shows a wall in the shade nearly black, and so does the curve; an eye does not. `F.open_` lifts what is dark, all three colours alike, so
// that they stay as strong as they were. It never turns two tones round: the product rises with `y` for any lift under 8.
const DARK_TONE = 0.06;
fn opened(c: vec3f) -> vec3f {
    if (F.open_ == 0.0) { return c; }
    let y = dot(c, vec3f(0.2126, 0.7152, 0.0722)) * 1.15 * F.exposure / DARK_TONE;
    return c * (1.0 + F.open_ / (1.0 + y * y));
}
fn agx(c: vec3f) -> vec3f {
    var v = AGX_INSET * max(c * 1.45 * (1.0 + 0.7 * F.punch) * F.exposure, vec3f(0.0));
    v = clamp((log2(max(v, vec3f(1e-10))) + 12.47393) / 16.5, vec3f(0.0), vec3f(1.0));
    let v2 = v * v;
    let v4 = v2 * v2;
    v = 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232;
    if (F.punch > 0.0) {
        v = pow(max(v, vec3f(0.0)), vec3f(1.0 + 0.4 * F.punch));
        v = mix(vec3f(dot(v, vec3f(0.2126, 0.7152, 0.0722))), v, 1.0 + 0.22 * F.punch);
    }
    v = pow(clamp(AGX_OUTSET * v, vec3f(0.0), vec3f(1.0)), vec3f(2.2));
    return srgb_oetf(v);
}
