// WHY: how much of the sun a place sees, read from the charts. Whoever uses this file declares `charts`, `sun_rows`, `depths`
// and `tiles`, `level_` (a linear sampler), `nearer` (a comparing one, 'less').

const TAU = 6.2831853;

// How much of the sun's disc is free, 0 to 1. `rel` is seen from the eye, `n` is the way the ground faces there, `cell` how
// large the ground's own cells are there, metres. A chart may be a few frames older than the ground: whatever has become
// finer or coarser since lies up to a cell or two off what the chart holds, and must not shade itself.
fn sun_free(rel: vec3f, n: vec3f, cell: f32, taps: u32) -> f32 { return sun_free_of(rel, n, cell, taps, in_line(F.suns_held)); }

// The charts of the sun lie by level, round and round (`charts_from`), and one that goes out for good keeps its place while the one twenty
// levels above has none yet. Here a bit for each in line, the finest first: up to GOING of those going out, then all others.
const GOING = 12u;
fn in_line(bits: u32) -> u32 {
    let all = (1u << SUN_CHARTS) - 1u;
    let first = F.charts_from % SUN_CHARTS;
    let a = bits & F.suns_gone;
    let b = bits & ~F.suns_gone;
    let going = ((a >> first) | (a << (SUN_CHARTS - first))) & all;
    return (going >> (SUN_CHARTS - GOING)) | ((((b >> first) | (b << (SUN_CHARTS - first))) & all) << GOING);
}

// The same, asking only the charts whose bit is set in `ask`, in line. The others must be known to leave the place free (`may_shade`) and to
// hold none of it that a finer one does not, or not be there. What a frame knows of its charts stands in F, a bit for each: a number
// read from `charts` by an index costs about as much as a sample of a picture.
//
// Every chart holds all the ground in its ball, the middle in coarser cells. So of what stands close to a place the finest chart that
// holds it tells, and as far as that one does not, near its rim or while it is still coming in, the next. Added up that is always all
// of it, however far apart the charts lie. (When each left its middle to the next finer one, and was sure of a place by where it lay
// itself, half a hillside lost its shadow in the one frame in which the neighbour was drawn anew, and with the eye pulled back at full
// speed there were frames in which neither knew a mountain.) What stands further off than the finer one reaches a chart tells in full.
fn sun_free_of(rel: vec3f, n: vec3f, cell: f32, taps: u32, ask: u32) -> f32 {
    var close = 0.0;                // how much of the sun is shut out by what stands close
    var far = 0.0;                  // and by what the finer charts do not reach
    left_over = 1.0;
    reached = 0.0;
    partly = 0.0;
    var share = 0.0;                // how much shows of the chart that reaches as far as `partly`
    for (var bits = ask; bits != 0u; bits &= bits - 1u) {
        let place_ = firstTrailingBit(bits);
        let level = F.charts_from + place_ - GOING;
        let k = level % SUN_CHARTS;
        // `two`: one before it is still going out. `gone`: that one alone is left.
        let two = ((F.suns_two >> k) & 1u) != 0u;
        let gone = place_ < GOING;
        var shown = 1.0;
        if (((F.suns_new >> k) & 1u) != 0u) { shown = charts[select(k, ALL_CHARTS + k, gone)].shown; }
        // Of the place it holds; of the sun what stands close shuts out; what stands beyond all the finer ones know; and beyond those too that show in part.
        var told = vec4f(0.0);
        var reach = 1e9;
        for (var turn = select(0u, 1u, gone); turn < select(1u, 2u, two); turn++) {
            let one = shut_in(k, turn == 1u, level, rel, n, cell, taps);
            told += select(shown, 1.0 - shown, turn == 1u && !gone) * one;
            if (one.x > 0.0) { reach = min(reach, reach_here); }
        }
        close += left_over * told.y;
        // What only a chart that shows in part has told so far is told here for the rest of it. (That chart was once believed in full as soon as it
        // showed at all: with two or three coming in together, as in fast flight by a boulder, half the sun came through its shadow for some frames.)
        far = max(far + (1.0 - share) * (told.z - told.w), told.w);
        if (max(close, far) >= 0.999) { return 0.0; }
        if (told.x > 0.0) {
            if (!gone && (two || shown >= 1.0)) { reached = max(reached, reach); } else if (reach > partly) { partly = reach; share = shown; }
        }
        left_over *= 1.0 - min(told.x, 1.0);
        // The start of a handover is not worth a look at another chart. What was told stands for that rest as well, or the deepest shade let through as much
        // of the sun as is left out here, up to a line where the next chart was asked again.
        if (left_over < 0.02) { close /= 1.0 - left_over; left_over = 0.0; }
    }
    // Of a place that no chart holds for sure those near whose rims it lies tell what they know. But the rest may also lie on a chart that is known to
    // leave it free, and was not asked.
    return 1.0 - max(min(close / select(max(1.0 - left_over, 0.01), 1.0, rest_free), 1.0), min(far, 1.0));
}
var<private> left_over : f32;       // how much of the place no chart asked so far holds
var<private> reached : f32;         // how far on the way to the sun those that hold some of it know all there is, metres
var<private> partly : f32;          // and those of which only a part shows
var<private> reach_here : f32;      // and the drawing asked last
var<private> rest_free = false;     // set by `asked_of`: what the charts asked do not hold, others do, and nothing shades it there

// How surely a chart holds all that stands close to a place `r` halves from its middle, 0 to 1.
fn sure_of(r: f32) -> f32 { return 1.0 - smoothstep(RIM_FROM, RIM_TO, r); }

// `k`: a chart of the sun, or with SUN_CHARTS added the one before it.
fn sun_row(k: u32) -> SunRow {
    let last = textureLoad(sun_rows, vec2u(2u, k), 0);
    return SunRow(bitcast<vec4f>(textureLoad(sun_rows, vec2u(0u, k), 0)), bitcast<vec4f>(textureLoad(sun_rows, vec2u(1u, k), 0)),
        last.x, bitcast<f32>(last.y), bitcast<f32>(last.z), last.w);
}
// The level of a chart of the sun, known without its record: they are kept by level, round and round.
fn sun_level(k: u32) -> u32 {
    let first = F.charts_from % SUN_CHARTS;
    return F.charts_from + k - first + select(0u, SUN_CHARTS, k < first);
}

// Can this chart shut out any light in a box round `middle` that reaches `half_box` each way, metres? A no is certain; a yes
// may be wrong. What `shut_in` answers with 0 for every place in the box is answered here for all of them: off the chart, or
// nothing on its tiles higher than the lowest place, or not by `beyond`, metres. `edge`: of the chart, metres.
fn may_shade(c: SunRow, edge: f32, middle: vec3f, half_box: vec3f, beyond: f32) -> bool {
    let right = c.right.xyz;
    let up = c.up.xyz;
    let towards = cross(right, up) * (edge * c.flat_);
    let p = vec3f(dot(middle, right), dot(middle, up), dot(middle, towards)) + vec3f(c.right.w, c.up.w, c.high);
    // And a little for rounding: a place is good to about a millionth of a chart.
    let r = vec3f(dot(half_box, abs(right)), dot(half_box, abs(up)), dot(half_box, abs(towards))) + 2e-6;
    // And the way shadows have moved on it since it was drawn.
    let moved = drifted(unpack2x16snorm(c.drift) * DRIFT_UNIT, 1.0);
    let lo = p - r + vec3f(min(moved, vec2f(0.0)), beyond / edge);
    let hi = p + r + vec3f(max(moved, vec2f(0.0)), 0.0);
    if (any(hi.xy < vec2f(0.0)) || any(lo.xy > vec2f(1.0)) || lo.z >= 1.0) { return false; }
    let tiles_ = i32(SUN_SIZE / TILE);
    let a = clamp(vec2i(floor(lo.xy * f32(tiles_))), vec2i(0), vec2i(tiles_ - 1));
    let b = clamp(vec2i(floor(hi.xy * f32(tiles_))), vec2i(0), vec2i(tiles_ - 1));
    if (any(b - a > vec2i(2))) { return true; }
    let low = max(lo.z, 0.00005) - 0.5;
    for (var y = a.y; y <= b.y; y++) {
        for (var x = a.x; x <= b.x; x++) {
            if (textureLoad(tiles, vec2i(x, y), c.layer, 0).x > low) { return true; }
        }
    }
    return false;
}

// The level of the smallest chart that holds bricks with cells this large.
fn fit_for(cell: f32) -> u32 { return u32(max(0, i32(ceil(log2(max(F.radius * cell * f32(SUN_SIZE) / (96.0 * FIRST_HALF), 1.0)))))); }

// One of the card's own compares: over the four texels round a place at once.
fn tap(at: vec2f, layer: u32, z: f32) -> f32 { return textureSampleCompareLevel(depths, nearer, at, layer, z); }

// A shadow looked up over 4 x 4 texels with the weights of a cubic B-spline, from four compares. Two texels alone left a kink
// at every texel's edge, and far shadows showed the squares. All four are asked for before any is waited for.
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
    let zx = (vec2f(uv0.x, uv1.x) - uv.x) * lean.x;
    let zy = (vec2f(uv0.y, uv1.y) - uv.y) * lean.y + z_tap;
    let z = max(vec4f(zx, zx) + vec4f(zy.xx, zy.yy), vec4f(z_cut));
    let c = vec4f(tap(uv0, layer, z.x), tap(vec2f(uv1.x, uv0.y), layer, z.y), tap(vec2f(uv0.x, uv1.y), layer, z.z), tap(uv1, layer, z.w));
    return dot(c, vec4f(g0.x, g1.x, g0.x, g1.x) * vec4f(g0.yy, g1.yy));
}

// How far a place lies from the middle of a chart, in halves of it: of the ball it holds, and of the strip that shows on it.
fn from_middle_of(q: vec3f, flat_: f32) -> f32 { return max(length(vec3f(q.x, flat_ * q.y, q.z)), abs(q.y)); }

// Precomputed 3-tap Vogel disc for `taps == 3u` (used in chart-top.wgsl): avoids 3 cos/sin/sqrt per texel.
const VOGEL_3 = array<vec3f, 3>(
    vec3f(0.4082483, 0.0000000, 0.4082483),
    vec3f(-0.5214011, 0.4776414, 0.7071068),
    vec3f(0.0798026, -0.9093764, 0.9128709),
);
const ROUND = array<vec3f, 8>(          // which way, and how far out, a share of the reach
    vec3f(1.0000000, 0.0000000, 0.3429972),
    vec3f(-0.7373667, 0.6754927, 0.4850713),
    vec3f(0.0874193, -0.9961716, 0.5940885),
    vec3f(0.6084466, 0.7935949, 0.6859943),
    vec3f(-0.9847157, -0.1741692, 0.7669650),
    vec3f(0.8437466, -0.5367417, 0.8401681),
    vec3f(-0.2595856, 0.9657201, 0.9074852),
    vec3f(-0.4609271, -0.8874380, 0.9701425),
);
// And sixteen more for an edge more than a few texels wide: eight alone lie so far apart there that the edge showed eight times, faintly, beside itself.
const WIDER = array<vec3f, 16>(
    vec3f(0.4535961, 0.8912074, 0.1767767),
    vec3f(-0.9364696, -0.3507488, 0.3061862),
    vec3f(0.9274509, -0.3739449, 0.3952847),
    vec3f(-0.4312773, 0.9022194, 0.4677072),
    vec3f(-0.2914300, -0.9565922, 0.5303301),
    vec3f(0.8610601, 0.5085032, 0.5863020),
    vec3f(-0.9784079, 0.2066833, 0.6373774),
    vec3f(0.5818349, -0.8133069, 0.6846532),
    vec3f(0.1203539, 0.9927310, 0.7288690),
    vec3f(-0.7593254, -0.6507111, 0.7705518),
    vec3f(0.9994519, -0.0331029, 0.8100926),
    vec3f(-0.7146041, 0.6995291, 0.8477912),
    vec3f(0.0544017, -0.9985191, 0.8838835),
    vec3f(0.6343759, 0.7730247, 0.9185587),
    vec3f(-0.9899397, -0.1414896, 0.9519716),
    vec3f(0.8255256, -0.5643646, 0.9842510),
);
// `tall`: how many times as many texels it goes up as to the side. `lift`: how high something must stand to count, for each step it lies off.
fn round_at(i: u32, at: vec2f, reach: f32, tall: f32) -> vec2f { return at + vec2f(ROUND[i].x, ROUND[i].y * tall) * (ROUND[i].z * reach); }
fn round_tap(i: u32, at: vec2f, layer: u32, z: f32, lean: vec2f, z_cut: f32, reach: f32, tall: f32, most: f32, lift: f32) -> f32 {
    return ring_tap(ROUND[i], at, layer, z, lean, z_cut, reach, tall, most, lift);
}
fn ring_tap(one: vec3f, at: vec2f, layer: u32, z: f32, lean: vec2f, z_cut: f32, reach: f32, tall: f32, most: f32, lift: f32) -> f32 {
    let r = one.z * reach;
    let way = vec2f(one.x, one.y * tall);
    return tap(at + way * r, layer, max(z + max(dot(way, lean) * min(r, most), lift * r), z_cut));
}

// How high what shades a place stands over it, on the average of the four texels round it, each by how near it lies: by whole texels the
// width of a mountain's edge jumped from one to the next, and lines ran over the plain straight towards the sun. 0: nothing there does.
fn right_over(at: vec2f, layer: u32, z: f32) -> f32 {
    let p = at * f32(SUN_SIZE) - 0.5;
    let b = vec2i(floor(p));
    let f = p - floor(p);
    let v = vec4f(textureLoad(depths, b, layer, 0), textureLoad(depths, b + vec2i(1, 0), layer, 0),
        textureLoad(depths, b + vec2i(0, 1), layer, 0), textureLoad(depths, b + vec2i(1, 1), layer, 0)) - z;
    let by = vec4f(1.0 - f.x, f.x, 1.0 - f.x, f.x) * vec4f(1.0 - f.yy, f.yy) * vec4f(v > vec4f(0.0));
    return dot(v, by) / max(dot(by, vec4f(1.0)), 1e-4);
}

// How high over a place at height `z` stands what shades it, while the sun is off the one its chart was drawn for by `drift`: looked
// for at three places between here and where something `most` high throws its shadow from. 0: nothing there does.
//
// Moved by the height of the highest thing about, the shadow of a low stone goes as far as that of the cliff behind it: with an hour
// dragged by in a second 1 to 2 of 100 places were off by more than a quarter, and most of what jumped jumped for that. But that
// height changes evenly, while this one goes from texel to texel. So while only the day goes by, and shadows move by a texel or
// two between two drawings, they go by the highest thing about: that is the calmer of the two.
fn caster(at: vec2f, layer: u32, z: f32, drift: vec2f, most: f32) -> f32 {
    let size = f32(SUN_SIZE);
    let gone = drift * (most * size);                   // texels
    let far = length(gone);
    if (far < 0.25) { return most; }
    var best = 0.0;
    for (var j = 0u; j < 3u; j++) {
        let t = 0.5 * f32(j);
        let b = vec2i(floor(at * size + gone * t - 0.5));
        let v = vec4f(textureLoad(depths, b, layer, 0), textureLoad(depths, b + vec2i(1, 0), layer, 0),
            textureLoad(depths, b + vec2i(0, 1), layer, 0), textureLoad(depths, b + vec2i(1, 1), layer, 0)) - z;
        // What stands there throws its shadow here, give or take two texels.
        let fits = select(vec4f(0.0), v, (v > vec4f(1.0 / size)) & (abs(v / most - t) * far <= vec4f(2.0)));
        best = max(best, max(max(fits.x, fits.y), max(fits.z, fits.w)));
    }
    return best;
}

// How far a shadow has moved on a chart since that was drawn, by how high over the place stands what throws it.
fn drifted(drift: vec2f, over: f32) -> vec2f { return clamp(drift * over, vec2f(-12.0 / f32(SUN_SIZE)), vec2f(12.0 / f32(SUN_SIZE))); }

// What one chart of a known level tells of a place, or the one before it (`was`): how surely it holds what stands close, how much of the
// sun that shuts out, by as much as it is sure, and how much what stands beyond all the finer ones hold, without those that show in part and with
// them. Lengths are shares of its edge.
fn shut_in(k: u32, was: bool, level: u32, rel: vec3f, n: vec3f, cell: f32, taps: u32) -> vec4f {
    let c = sun_row(select(k, SUN_CHARTS + k, was));
    let edge = 2.0 * half_of(level);
    let towards = cross(c.right.xyz, c.up.xyz) * (edge * c.flat_);
    let base = vec3f(dot(rel, c.right.xyz), dot(rel, c.up.xyz), dot(rel, towards)) + vec3f(c.right.w, c.up.w, c.high);
    if (any(base.xy < vec2f(0.0)) || any(base.xy > vec2f(1.0))) { return vec4f(0.0); }
    // Ground too coarse for a chart lies in none before the first whose texels are wide enough for it (chart-cut.wgsl).
    let q0 = 2.0 * base - 1.0;
    let r = from_middle_of(q0, c.flat_);
    let fits = level >= fit_for(cell);
    let sure = select(0.0, sure_of(r), fits);
    let close = left_over > 0.0 && (sure > 0.0 || !fits);
    if (!close && r >= RIM_TO) { return vec4f(0.0); }
    let q_xy = vec2f(q0.x, c.flat_ * q0.y);
    reach_here = 0.5 * edge * max(0.0, sqrt(max(0.0, RIM_TO * RIM_TO - dot(q_xy, q_xy))) - q0.z);
    // A little off the ground, or it would shade itself: by a texel or so, in the charts that tell what stands close. One in whose middle
    // the place lies only tells what stands far off: lifted by the texels of that one, a stone rose out of the thin end of a hill's shadow
    // and shone.
    let own = select(smoothstep(0.35 * 0.25 * OVERLAP, 0.95 * 0.25 * OVERLAP, 0.5 * r), 1.0, close);
    // Straight towards the sun, and the further the more the light grazes the ground. A second look from a point moved off along
    // the ground's normal took as long again and brought the shadows no nearer to those of charts twice as fine.
    let facing = vec3f(dot(n, c.right.xyz), c.flat_ * dot(n, c.up.xyz), dot(n, towards)) * edge;
    // By the width of a texel the way the ground falls off.
    let wide = length(vec3f(facing.x, c.flat_ * facing.y, 1e-3)) / length(vec3f(facing.xy, 1e-3));
    let z = max(base.z + own * max(wide * SUN_BIAS / f32(SUN_SIZE), OWN_CELLS * cell / edge) / max(facing.z, GRAZING), 0.00005);
    if (z >= 1.0) { return vec4f(sure, 0.0, 0.0, 0.0); }
    // The highest and the lowest of the tile it lies in and of those beside it (`z - 0.5` in rgba16float).
    let tile_xy = floor(base.xy * f32(SUN_SIZE / TILE));
    var near_ = textureLoad(tiles, vec2i(tile_xy), c.layer, 0);
    let z_rel = z - 0.5;
    let high = textureSampleLevel(tiles, level_, base.xy, c.layer, 0.0).x;
    // While the sun moves on, what throws its shadow here may stand further off than those tiles tell: it is looked for that way too. (Not so
    // `high`, by which shadows are moved: taken from both places it changed as the drift grew, and shadows swayed while the day went by.)
    let drift = unpack2x16snorm(c.drift) * DRIFT_UNIT;
    if (c.drift != 0u) {
        let there = clamp(base.xy + drifted(drift, 1.0 - z), vec2f(0.0), vec2f(0.9999));
        let others = textureLoad(tiles, vec2i(there * f32(SUN_SIZE / TILE)), c.layer, 0);
        near_ = vec4f(max(near_.x, others.x), min(near_.y, others.y), near_.zw);
    }
    if (near_.x <= z_rel) { return vec4f(sure, 0.0, 0.0, 0.0); }
    // What stands close to a place that finer charts hold is theirs to tell, at twice the detail: here only what stands beyond all they
    // hold may shut the light out.
    let beyond = reached / edge;
    if (!close && near_.x <= z_rel + beyond) { return vec4f(sure, 0.0, 0.0, 0.0); }
    // Where a finer chart holds a part of the place already both must be told apart: what stands close, for the rest of it, and what
    // stands beyond that one, for all of it. Few places have anything so high about them that it takes the second look.
    let at = OnChart(c.layer, drift, c.drift != 0u, level, base.xy, tile_xy, z, high + 0.5, -own * facing.xy * vec2f(1.0, c.flat_) / max(facing.z, GRAZING), c.flat_, near_, taps);
    var shut = 0.0;
    var further = 0.0;
    if (close) { shut = shut_over(at, z); }
    if (sure <= 0.0 && close) { return vec4f(0.0, 0.0, shut, shut); }           // none of it is this one's, but what it shuts out is shut out
    if (!close || (left_over < 1.0 && shut > 0.0 && near_.x > z_rel + beyond)) { further = shut; if (!close || beyond > 0.0) { further = shut_over(at, z + beyond); } }
    var furthest = further;
    if (partly > reached && further > 0.0) { furthest = shut_over(at, z + partly / edge); }
    return vec4f(sure, sure * shut, further, furthest);
}

// A place on one chart. `high`: the highest thing about, `lean`: how much higher the ground is a chart's edge further, `near_`: of its tile.
struct OnChart {
    layer : u32, drift : vec2f, drifts : bool, level : u32, at : vec2f, tile : vec2f, z : f32, high : f32, lean : vec2f, flat_ : f32, near_ : vec4f, taps : u32,
}

// How wide the edge of a shadow is, a share of how high over it stands what throws it (`high`, metres). The sun is half a degree wide. With
// that alone the shadows of mountains lay on the plain as if cut out, seen from high up: so the further off, the softer.
fn blur_of(high: f32) -> f32 { return SUN_WIDTH * (1.0 + F.softer * high / (high + SOFT_FROM)); }

// How much of the sun is shut out by what stands higher than `z_cut`.
fn shut_over(l: OnChart, z_cut: f32) -> f32 {
    let z = l.z;
    let z_rel = z - 0.5;
    if (l.near_.x <= z_cut - 0.5) { return 0.0; }
    if (l.near_.y > z_cut - 0.5 + 0.001) { return 1.0; }
    // The sun has moved since the chart was drawn, and shadows with it, the further the higher over the place stands what throws them.
    let drift = l.drift;
    var over = max(0.0, l.high - z);
    if (F.sun_quick > 0.0 && l.drifts) { over = mix(over, caster(l.at, l.layer, z, drift, over), F.sun_quick); }
    let middle = l.at + drifted(drift, over);
    let edge = 2.0 * half_of(l.level);
    let most_blur = blur_of(max(0.0, l.high - z) * edge);
    let solar_r = clamp(most_blur * max(0.0, l.high - z) * f32(SUN_SIZE), 0.0, MOST_REACH);
    let reach_px = max(solar_r, 1.58);
    let reach = reach_px / f32(SUN_SIZE);
    let max_lean_r = select(1.5, 9.0, l.level > 10u) / f32(SUN_SIZE);
    // The sun is round, and the texels are not. As far up and down as the tiles about were looked at, and no further.
    let tall = min(1.0 / l.flat_, max(MOST_REACH / reach_px, 1.0));

    // 4-bound local-tile early-out when the entire PCF kernel (after drift) stays strictly inside the center 8x8 tile.
    let pad = max(reach_px * vec2f(1.0, tall) + 0.51, vec2f(2.5));
    let in_tile = middle * f32(SUN_SIZE) - l.tile * f32(TILE);
    if (all(in_tile >= pad) && all(in_tile <= f32(TILE) - pad)) {
        let z_cut_rel = z_cut - 0.5;
        if (l.near_.z <= z_cut_rel) { return 0.0; }
        let lean_pad = max(min(reach, max_lean_r), 2.15 / f32(SUN_SIZE)) * length(vec2f(l.lean.x, l.lean.y * tall));
        if (l.near_.w > max(z_rel + lean_pad, z_cut_rel) + 0.001) { return 1.0; }
    }

    if (l.taps < 12u) {
        var s_fast = 0.0;
        if (l.taps == 3u) {
            for (var i = 0u; i < 3u; i++) {
                let d = VOGEL_3[i];
                let b_reach = min(reach, max_lean_r * d.z);
                s_fast += tap(middle + d.xy * vec2f(reach, reach * tall), l.layer, max(z + dot(d.xy * vec2f(1.0, tall), l.lean) * b_reach, z_cut));
            }
            return s_fast * (1.0 / 3.0);
        }
        for (var i = 0u; i < l.taps; i++) {
            let turn = f32(i) * 2.39996;
            let off = vec2f(cos(turn), sin(turn)) * (reach * sqrt((f32(i) + 0.5) / f32(l.taps)));
            let b_off = off / max(1.0, length(off) / max_lean_r);
            s_fast += tap(middle + off * vec2f(1.0, tall), l.layer, max(z + dot(b_off * vec2f(1.0, tall), l.lean), z_cut));
        }
        return s_fast / f32(l.taps);
    }

    // A smooth look-up over 4 x 4 texels (four compares), and round it a ring of eight for the width of the sun: the edge of a shadow is as
    // wide as what throws it stands far off. The highest thing about says how wide at most. Where that is little the ring is not asked, and
    // nor is most of it in open light and deep shadow: its outer three say that all is one.
    var shut = cubic_shut(middle, l.layer, z, l.lean, z_cut);
    let ring_from = RING_FROM / tall;       // to the right the smooth look-up is wide enough for longer than up and down
    if (solar_r > ring_from) {
        // Beside a shadow only what stands high enough counts, each as far off as its own edge is wide: of a mountain, not of the ridge at hand.
        let beside = shut <= 0.0;
        var lift = select(0.0, 1.0 / most_blur, beside);
        let a = round_tap(7u, middle, l.layer, z, l.lean, z_cut, reach, tall, max_lean_r, lift);
        let b = round_tap(6u, middle, l.layer, z, l.lean, z_cut, reach, tall, max_lean_r, lift);
        let c = round_tap(5u, middle, l.layer, z, l.lean, z_cut, reach, tall, max_lean_r, lift);
        if (beside && a + b + c <= 0.0) { return 0.0; }
        if (shut >= 1.0 - 1e-5 && a + b + c >= 3.0 - 1e-5) { return 1.0; }
        // The edge is as wide as what throws it makes it: what stands right over the place, or beside a shadow what those three met. With the
        // width of the highest thing about, every hollow behind a low ridge lay in half a light, more so on each larger chart, and filled with
        // sun while the eye drew back; and beside the shadow of that ridge the light began with a step.
        var over_cut = 0.0;
        if (beside) {
            if (a > 0.0) { over_cut = right_over(round_at(7u, middle, reach, tall), l.layer, z_cut); }
            if (b > 0.0) { over_cut = max(over_cut, right_over(round_at(6u, middle, reach, tall), l.layer, z_cut)); }
            if (c > 0.0) { over_cut = max(over_cut, right_over(round_at(5u, middle, reach, tall), l.layer, z_cut)); }
        } else {
            over_cut = right_over(middle, l.layer, z_cut);
        }
        var width = solar_r;
        if (over_cut > 0.0) {
            let stands = over_cut + z_cut - z;
            width = min(width, blur_of(stands * edge) * stands * f32(SUN_SIZE));
        } else {
            lift = 1.0 / most_blur;
        }
        if (width > ring_from) {
            let wide = width / f32(SUN_SIZE);
            var ring = 0.0;
            for (var i = 0u; i < 8u; i++) { ring += round_tap(i, middle, l.layer, z, l.lean, z_cut, wide, tall, max_lean_r, lift); }
            ring *= 0.125;
            let many = smoothstep(2.0, 3.5, width);
            if (many > 0.0) {
                var more = 0.0;
                for (var i = 0u; i < 16u; i++) { more += ring_tap(WIDER[i], middle, l.layer, z, l.lean, z_cut, wide, tall, max_lean_r, lift); }
                ring = mix(ring, (8.0 * ring + more) / 24.0, many);
            }
            shut = mix(shut, ring, 0.90 * smoothstep(ring_from, 2.2 / tall, width));
        }
    }
    return shut;
}

const MOST_REACH = 9.6;     // texels
const SOFT_FROM = 1000.0;   // metres: so high over its edge stands what throws a shadow half as much softer as can be
const RING_FROM = 0.8;      // texels: with an edge no wider than this the smooth look-up alone is wide enough
const SUN_BIAS = 1.6;       // texels. With 2.0 the picture on the whole lies nearer to charts twice as fine, but four times as many light spots stand in shadows
// The flattest the light may lie on the ground, as the sine of its angle, where a place is held off its own shadow. The margin and the
// slope under the soft edge grow as one over it. Without a limit they came to 1 km on the chart of 16 m a texel: a ridge 700 m off threw
// no shadow into the hollow behind it, and snow, which gleams at such angles, shone there as soon as the eye was far enough for that chart.
const GRAZING = 0.15;
const RIM_FROM = 0.35;      // of a chart's half: from here towards its rim the next chart takes over. Beside a pebble two charts differ by a
                            // texel of half-shade: the longer they share, the less that shows in fast flight
const RIM_TO = HELD;
const OWN_CELLS = 2.5;      // and at least this many of the ground's own spacings

const S2_WAY = 0.70710678;
const WAYS = array<vec2f, 8>(
    vec2f(1.0, 0.0), vec2f(S2_WAY, S2_WAY), vec2f(0.0, 1.0), vec2f(-S2_WAY, S2_WAY),
    vec2f(-1.0, 0.0), vec2f(-S2_WAY, -S2_WAY), vec2f(0.0, -1.0), vec2f(S2_WAY, -S2_WAY)
);

// Eight ways round, on a chart.
fn way_of(i: u32) -> vec2f { return WAYS[i & 7u]; }
