// WHY: light where a world is open to its middle. The rock down there is hot: from a few hundred kilometres on it glows in its bright veins, and the iron under 2900 km all over. That light fills a hole from below, so nobody
// is ever in the dark in the middle of the world, and seen from its night side a great hole shows a glow. What the sky gives there is worked out from how wide the hole is. Depths are kilometres under the sea.

const EMBER = vec3f(1.0, 0.30, 0.065);
const WHITE_HOT = vec3f(1.0, 0.63, 0.30);
fn heat_colour(deep: f32) -> vec3f { return mix(EMBER, WHITE_HOT, smoothstep(1200.0, 5200.0, deep)); }

// What comes to a place from all the glowing rock round it. It has no edges: the light goes far in there. Where little rock is left little of it glows.
fn warmth(deep: f32) -> vec3f {
    let much = 0.010 * smoothstep(12.0, 60.0, deep) + 0.045 * smoothstep(60.0, 700.0, deep) + 0.16 * smoothstep(700.0, 2700.0, deep) + 0.20 * smoothstep(2500.0, 3700.0, deep);
    return heat_colour(deep) * (much * sqrt(F.air_land));
}
// And what a splat gives itself: its bright parts, for the dark ones are a crust that has cooled (strata.wgsl).
fn glows(colour: vec3f, deep: f32) -> vec3f {
    if (deep < 200.0) { return vec3f(0.0); }
    let hot = smoothstep(0.16, 0.62, colour.r) * smoothstep(1.2, 2.2, colour.r / max(colour.b, 0.02));
    let much = 0.35 * smoothstep(200.0, 1200.0, deep) + 0.40 * smoothstep(1200.0, 2850.0, deep) + 0.25 * smoothstep(2860.0, 2930.0, deep);
    return heat_colour(deep) * colour.r * hot * much;
}

// How much of the sky a place in a great hole sees when it lies so far off that no probe stands there: by the widest hole it is in. `p`: kilometres from the middle of the world.
fn sky_down_there(p: vec3f) -> f32 {
    let deep = SEA - length(p);
    if (deep <= 0.0) { return 1.0; }
    var wide = 20.0;
    for (var k = 0u; k < min(F.great_count, MOST_GREAT); k++) {
        let ball = F.greats[k];
        if (ball.w > wide && distance(p, ball.xyz) < 1.2 * ball.w) { wide = ball.w; }
    }
    return 1.0 - deep / sqrt(deep * deep + wide * wide);
}

// How far a place lies within the reach of a great shape, 0 to 1. `p`: kilometres from the middle of the world. What a heap throws its shadow on counts too.
fn among_greats(p: vec3f) -> f32 {
    var most = 0.0;
    for (var k = 0u; k < min(F.great_count, MOST_GREAT); k++) {
        let ball = F.greats[k];
        var off = p - ball.xyz;
        if (ball.w < 0.0) { off += F.sun * max(0.0, -dot(off, F.sun)); }
        most = max(most, 1.0 - smoothstep(1.10, 1.25, length(off) / abs(ball.w)));
    }
    return most;
}
