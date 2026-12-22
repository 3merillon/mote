// WHY: most charts have nothing in the way of the sun for any of 64 neighbouring pixels: they lie high above all it holds
// there, or beside it. So the group asks each chart once, for a box round the places its pixels show, and a pixel then asks
// only the charts that could shade one of them. The answer is the same: `may_shade` says no only where `free_in` would say 1.
// The texels of a chart from above do the same (chart-top.wgsl). Whoever uses this file declares `sun_rows`.
//
// First every thread calls `into_the_box`; after a barrier `ask_for_all`; after another one `asked_of` holds the charts.
// The box is kept as its highest ends, each way and the other way, in whole numbers that sort as the fractions do.
var<workgroup> ends : array<atomic<u32>, 6>;
var<workgroup> coarsest : atomic<u32>;      // of the ground's cells in it
var<workgroup> asked_of : atomic<u32>;      // a bit for each sun chart
fn in_order(x: f32) -> u32 { let b = bitcast<u32>(x); return select(b | 0x80000000u, ~b, (b >> 31u) == 1u); }
fn from_order(u: u32) -> f32 { return bitcast<f32>(select(~u, u & 0x7fffffffu, (u >> 31u) == 1u)); }
fn into_the_box(rel: vec3f, cell: f32) {
    for (var k = 0u; k < 3u; k++) {
        atomicMax(&ends[k], in_order(rel[k]));
        atomicMax(&ends[k + 3u], in_order(-rel[k]));
    }
    atomicMax(&coarsest, in_order(cell));
}
// One look at one chart: those of now, then those going out. Where none of the group faces the sun the box is empty.
fn ask_for_all(l: u32) {
    let top = atomicLoad(&ends[0]);
    if (l >= 2u * SUN_CHARTS || top == 0u) { return; }
    let k = l % SUN_CHARTS;
    if (((select(F.suns_held & ~F.suns_gone, F.suns_two, l >= SUN_CHARTS) >> k) & 1u) == 0u) { return; }
    let last = textureLoad(sun_rows, vec2u(2u, l), 0);
    let c = SunRow(bitcast<vec4f>(textureLoad(sun_rows, vec2u(0u, l), 0)), bitcast<vec4f>(textureLoad(sun_rows, vec2u(1u, l), 0)),
        bitcast<f32>(last.x), bitcast<f32>(last.y), last.z);
    let hi = vec3f(from_order(top), from_order(atomicLoad(&ends[1])), from_order(atomicLoad(&ends[2])));
    let lo = -vec3f(from_order(atomicLoad(&ends[3])), from_order(atomicLoad(&ends[4])), from_order(atomicLoad(&ends[5])));
    if (may_shade(c, 0.5 * (lo + hi), 0.5 * (hi - lo), from_order(atomicLoad(&coarsest)))) { atomicOr(&asked_of, 1u << k); }
}
