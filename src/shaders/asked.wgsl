// WHY: most charts have nothing in the way of the sun for any of 64 neighbouring pixels: they lie high above all it holds
// there, or beside it. So the group asks each chart once, for a box round the places its pixels show, and a pixel then asks
// only the charts that could shade one of them. The answer is the same: `may_shade` says no only where `shut_in` would say 0. Asked are
// also the finer charts that hold a part of the box, even if they shade nothing: a coarser one must know what is left for it.
// The texels of a chart from above do the same (chart-top.wgsl).
//
// First every thread calls `into_the_box`; after a barrier `ask_for_all`; after another one `asked_of` tells the charts.
// The box is kept as its highest ends, each way and the other way, in whole numbers that sort as the fractions do.
var<workgroup> ends : array<atomic<u32>, 6>;
var<workgroup> fits : atomic<u32>;          // the first chart that holds ground as coarse as the coarsest of them shows (`fit_for`)
var<workgroup> shades : atomic<u32>;        // a bit for each sun chart: it could shade one
var<workgroup> touches : atomic<u32>;       // it holds a part of the box
var<workgroup> not_all : atomic<u32>;       // and there is a part it does not hold for sure
fn in_order(x: f32) -> u32 { let b = bitcast<u32>(x); return select(b | 0x80000000u, ~b, (b >> 31u) == 1u); }
fn from_order(u: u32) -> f32 { return bitcast<f32>(select(~u, u & 0x7fffffffu, (u >> 31u) == 1u)); }
fn into_the_box(rel: vec3f, cell: f32) {
    for (var k = 0u; k < 3u; k++) {
        atomicMax(&ends[k], in_order(rel[k]));
        atomicMax(&ends[k + 3u], in_order(-rel[k]));
    }
    atomicMax(&fits, fit_for(cell));
}

// Where a box lies on a chart, in halves of it: how far its nearest and its furthest place are from the middle, and how far on the way
// to the sun the chart holds all there is for each of its places, metres.
struct Lies { near_ : f32, far_ : f32, reach : f32 }
fn lies_on(row: SunRow, edge: f32, middle: vec3f, half_box: vec3f) -> Lies {
    let towards = cross(row.right.xyz, row.up.xyz) * (edge * row.flat_);
    let q = 2.0 * (vec3f(dot(middle, row.right.xyz), dot(middle, row.up.xyz), dot(middle, towards)) + vec3f(row.right.w, row.up.w, row.high) - 0.5);
    let round_ = 2.0 * length(half_box) / edge;
    let tall = 2.0 * dot(half_box, abs(row.up.xyz));
    let ball = length(vec3f(q.x, row.flat_ * q.y, q.z));
    let aside = length(vec2f(q.x, row.flat_ * q.y)) + round_;
    return Lies(max(ball - round_, abs(q.y) - tall), max(ball + round_, abs(q.y) + tall),
        0.5 * edge * max(0.0, sqrt(max(0.0, RIM_TO * RIM_TO - aside * aside)) - q.z - round_));
}

// One look at one chart: those of now, then those going out. Where none of the group faces the sun the box is empty.
fn ask_for_all(l: u32) {
    let top = atomicLoad(&ends[0]);
    if (l >= 2u * SUN_CHARTS || top == 0u) { return; }
    let k = l % SUN_CHARTS;
    if (((select(F.suns_held & ~F.suns_gone, F.suns_two, l >= SUN_CHARTS) >> k) & 1u) == 0u) { return; }
    // One that alone is left lies a whole round of levels below.
    let level = sun_level(k) - select(0u, SUN_CHARTS, l >= SUN_CHARTS && ((F.suns_gone >> k) & 1u) != 0u);
    let hi = vec3f(from_order(top), from_order(atomicLoad(&ends[1])), from_order(atomicLoad(&ends[2])));
    let lo = -vec3f(from_order(atomicLoad(&ends[3])), from_order(atomicLoad(&ends[4])), from_order(atomicLoad(&ends[5])));
    let middle = 0.5 * (lo + hi);
    let half_box = 0.5 * (hi - lo);
    let row = sun_row(l);
    let edge = 2.0 * half_of(level);
    let bit = 1u << k;
    let coarsest = atomicLoad(&fits);
    // Every chart holds the ground its finer ones hold, so most lie under it with some of theirs. But where the next finer one holds the
    // whole box, of a coarser one only what stands beyond all that one holds counts.
    var beyond = 0.0;
    let j = (k + SUN_CHARTS - 1u) % SUN_CHARTS;
    let fades = ((F.suns_new >> j) & 1u) != 0u;
    let two = ((F.suns_two >> j) & 1u) != 0u;
    let goes = ((F.suns_gone >> j) & 1u) != 0u;     // the one there lies a whole round of levels below
    if (level > max(F.charts_from, coarsest) && ((F.suns_held >> j) & 1u) != 0u && !goes && (two || !fades)) {
        let on = lies_on(sun_row(j), 0.5 * edge, middle, half_box);
        beyond = select(0.0, on.reach, on.far_ <= RIM_FROM);
        if (two && beyond > 0.0) {
            let was = lies_on(sun_row(SUN_CHARTS + j), 0.5 * edge, middle, half_box);
            beyond = select(0.0, min(beyond, was.reach), was.far_ <= RIM_FROM);
        }
    }
    if (may_shade(row, edge, middle, half_box, beyond)) { atomicOr(&shades, bit); }
    let on = lies_on(row, edge, middle, half_box);
    if (on.near_ < RIM_TO) { atomicOr(&touches, bit); }
    // One that comes in alone, or goes out, is not all there.
    if (on.far_ > RIM_FROM || level < coarsest || (((F.suns_new & ~F.suns_two) >> k) & 1u) != 0u || ((F.suns_gone >> k) & 1u) != 0u) { atomicOr(&not_all, bit); }
}
// The charts to ask, in line (`in_line`).
fn asked_of() -> u32 {
    rest_free = false;
    let shade = in_line(atomicLoad(&shades));
    if (shade == 0u) { return 0u; }
    let touch = in_line(atomicLoad(&touches));
    let whole_ = touch & ~in_line(atomicLoad(&not_all));
    // All that hold a part, up to the first that holds everything. If there is one, those above the last that shades need not be asked: they would
    // say that their part is free, and `rest_free` says it for them.
    rest_free = whole_ != 0u;
    return shade | (touch & (whole_ ^ (whole_ - 1u)) & select(0xffffffffu, 0xffffffffu >> countLeadingZeros(shade), rest_free));
}
