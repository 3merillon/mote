// WHY: choose the chart holding the local skyline. The caller declares charts.

// A chart from above is told by its level. Levels go up to 26, so one step back is enough.
fn top_of(level: u32) -> u32 { return SUN_CHARTS + select(level, level - TOP_CHARTS, level >= TOP_CHARTS); }
fn above_all() -> u32 { return min(F.charts_from + TOP_CHARTS, 27u); }

// All of them share one set of axes. So a place, or the way a surface faces, is turned into these once, and after that every
// look at a chart is one sum. Turned for each look anew, that took 0.04 ms of the shading at a standstill and 0.1 in fast flight.
// The functions below take places as seen from the eye, and ways, along these axes: to the right, up, and `z` towards the sky.
fn from_above(v: vec3f) -> vec3f { return vec3f(dot(v, F.tops_right), dot(v, F.tops_up), dot(v, F.tops_towards)); }

// All a look needs to know of its chart: `eye_on` and `top`, one row of its record.
struct TopRow { eye_on : vec3f, word : u32 }
fn top_row(k: u32) -> TopRow { return TopRow(charts[k].eye_on, charts[k].top); }
fn level_in(r: TopRow) -> u32 { return r.word & 31u; }
fn layer_in(r: TopRow) -> u32 { return (r.word >> 5u) & 31u; }

// The place on the chart: 0 to 1 over its edge, and height over the same length. A chart drawn before the axes last changed leans
// a little against them, 0.0008 radians for each five kilometres flown since. That moves nothing sideways by more than a fifth of
// a texel, but near a wide chart's rim it raises or lowers a place by up to a whole one, and is made good.
fn on_top(r: TopRow, p: vec3f) -> vec3f {
    let lean = vec2f(vec2i(vec2u(r.word << 11u, r.word)) >> vec2u(21u)) * (MOST_LEAN / 1023.0);
    let q = p + r.eye_on;
    let over_edge = bitcast<f32>((127u - level_in(r)) << 23u);
    return vec3f(q.xy, q.z + dot(lean, p.xy)) * over_edge + 0.5;
}

// Is the place outside the ball in which this chart counts, or is there none? For nearly all that is known without its record:
// the eye stands near its middle (F.tops_sure), and the place is not too far from the eye.
fn out_of_top(level: u32, p: vec3f) -> bool {
    let k = top_of(level);
    let near_ = SURE_WITHIN * half_of(level);
    if (((F.tops_sure >> (k - SUN_CHARTS)) & 1u) != 0u && dot(p, p) < near_ * near_) { return false; }
    let r = top_row(k);
    return level_in(r) != level || length(p + r.eye_on) > 0.88 * half_of(level);
}
const SURE_WITHIN = 0.679;      // of its half: 0.88 less the 0.2 that the eye may be from its middle, and a little for rounding

// A chart drawn anew comes in from the one before it over a few frames, or the colour of the shade jumped whenever a
// chart was drawn. The one before is at ALL_CHARTS + its index.
fn shown_of(k: u32) -> f32 {
    if (((F.tops_new >> (k - SUN_CHARTS)) & 1u) == 0u) { return 1.0; }
    return min(charts[k].shown, 1.0);
}
// May the one before be asked: does it hold the place? `ball`: only within its round part.
fn held_before(k: u32, at: vec3f, ball: bool) -> bool {
    let r = top_row(ALL_CHARTS + k);
    if (level_in(r) == NO_TOP) { return false; }
    let p = on_top(r, at);
    return all(p.xy >= vec2f(0.02)) && all(p.xy <= vec2f(0.98)) && (!ball || length(p - 0.5) < 0.44);
}

// Which chart is asked for a place, and how much its answer counts. `turn`: 0 for the chart of a
// level that holds the place, 1 for what stands in for it while it comes in.
struct Look { k : u32, weight : f32 }
const UNSEEN = 0xffffu;         // nothing is known from before
fn one_look(turn: u32, level: u32, share: f32, rel: vec3f, ball: bool) -> Look {
    let k = top_of(level);
    let shown = shown_of(k);
    if (turn == 0u) { return Look(k, share * shown); }
    let rest = share * (1.0 - shown);
    if (rest <= 0.0) { return Look(UNSEEN, 0.0); }
    if (held_before(k, rel, ball)) { return Look(ALL_CHARTS + k, rest); }
    if (level + 1u < above_all() && !out_of_top(level + 1u, rel)) { return Look(top_of(level + 1u), rest); }
    return Look(UNSEEN, rest);
}

// 1: so far away that what stands around does not matter.
fn far_away(rel: vec3f) -> f32 { return smoothstep(30000.0, 75000.0, max(length(rel), F.deep)); }
