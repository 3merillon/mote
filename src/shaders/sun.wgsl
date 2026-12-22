// WHY: how much of the sun a place sees, read from the charts. Whoever uses this file declares `charts`, `depths`
// and `tiles`, `level_` (a linear sampler) and `nearer` (a comparing one, 'less').

const TAU = 6.2831853;

// How much of the sun's disc is free, 0 to 1. `rel` is seen from the eye, `n` is the way the ground faces there, `cell` how
// large the ground's own cells are there, metres. A chart may be a few frames older than the ground: whatever has become
// finer or coarser since lies up to a cell or two off what the chart holds, and must not shade itself.
fn sun_free(rel: vec3f, n: vec3f, cell: f32, taps: u32) -> f32 { return sun_free_of(rel, n, cell, taps, ALL_SUN_CHARTS); }
const ALL_SUN_CHARTS = (1u << SUN_CHARTS) - 1u;

// The same, asking only the charts whose bit is set in `ask`. The others must be known to leave the place free (`may_shade`).
fn sun_free_of(rel: vec3f, n: vec3f, cell: f32, taps: u32, ask: u32) -> f32 {
    var free_now = 1.0;
    var free_was = 1.0;
    var w_sum = 0.0;
    var d_sum = 0.0;
    // The old and new charts are combined before blending between them: blending each chart first flashed 50 % sun
    // midway through every handoff where a stone or hill moved from one chart into the next while zooming. One call site
    // to `free_in` keeps the inlined shade program small enough for full warp occupancy.
    for (var bits = ask; bits != 0u; bits &= bits - 1u) {
        let k = firstTrailingBit(bits);
        let old = ALL_CHARTS + k;
        // Most charts are neither coming in nor going out: F says which are.
        var shown = 1.0;
        var retiring = false;
        var has_was = false;
        if (((F.suns_new >> k) & 1u) != 0u) {
            retiring = charts[old].half_ > 0.0 && (charts[k].half_ == 0.0 || charts[old].level != charts[k].level);
            shown = charts[select(k, old, retiring)].shown;
            has_was = !retiring && shown < 1.0 && charts[old].half_ > 0.0;
        }
        var now_k = 1.0;
        for (var turn = select(0u, 1u, retiring); turn < select(1u, 2u, retiring || has_was); turn++) {
            var layer = k;
            if (turn == 1u) { layer = charts[old].room; }
            let val = free_in(select(k, old, turn == 1u), layer, rel, n, cell, taps);
            if (turn == 0u) {
                now_k = val;
                free_now = min(free_now, val);
                if (shown >= 1.0) {
                    free_was = min(free_was, val);
                } else if (!has_was) {
                    w_sum += (1.0 - val) * shown;
                    d_sum += 1.0 - val;
                }
            } else if (retiring) {
                w_sum += (1.0 - val) * (1.0 - shown);
                d_sum += 1.0 - val;
                free_was = min(free_was, val);
            } else {
                let exposed = charts[old].hole > 0.5 && length(charts[k].offset - charts[old].offset) > 0.20 * charts[old].half_;
                let in_ring = select(1.0, smoothstep(0.20, 0.28, length(rel + charts[old].offset) / charts[old].half_), exposed);
                let was_k = mix(now_k, val, in_ring);
                w_sum += abs(now_k - was_k) * shown;
                d_sum += abs(now_k - was_k);
                free_was = min(free_was, was_k);
            }
        }
        if (free_now <= 0.0 && free_was <= 0.0) { return 0.0; }
    }
    let blend = select(1.0, w_sum / d_sum, d_sum > 1e-4);
    return mix(free_was, free_now, blend);
}

// Can this chart shut out any light in a box round `middle` that reaches `half_box` each way, metres? A no is certain; a yes
// may be wrong. What `free_in` answers with 1 for every place in the box is answered here for all of them: off the chart, or
// nothing on its tiles higher than the lowest place. `cell`: the largest of the ground's cells in the box, for how far
// `free_in` lifts a place off the ground, which moves it sideways too.
fn may_shade(c: Chart, layer: u32, middle: vec3f, half_box: vec3f, cell: f32) -> bool {
    if (c.half_ <= 0.0) { return false; }
    let p = on_chart(c, middle);
    let off = max(SUN_BIAS * (1.0 + GRAZE) * c.texel, OWN_CELLS * cell);
    // And a little for rounding: a place is good to about a millionth of a chart.
    let r = (vec3f(dot(half_box, abs(c.right)), dot(half_box, abs(c.up)), dot(half_box, abs(c.towards))) + off) / (2.0 * c.half_) + 2e-6;
    let lo = p - r;
    let hi = p + r;
    if (any(hi.xy < vec2f(0.0)) || any(lo.xy > vec2f(1.0)) || lo.z >= 1.0) { return false; }
    let tiles_ = i32(SUN_SIZE / TILE);
    let a = clamp(vec2i(floor(lo.xy * f32(tiles_))), vec2i(0), vec2i(tiles_ - 1));
    let b = clamp(vec2i(floor(hi.xy * f32(tiles_))), vec2i(0), vec2i(tiles_ - 1));
    if (any(b - a > vec2i(2))) { return true; }
    let low = max(lo.z, 0.00005);
    for (var y = a.y; y <= b.y; y++) {
        for (var x = a.x; x <= b.x; x++) {
            if (textureLoad(tiles, vec2i(x, y), layer, 0).x > low) { return true; }
        }
    }
    return false;
}

// The level of the smallest chart that holds bricks with cells this large.
fn fit_for(cell: f32) -> u32 { return u32(max(0, i32(ceil(log2(max(F.radius * cell * f32(SUN_SIZE) / (96.0 * FIRST_HALF), 1.0)))))); }

// The same on one chart, kept in `layer`. Lengths are shares of the chart's edge here.
fn free_in(which: u32, layer: u32, rel: vec3f, n: vec3f, cell: f32, taps: u32) -> f32 {
    let half_ = charts[which].half_;
    if (half_ <= 0.0) { return 1.0; }
    let base = on_chart(charts[which], rel);
    if (any(base.xy < vec2f(-0.04)) || any(base.xy > vec2f(1.04)) || base.z >= 1.01) { return 1.0; }
    let facing = vec3f(dot(n, charts[which].right), dot(n, charts[which].up), dot(n, charts[which].towards));
    let cells = OWN_CELLS * cell / (2.0 * half_);
    // A little off the ground, or it would shade itself: by a texel or so, in the charts that hold the ground here. A chart
    // holds the bricks of its own ring only, and the ring of a larger one starts further out: from there this place is far
    // inside, and only throws back what lies further out. Lifted by that chart's texels, a stone rose out of the thin end
    // of a hill's shadow and shone.
    let handoff = charts[which].hole > 0.5 && charts[which].level > fit_for(cell);
    let own = select(1.0, smoothstep(0.35 * 0.25 * OVERLAP, 0.95 * 0.25 * OVERLAP, length(base - 0.5)), handoff);
    // Where the light grazes a surface, the surface shades its own edge, and by how much depends on the texel. Lifted
    // further off it there, the edge of light on a stone stays put when the stone goes into a coarser chart.
    let facing_sun = dot(n, F.sun);
    let lift = SUN_BIAS * (1.0 + GRAZE * sqrt(max(0.0, 1.0 - facing_sun * facing_sun)));
    let off = own * max(lift / f32(SUN_SIZE), cells);
    let lean = -own * facing.xy / max(facing.z, 0.05);
    let asked = smoothstep(0.15, 0.3, off * f32(SUN_SIZE) * sqrt(max(0.0, 1.0 - facing.z * facing.z)));
    // Off the ground along its normal; then straight towards the sun, for what the way aside may have missed.
    let ahead = own * max(SUN_BIAS / f32(SUN_SIZE), cells) / max(facing.z, 0.025);
    var worst = 0.0;
    for (var ask = 0u; ask < 2u; ask++) {
        let p = base + select(facing * off, vec3f(0.0, 0.0, ahead), ask == 1u);
        worst = max(worst, select(1.0, asked, ask == 1u) * shut_at(which, layer, p, lean, taps, handoff, cell));
        if (worst >= 1.0 || asked <= 0.0) { break; }
    }
    return 1.0 - worst;
}

// A shadow looked up over 4 x 4 texels with the weights of a cubic B-spline, from four of the card's own bilinear compares.
// Two texels alone left a kink at every texel's edge, and far shadows showed the squares. One compare in a small loop,
// so the program stays small in registers.
fn cubic_shut(uv: vec2f, layer: u32, z_tap: f32, lean: vec2f, z_cut: f32) -> f32 {
    let tc = uv * f32(SUN_SIZE) - 0.5;
    let base = floor(tc);
    let f = tc - base;
    let om = 1.0 - f;
    let f2 = f * f;
    let f3 = f2 * f;
    let w0 = om * om * om * (1.0 / 6.0);
    let w1 = (3.0 * f3 - 6.0 * f2 + 4.0) * (1.0 / 6.0);
    let w3 = f3 * (1.0 / 6.0);
    let g0 = w0 + w1;
    let g1 = 1.0 - g0;
    let inv = 1.0 / f32(SUN_SIZE);
    let uv0 = (base - 0.5 + w1 / g0) * inv;
    let uv1 = (base + 1.5 + w3 / max(g1, vec2f(1e-5))) * inv;
    var sum = 0.0;
    for (var q = 0u; q < 4u; q++) {
        let cx = (q & 1u) != 0u;
        let cy = q >= 2u;
        let p_q = vec2f(select(uv0.x, uv1.x, cx), select(uv0.y, uv1.y, cy));
        let w_q = select(g0.x, g1.x, cx) * select(g0.y, g1.y, cy);
        sum += w_q * textureSampleCompareLevel(depths, nearer, p_q, layer, max(z_tap + dot(p_q - uv, lean), z_cut));
    }
    return sum;
}

const TRI_DIRS = array<vec2f, 3>(
    vec2f(0.9460423, 0.3240430), vec2f(-0.7536502, 0.6572757), vec2f(-0.1923921, -0.9813187)
);

// How much of the sun is shut out at `p` on a chart, 0 to 1.
// Near its rim a chart holds only the bricks that fit in it whole. A place there can miss its own ground while the bricks beside
// it stand over it, and each time the chart is drawn anew the rim lies elsewhere: shadows flashed there while the eye flew. The
// next chart holds all of that ground but for its own hole. So here only what stands in that hole counts, beyond where the way to
// the sun enters it. Which way a place counts is asked of what stands in the way, not of the place: silent for a place as a whole,
// the chart dropped what only it held. Gives how far off that is, in depths of this chart, and how far nearer things still count.
fn at_the_rim(which: u32, q: vec3f, r_here: f32, cell: f32) -> vec2f {
    let next = (charts[which].level + 1u) % SUN_CHARTS;
    if (charts[next].half_ <= 0.0 || charts[next].level != charts[which].level + 1u) { return vec2f(0.0, 1.0); }
    var close = 1.0 - smoothstep(RIM_FROM, RIM_TO, r_here);
    if (charts[next].hole < 0.5) { return vec2f(2.0, close); }
    // From the middle of the next one, in halves of this one.
    let from_ = (charts[next].offset - charts[which].offset) / charts[which].half_;
    let at = q + vec3f(dot(from_, charts[which].right), dot(from_, charts[which].up), dot(from_, charts[which].towards));
    let away = length(at);
    // And what the next one leaves to this one, as `shut_at` has it there: all that stands close, near its hole.
    if (charts[next].level > fit_for(cell)) { close = max(close, 1.0 - smoothstep(LEFT_TO_NEXT, HELD_BY_NEXT, 0.5 * away)); }
    let hole = 2.0 * IN_THE_HOLE;
    let under = at.z * at.z - away * away + hole * hole;
    if (away <= hole) { return vec2f(0.0, 1.0); }
    if (under <= 0.0 || at.z >= 0.0) { return vec2f(2.0, close); }
    return vec2f(0.5 * (-at.z - sqrt(under)), close);
}

fn shut_at(which: u32, layer: u32, p: vec3f, lean: vec2f, taps: u32, handoff: bool, cell: f32) -> f32 {
    if (any(p.xy < vec2f(0.0)) || any(p.xy > vec2f(1.0)) || p.z >= 1.0) { return 0.0; }
    // The highest and the lowest of the tile it lies in and of those beside it.
    let near_ = textureLoad(tiles, vec2i(p.xy * f32(SUN_SIZE / TILE)), layer, 0).xy;
    let z = max(p.z, 0.00005);
    if (near_.x <= z) { return 0.0; }
    // Near or inside the hole in this chart the next smaller one holds every brick, at twice the detail, while bricks that
    // split across the edge of the hole tear the surface this one has. So inside `LEFT_TO_NEXT` only what stands beyond
    // `HELD_BY_NEXT` may shut the light out (`z_exit`), and between the two what stands close fades in.
    let q = (vec3f(p.xy, z) - 0.5) * 2.0;
    let r_here = length(q);
    let in_hole = handoff && r_here < HELD_BY_NEXT;
    var z_exit = select(z, max(z, 0.5 + 0.5 * sqrt(max(0.0, HELD_BY_NEXT * HELD_BY_NEXT - dot(q.xy, q.xy)))), in_hole);
    var close = select(1.0, smoothstep(LEFT_TO_NEXT, HELD_BY_NEXT, r_here), in_hole);     // how far what stands nearer counts
    if (r_here > RIM_FROM) {
        let rim = at_the_rim(which, q, r_here, cell);
        z_exit = max(z, z + rim.x);
        close = rim.y;
    }
    if (close <= 0.0 && near_.x <= z_exit) { return 0.0; }
    if (near_.y > z_exit + 0.001) { return 1.0; }
    let high = textureSampleLevel(tiles, level_, p.xy, layer, 0.0).x;
    let cap = 3.0 / f32(SUN_SIZE);
    // The sun has moved since the chart was drawn.
    let shift = clamp(charts[which].drift * max(0.0, high - z), vec2f(-cap), vec2f(cap));
    let dz = max(0.0, high - z) * f32(SUN_SIZE);
    let solar_r = clamp(SUN_WIDTH * dz, 0.0, 9.6);
    let reach = max(solar_r, 1.58) / f32(SUN_SIZE);
    let max_lean_r = select(1.5, 9.0, charts[which].half_ > 700.0) / f32(SUN_SIZE);

    if (taps < 12u) {
        var s_fast = 0.0;
        let z_base = select(z, z_exit, close <= 0.0);
        for (var i = 0u; i < taps; i++) {
            let turn = f32(i) * 2.39996;
            let off = vec2f(cos(turn), sin(turn)) * (reach * sqrt((f32(i) + 0.5) / f32(taps)));
            let b_off = off / max(1.0, length(off) / max_lean_r);
            s_fast += textureSampleCompareLevel(depths, nearer, p.xy + shift + off, layer, max(z + dot(b_off, lean), z_base));
        }
        return s_fast / f32(taps);
    }

    // Where a hole's edge or a rim takes over, a second time: only what stands beyond `z_exit`.
    let both = close > 0.0 && close < 1.0;
    let middle = p.xy + shift;
    let w_ring = mix(0.74, 0.90, smoothstep(0.8, 2.2, solar_r));
    var shut = 0.0;
    for (var only_far = false;; only_far = true) {
        let z_cut = select(z, z_exit, only_far || close <= 0.0);
        // A smooth look-up over 4 x 4 texels (four compares) for sharp edges, and a ring of eight round it for wide ones. Where
        // nothing shuts the light out that ends after 7 compares; else it takes 12 to 15, or 18 where two charts hand over.
        let c0 = cubic_shut(middle, layer, z, lean, z_cut);
        if (!both && solar_r <= 2.4 && c0 <= 0.0) {
            var p_sum = 0.0;
            let b_r = min(reach, max_lean_r);
            for (var j = 0u; j < 3u; j++) {
                let d = TRI_DIRS[j];
                p_sum += textureSampleCompareLevel(depths, nearer, middle + d * reach, layer, max(z + dot(d * b_r, lean), z_cut));
            }
            if (p_sum <= 0.0) { return 0.0; }
        }
        var ring = 0.0;
        for (var i = 0u; i < 8u; i += select(1u, 4u, only_far)) {
            let turn = f32(i) * 2.39996;
            let off = vec2f(cos(turn), sin(turn)) * (reach * sqrt((f32(i) + 1.0) / 8.5));
            let b_off = off / max(1.0, length(off) / max_lean_r);
            ring += textureSampleCompareLevel(depths, nearer, middle + off, layer, max(z + dot(b_off, lean), z_cut));
        }
        if (only_far) { return mix(min(shut, (c0 + ring) * (1.0 / 3.0)), shut, close); }
        shut = c0 * (1.0 - w_ring) + (ring * 0.125) * w_ring;
        if (!both || shut <= 0.0) { return shut; }
    }
    return shut;
}

const SUN_BIAS = 1.6;       // texels
const GRAZE = 2.0;          // times more where the light grazes
const HELD_BY_NEXT = 0.38;  // of a chart's half: the next smaller chart holds every brick this far from the middle
const LEFT_TO_NEXT = 0.31;  // and this near the middle what stands close is its business alone
const RIM_FROM = 0.80;      // of a chart's half: from here towards its rim the next chart takes over
const RIM_TO = 0.92;
const IN_THE_HOLE = 0.30;   // of a chart's half: its hole (OVERLAP / 2) and a little, for the bricks that reach into it
const OWN_CELLS = 2.5;      // and at least this many of the ground's own spacings

const S2_WAY = 0.70710678;
const WAYS = array<vec2f, 8>(
    vec2f(1.0, 0.0), vec2f(S2_WAY, S2_WAY), vec2f(0.0, 1.0), vec2f(-S2_WAY, S2_WAY),
    vec2f(-1.0, 0.0), vec2f(-S2_WAY, -S2_WAY), vec2f(0.0, -1.0), vec2f(S2_WAY, -S2_WAY)
);

// Eight ways round, on a chart.
fn way_of(i: u32) -> vec2f { return WAYS[i & 7u]; }
