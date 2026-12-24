// WHY: how much of the sky a place sees, and the light of it. Whoever uses this file declares `tops`: the mean height
// of the ground, how much of the texel has any, how much sun falls there, and how high a roof there is over it; and
// `skylines`: how high the surroundings rise in eight directions, as a share of straight up.

struct Skyline { up : vec4f, round_ : vec4f, over : f32, known : f32 }      // `up`: four ways; `round_`: the four between

fn no_skyline(level: u32) -> bool {
    let c = charts[SUN_CHARTS + level % TOP_CHARTS];
    return c.half_ == 0.0 || c.level != level;
}
// A chart drawn anew comes in from the one before it over a few frames, or the colour of the shade jumped whenever a
// chart was drawn. `look`: which of the two, 0 the new one, 1 the one before.
fn chart_from_above(level: u32, look: u32) -> Chart { return charts[select(0u, ALL_CHARTS, look == 1u) + SUN_CHARTS + level % TOP_CHARTS]; }
fn layer_from_above(level: u32, look: u32) -> u32 { return select(level % TOP_CHARTS, chart_from_above(level, 1u).room, look == 1u); }
fn looks_of(level: u32) -> u32 {
    let c = chart_from_above(level, 0u);
    return select(1u, 2u, c.shown < 1.0 && chart_from_above(level, 1u).half_ > 0.0);
}

fn out_of_top(level: u32, rel: vec3f) -> bool {
    if (no_skyline(level)) { return true; }
    let p = on_chart(chart_from_above(level, 0u), rel);
    return any(p.xy < vec2f(0.03)) || any(p.xy > vec2f(0.97));
}

// `over`: how far above this place the ground is that one sees from above, metres. `known`: whether there is any.
fn look_up(level: u32, rel: vec3f, n: vec3f) -> Skyline {
    var l = level;
    let end = min(F.charts_from + TOP_CHARTS, 27u);
    while (l < end && out_of_top(l, rel)) { l++; }
    if (l >= end) { return Skyline(vec4f(0.0), vec4f(0.0), 0.0, 1.0); }
    let now = look_in(l, 0u, rel, n);
    let t = chart_from_above(l, 0u).shown;
    if (t >= 1.0) { return now; }
    if (looks_of(l) == 2u) {
        let p_was = on_chart(chart_from_above(l, 1u), rel);
        if (all(p_was.xy >= vec2f(0.02)) && all(p_was.xy <= vec2f(0.98))) {
            let was = look_in(l, 1u, rel, n);
            return Skyline(mix(was.up, now.up, t), mix(was.round_, now.round_, t), mix(was.over, now.over, t), mix(was.known, now.known, t));
        }
    }
    if (l + 1u < end && !out_of_top(l + 1u, rel)) {
        let coarser = look_in(l + 1u, 0u, rel, n);
        return Skyline(mix(coarser.up, now.up, t), mix(coarser.round_, now.round_, t), mix(coarser.over, now.over, t), mix(coarser.known, now.known, t));
    }
    return Skyline(now.up * t, now.round_ * t, now.over * t, mix(1.0, now.known, t));
}
// fill writes either a whole ground sample or none. In a direct load, unlike a filtered
// lookup, a present sample already has its true height. A roof can stand above it.
fn top_of(t: vec4f) -> f32 { return select(t.x, max(t.x, t.w), t.w > NO_ROOF + 0.05); }
fn roof_at(p: vec2f, k: u32) -> vec2f {     // height of ground or roof above, and share of texels that have one
    let ft = p * f32(TOP_SIZE) - 0.5;
    let base = vec2i(floor(ft));
    let frac_ = ft - vec2f(base);
    let last_ = vec2i(i32(TOP_SIZE) - 1);
    var sum = 0.0;
    var w = 0.0;
    for (var i = 0; i < 4; i++) {
        let c2 = vec2i(i & 1, i >> 1);
        let t = textureLoad(tops, clamp(base + c2, vec2i(0), last_), k, 0);
        let bw = select(1.0 - frac_.x, frac_.x, c2.x == 1) * select(1.0 - frac_.y, frac_.y, c2.y == 1);
        let has_r = t.w > NO_ROOF + 0.05;
        if (t.y > 0.5 || has_r) {
            sum += bw * select(t.w, top_of(t), t.y > 0.5);
            w += bw;
        }
    }
    return vec2f(select(NO_ROOF, sum / w, w > 0.01), w);
}
fn look_in(level: u32, look: u32, rel: vec3f, n: vec3f) -> Skyline {
    let k = layer_from_above(level, look);
    let c = chart_from_above(level, look);
    // Beside a wall, not in it: a texel from above holds a wall's top, so on a steep face it is asked further out. Taken
    // close, the test for a roof went one way in one column and the other way in the next, and the wall had spikes.
    let steep = 1.0 - clamp(dot(n, c.towards), 0.0, 1.0);
    let p = on_chart(c, rel + n * ((1.5 + 3.0 * steep) * c.texel));
    let top = textureSampleLevel(tops, level_, p.xy, k, 0.0);
    var up = textureSampleLevel(skylines, level_, p.xy, k * 2u, 0.0);
    var round_ = textureSampleLevel(skylines, level_, p.xy, k * 2u + 1u, 0.0);
    let ground = top.x / max(top.y, 0.01) + 0.5;
    // The skyline was seen from the ground there. High up a wall more is open: about as much as from that much higher
    // three texels away, where the skyline was mostly found.
    let above = (on_chart(c, rel).z - ground) * f32(TOP_SIZE) / 3.0 - 0.5;
    if (above > 0.0 && top.y > 0.5) {
        up = atan(max(tan(min(up, vec4f(0.99)) * (0.25 * TAU)) - above, vec4f(0.0))) * (4.0 / TAU);
        round_ = atan(max(tan(min(round_, vec4f(0.99)) * (0.25 * TAU)) - above, vec4f(0.0))) * (4.0 / TAU);
    }
    // Capped in metres, not at the small chart's own ceiling: capped at `0.5`, flying closer under an overhang pulled the
    // remembered roof down with the chart size and darkened the sky light around the eye.
    // When all four bilinear texels have ground and no roof (NO_ROOF is the hard minimum of tops.w and 1.0 the hard
    // maximum of tops.y), the filtered lookup already holds roof_at's exact weighted height.
    var r : vec2f;
    if (top.y >= 0.9999 && top.w <= NO_ROOF + 1e-4) {
        r = vec2f(top.x, 1.0);
    } else {
        r = roof_at(p.xy, k);
    }
    let over = select(0.0, clamp((r.x + 0.5 - p.z) * 2.0 * c.half_, 0.0, 90.0) * r.y, r.y > 0.01);
    return Skyline(up, round_, over, max(top.y, r.y));
}
// `want` may lie between two charts, so there is no edge where one ends.
fn look_between(want: f32, rel: vec3f, n: vec3f) -> Skyline {
    let x = min(want, f32(min(F.charts_from + TOP_CHARTS, 27u)) - 2.0);
    let a = look_up(u32(x), rel, n);
    let t = fract(x);
    if (t <= 0.0) { return a; }
    let b = look_up(u32(x) + 1u, rel, n);
    return Skyline(mix(a.up, b.up, t), mix(a.round_, b.round_, t), mix(a.over, b.over, t), mix(a.known, b.known, t));
}

// How much sun falls on the ground around, from a few steps away to a few hundred. A cliff sees far, a pebble does
// not, and looking at one size only left black rims wherever the sizes changed. Never more than falls close by: the
// rock that hides the sky from a place lies close, and a stone in the shadow of a hill shone below with the light of
// the sunny slopes beyond.
fn glow_around(want: f32, near_: f32, rel: vec3f, n: vec3f) -> f32 {
    var sum = 0.0;
    var all_ = 0.0;
    let last = min(F.charts_from + TOP_CHARTS - 1u, 26u);
    // The first smoothstep gives no weight through want + 1. Start at the next even level.
    for (var level = (u32(want) + 3u) & ~1u; level <= min(last, u32(want) + 10u); level += 2u) {
        let top = glow_at(level, rel, n);
        let d = f32(level) - want;
        let w = smoothstep(1.0, 3.0, d) * (1.0 - smoothstep(7.0, 10.0, d));
        sum += top.x * w;
        all_ += top.y * w;
    }
    let far_glow = mix(0.5, sum / max(all_, 1e-3), clamp(all_ * 4.0, 0.0, 1.0));
    // Close by: kept at a steady world scale within two hundred metres so flying into a shadow does not shift the shade,
    // and probed in four compass directions round `rel` rather than along `n`, or craggy facets on a shaded overhang
    // alternated between black and brown according to which way each bump faced.
    let x = clamp(max(near_ + 1.0, 10.0), 1.0, f32(last) - 1.0);
    var close = glow_out(u32(x), rel);
    if (fract(x) > 0.0) { close = mix(close, glow_out(u32(x) + 1u, rel), fract(x)); }
    // Under a wide overhang the ground close by is hidden from above (`close.y == 0`). How much sun reaches the air just
    // out from the place says it instead, while near an alcove's rim `open_ground` tapers the outside bounce smoothly in.
    let open_ground = smoothstep(0.0, 0.5, close.y);
    var beside = 0.0;
    if (open_ground < 0.99) {
        let reach = 2.0 * FIRST_HALF * exp2(x - 2.0) / f32(SUN_SIZE);
        beside = sun_free(rel + n * reach, F.sun, 0.25 * reach, 4u);
    }
    return min(far_glow, close.x / max(close.y, 1e-3) * open_ground + beside * (1.0 - open_ground));
}
// Sun on the ground, and how much of the texel has any.
fn glow_at(level: u32, rel: vec3f, n: vec3f) -> vec2f {
    if (level >= F.charts_from + TOP_CHARTS || out_of_top(level, rel)) { return vec2f(0.0); }
    let c0 = chart_from_above(level, 0u);
    let now = textureSampleLevel(tops, level_, on_chart(c0, rel + n * (1.5 * c0.texel)).xy, layer_from_above(level, 0u), 0.0).zy;
    if (looks_of(level) == 2u) {
        let c1 = chart_from_above(level, 1u);
        let p1 = on_chart(c1, rel + n * (1.5 * c1.texel));
        if (all(p1.xy >= vec2f(0.02)) && all(p1.xy <= vec2f(0.98))) {
            let was = textureSampleLevel(tops, level_, p1.xy, layer_from_above(level, 1u), 0.0).zy;
            return mix(was, now, c0.shown);
        }
    }
    return now;
}
// An empty ground sample has both zero glow and zero weight, even under a roof.
fn below_at(p: vec2i, k: u32, z: f32, weight: f32) -> vec2f {
    let t = textureLoad(tops, p, k, 0);
    let below = 1.0 - smoothstep(1.0, 3.0, (top_of(t) + 0.5 - z) * f32(TOP_SIZE));
    return weight * below * t.zy;
}

// Four steps round the place. Judge each texel before blending, so a sunlit roof cannot
// light the wall underneath it. The 1% margin leaves more than the four texels needed.
fn glow_ring(c: Chart, k: u32, rel: vec3f) -> vec2f {
    let p = on_chart(c, rel);
    if (any(p.xy < vec2f(0.01)) || any(p.xy > vec2f(0.99))) { return vec2f(0.0); }
    let step = 2.5 / f32(TOP_SIZE);
    var sum = vec2f(0.0);
    for (var d = 0; d < 4; d++) {
        let off = array<vec2f, 4>(vec2f(step, 0.0), vec2f(-step, 0.0), vec2f(0.0, step), vec2f(0.0, -step))[d];
        let ft = (p.xy + off) * f32(TOP_SIZE) - 0.5;
        let base = vec2i(floor(ft));
        let f = ft - vec2f(base);
        sum += below_at(base, k, p.z, (1.0 - f.x) * (1.0 - f.y));
        sum += below_at(base + vec2i(1, 0), k, p.z, f.x * (1.0 - f.y));
        sum += below_at(base + vec2i(0, 1), k, p.z, (1.0 - f.x) * f.y);
        sum += below_at(base + vec2i(1, 1), k, p.z, f.x * f.y);
    }
    return sum * 0.25;
}
fn glow_out(level: u32, rel: vec3f) -> vec2f {
    var l = level;
    let end = min(F.charts_from + TOP_CHARTS, 27u);
    while (l < end && out_of_top(l, rel)) { l++; }
    if (l >= end) { return vec2f(0.0); }
    let c0 = chart_from_above(l, 0u);
    let now = glow_ring(c0, layer_from_above(l, 0u), rel);
    if (c0.shown >= 1.0) { return now; }
    if (looks_of(l) == 2u) {
        let c1 = chart_from_above(l, 1u);
        let p1 = on_chart(c1, rel);
        if (all(p1.xy >= vec2f(0.02)) && all(p1.xy <= vec2f(0.98))) {
            return mix(glow_ring(c1, layer_from_above(l, 1u), rel), now, c0.shown);
        }
    }
    if (l + 1u < end && !out_of_top(l + 1u, rel)) {
        return mix(glow_ring(chart_from_above(l + 1u, 0u), layer_from_above(l + 1u, 0u), rel), now, c0.shown);
    }
    return mix(vec2f(0.5, 1.0), now, c0.shown);
}

// `buried`: how deeply buried under a rock the place looked from above, 0 to 1, for check-shade.wgsl.
struct Sky { light : vec3f, share : f32, bounce : f32, buried : f32 }

// The light of the sky on ground that faces `n`, and the share of all it faces that is sky. `base`, `rise` and
// `side`: the sky's light is base + rise * (how high) + side * (how far towards the sun's side).
fn sky_on(rel: vec3f, n: vec3f, sunward: vec3f, base: vec3f, rise: vec3f, side: vec3f) -> Sky {
    let up_open = normalize(rel - F.middle);
    let share_open = dot(n, up_open) * 0.5 + 0.5;
    let open_sky = Sky((base + rise * 0.6 + side * dot(n, sunward) * 0.5) * share_open * 0.5 * TAU, share_open, 0.5, 0.0);
    let far_fade = smoothstep(30000.0, 75000.0, max(length(rel), F.deep));
    // The smallest chart that surely holds the place, and the next one when it lies near the edge.
    let size = log2(max(max(length(rel) * 1.3, F.deep * 1.5) / FIRST_HALF, 1.0));
    var want = max(floor(size) + 1.0 + smoothstep(0.6, 1.0, fract(size)), f32(F.charts_from));
    let end = min(F.charts_from + TOP_CHARTS, 27u);
    while (F.sky_charts != 0u && u32(want) < end && out_of_top(u32(want), rel)) { want = floor(want) + 1.0; }
    if (F.sky_charts == 0u || u32(want) >= end || far_fade >= 1.0) { return open_sky; }
    let c = charts[SUN_CHARTS + u32(want) % TOP_CHARTS];
    // Ground that faces sideways or down looks far out over the rest.
    let wide = want + 6.0 * clamp(1.0 - dot(n, c.towards), 0.0, 1.0);
    let own_level = want;
    var around = look_between(want, rel, n);
    // The underside of a rock is in no chart from above. Its top is, in one that reaches higher: by as much as is
    // missing, or there was a line where a little more went missing.
    for (var i = 0; i < 4; i++) {
        let missing = 1.0 - smoothstep(0.3, 0.7, around.known);
        if (missing <= 0.0) { break; }
        want += missing;
        around = look_between(want, rel, n);
    }
    // Under a rock that leans out. From above that place looks buried, so it takes the skyline of a larger chart, in
    // which the rock is no more than a bump. What the rock itself hides is taken off below. Measured in texels of a
    // chart between levels, as `want` lies: in those of the one below, the test went another way wherever a place
    // passed into the next chart.
    let over = around.over / (FIRST_HALF * exp2(want + 1.0) / f32(TOP_SIZE));
    let unburied = want;
    var deep = 0.0;
    var open = 1.0;
    if (over > 1.5) {
        deep = smoothstep(1.5, 6.0, over);
        want += deep * (log2(over) + 2.0);
        around = look_between(want, rel, n);
        open = 1.0 - 0.15 * deep;
    }
    var light = vec3f(0.0);
    var seen_ = 0.0;
    let high = dot(n, c.towards);
    for (var i = 0u; i < 8u; i++) {
        let way = way_of(i);
        let dir = c.right * way.x + c.up * way.y;
        let level_part = dot(n, dir);
        // From the skyline to straight up, as far as the ground faces that way.
        var lo = select(around.round_[i >> 1u], around.up[i >> 1u], (i & 1u) == 0u) * (0.25 * TAU);
        var hi = 0.25 * TAU;
        if (high >= 0.0) { lo = max(lo, atan2(-level_part, max(high, 1e-4))); }
        else { hi = min(hi, atan2(level_part, -high)); }
        if (lo >= hi) { continue; }
        let s = vec2f(sin(lo), sin(hi));
        let form = max(0.0, high * 0.5 * (s.y * s.y - s.x * s.x) + level_part * (0.5 * (hi - lo) + 0.25 * (sin(2.0 * hi) - sin(2.0 * lo)))) * TAU / 8.0;
        let mid = 0.5 * (lo + hi);
        light += max(base + rise * sin(mid) + side * (dot(dir, sunward) * cos(mid)), vec3f(0.0)) * form;
        seen_ += form;
    }
    // The light thrown back is that of the ground around as it is, the rock and its shade with it. Taken from the larger
    // chart, where the rock is no more than a bump and casts no shade, the ground under a boulder's bulge, in its shade,
    // shone with the sunny snow beyond.
    let near_sky = Sky(light * open, seen_ * open * 2.0 / TAU, glow_around(max(unburied, wide), own_level, rel, n), deep);
    return Sky(mix(near_sky.light, open_sky.light, far_fade), mix(near_sky.share, open_sky.share, far_fade), mix(near_sky.bounce, open_sky.bounce, far_fade), near_sky.buried * (1.0 - far_fade));
}
