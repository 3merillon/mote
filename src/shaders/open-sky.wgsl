// WHY: the light of the whole open sky in four colours, which air-tables.wgsl works out for every height of the sun and shade.wgsl reads. The sky is bright along
// the edge of the world, falls off quickly above it, and is nearly the same from halfway up on. Kept as a straight line from the edge to straight up, as it was, it had next to no red
// overhead at noon and less than none in the evening: whatever sees only the sky above it, a pit, a cleft or the shade under a wall, was teal. Measured
// in 160 pits and on slopes the shade had a quarter to a half of its red light. With these four it has all of it, give or take a tenth.

// `top`: overhead. `low`: what comes to that further down, `rim`: and what only close to the edge. `side`: how much more it is towards the sun's side, and less away from it.
struct OpenSky { top : vec3f, low : vec3f, side : vec3f, rim : vec3f }
fn told_sky(a: vec4f, b: vec4f, c: vec4f) -> OpenSky { return OpenSky(a.rgb, b.rgb, c.rgb, vec3f(a.w, b.w, c.w)); }
fn of_sky(s: OpenSky, share: f32) -> OpenSky { return OpenSky(s.top * share, s.low * share, s.side * share, s.rim * share); }

// How the two fall off: the second and the eighth power of what `y`, the sine of the height, lacks of 1.
fn falls_off(y: f32) -> vec2f {
    let u = 1.0 - y;
    let two = u * u;
    let four = two * two;
    return vec2f(two, four * four);
}
// The sky one way: `y` as above, `x` how far the way goes towards the sun's side.
fn sky_that_way(s: OpenSky, y: f32, x: f32) -> vec3f {
    let f = falls_off(clamp(y, 0.0, 1.0));
    return max(s.top + s.low * f.x + s.side * (x * f.x) + s.rim * f.y, vec3f(0.0));
}
// The mean of it over an open piece from `lo` to `hi` up, both as what the sine lacks of 1, on something that faces `high` up. One look stands for all, at a height for each of the two
// parts at which it is as bright as the piece is on the whole: fitted to sums over whole pieces, for a floor and for a wall. `along`: how far that piece goes towards the sun's side.
fn sky_between(s: OpenSky, lo: f32, hi: f32, high: f32, along: f32) -> vec3f {
    let level = max(high, 0.0) * max(high, 0.0);
    let two = hi + (lo - hi) * mix(0.655 - 0.020 * lo, 0.577 - 0.169 * lo, level);
    let eight = hi + (lo - hi) * mix(0.794 - 0.023 * lo, 0.760 - 0.139 * lo, level);
    let low = two * two;
    let e2 = eight * eight;
    let e4 = e2 * e2;
    return max(s.top + s.low * low + s.side * (along * sqrt(max(two * (2.0 - two), 0.0)) * low) + s.rim * (e4 * e4), vec3f(0.0));
}
// The mean on open land over something that faces `high` up and `along` towards the sun's side.
fn sky_on_open(s: OpenSky, high: f32, along: f32) -> vec3f {
    return max(s.top + s.low * (0.401 - 0.229 * high) + s.side * (along * (0.30 - 0.08 * high)) + s.rim * (0.140 - 0.110 * high), vec3f(0.0));
}
// The same where nobody asks which way it faces: by the height most of its light comes from. 0.67 for a floor, 0.5 for a ball, 0.42 for a wall.
fn sky_about(s: OpenSky, height: f32) -> vec3f {
    let u = 1.0 - height;
    return max(s.top + s.low * (u * sqrt(u)) + s.rim * (0.8 * u * u * u), vec3f(0.0));
}
