// WHY: how much of the sun a place sees, read from the charts. Whoever uses this file declares `charts`, `depths`
// and `tiles`, `level_` (a linear sampler) and `nearer` (a comparing one, 'less').

const TAU = 6.2831853;
override FAST_SUN: bool = true;

// How much of the sun's disc is free, 0 to 1. `rel` is seen from the eye, `n` is the way the ground faces there, `cell` how
// large the ground's own cells are there, metres. A chart may be a few frames older than the ground: whatever has become
// finer or coarser since lies up to a cell or two off what the chart holds, and must not shade itself.
fn sun_free(rel: vec3f, n: vec3f, cell: f32, taps: u32) -> f32 {
    var free_now = 1.0;
    var free_was = 1.0;
    var w_sum = 0.0;
    var d_sum = 0.0;
    // Where the light grazes a surface, the surface shades its own edge, and by how much depends on the texel. Lifted
    // further off it there, the edge of light on a stone stays put when the stone goes into a coarser chart.
    let graze = sqrt(max(0.0, 1.0 - dot(n, F.sun) * dot(n, F.sun)));
    let fit = u32(max(0, i32(ceil(log2(max(F.radius * cell * f32(SUN_SIZE) / (96.0 * FIRST_HALF), 1.0))))));
    let lift = SUN_BIAS * (1.0 + GRAZE * graze);
    // The old and new cascades are combined before blending between them: blending each chart first flashed 50 % sun
    // midway through every handoff where a stone or hill moved from one chart into the next while zooming.
    for (var k = 0u; k < SUN_CHARTS; k++) {
        let c = charts[k];
        if (FAST_SUN) {
            let has_was = charts[ALL_CHARTS + k].half_ > 0.0;
            var retiring = false;
            var prior = 1.0;
            if (has_was) {
                let was = charts[ALL_CHARTS + k];
                retiring = c.half_ == 0.0 || was.level != c.level;
                if (retiring || c.shown < 1.0) {
                    prior = free_in_lean(was, was.room, rel, n, cell, fit, lift, taps);
                }
            }
            if (c.half_ > 0.0) {
                let now_k = free_in_lean(c, k, rel, n, cell, fit, lift, taps);
                var was_k = now_k;
                if (c.shown < 1.0) {
                    if (has_was && charts[ALL_CHARTS + k].level == c.level) {
                        let was = charts[ALL_CHARTS + k];
                        let exposed = was.hole > 0.5 && length(c.offset - was.offset) > 0.20 * was.half_;
                        let in_ring = select(1.0, smoothstep(0.20 * was.half_, 0.28 * was.half_, length(rel + was.offset)), exposed);
                        was_k = mix(now_k, prior, in_ring);
                    } else {
                        was_k = 1.0;
                    }
                    let diff = abs(now_k - was_k);
                    w_sum += diff * c.shown;
                    d_sum += diff;
                }
                free_now = min(free_now, now_k);
                free_was = min(free_was, was_k);
            }
            if (has_was && retiring) {
                let diff = 1.0 - prior;
                w_sum += diff * (1.0 - charts[ALL_CHARTS + k].shown);
                d_sum += diff;
                free_was = min(free_was, prior);
            }
            if (free_now <= 0.0 && free_was <= 0.0) { return 0.0; }
            continue;
        }
        let was = charts[ALL_CHARTS + k];
        // A kept layer either supplies the chart fading out here or retires on its own.
        let retiring = c.half_ == 0.0 || was.level != c.level;
        var prior = 1.0;
        if (was.half_ > 0.0 && (retiring || c.shown < 1.0)) {
            prior = free_in(was, was.room, rel, n, cell, fit, lift, taps);
        }
        if (c.half_ > 0.0) {
            let now_k = free_in(c, k, rel, n, cell, fit, lift, taps);
            var was_k = now_k;
            if (c.shown < 1.0) {
                if (was.half_ > 0.0 && was.level == c.level) {
                    let exposed = was.hole > 0.5 && length(c.offset - was.offset) > 0.20 * was.half_;
                    let in_ring = select(1.0, smoothstep(0.20 * was.half_, 0.28 * was.half_, length(rel + was.offset)), exposed);
                    was_k = mix(now_k, prior, in_ring);
                } else {
                    // A finer chart newly born as the eye zooms in fades its new detail in over `FADE` frames.
                    was_k = 1.0;
                }
                let diff = abs(now_k - was_k);
                w_sum += diff * c.shown;
                d_sum += diff;
            }
            free_now = min(free_now, now_k);
            free_was = min(free_was, was_k);
        }
        // A fine chart retiring as the eye zooms out (`was.shown` holds its remaining weight `1 - shown`).
        if (was.half_ > 0.0 && retiring) {
            let diff = 1.0 - prior;
            w_sum += diff * (1.0 - was.shown);
            d_sum += diff;
            free_was = min(free_was, prior);
        }
        if (free_now <= 0.0 && free_was <= 0.0) { return 0.0; }
    }
    let blend = select(1.0, w_sum / d_sum, d_sum > 1e-4);
    return mix(free_was, free_now, blend);
}
fn free_in_lean(c: Chart, layer: u32, rel: vec3f, n: vec3f, cell: f32, fit: u32, lift: f32, taps: u32) -> f32 {
    let d = rel + c.offset;
    let inv = 0.5 / c.half_;
    let p0 = vec3f(dot(d, c.right), dot(d, c.up), dot(d, c.towards)) * inv + 0.5;
    let max_off = max(lift * c.texel, OWN_CELLS * cell);
    let margin = max_off * inv + 1e-4;
    if (any(p0.xy < vec2f(-margin)) || any(p0.xy > vec2f(1.0 + margin)) || p0.z - margin >= 1.0) { return 1.0; }
    var own = 1.0;
    if (c.hole > 0.5 && c.level > fit) {
        let inner = OVERLAP * 0.5 * c.half_;
        own = smoothstep(0.35 * inner, 0.95 * inner, length(d));
    }
    let off = own * max_off;
    let p1 = select(p0, p0 + vec3f(dot(n, c.right), dot(n, c.up), dot(n, c.towards)) * (off * inv), off > 0.0);
    let lifted = shut_at(c, layer, p1, n, own, taps);
    if (lifted >= 1.0 || off <= 0.0) { return 1.0 - lifted; }
    let facing = dot(n, c.towards);
    let across = off * sqrt(max(0.0, 1.0 - facing * facing)) / c.texel;
    let asked = smoothstep(0.15, 0.3, across);
    if (asked <= 0.0) { return 1.0 - lifted; }
    let along = own * max(SUN_BIAS * c.texel, OWN_CELLS * cell) / max(facing, 0.025);
    let far = shut_at(c, layer, vec3f(p0.xy, p0.z + along * inv), n, own, taps);
    return 1.0 - max(lifted, asked * far);
}
// The same on one chart, kept in `layer`.
fn free_in(c: Chart, layer: u32, rel: vec3f, n: vec3f, cell: f32, fit: u32, lift: f32, taps: u32) -> f32 {
    // A little off the ground, or it would shade itself: by a texel or so, in the charts that hold the ground here. A chart
    // holds the bricks of its own ring only, and the ring of a larger one starts further out: from there this place is far
    // inside, and only throws back what lies further out. Lifted by that chart's texels, a stone rose out of the thin end
    // of a hill's shadow and shone.
    // It fades over a wide band, or shadows jumped whenever the eye moved a place across that line.
    let inner = OVERLAP * 0.5 * c.half_;
    let own = select(1.0, smoothstep(0.35 * inner, 0.95 * inner, length(rel + c.offset)), c.hole > 0.5 && c.level > fit);
    let off = own * max(lift * c.texel, OWN_CELLS * cell);
    let lifted = shut_at(c, layer, on_chart(c, rel + n * off), n, own, taps);
    if (lifted >= 1.0) { return 0.0; }
    // Lifted the way it faces, a place also moves across the light, by nearly all of the lift where the light grazes:
    // at dusk, out of the thin end of a hill's shadow. It shone there in streaks at mid range and went dark on the way
    // in, as it came into finer charts. So it is asked again where it is, raised towards the sun only, as far over its
    // own ground as the lift took it: what stands close to it is left out of that, what stands further off is as it is.
    // Only where the lift moved it a fair part of a texel across: in a larger chart than its own it moves a sliver of one.
    let facing = dot(n, c.towards);
    let across = off * sqrt(max(0.0, 1.0 - facing * facing)) / c.texel;
    let asked = smoothstep(0.15, 0.3, across);
    if (asked <= 0.0) { return 1.0 - lifted; }
    // Raised along the light only, it stays on its own texel: dividing by `facing` already accounts for the graze, down to
    // the steepest splats `chart-splat.wgsl` draws (`facing >= 0.02`), and only in the chart that holds this ground (`own`),
    // or coarse cells at mid range lifted tens of metres out of a far hill's shadow in white streaks.
    let along = own * max(SUN_BIAS * c.texel, OWN_CELLS * cell) / max(facing, 0.025);
    let p = on_chart(c, rel);
    let far = shut_at(c, layer, vec3f(p.xy, p.z + along / (2.0 * c.half_)), n, own, taps);
    return 1.0 - max(lifted, asked * far);
}
// How much of the sun is shut out at `p` on a chart, 0 to 1.
fn shut_at(c: Chart, layer: u32, p: vec3f, n: vec3f, own: f32, taps: u32) -> f32 {
    if (any(p.xy < vec2f(0.0)) || any(p.xy > vec2f(1.0)) || p.z >= 1.0) { return 0.0; }
    let z = max(p.z, 0.00005);
    let near_ = textureLoad(tiles, vec2i(p.xy * f32(SUN_SIZE / TILE)), layer, 0);
    if (near_.x <= z) { return 0.0; }
    if (near_.y > z + 0.001) { return 1.0; }
    // The sun is not a point: the further off what stands in the way, the wider the edge of its shadow.
    let high = textureSampleLevel(tiles, level_, p.xy, layer, 0.0).x;
    let cap = 1.5 / f32(SUN_SIZE);
    // The ground around leans with the place itself, and must not be taken for something in the way: only in the chart
    // that holds this ground, so a pebble's grazing slope is not carried across the wide penumbra of a coarser chart.
    let facing = dot(n, c.towards);
    let lean = -own * vec2f(dot(n, c.right), dot(n, c.up)) / max(facing, 0.05);
    // While the day runs, the sun moves on between two drawings of a chart: follow its ray to the height of what blocks it
    // so the shadow glides in every frame instead of stepping whenever the chart is drawn anew.
    let drift = vec2f(dot(F.sun, c.right), dot(F.sun, c.up)) / max(dot(F.sun, c.towards), 0.5);
    let gentle = 1.0 - smoothstep(0.002, 0.004, length(drift));
    let shift = clamp(drift * (gentle * max(0.0, high - z)), vec2f(-cap), vec2f(cap));
    let reach = clamp(SUN_WIDTH * (high - z) * f32(SUN_SIZE), 1.0, 7.0) / f32(SUN_SIZE);
    var shut = 0.0;
    for (var i = 0u; i < taps; i++) {
        let turn = f32(i) * 2.39996;
        let off = vec2f(cos(turn), sin(turn)) * (reach * sqrt((f32(i) + 0.5) / f32(taps)));
        shut += textureSampleCompareLevel(depths, nearer, p.xy + shift + off, layer, z + dot(off, lean));
    }
    return shut / f32(taps);
}
const SUN_BIAS = 1.2;       // texels
const GRAZE = 2.0;          // times more where the light grazes
const OWN_CELLS = 2.5;      // and at least this many of the ground's own spacings

// Eight ways round, on a chart.
fn way_of(i: u32) -> vec2f {
    let turn = f32(i) * TAU / 8.0;
    return vec2f(cos(turn), sin(turn));
}
