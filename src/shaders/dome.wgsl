// WHY: how much of the sky a place sees, and the light of it. Whoever uses this file declares `tops`: the mean height
// of the ground, how much of the texel has any, how much sun falls there, and how high a roof there is over it; and
// `skylines`: how high the surroundings rise in eight directions, as a share of straight up.
// How a chart is found and a place on it: sky-chart.wgsl.
//
// What costs time here is not the arithmetic. A number read from `charts` by an index costs about as much as a sample of a
// picture, so what a frame knows of its charts beforehand stands in F, a bit for each, and a record is read only where it must
// be. The card gives every thread room for the most that any of them holds at once, and the less that is the more of them run
// while others wait for the charts: so eight ways round are kept in four words. And the compiler writes every call of a function
// out anew: the long ones stand in one loop, called once.

struct Skyline { up : vec4f, round_ : vec4f, over : f32, roofed : f32, known : f32, ceil_over : f32, voided : f32 }   // `up`: four ways; `round_`: the four between

// Eight shares of straight up, 16 bits each: the ones of `up`, and above each in the same word the next on the way round.
fn pack_ways(up: vec4f, round_: vec4f) -> vec4u {
    let low = vec4u(clamp(up, vec4f(0.0), vec4f(1.0)) * 65535.0 + 0.5);
    return low | (vec4u(clamp(round_, vec4f(0.0), vec4f(1.0)) * 65535.0 + 0.5) << vec4u(16u));
}
fn ways_up(w: vec4u) -> vec4f { return vec4f(w & vec4u(0xffffu)) / 65535.0; }
fn ways_round(w: vec4u) -> vec4f { return vec4f(w >> vec4u(16u)) / 65535.0; }
const NO_EDGE = vec4u(0xffffffffu);         // no roof: its edge is straight up

// Height of rock standing well above `z_ref`, the bilinear share of texels that have such a roof, its measured ceiling
// height (`tops` layer `2 * layer + 1`), and the share that comes from a real downward ceiling. Keeping ground texels out of
// the sum keeps the roof's true height all the way to its rim instead of ramping it down to zero there; where a real overhang
// ceiling was recorded (`void_w > 0`), physical metres replace the 3..6 texel gate so caves keep their roof from kilometres out.
fn roof_at(xy: vec2f, z_ref: f32, across: f32, layer: u32) -> vec4f {
    let ft = xy * f32(TOP_SIZE) - 0.5;
    let base = floor(ft);
    // The four texels round the place at once. Asked for in the middle between them, or the card might round to four others.
    let mid = (base + 1.0) / f32(TOP_SIZE);
    let top_l = layer * 2u;
    let sums = textureGather(0, tops, level_, mid, top_l);
    let there = textureGather(1, tops, level_, mid, top_l);
    let roofs = textureGather(3, tops, level_, mid, top_l);
    let void_w = textureGather(3, tops, level_, mid, top_l + 1u);
    let has_g = there > vec4f(0.5);
    let has_r = roofs > vec4f(NO_ROOF + 0.05);
    // Only bridge the 3..6 texel roof drop-out on coarse sky charts (`across >= 128 m`, where 3 texels > 0.37 m); on fine
    // charts 3 texels is already sub-decimetre and preserves exact boulder collar and step bounds.
    let coarse_chart = smoothstep(128.0, 384.0, across);
    let has_v = (void_w > vec4f(0.18)) & vec4<bool>(coarse_chart > 0.0);
    let least_tex = z_ref - 0.5 + 3.0 / f32(TOP_SIZE);
    let least_m = z_ref - 0.5 + 1.4 / max(across, 1.0);
    if (!any((has_g & (sums > least_tex * there)) | (has_r & (roofs > vec4f(least_tex))) | (has_v & ((has_g & (sums > least_m * there)) | (has_r & (roofs > vec4f(least_m))))))) {
        return vec4f(NO_ROOF, 0.0, NO_ROOF, 0.0);
    }
    let mean = sums / max(there, vec4f(0.5));
    let high = select(roofs, select(mean, max(mean, roofs), has_r), has_g);
    var z_ceil = mix(vec4f(z_ref - 0.5), high, vec4f(0.7));
    if (any(void_w > vec4f(0.18))) {
        let raw_ceil = textureGather(0, tops, level_, mid, top_l + 1u) / max(void_w, vec4f(0.08));
        z_ceil = select(z_ceil, max(raw_ceil, mix(vec4f(z_ref - 0.5), high, vec4f(0.35))), void_w > vec4f(0.18));
    }
    let f = ft - base;
    let bw = vec4f(1.0 - f.x, f.x, f.x, 1.0 - f.x) * vec4f(f.y, f.y, 1.0 - f.y, 1.0 - f.y);
    let dz = high + 0.5 - z_ref;
    let dz_m = dz * across;
    let tex_gate = smoothstep(vec4f(3.0), vec4f(6.0), dz * f32(TOP_SIZE)) * smoothstep(vec4f(0.08), vec4f(0.20), dz_m);
    let void_gate = coarse_chart * smoothstep(vec4f(1.5), vec4f(3.5), dz_m) * clamp(void_w, vec4f(0.0), vec4f(1.0));
    let gate = max(tex_gate, void_gate) * vec4f(has_g | has_r);
    let counts = bw * gate;
    let v_counts = bw * clamp(void_w, vec4f(0.0), vec4f(1.0)) * gate;
    let w = dot(counts, vec4f(1.0));
    let vw = dot(v_counts, vec4f(1.0));
    return vec4f(select(NO_ROOF, dot(counts, high) / w, w > 1e-4), clamp(w, 0.0, 1.0),
        select(NO_ROOF, dot(counts, z_ceil) / w, w > 1e-4), clamp(vw, 0.0, 1.0));
}

fn look_in(k: u32, at: vec3f, facing: vec3f, ask_roof: bool) -> Skyline {
    let row = top_row(k);
    let own_p = on_top(row, at);
    let layer = layer_in(row);
    let top_l = layer * 2u;
    let across = 2.0 * half_of(level_in(row));
    // Beside a wall, not in it: a texel from above holds a wall's top, so on a steep face it is asked further out. Taken
    // close, the test for a roof went one way in one column and the other way in the next, and the wall had spikes.
    let steep = 1.0 - clamp(facing.z, 0.0, 1.0);
    let step_dir = select(facing, vec3f(facing.xy, 0.0), facing.z < 0.0);
    let p = own_p + step_dir * ((1.5 + 3.6 * steep) / f32(TOP_SIZE));
    let top = textureSampleLevel(tops, level_, p.xy, top_l, 0.0);
    var up = textureSampleLevel(skylines, level_, p.xy, top_l, 0.0);
    var round_ = textureSampleLevel(skylines, level_, p.xy, top_l + 1u, 0.0);
    var r = vec4f(NO_ROOF, 0.0, NO_ROOF, 0.0);
    if (ask_roof) { r = roof_at(p.xy, p.z, across, layer); }
    let ground_z = top.x / max(top.y, 0.01) + 0.5;
    let rise_m = (own_p.z - ground_z) * across;
    let above = min(max(rise_m - 0.20, 0.0) / 2.5, 0.48 + max(rise_m - 1.4, 0.0) / 45.0) * smoothstep(0.30, 0.65, steep);
    if (above > 0.0 && top.y > 0.5) {
        up = atan(max(tan(min(up, vec4f(0.99)) * (0.25 * TAU)) - above, vec4f(0.0))) * (4.0 / TAU);
        round_ = atan(max(tan(min(round_, vec4f(0.99)) * (0.25 * TAU)) - above, vec4f(0.0))) * (4.0 / TAU);
    }
    let over = select(0.0, clamp((r.x + 0.5 - own_p.z) * across, 0.0, 600.0), r.y > 1e-4);
    let ceil_over = select(0.0, clamp((r.z + 0.5 - own_p.z) * across, 0.05, 600.0), r.y > 1e-4);
    let ball = 1.0 - smoothstep(0.76, 0.88, 2.0 * length(own_p - 0.5));
    return Skyline(up, round_, over, r.y, top.y * ball, ceil_over, r.w);
}

// `want` may lie between two charts, so there is no edge where one ends. Each of the two may still be coming in, and then the one before it makes up the rest. Where either knows
// little of the ground, as on a steep face that leans out over its own foot, the next larger one says what it does not know. That goes for the one that is all there as for the one before
// it: asked only while a chart came in, the sky over steep rock was one thing for those eight frames and another after them, and it flickered whenever the eye went on by a texel.
// That is up to six looks, taken one after the other in a loop: what each of them found is added up at once, and nothing is held for the next.
fn look_between(want: f32, rel: vec3f, facing: vec3f, ask_roof: bool) -> Skyline {
    let end = above_all();
    let x = min(want, f32(end) - 2.0);
    var sum = Skyline(vec4f(0.0), vec4f(0.0), 0.0, 0.0, 0.0, 0.0, 0.0);     // `over` and `ceil_over` count as much as there is a roof
    for (var part = 0u; part < 2u; part++) {
        let share = select(1.0 - fract(x), fract(x), part == 1u);
        if (share <= 0.0) { continue; }
        var level = u32(x) + part;
        while (level < end && out_of_top(level, rel)) { level++; }
        if (level >= end) { sum.known += share; continue; }         // nothing there: open sky
        let first = top_of(level);
        let shown = shown_of(first);
        let larger = level + 1u < end && !out_of_top(level + 1u, rel);
        var left = 0.0;             // what is not known yet
        // 0: the chart itself. 1: the one before it. 2: the next larger one.
        for (var turn = 0u; turn < 3u; turn++) {
            var weight = share * shown;
            var k = first;
            if (turn == 1u) {
                weight = share * (1.0 - shown);
                if (weight > 0.0 && !held_before(first, rel, true)) { left += weight; weight = 0.0; }
                k = ALL_CHARTS + first;
            } else if (turn == 2u) {
                weight = left;
                k = top_of(level + 1u);
                if (!larger || weight < 0.002) { sum.known += weight; weight = 0.0; }
            }
            if (weight <= 0.0) { continue; }
            let it = look_in(k, rel, facing, ask_roof);
            if (turn < 2u && larger) {
                let knows = clamp(it.known, 0.0, 1.0);
                left += weight * (1.0 - knows);
                weight *= knows;
                sum.known += weight;
            } else {
                sum.known += weight * it.known;
            }
            sum.up += weight * it.up;
            sum.round_ += weight * it.round_;
            sum.over += weight * it.roofed * it.over;
            sum.ceil_over += weight * it.roofed * it.ceil_over;
            sum.roofed += weight * it.roofed;
            sum.voided += weight * it.voided;
            if (shown == 1.0 && left == 0.0) { break; }
        }
    }
    let inv_r = select(0.0, 1.0 / max(sum.roofed, 1e-4), sum.roofed > 1e-4);
    sum.over *= inv_r;
    sum.ceil_over *= inv_r;
    return sum;
}

// How much sun falls on the ground around. On open slopes distant shade
// limits how much comes back. Under a ledge those distant charts see a
// different storey. Only a visible patch of floor can send light up to it.
fn glow_around(want: f32, near_: f32, rel: vec3f, n: vec3f) -> f32 {
    let at = from_above(rel);
    let facing = from_above(n);
    let wall = 1.0 - smoothstep(0.0, 0.35, facing.z);
    let end = above_all();
    var far_glow = 0.0;
    if (wall < 1.0) {
        var sum = vec2f(0.0);
        // Every second level, from the first on that counts for anything.
        for (var level = (u32(want) + 3u) & ~1u; level < min(end, u32(want) + 11u); level += 2u) {
            let d = f32(level) - want;
            sum += glow_at(level, at, facing) * (smoothstep(1.0, 3.0, d) * (1.0 - smoothstep(7.0, 10.0, d)));
        }
        far_glow = mix(0.5, sum.x / max(sum.y, 1e-3), clamp(sum.y * 4.0, 0.0, 1.0));
        if (wall <= 0.0 && far_glow <= 1e-3) { return 0.0; }
    }
    // Close by: kept at a steady world scale near rock so flying into a shadow does not shift the shade,
    // and probed in four compass directions round `rel` rather than along `n`, or craggy facets on a shaded overhang
    // alternated between black and brown according to which way each bump faced.
    let x = clamp(max(near_ + 1.0, 10.0), f32(F.charts_from), f32(end) - 2.0);
    var close = vec2f(0.0);
    for (var part = 0u; part < 2u; part++) {
        let share = select(1.0 - fract(x), fract(x), part == 1u);
        if (share <= 0.0) { continue; }
        var level = u32(x) + part;
        while (level < end && out_of_top(level, at)) { level++; }
        if (level >= end) { continue; }
        for (var turn = 0u; turn < 2u; turn++) {
            let it = one_look(turn, level, share, at, true);
            if (it.weight <= 0.0 || it.k == UNSEEN) { continue; }
            close += it.weight * glow_ring(it.k, at, facing);
        }
    }
    // A wall sees about half the ring. Below that, let gaps reduce the
    // contribution instead of filling them with the sun in the air beside
    // the wall. That probe can see daylight even above a floor in shade.
    let reflected = close.x / max(close.y, 0.5);
    if (wall >= 1.0) { return reflected; }
    let open_ground = smoothstep(0.0, 0.5, close.y);
    var beside = 0.0;
    if (open_ground < 0.99) {
        let reach = FIRST_HALF * exp2(x - 2.0) / f32(TOP_SIZE);
        sun_about = 4.0 * reach * clamp(0.5 + facing.z, 0.0, 1.0);
        beside = sun_free(rel + n * reach, vec3f(0.0), 1u);
        sun_about = 0.0;
    }
    let nearby = close.x / max(close.y, 1e-3) * open_ground + beside * (1.0 - open_ground);
    return mix(min(far_glow, nearby), reflected, wall);
}
// Sun on the ground in one chart `k`, visibility- and overhang-checked at `at`.
fn glow_one(k: u32, rel: vec3f, step_xy: vec2f, step_m: f32, facing: vec3f) -> vec2f {
    let row = top_row(k);
    let here = on_top(row, rel);
    let ball = 1.0 - smoothstep(0.76, 0.88, 2.0 * length(here - 0.5));
    if (ball <= 0.0) { return vec2f(0.0); }
    let across = 2.0 * half_of(level_in(row));
    let uv = here.xy + step_xy / across;
    let top_l = layer_in(row) * 2u;
    let t0 = textureSampleLevel(tops, level_, uv, top_l, 0.0);
    if (t0.y <= 0.05) { return vec2f(0.0); }
    var z_q = t0.x / t0.y + 0.5;
    var glow = t0.zy;
    let dz_top = (z_q - here.z) * across;
    // If an overhang roof stands above the receiver at this tap, look at the floor beneath the overhang instead of the rooftop.
    if (dz_top > 0.10) {
        let t1 = textureSampleLevel(tops, level_, uv, top_l + 1u, 0.0);
        if (t1.w > 0.06) {
            // The ceiling can continue across empty texels. Only the part
            // with ground can contribute to the floor height and sunlight.
            let floor_w = min(t0.y, t1.w);
            z_q = t1.y / floor_w + 0.5;
            glow = vec2f(t1.z, floor_w);
        }
    }
    let dz_m = (z_q - here.z) * across;
    // Downward ceilings and steep overhangs only accept bounce from surfaces in front of their tangent plane `(Q - P) . facing > 0`.
    var vis = 1.0;
    if (facing.z < 0.25) {
        let into = dot(step_xy, facing.xy) + dz_m * facing.z;
        let span = max(step_m + abs(dz_m), 0.15);
        vis = smoothstep(-0.05 * span, 0.15 * span, into);
    }
    return glow * (ball * vis);
}
// Sun on the ground at `level`, blended across incoming or newly born charts without ring steps.
fn glow_at(level: u32, rel: vec3f, facing: vec3f) -> vec2f {
    if (out_of_top(level, rel)) { return vec2f(0.0); }
    let step_m = half_of(level) * (3.0 / f32(TOP_SIZE));
    let step_xy = facing.xy * step_m;
    var sum = vec2f(0.0);
    for (var turn = 0u; turn < 2u; turn++) {
        let it = one_look(turn, level, 1.0, rel, true);
        if (it.weight <= 0.0 || it.k == UNSEEN) { continue; }
        sum += it.weight * glow_one(it.k, rel, step_xy, step_m, facing);
    }
    return sum;
}
// Keep the same footprint for the floor sunlight and its colour. Beyond
// the cave chart a step of two texels can cross the entire opening.
fn floor_texel(level: u32, high: f32) -> f32 {
    let span = mix(half_of(min(level, CAVE_LEVEL)), half_of(level), smoothstep(0.0, 0.35, high));
    return 2.0 * span / f32(TOP_SIZE);
}

// The same in a ring of four compass steps round `rel`. Each texel of the four around every step is judged by its own
// height and overhang void before blending: roof texels standing over `rel` switch to their under-overhang floor (`tops` layer 1)
// or are rejected by `(Q - P) . facing > 0`, without cutting jagged teeth or normal blotches on open ground.
fn glow_ring(k: u32, rel: vec3f, facing: vec3f) -> vec2f {
    let row = top_row(k);
    let here = on_top(row, rel);
    let ball = 1.0 - smoothstep(0.76, 0.88, 2.0 * length(here - 0.5));
    if (ball <= 0.0) { return vec2f(0.0); }
    let layer = layer_in(row);
    let top_l = layer * 2u;
    let across = 2.0 * half_of(level_in(row));
    let step = 2.5 * floor_texel(level_in(row), facing.z) / across;
    var sum = vec2f(0.0);
    var left = 15u;
    // A wall needs the separate heights anyway. Only test for level ground where that can save the gathers.
    if (facing.z >= 0.15) {
        let a = textureSampleLevel(tops, level_, here.xy + vec2f(step, 0.0), top_l, 0.0);
        let b = textureSampleLevel(tops, level_, here.xy - vec2f(step, 0.0), top_l, 0.0);
        let c = textureSampleLevel(tops, level_, here.xy + vec2f(0.0, step), top_l, 0.0);
        let d = textureSampleLevel(tops, level_, here.xy - vec2f(0.0, step), top_l, 0.0);
        let ua = textureSampleLevel(tops, level_, here.xy + vec2f(step, 0.0), top_l + 1u, 0.0).w;
        let ub = textureSampleLevel(tops, level_, here.xy - vec2f(step, 0.0), top_l + 1u, 0.0).w;
        let uc = textureSampleLevel(tops, level_, here.xy + vec2f(0.0, step), top_l + 1u, 0.0).w;
        let ud = textureSampleLevel(tops, level_, here.xy - vec2f(0.0, step), top_l + 1u, 0.0).w;
        let ground = vec4f(a.y, b.y, c.y, d.y);
        let rise_tex = (vec4f(a.x, b.x, c.x, d.x) + 0.5 - here.z) * f32(TOP_SIZE);
        let plain = (ground > vec4f(0.995)) & (vec4f(ua, ub, uc, ud) <= vec4f(0.05))
            & (vec4f(a.w, b.w, c.w, d.w) <= vec4f(NO_ROOF + 0.002)) & (rise_tex <= vec4f(PLAIN_RISE));
        sum = vec2f(dot(vec4f(plain), vec4f(a.z, b.z, c.z, d.z)), dot(vec4f(plain), ground));
        left = dot(select(vec4u(1u, 2u, 4u, 8u), vec4u(0u), plain), vec4u(1u));
    }
    while (left != 0u) {
        let i = firstTrailingBit(left);
        left &= left - 1u;
        let way = select(vec2f(0.0, step), vec2f(step, 0.0), i < 2u);
        let off_uv = select(way, -way, (i & 1u) == 1u);
        sum += glow_judged(here.xy + off_uv, off_uv * across, layer, here.z, across, facing);
    }
    return sum * (0.25 * ball);
}
const PLAIN_RISE = 0.7;     // no pixel is off by more than 0.6 of 255 for it, and 0.0001 on the whole
// Sun on the four texels round a point, each judged by its own height, overhang void, and hemisphere visibility before blending.
fn glow_judged(at: vec2f, step_xy: vec2f, layer: u32, high_here: f32, across: f32, facing: vec3f) -> vec2f {
    let ft = at * f32(TOP_SIZE) - 0.5;
    let base = floor(ft);
    let f = ft - base;
    let mid = (base + 1.0) / f32(TOP_SIZE);         // between the four: see `roof_at`
    let top_l = layer * 2u;
    let sums = textureGather(0, tops, level_, mid, top_l);
    let there = textureGather(1, tops, level_, mid, top_l);
    let suns = textureGather(2, tops, level_, mid, top_l);
    let roofs = textureGather(3, tops, level_, mid, top_l);
    let void_w = textureGather(3, tops, level_, mid, top_l + 1u);
    let has_g = there > vec4f(0.05);
    let has_r = roofs > vec4f(NO_ROOF + 0.05);
    let has_v = has_g & (void_w > vec4f(0.12));
    let mean = sums / max(there, vec4f(0.05));
    let top_high = select(roofs, select(mean, max(mean, roofs), has_r), has_g) + 0.5;
    let roof_above = has_v & ((top_high - high_here) * across > vec4f(0.25));
    var surf_high = top_high;
    var surf_sun = suns;
    if (any(roof_above)) {
        let fl_z = textureGather(1, tops, level_, mid, top_l + 1u);
        let fl_sun = textureGather(2, tops, level_, mid, top_l + 1u);
        surf_high = select(top_high, fl_z / max(void_w, vec4f(0.12)) + 0.5, roof_above);
        surf_sun = select(suns, fl_sun, roof_above);
    }
    let surf_there = select(there, void_w, roof_above);
    let dz_m = (surf_high - high_here) * across;
    // Coarse texels can be taller than the entire ledge. Keep the height
    // tolerance on a wall at the scale of the nearest floor chart.
    let rise = mix((surf_high - high_here) * f32(TOP_SIZE), dz_m, 1.0 - smoothstep(0.0, 0.35, facing.z));
    var vis = 1.0 - smoothstep(vec4f(1.0), vec4f(3.0), rise);
    // A wall sees only the ground in front of it. Keep the height test as
    // the wall leans over, or the top above the lip can light its underside.
    if (facing.z < 0.15) {
        let step_len = length(step_xy);
        let into = vec4f(dot(step_xy, facing.xy)) + dz_m * facing.z;
        let span = max(vec4f(step_len) + abs(dz_m), vec4f(0.12));
        vis *= mix(smoothstep(-0.04 * span, 0.14 * span, into), vec4f(1.0), smoothstep(0.0, 0.15, facing.z));
    }
    let counts = vec4f(1.0 - f.x, f.x, f.x, 1.0 - f.x) * vec4f(f.y, f.y, 1.0 - f.y, 1.0 - f.y) * vis * vec4f(has_g | has_r | roof_above);
    return vec2f(dot(counts, surf_sun), dot(counts, surf_there));
}

const RIM_STEPS = 6u;
const RIM_GROWTH = 1.82;
const RIM_START = 1.25;     // texels
const RIM_REACH = RIM_START * RIM_GROWTH * RIM_GROWTH * RIM_GROWTH * RIM_GROWTH * RIM_GROWTH;     // after the last step
const HOLLOW_UNDER = 0.7;   // of the rock's height over a place in a hollow under it: how high its underside is
const HOLLOW_SPAN = 2.2;    // and from how far in one still sees out
const RIM_FADE = 0.15;      // of the roof's height: how far in from its edge the light from under a high rock comes in

// How far, in texels, rock stands over the place `r` texels out along `way`, beyond a hillside slope: below 0 the
// sky is open past the overhang's edge. On fine charts `- 2.0` texels keeps boulder rims exact; on coarse far charts
// (`across >= 256 m`) where a 2..15 m cave roof is under 2 texels high, `tops` layer 1 bridges the sub-texel rim.
fn rock_out(layer: u32, here: vec3f, way: vec2f, r: f32, across: f32) -> f32 {
    let top_l = layer * 2u;
    let uv = here.xy + way * (r / f32(TOP_SIZE));
    let t = textureSampleLevel(tops, level_, uv, top_l, 0.0);
    let top = max(select(NO_ROOF, t.x / t.y, t.y > 0.01), t.w);
    var bias = 2.0;
    if (across > 256.0) {
        let u = textureSampleLevel(tops, level_, uv, top_l + 1u, 0.0);
        let coarse_w = smoothstep(256.0, 1024.0, across) * clamp(u.w * 2.0, 0.0, 1.0);
        bias = mix(2.0, min(2.0, 1.0 / max(across, 1.0) * f32(TOP_SIZE)), coarse_w);
    }
    return (top + 0.5 - here.z) * f32(TOP_SIZE) - 0.62 * r - bias;
}

// The overhang's edge as an elevation in each of the eight directions, a share of straight up as in `Skyline`, and the step
// `beside` out to the nearest open ground, read from one chart layer. All lengths are texels here but `over` and `ceil_over`, metres.
// Ways where the rock runs on past `max_span` belong to grounded rock or the hill behind an arch, and close smoothly.
struct RimEdges { ways : vec4u, beside : vec3f, under : f32 }
fn edges_in(k: u32, rel: vec3f, over: f32, ceil_over: f32, has_void: f32, steep_wall: f32) -> RimEdges {
    let row = top_row(k);
    let here = on_top(row, rel);
    let layer = layer_in(row);
    let across = 2.0 * half_of(level_in(row));
    let roof = over / across * f32(TOP_SIZE);
    let ball = 1.0 - smoothstep(0.76, 0.88, 2.0 * length(here - 0.5));
    let roof_here = roof_at(here.xy, here.z, across, layer);
    let coarse_void = smoothstep(128.0, 384.0, across) * clamp(max(has_void, roof_here.w) * 1.8, 0.0, 1.0);
    let roof_gate = mix(smoothstep(3.0, 8.0, roof), smoothstep(1.5, 3.5, over), coarse_void);
    // At long range coverage already varies smoothly across the footprint
    // of the roof. Thresholding it again sharpens the edge into a seam.
    let inside_roof = mix(smoothstep(0.35, 0.85, roof_here.y), roof_here.y, smoothstep(55.0, 120.0, over));
    var under = ball * inside_roof * roof_gate;
    if (under <= 0.0) { return RimEdges(NO_EDGE, vec3f(0.0), 0.0); }
    let e_here = max(rock_out(layer, here, vec2f(0.0), 0.0, across), 0.5);
    var nearest = RIM_REACH;
    var ways = vec4u(0u);           // how far out each edge is, a share of RIM_REACH; then how high up
    for (var j = 0u; j < 4u; j++) {
        var word = 0u;
        for (var half_word = 0u; half_word < 2u; half_word++) {
            let way = way_of(2u * j + half_word);
            var r0 = 0.0;
            var e0 = e_here;
            var far_ = RIM_REACH;
            var r = RIM_START;
            for (var s = 0u; s < RIM_STEPS; s++) {
                var e = rock_out(layer, here, way, r, across);
                if (e < 0.0) {
                    for (var b = 0u; b < 2u; b++) {
                        let m = 0.5 * (r0 + r);
                        let em = rock_out(layer, here, way, m, across);
                        if (em < 0.0) { r = m; e = em; } else { r0 = m; e0 = em; }
                    }
                    far_ = mix(r0, r, clamp(e0 / max(e0 - e, 1e-4), 0.0, 1.0));
                    break;
                }
                r0 = r;
                e0 = e;
                r *= RIM_GROWTH;
            }
            nearest = min(nearest, far_);
            word |= u32(clamp(far_ / RIM_REACH, 0.0, 1.0) * 65535.0 + 0.5) << (16u * half_word);
        }
        ways = vec4u(ways.yzw, word);
    }
    if (steep_wall > 0.0) {
        let nearest_m = nearest * across / f32(TOP_SIZE);
        under *= mix(1.0, smoothstep(1.4, 2.8, nearest) * smoothstep(2.0, 5.0, nearest_m), steep_wall);
        if (under <= 0.0) { return RimEdges(NO_EDGE, vec3f(0.0), 0.0); }
    }
    let inside = smoothstep(1.0, 2.5, nearest);
    let guessed_under = mix(mix(0.18, HOLLOW_UNDER, inside), 0.75, smoothstep(1.0, 20.0, over)) * roof;
    let measured_under = max(ceil_over / across * f32(TOP_SIZE), 0.35 * roof);
    let use_measured = clamp(max(has_void, roof_here.w) * 1.6, 0.0, 1.0) * inside * smoothstep(3.0, 10.0, over);
    let base_under = mix(guessed_under, min(guessed_under, measured_under), use_measured);
    let eff_roof = max(roof, 2.5);
    let max_span = min(RIM_REACH, mix(mix(0.35, HOLLOW_SPAN, inside), 1.65, smoothstep(1.0, 25.0, over)) * eff_roof);
    // From just outside its edge a high rock is seen as a wall down to the ground, from just inside as a roof with sky
    // below it on the far side. Opened up all at once, that side drew a hard line across the snow.
    let at_rim = (1.0 - smoothstep(0.0, RIM_FADE * eff_roof, nearest)) * smoothstep(1.5, 12.0, over);
    var toward = vec2f(0.0);
    for (var j = 0u; j < 4u; j++) {
        var word = 0u;
        for (var half_word = 0u; half_word < 2u; half_word++) {
            let far_ = f32((ways.x >> (16u * half_word)) & 0xffffu) * (RIM_REACH / 65535.0);
            toward += way_of(2u * j + half_word) * (1.0 - smoothstep(1.0, 1.5, far_ / max(nearest, 1e-4)));
            let shut = max(smoothstep(0.50 * max_span, max_span, far_), at_rim * smoothstep(1.5, 4.0, far_ / max(nearest, 1.0)));
            let underside = base_under * (1.0 - shut);
            let up = select(0.0, atan2(underside, max(far_, 1e-4)) * (4.0 / TAU), underside > 0.0);
            word |= u32(clamp(up, 0.0, 1.0) * 65535.0 + 0.5) << (16u * half_word);
        }
        ways = vec4u(ways.yzw, word);
    }
    var beside = vec3f(0.0);
    if (nearest < 0.95 * RIM_REACH) {
        beside = vec3f(toward * ((nearest + 1.5) * across / f32(TOP_SIZE) / max(length(toward), 1e-4)), 0.0);
    }
    return RimEdges(ways, beside, under);
}

fn edges_between(want: f32, rel: vec3f, over: f32, ceil_over: f32, has_void: f32, steep_wall: f32) -> RimEdges {
    let end = above_all();
    let x = min(want, f32(end) - 2.0);
    var sum = RimEdges(vec4u(0u), vec3f(0.0), 0.0);
    for (var part = 0u; part < 2u; part++) {
        let share = select(1.0 - fract(x), fract(x), part == 1u);
        if (share <= 0.0) { continue; }
        var level = u32(x) + part;
        while (level < end && out_of_top(level, rel)) { level++; }
        for (var turn = 0u; turn < 2u; turn++) {
            var look = Look(UNSEEN, select(0.0, share, turn == 0u));
            if (level < end) { look = one_look(turn, level, share, rel, true); }
            if (look.weight <= 0.0) { continue; }
            var it = RimEdges(NO_EDGE, vec3f(0.0), 0.0);
            if (look.k != UNSEEN) { it = edges_in(look.k, rel, over, ceil_over, has_void, steep_wall); }
            sum.ways = pack_ways(ways_up(sum.ways) + look.weight * ways_up(it.ways), ways_round(sum.ways) + look.weight * ways_round(it.ways));
            sum.beside += look.weight * it.beside;
            sum.under += look.weight * it.under;
        }
    }
    return sum;
}

// `buried`: how far under a rock the place looked from above, 0 to 1, for check-shade.wgsl. `bounce` and `ambient`:
// the sunlit and sky-lit shares of what is not sky, weighted by which way the obstacles around face the sun. `lit`: a share
// that counts as much as the ground around is in the sun (`glow_around`).
struct Sky { light : vec3f, share : f32, bounce : f32, buried : f32, ambient : f32, lit : f32, tint_level : f32 }

struct Gathered { light : vec3f, seen : f32, lit_ground : f32, ambient_ground : f32 }

// How much of what faces `n` lies between `lo` and `hi` up from the horizon, one of the eight ways, `high` and `level_part`
// how far `n` faces up and that way: the difference of `up_to` at both.
fn up_to(a: f32, s: f32, c: f32, high: f32, level_part: f32) -> f32 { return 0.5 * (high * s * s + level_part * (a + s * c)); }
fn form_of(lo: f32, hi: f32, high: f32, level_part: f32) -> f32 {
    return max(0.0, up_to(hi, sin(hi), cos(hi), high, level_part) - up_to(lo, sin(lo), cos(lo), high, level_part)) * (TAU / 8.0);
}

// Sums sky light and the sunlit and ambient shares of surrounding obstacles across the eight compass slices. A wall or
// boulder rising in the sun's direction has its shaded back towards this place, so it reflects ambient sky light only
// and no direct sun: otherwise shade grew lighter right beside the boulder that cast it.
fn gather_dome(h: Horizon, n: vec3f, sunward: vec3f, open: OpenSky) -> Gathered {
    // On the chart, where the ways are the same for every place.
    let facing = from_above(n);
    let sun = from_above(F.sun);
    let high = facing.z;
    let sun_up = sun.z;
    let flat_n = facing.xy;
    let flat_side = from_above(sunward).xy;
    let flat_sun = sun.xy;
    var g = Gathered(vec3f(0.0), 0.0, 0.0, 0.0);
    // Two ways that lie across from each other at a time: what the ground's own plane hides of one it shows of the other.
    for (var line = 0u; line < 4u; line++) {
        let slant = (line & 1u) == 1u;
        let axis = select(select(vec2f(1.0, 0.0), vec2f(0.0, 1.0), line == 2u), select(vec2f(S2_WAY, S2_WAY), vec2f(-S2_WAY, S2_WAY), line == 3u), slant);
        let part = dot(flat_n, axis);
        let angle = atan2(part, max(abs(high), 1e-4));
        let slope = part / max(length(vec2f(part, high)), 1e-4);
        for (var side = 0u; side < 2u; side++) {
            let sign_ = select(1.0, -1.0, side == 1u);
            let way = axis * sign_;
            let level_part = part * sign_;
            let tilt = angle * sign_;
            let plane_sin = slope * sign_;
            // From the ground's own plane up, and up to it where the ground faces down. Of these two ends the sines are known:
            // written out, `up_to` them comes to this, and the whole to their difference.
            let plane_lo = select(-0.25 * TAU, -tilt, high >= 0.0);
            let plane_hi = select(tilt, 0.25 * TAU, high >= 0.0);
            let lacks_hi = select(1.0 - plane_sin, 0.0, high >= 0.0);           // of 1, the sine of `plane_hi`
            let to_plane_hi = 0.5 * select(level_part * tilt, high + level_part * (0.25 * TAU), high >= 0.0);
            let whole_i = max(0.0, 0.5 * (abs(high) + level_part * (0.25 * TAU + tilt))) * (TAU / 8.0);
            if (whole_i <= 0.0) { continue; }

            let shift = select(0u, 16u, slant);
            let pair = select(h.ways.xz, h.ways.yw, line >= 2u);
            let sky_lo = f32((select(pair.x, pair.y, side == 1u) >> shift) & 0xffffu) * (0.25 * TAU / 65535.0);
            let sin_lo = sin(sky_lo);
            let cos_lo = cos(sky_lo);
            let along_side = dot(flat_side, way);
            let above_plane = sky_lo > plane_lo;
            let lacks_lo = 1.0 - select(-plane_sin, sin_lo, above_plane);       // and of where the open piece begins
            var sky_i = 0.0;
            var wall_i = 0.0;
            var lit_wall = 0.0;
            var roof_i = 0.0;
            if (h.under <= 0.0) {
                if (max(sky_lo, plane_lo) < plane_hi) {
                    sky_i = select(whole_i, max(0.0, to_plane_hi - up_to(sky_lo, sin_lo, cos_lo, high, level_part)) * (TAU / 8.0), above_plane);
                    g.light += sky_between(open, lacks_lo, lacks_hi, high, along_side) * sky_i;
                }
                wall_i = max(whole_i - sky_i, 0.0);
                lit_wall = wall_i;
            } else {
                let edge_pair = select(h.edges.xz, h.edges.yw, line >= 2u);
                let edge_hi = f32((select(edge_pair.x, edge_pair.y, side == 1u) >> shift) & 0xffffu) * (0.25 * TAU / 65535.0);
                let lo = max(sky_lo, plane_lo);
                let hi = min(edge_hi, plane_hi);
                if (lo < hi) {
                    sky_i = form_of(lo, hi, high, level_part);
                    var col = sky_between(open, lacks_lo, lacks_hi, high, along_side);
                    if (h.high_roof > 0.0) {
                        let c_mid = sky_between(open, lacks_lo, 1.0 - sin(hi), high, along_side);
                        col = mix(col, min(c_mid, col * 1.15), h.high_roof);
                    }
                    g.light += col * sky_i;
                }
                // At the rim the opening reaches the zenith. Switching the
                // window on in one step lit whole walls across a diagonal line.
                let open_top = smoothstep(0.24 * TAU, 0.25 * TAU, edge_hi);
                let window = mix(smoothstep(0.0, 0.04 * TAU, edge_hi - sky_lo), 1.0, open_top);
                let under_hi = min(min(sky_lo, edge_hi), plane_hi);
                if (plane_lo < under_hi) { wall_i = form_of(plane_lo, under_hi, high, level_part) * window; }
                lit_wall = wall_i;
                // Ground under a rock sees the shaded floor below the horizon, not sunlit walls; a wall under one sees the sunny ground before it. The one goes over into the other: with a line
                // drawn between them every bump of a steep face fell to one side or the other, and it was spotted like a leopard.
                let floor_ = smoothstep(0.10, 0.50, high) * (1.0 - smoothstep(0.21 * TAU, 0.25 * TAU, edge_hi));
                if (floor_ > 0.0) {
                    let lit_lo = max(plane_lo, 0.0);
                    lit_wall = mix(wall_i, select(0.0, form_of(lit_lo, under_hi, high, level_part) * window, lit_lo < under_hi), floor_);
                }
                roof_i = max(whole_i - sky_i - wall_i, 0.0);
            }
            g.seen += sky_i;
            g.lit_ground += lit_wall * clamp((cos_lo * max(sun_up, 0.0) - sin_lo * dot(flat_sun, way)) / max(sun_up, 0.15), 0.0, 1.25);
            g.ambient_ground += wall_i + mix(1.0, 0.45, h.under) * roof_i;
        }
    }
    return g;
}

// What stands around a place, before any light: how high the surroundings rise, where a roof over it ends, and where to look
// for sunlit ground. It is worked out first and alone, since it asks the most of the charts.
// A column can have several storeys. Look up all the ceilings in a neighbourhood
// of the receiver, beginning in the air just outside the wall. The light from
// above the highest shelf cannot enter below an intervening solid shelf.
fn shelter_in(k: u32, at: vec3f) -> f32 {
    let row = top_row(k);
    let p = on_top(row, at);
    let local = p - 0.5;
    // Leave sixteen vertical bins overhead, including at the upper edge.
    let span = 1.0 - smoothstep(32.0, 47.0, abs(local.z) * f32(CAVE_SIDE));
    let rim = 1.0 - smoothstep(0.34, 0.43, length(local));
    if (span * rim <= 0.0) { return 0.0; }
    let top = textureSampleLevel(tops, level_, p.xy, layer_in(row) * 2u, 0.0);
    let over = (max(top.w, top.x / max(top.y, 0.01)) - local.z) * 2.0 * half_of(CAVE_LEVEL);
    let stack = smoothstep(35.0, 90.0, over) * smoothstep(0.1, 0.7, top.y);
    if (stack <= 0.0) { return 0.0; }
    let layer = CAVE_LAYERS + (u32(charts[k].hole) >> 1u);
    let side = f32(CAVE_SIDE);
    let z = local.z * side + 64.0;
    // A down-facing chip just above the floor can share a bin with it.
    // Fade the first bin into the next as the receiver crosses a layer.
    let start = u32(floor(z)) + 1u;
    let tile = start >> 5u;
    let offset = start & 31u;
    let centre = p.xy * side - 0.5;
    let f = fract(centre);
    var sum = 0.0;
    for (var j = 0; j < 16; j++) {
        let q = vec2i(j & 3, j >> 2) - 1;
        let xy = vec2u(floor(centre) + vec2f(q));
        let uv = xy + vec2u(tile & 1u, tile >> 1u) * CAVE_SIDE;
        var bits = pack4x8unorm(textureLoad(skylines, uv, layer, 0)) >> offset;
        if (offset > 16u && bits <= 1u) {
            let next = xy + vec2u((tile + 1u) & 1u, (tile + 1u) >> 1u) * CAVE_SIDE;
            bits |= pack4x8unorm(textureLoad(skylines, next, layer, 0)) << (32u - offset);
        }
        let height = f32(start + countTrailingZeros(bits & ~1u)) + 0.5 - z;
        let first = select(0.0, 1.0 - smoothstep(0.45, 1.0, fract(z)), (bits & 1u) != 0u);
        let w = clamp(2.0 - abs(vec2f(q) - f), vec2f(0.0), vec2f(1.0));
        sum += w.x * w.y * mix(1.0 - smoothstep(6.0, 15.0, height), 1.0, first);
    }
    // Below a free-standing slab the sides can still see the sky. Only a
    // thick stack enclosing this column warrants replacing the entire dome.
    let ceiling = textureSampleLevel(tops, level_, p.xy, layer_in(row) * 2u + 1u, 0.0);
    let high = (ceiling.x / max(ceiling.w, 0.01) - local.z) * 2.0 * half_of(CAVE_LEVEL);
    let thickness = mix(over, over - high, smoothstep(0.05, 0.5, ceiling.w));
    let enclosed = smoothstep(64.0, 120.0, max(thickness, 0.36 * over));
    return rim * span * stack * smoothstep(0.12, 0.60, sum / 9.0) * mix(0.5, 1.0, enclosed);
}

fn sheltered(at: vec3f, facing: vec3f) -> f32 {
    if (F.charts_from > CAVE_LEVEL || out_of_top(CAVE_LEVEL, at)) { return 0.0; }
    let p = at + vec3f(facing.xy * (3.0 * (1.0 - smoothstep(0.45, 0.85, facing.z))), 0.0);
    let k = top_of(CAVE_LEVEL);
    let share = shown_of(k);
    let here = shelter_in(k, p);
    if (share >= 1.0 || !held_before(k, p, true)) { return here; }
    return mix(shelter_in(ALL_CHARTS + k, p), here, share);
}

// A high shelf subtends a broad area. Estimate its height on the same
// scale at which the rim is resolved, independently of the local floor.
// Return coverage and height times coverage so an absent roof adds neither.
fn high_shelf(at: vec3f, weight: f32) -> vec2f {
    let level = CAVE_LEVEL + 2u;
    if (weight == 0.0) { return vec2f(0.0); }
    var sum = vec2f(0.0);
    for (var turn = 0u; turn < 2u; turn++) {
        let it = one_look(turn, level, weight, at, true);
        if (it.weight <= 0.0 || it.k == UNSEEN) { continue; }
        let row = top_row(it.k);
        let across = 2.0 * half_of(level_in(row));
        let p = on_top(row, at);
        let roof = roof_at(p.xy, p.z, across, layer_in(row));
        let height = (roof.x + 0.5 - p.z) * across;
        sum += it.weight * vec2f(1.0, height) * (roof.y * smoothstep(55.0, 120.0, height));
    }
    return sum;
}

struct Horizon {
    ways   : vec4u,             // how high the surroundings rise, and how high up a roof's edge is
    edges  : vec4u,
    under  : f32,               // how much of that edge counts: 0 without a roof
    high_roof : f32, buried : f32, shelter : f32,
    wide   : f32, close : f32,  // the levels that show the ground far around and close by. `close` -1: no chart holds the place
}
fn horizon_of(rel: vec3f, n: vec3f) -> Horizon {
    var h = Horizon(vec4u(0u), NO_EDGE, 0.0, 0.0, 0.0, 0.0, 0.0, -1.0);
    let at = from_above(rel);
    let facing = from_above(n);
    // The smallest chart that surely holds the place, and the next one when it lies near the edge. Steep rock walls and
    // undersides step smoothly up to a steady world-space floor (`level >= 7.5`, ~90 cm step out) rather than centimetre top
    // charts, which are parallel to the wall and catch its own small crags and bulges as dark gashes that pop on zoom-out.
    // `size` goes by `length(rel)` alone (not `F.deep`, which shifts as the head turns), while `F.charts_from` sets the floor.
    let size = log2(max(length(rel) * 1.3 / FIRST_HALF, 1.0));
    let min_chart = f32(F.charts_from);
    var want = max(size + 1.0, min_chart);
    let tilt = 1.0 - clamp(dot(n, normalize(rel - F.middle)), 0.0, 1.0);
    want = mix(want, max(want, 7.5), smoothstep(0.22, 0.46, tilt));
    let end = above_all();
    while (F.sky_charts != 0u && u32(want) < end && out_of_top(u32(want), at)) { want = floor(want) + 1.0; }
    if (F.sky_charts == 0u || u32(want) >= end || far_away(rel) >= 1.0) { return h; }
    h.shelter = sheltered(at, facing);
    let facing_up = facing.z;
    // Ground that faces sideways or down looks far out over the rest.
    let spread = 6.0 * clamp(1.0 - facing_up, 0.0, 1.0);
    let wide = want + spread;
    h.close = want;
    let up_facing = smoothstep(0.35, 0.65, facing_up);
    let ask_roof = facing_up > -0.92;
    // The underside of a rock, a steep wall still under its own upper bulge, or ground outside a lagging chart's bricks
    // while flying fast, is missing here: move up smoothly to a chart that holds it.
    var around : Skyline;
    for (var i = 0; i < 5; i++) {
        around = look_between(want, at, facing, ask_roof);
        let missing = 1.0 - smoothstep(0.3, 0.7, around.known);
        if (i == 4 || missing <= 0.0) { break; }
        want += missing;
    }
    // A distant roof reaches a fine chart through several binary masks.
    // On the floor use its coverage at the scale of the shelf itself. Keep
    // nearby roofs separate. Mixing a low stone and the distant shelf put a
    // ceiling halfway between them and a bright patch at the stone's foot.
    let survey = up_facing * (1.0 - smoothstep(f32(CAVE_LEVEL - 2u), f32(CAVE_LEVEL), want));
    if (survey > 0.0 && !out_of_top(CAVE_LEVEL + 2u, at)) {
        let tall = smoothstep(55.0, 120.0, around.over);
        let missing = 1.0 - smoothstep(0.0, 0.12, around.roofed);
        let replace = survey * max(tall, missing);
        let remote = high_shelf(at, replace);
        let own = around.roofed * (1.0 - replace);
        // A boulder with less than 12% coverage would not count on its own.
        // Only interpolate the two heights when both describe high rock.
        let kept = select(own, 0.0, missing > 0.0 && remote.x > 0.0);
        around.over = (around.over * kept + remote.y) / max(kept + remote.x, 1e-4);
        around.roofed = own + remote.x;
        around.voided *= 1.0 - replace;
    }
    h.ways = pack_ways(around.up, around.round_);
    h.wide = max(want, wide);
    // Open craggy walls and small boulders without a deep overhang (`around.voided == 0` or `over < 2.6 m`) keep `up_facing`
    // so small bulges never cut spikes; inside a real cave or overhang (`around.voided > 0`, roof > 2.6 m) vertical walls and
    // tilted ceilings also close their sky window, while `h.buried` reports upward floor burial for `check-shade.wgsl`.
    let floor_deep = around.roofed * up_facing;
    let cave_wall = around.voided * smoothstep(-0.90, -0.35, facing_up) * smoothstep(2.6, 5.0, around.over);
    let deep = max(floor_deep, cave_wall);
    let steep_wall = 1.0 - up_facing;
    if (deep > 0.12 && around.over > 0.0) {
        let over = around.over;
        h.high_roof = smoothstep(1.5, 12.0, over);
        let roof_scale = over * f32(TOP_SIZE) / (2.0 * FIRST_HALF);
        let w_roof = clamp(log2(max(roof_scale / mix(36.0, 15.0, h.high_roof), 1.0)), min_chart, f32(end) - 1.001);
        let rim = edges_between(w_roof, at, over, around.ceil_over, around.voided, steep_wall);
        let eff = smoothstep(0.12, 0.92, deep) * rim.under;
        h.buried = floor_deep * rim.under;
        if (eff > 0.0) {
            h.under = eff * rim.under;
            h.edges = pack_ways(mix(vec4f(1.0), ways_up(rim.ways), eff), mix(vec4f(1.0), ways_round(rim.ways), eff));
            let w_sky = clamp(max(want, log2(max(roof_scale / 2.5, 1.0))), min_chart, f32(end) - 1.001);
            let beyond = look_between(mix(want, w_sky, h.high_roof), at + rim.beside * (1.0 - h.high_roof), facing, false);
            h.ways = pack_ways(mix(ways_up(h.ways), beyond.up, eff), mix(ways_round(h.ways), beyond.round_, eff));
        }
    }
    // A wall and the underside of its ledge need the same patch of floor as
    // the cave mouth, even where there is no roof in the sky lookup. Move
    // the colour and the sunlight out together only as that chart runs out.
    let cave = h.high_roof * h.under;
    let wall = 1.0 - smoothstep(0.0, 0.35, facing_up);
    let floor_level = log2(max(length(rel) * 1.6 / FIRST_HALF, 1.0));
    let floor_near = max(9.0, floor_level - 1.0);
    h.close = mix(h.close, floor_near, cave);
    h.wide = mix(h.wide, floor_near + spread, cave);
    // The ring reads close + 1. Start on the chart that surveys the
    // entire gap, then blend out before its rim cuts into the ring.
    h.close = mix(h.close, max(f32(CAVE_LEVEL) - 1.0, floor_level), wall);
    // A roof higher up the stack does not tell us the colour of this floor.
    h.close = mix(h.close, f32(CAVE_LEVEL) - 1.0, h.shelter);
    return h;
}
// The light of the sky on ground that faces `n`, and the share of all it faces that is sky. `open`: the
// light of the whole sky (open-sky.wgsl). What sunlit ground around
// throws back is `bounce` and, times `glow_around`, `lit`.
fn sky_light(h: Horizon, rel: vec3f, n: vec3f, sunward: vec3f, open: OpenSky) -> Sky {
    let high = dot(n, normalize(rel - F.middle));
    let share_open = high * 0.5 + 0.5;
    let light_open = sky_on_open(open, high, dot(n, sunward)) * share_open * 0.5 * TAU;
    let bounce_open = 0.5 * (1.0 - share_open);
    if (h.close < 0.0) { return Sky(light_open, share_open, bounce_open, 0.0, 1.0 - share_open, 0.0, 27.0); }
    var g = gather_dome(h, n, sunward, open);
    // When another storey intervenes the upper skyline and sunlit patches
    // belong to that storey. Retain diffuse light through the sides and the
    // same ambient reflection as the underside of a single roof.
    let side = 0.055 * h.shelter;
    g.ambient_ground = mix(g.ambient_ground, 0.45 * 0.5 * TAU, h.shelter);
    g.seen = g.seen * (1.0 - h.shelter) + share_open * 0.5 * TAU * side;
    g.light = g.light * (1.0 - h.shelter) + light_open * side;
    g.lit_ground *= 1.0 - h.shelter;
    let inv_pi = 2.0 / TAU;
    let away = far_away(rel);
    let tint_l = clamp(max(h.close + 1.0, 8.0), f32(F.charts_from), f32(above_all()) - 2.0);
    return Sky(mix(g.light, light_open, away), mix(g.seen * inv_pi, share_open, away), bounce_open * away,
        h.buried * (1.0 - away), mix(g.ambient_ground * inv_pi, 1.0 - share_open, away),
        select(0.0, g.lit_ground * inv_pi * (1.0 - away), g.lit_ground > 1e-5), select(tint_l, 27.0, away >= 1.0));
}

// All of it at once, for the checks.
fn sky_on(rel: vec3f, n: vec3f, sunward: vec3f, open: OpenSky) -> Sky {
    let h = horizon_of(rel, n);
    var s = sky_light(h, rel, n, sunward, open);
    if (s.lit > 0.0) { s.bounce += s.lit * glow_around(h.wide, h.close, rel, n); }
    return s;
}
