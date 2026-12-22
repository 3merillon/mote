// WHY: how much of the sun a place sees, read from the charts. Whoever uses this file declares `charts`, `depths`
// and `tiles`, `level_` (a linear sampler) and `nearer` (a comparing one, 'less').

const TAU = 6.2831853;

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
    let lift = SUN_BIAS * (1.0 + GRAZE * graze);
    let fit = u32(max(0, i32(ceil(log2(max(F.radius * cell * f32(SUN_SIZE) / (96.0 * FIRST_HALF), 1.0))))));
    // The old and new charts are combined before blending between them: blending each chart first flashed 50 % sun
    // midway through every handoff where a stone or hill moved from one chart into the next while zooming. One call site
    // to `free_in` keeps the inlined shade program small enough for full warp occupancy.
    for (var k = 0u; k < SUN_CHARTS; k++) {
        let c = charts[k];
        let was = charts[ALL_CHARTS + k];
        let retiring = was.half_ > 0.0 && (c.half_ == 0.0 || was.level != c.level);
        if (c.half_ <= 0.0 && !retiring) { continue; }
        var now_k = 1.0;
        var has_was = false;
        var in_ring = 1.0;
        if (!retiring && c.shown < 1.0 && was.half_ > 0.0 && was.level == c.level) {
            has_was = true;
            let exposed = was.hole > 0.5 && length(c.offset - was.offset) > 0.20 * was.half_;
            in_ring = select(1.0, smoothstep(0.20 * was.half_, 0.28 * was.half_, length(rel + was.offset)), exposed);
        }
        let passes = select(1u, 2u, retiring || has_was);
        for (var pass_ = select(0u, 1u, retiring); pass_ < passes; pass_++) {
            let use_was = pass_ == 1u;
            let val = free_in(charts[select(k, ALL_CHARTS + k, use_was)], select(k, was.room, use_was), rel, n, cell, lift, fit, taps);
            if (!use_was) {
                now_k = val;
                free_now = min(free_now, now_k);
                if (c.shown >= 1.0) {
                    free_was = min(free_was, now_k);
                } else if (!has_was) {
                    let diff = 1.0 - now_k;
                    w_sum += diff * c.shown;
                    d_sum += diff;
                }
            } else if (retiring) {
                let diff = 1.0 - val;
                w_sum += diff * (1.0 - was.shown);
                d_sum += diff;
                free_was = min(free_was, val);
            } else {
                let was_k = mix(now_k, val, in_ring);
                let diff = abs(now_k - was_k);
                w_sum += diff * c.shown;
                d_sum += diff;
                free_was = min(free_was, was_k);
            }
        }
        if (free_now <= 0.0 && free_was <= 0.0) { return 0.0; }
    }
    let blend = select(1.0, w_sum / d_sum, d_sum > 1e-4);
    return mix(free_was, free_now, blend);
}

// The same on one chart, kept in `layer`.
fn free_in(c: Chart, layer: u32, rel: vec3f, n: vec3f, cell: f32, lift: f32, fit: u32, taps: u32) -> f32 {
    let p_base = on_chart(c, rel);
    if (any(p_base.xy < vec2f(-0.04)) || any(p_base.xy > vec2f(1.04)) || p_base.z >= 1.01) { return 1.0; }
    // A little off the ground, or it would shade itself: by a texel or so, in the charts that hold the ground here. A chart
    // holds the bricks of its own ring only, and the ring of a larger one starts further out: from there this place is far
    // inside, and only throws back what lies further out. Lifted by that chart's texels, a stone rose out of the thin end
    // of a hill's shadow and shone.
    let inner = OVERLAP * 0.5 * c.half_;
    let handoff = c.hole > 0.5 && c.level > fit;
    let own = select(1.0, smoothstep(0.35 * inner, 0.95 * inner, length(rel + c.offset)), handoff);
    let off = own * max(lift * c.texel, OWN_CELLS * cell);
    let n_xy = vec2f(dot(n, c.right), dot(n, c.up));
    let facing = dot(n, c.towards);
    let lean = -own * n_xy / max(facing, 0.05);
    let across = off * sqrt(max(0.0, 1.0 - facing * facing)) / c.texel;
    let asked = smoothstep(0.15, 0.3, across);
    let inv_span = 1.0 / (2.0 * c.half_);
    let p_lifted = p_base + vec3f(n_xy, facing) * (off * inv_span);
    var worst = 0.0;
    for (var ask = 0u; ask < 2u; ask++) {
        var p = p_lifted;
        if (ask == 1u) {
            let along_z = own * max(SUN_BIAS * c.texel, OWN_CELLS * cell) / max(facing, 0.025) * inv_span;
            p = vec3f(p_base.xy, p_base.z + along_z);
        }
        let s = shut_at(c, layer, p, lean, taps, handoff);
        worst = max(worst, select(1.0, asked, ask == 1u) * s);
        if (worst >= 1.0 || asked <= worst) { break; }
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
    let f2 = f * f;
    let w1_6 = f2 * (3.0 * f - 6.0) + 4.0;
    let w3_6 = f2 * f;
    let g0_6 = f * (f * (2.0 * f - 3.0) - 3.0) + 5.0;
    let g1_6 = 6.0 - g0_6;
    let inv = 1.0 / f32(SUN_SIZE);
    let uv0 = (base - 0.5 + w1_6 / g0_6) * inv;
    let uv1 = (base + 1.5 + w3_6 / g1_6) * inv;
    let g0 = g0_6 * (1.0 / 6.0);
    let g1 = 1.0 - g0;
    let lx = vec2f(uv0.x - uv.x, uv1.x - uv.x) * lean.x;
    let ly = vec2f(uv0.y - uv.y, uv1.y - uv.y) * lean.y;
    var sum = 0.0;
    for (var q = 0u; q < 4u; q++) {
        let cx = (q & 1u) != 0u;
        let cy = q >= 2u;
        let p_q = vec2f(select(uv0.x, uv1.x, cx), select(uv0.y, uv1.y, cy));
        let w_q = select(g0.x, g1.x, cx) * select(g0.y, g1.y, cy);
        let z_q = z_tap + select(lx.x, lx.y, cx) + select(ly.x, ly.y, cy);
        sum += w_q * textureSampleCompareLevel(depths, nearer, p_q, layer, max(z_q, z_cut));
    }
    return sum;
}

const VOGEL_3 = array<vec3f, 3>(
    vec3f(0.4082483, 0.0000000, 2.4494897),
    vec3f(-0.5213970, 0.4776455, 1.4142136),
    vec3f(0.0798025, -0.9093761, 1.0954451),
);
const RING_DIR7 = vec2f(-0.4609271, -0.8874380);
const RING_DIR4 = vec2f(-0.9847158, -0.1741693);
const RING_C = -0.7373667;
const RING_S = -0.6754927;
const RING_R0 = 0.3429972;
const RING_R4 = 0.7669650;

// How much of the sun is shut out at `p` on a chart, 0 to 1.
fn shut_at(c: Chart, layer: u32, p: vec3f, lean: vec2f, taps: u32, handoff: bool) -> f32 {
    if (any(p.xy < vec2f(0.0)) || any(p.xy > vec2f(1.0)) || p.z >= 1.0) { return 0.0; }
    let z = max(p.z, 0.00005);
    let z_rel = z - 0.5;
    let tc = vec2i(p.xy * f32(SUN_SIZE / TILE));
    let near_ = textureLoad(tiles, tc, layer, 0);
    if (near_.x <= z_rel) { return 0.0; }
    // Near or inside the hole in this chart the next smaller one holds every brick, at twice the detail, while bricks that
    // split across the edge of the hole tear the surface this one has. So inside `LEFT_TO_NEXT` only what stands beyond
    // `HELD_BY_NEXT` may shut the light out (`z_exit`), and between the two what stands close fades in.
    let q = vec3f((p.xy - 0.5) * 2.0, z_rel * 2.0);
    let r_here = length(q);
    let in_hole = handoff && r_here < HELD_BY_NEXT;
    let z_exit = select(z, max(z, 0.5 + 0.5 * sqrt(max(0.0, HELD_BY_NEXT * HELD_BY_NEXT - dot(q.xy, q.xy)))), in_hole);
    let z_exit_rel = z_exit - 0.5;
    if (in_hole && r_here <= LEFT_TO_NEXT && near_.x <= z_exit_rel) { return 0.0; }
    if (near_.y > z_exit_rel + 0.001) { return 1.0; }
    let drift = vec2f(dot(F.sun, c.right), dot(F.sun, c.up)) / max(dot(F.sun, c.towards), 0.5);
    let high = textureSampleLevel(tiles, level_, p.xy, layer, 0.0).x + 0.5;
    let cap = 3.0 / f32(SUN_SIZE);
    let gentle = 1.0 - smoothstep(0.005, 0.009, length(drift));
    let shift = clamp(drift * (gentle * max(0.0, high - z)), vec2f(-cap), vec2f(cap));
    let dz = max(0.0, high - z) * f32(SUN_SIZE);
    let solar_r = clamp(SUN_WIDTH * dz, 0.0, 9.6);
    let reach_px = max(solar_r, 1.58);
    let reach = reach_px / f32(SUN_SIZE);
    let max_lean_r = mix(1.5, 9.0, smoothstep(512.0, 1024.0, c.half_)) / f32(SUN_SIZE);
    let middle = p.xy + shift;

    // When the full 4x4 cubic + ring footprint stays strictly inside this 8x8 tile, its own tighter bounds (near_.zw)
    // early-out lit slopes and deep shadows before running PCF.
    let in_tile = middle * f32(SUN_SIZE) - vec2f(tc * i32(TILE));
    let pad = max(reach_px + 0.51, 2.5);
    if (all(in_tile >= vec2f(pad)) && all(in_tile <= vec2f(f32(TILE) - pad))) {
        let z_lo_rel = select(z_rel, z_exit_rel, in_hole && r_here <= LEFT_TO_NEXT);
        if (near_.z <= z_lo_rel) { return 0.0; }
        let lean_pad = max(min(reach, max_lean_r), 2.15 / f32(SUN_SIZE)) * length(lean);
        if (near_.w > max(z_rel + lean_pad, z_exit_rel) + 0.001) { return 1.0; }
    }

    if (taps < 12u) {
        var s_fast = 0.0;
        let z_base = select(z, z_exit, in_hole && r_here <= LEFT_TO_NEXT);
        if (taps == 3u) {
            for (var i = 0u; i < 3u; i++) {
                let d = VOGEL_3[i];
                let b_reach = min(reach, max_lean_r * d.z);
                s_fast += textureSampleCompareLevel(depths, nearer, middle + d.xy * reach, layer, max(z + dot(d.xy, lean) * b_reach, z_base));
            }
            return s_fast * (1.0 / 3.0);
        }
        for (var i = 0u; i < taps; i++) {
            let turn = f32(i) * 2.39996;
            let r_i = sqrt((f32(i) + 0.5) / f32(taps));
            let off = vec2f(cos(turn), sin(turn)) * (reach * r_i);
            let b_off = off * min(1.0, max_lean_r / max(reach * r_i, 1e-6));
            s_fast += textureSampleCompareLevel(depths, nearer, middle + off, layer, max(z + dot(b_off, lean), z_base));
        }
        return s_fast / f32(taps);
    }

    let blend_hole = in_hole && r_here > LEFT_TO_NEXT;
    let z_cut = select(z, z_exit, in_hole && !blend_hole);
    // A smooth look-up over 4 x 4 texels (four compares) for sharp edges, and a ring of eight round it for wide ones.
    // Stepping from the outer rim inward lets the first three ring samples double as the early-out probe for both open
    // light and deep shadow (7 compares), reusing them on penumbra edges (12 compares max, or 18 in a chart handoff).
    let c0 = cubic_shut(middle, layer, z, lean, z_cut);
    let w_ring = mix(0.74, 0.90, smoothstep(0.8, 2.2, solar_r));
    var ring = 0.0;
    var dir = RING_DIR7;
    for (var step = 0u; step < 8u; step++) {
        let r_i = sqrt(f32(8u - step) * (1.0 / 8.5));
        let b_reach = min(reach * r_i, max_lean_r);
        let z_tap = z + dot(dir, lean) * b_reach;
        ring += textureSampleCompareLevel(depths, nearer, middle + dir * (reach * r_i), layer, max(z_tap, z_cut));
        if (step == 2u && !blend_hole && solar_r <= 2.4) {
            if (c0 <= 0.0 && ring <= 0.0) { return 0.0; }
            if (c0 >= 1.0 - 1e-5 && ring >= 3.0 - 1e-5) { return 1.0; }
        }
        dir = vec2f(dir.x * RING_C - dir.y * RING_S, dir.x * RING_S + dir.y * RING_C);
    }
    var shut = c0 * (1.0 - w_ring) + (ring * 0.125) * w_ring;
    if (blend_hole && shut > 0.0) {
        var far_sum = cubic_shut(middle, layer, z, lean, z_exit);
        let r0 = reach * RING_R0;
        far_sum += textureSampleCompareLevel(depths, nearer, middle + vec2f(r0, 0.0), layer, max(z + lean.x * min(r0, max_lean_r), z_exit));
        let r4 = reach * RING_R4;
        far_sum += textureSampleCompareLevel(depths, nearer, middle + RING_DIR4 * r4, layer, max(z + dot(RING_DIR4, lean) * min(r4, max_lean_r), z_exit));
        let far_shut = far_sum * (1.0 / 3.0);
        shut = mix(min(shut, far_shut), shut, smoothstep(LEFT_TO_NEXT, HELD_BY_NEXT, r_here));
    }
    return shut;
}

const SUN_BIAS = 1.6;       // texels
const GRAZE = 2.0;          // times more where the light grazes
const HELD_BY_NEXT = 0.38;  // of a chart's half: the next smaller chart holds every brick this far from the middle
const LEFT_TO_NEXT = 0.31;  // and this near the middle what stands close is its business alone
const OWN_CELLS = 2.5;      // and at least this many of the ground's own spacings

const S2_WAY = 0.70710678;
const WAYS = array<vec2f, 8>(
    vec2f(1.0, 0.0), vec2f(S2_WAY, S2_WAY), vec2f(0.0, 1.0), vec2f(-S2_WAY, S2_WAY),
    vec2f(-1.0, 0.0), vec2f(-S2_WAY, -S2_WAY), vec2f(0.0, -1.0), vec2f(S2_WAY, -S2_WAY)
);

// Eight ways round, on a chart.
fn way_of(i: u32) -> vec2f { return WAYS[i & 7u]; }
