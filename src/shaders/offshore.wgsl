// WHY: the eight waves that break at the rocks become too short to show
// long before the horizon. Let larger swells carry the moving reflection
// across the rest of the bay. None of these slopes moves the shoreline.

// The long dimension of a distant pixel looks along the sea. Waves travelling
// across that line can still show when several crests fit along it. Average
// each train over the footprint before combining their slopes.
fn offshore(p: vec3f, up: vec3f, view: vec3f, reach: f32, width: f32) -> vec3f {
    if (sea.swell <= 0.0 || reach >= 38.0) { return vec3f(0.0); }
    var slope = vec3f(0.0);
    let along = view - up * dot(view, up);
    for (var i = 0u; i < 8u; i++) {
        let wave = waves[i];
        let arc = dot(wave.vector, along) * reach;
        let span = dot(wave.vector, wave.vector) * width * width;
        let weight = exp(-0.16 * (arc * arc + span));
        let phase = dot(wave.vector, p) + wave.phase;
        slope += wave.vector * (wave.amplitude * cos(phase) * weight);
    }
    return sea.swell * (0.72 - 0.72 * smoothstep(8.0, 38.0, reach)) * (slope - up * dot(slope, up));
}

// A grazing pixel is narrow across its line of sight and long along it.
// Each crest loses contrast according to how much its phase varies over
// that footprint. A crest crossing the view can survive much further out.
fn rollers(p: vec3f, up: vec3f, view: vec3f, reach: f32, width: f32, chop: vec3f) -> vec4f {
    let along = view - up * dot(view, up);
    let across = cross(view, up);
    let bend = p + chop * 21.0;
    var slope = vec3f(0.0);
    var rise = 0.0;
    for (var i = 8u; i < 13u; i++) {
        let wave = waves[i];
        let span = vec2f(dot(wave.vector, along) * reach, dot(wave.vector, across) * width);
        let weight = exp(-0.105 * dot(span, span));
        let phase = dot(wave.vector, bend) + wave.phase;
        let amplitude = wave.amplitude * weight;
        slope += wave.vector * (amplitude * cos(phase));
        rise += amplitude * sin(phase);
    }
    return vec4f(slope - up * dot(up, slope), rise);
}

// Extra gradient and the coverage of whitecaps. Keep the actual crossing,
// shoreline depth and waterline on the short incident waves.
fn long_swell(view: vec3f, up: vec3f, flat_at: f32, mu: f32, long_side: f32, slope: vec3f) -> vec4f {
    let ocean = sea.rollers * sea.swell * sea.offshore * smoothstep(45.0, 112.0, flat_at)
              * (1.0 - smoothstep(0.12, 0.32, mu)) * (1.0 - smoothstep(90.0, 180.0, flat_at / F.focal));
    if (ocean <= 0.0) { return vec4f(0.0); }
    var caps = 0.0;
    var gradient = vec3f(0.0);
    let p = view * flat_at;
    let roll = rollers(p, up, view, long_side, flat_at / F.focal, slope);
    // Wind streaks run along the swell. Filter the long axis of the
    // pixel in the same stretched space, so we keep detail across it.
    let wind = normalize(waves[8].vector);
    let line = view - wind * (sea.stretch * dot(wind, view));
    let span = max(length(line) * long_side, flat_at / F.focal);
    var chop = vec3f(0.0);
    if (span < 18.0 && long_side < 42.0) {
        let warp = slope * min(10.0, 4.0 + span) + roll.xyz * 4.0;
        let streak = Spot(sea.streak_at, sea.streak_rest + line * flat_at + warp);
        let band = clamp(log2(max(0.36, span)) + 8.05, 7.0, 12.0);
        let bits = u32(band);
        let gust = ripple_band(streak, bits, 335u);
        let broad = ripple_band(streak, bits + 1u, 335u);
        chop = mix(gust, broad, smoothstep(0.0, 1.0, fract(band)))
             * (1.0 - smoothstep(6.0, 18.0, span)) * (1.0 - smoothstep(10.0, 42.0, long_side));
        gradient += ocean * sea.wind * 0.050 * (chop - up * dot(up, chop));
    }
    gradient += ocean * roll.xyz * 1.17 * clamp(1.0 + 0.46 * roll.w, 0.55, 1.48);
    let crest = smoothstep(0.15, 0.79, roll.w + 0.28 * chop.x);
    if (crest > 0.0 && sea.foam > 0.0 && long_side < 36.0) {
        let drift = vec3f(-3.9, 9.3, 4.4) * sea.clock;
        let gust = ripple_band(Spot(F.eye_at, F.eye_rest + p - drift), 12u, 751u);
        caps = crest * smoothstep(0.08, 0.69, gust.x + 0.25 * gust.z + 0.28 * chop.y)
             * (1.0 - smoothstep(5.0, 36.0, long_side)) * min(ocean * sea.foam, 1.0);
    }
    return vec4f(gradient, 0.83 * caps);
}
