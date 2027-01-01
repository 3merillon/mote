//! uses field edits curve forest stones rock-levels blocks bands rocks scree lichen pans gravel cover turf skin layers ruins wood firm strata rings cuts spares prints
// WHY: turns a brick's field into splats. Every cell the surface passes through gives one splat, pulled
// onto the surface. Normal and colour are worked out here, once, and so is the look of the parent at the same
// spot: a new splat starts out as a piece of its parent and slides from there to itself.
//
// In three steps. `cells` finds the cells of a brick and takes room for their splats. `splats` makes them, 64 at a time: each
// chunk has 64 threads of its own. `page` sums the brick up. In one step it took a sixth longer: the 256 threads of a brick made
// its splats in two rounds, few bricks have enough for the second, and all of them held the room that one splat needs while
// they looked for cells.

// The chunks to fill: which job, which of its chunks (from bit 12), how many splats (from bit 16); and where it lies.
// Those of bricks that somebody has dug in lie there from the end on, for a program of their own: what the ground is like inside is a third of `splats`, and every first visit waited for it.
struct Waiting { x : atomic<u32>, y : u32, z : u32, count : atomic<u32> }
struct Queue { turns : array<Waiting, 2>, list : array<vec2u> }
struct WaitingRead { x : u32, y : u32, z : u32, count : u32 }
struct QueueRead { turns : array<WaitingRead, 2>, list : array<vec2u> }
override DUG : bool = false;
const AT_ONCE = 4u;             // chunks a group of `splats` fills

@group(0) @binding(0) var<storage, read> lists : array<List>;          // each brick's job, and the stones that touch it
@group(0) @binding(1) var<storage, read> field : array<u32>;      // halves, two to a word
@group(0) @binding(2) var<storage, read_write> pages : array<Page>;
@group(0) @binding(3) var<storage, read_write> place : array<u32>;     // and the parent's look, from elder_from(F). `cells` leaves each splat's cell in it
@group(0) @binding(4) var<storage, read_write> look : array<vec2u>;
@group(0) @binding(5) var<storage, read_write> table : array<u32>;     // the page of each chunk, the chunks of each page, its solid blocks
@group(0) @binding(6) var<storage, read_write> nodes : array<Node>;
@group(0) @binding(7) var<storage, read_write> control : Control;
@group(0) @binding(8) var<uniform> F : Frame;
@group(0) @binding(11) var<uniform> R : Rocks;
@group(0) @binding(9) var<storage, read_write> made : array<Made>;
@group(0) @binding(10) var<storage, read_write> queue : Queue;
@group(0) @binding(10) var<storage, read> turns : QueueRead;           // the same, for `splats`, which is dispatched from it

const POINTS = 17u;
const ONE_MISSING = 1.46;       // so many times as wide a splat has to be to cover the cell next to its own
const MOST   = PER_PAGE * CHUNK;
const FULL   = 512u;            // cells: a brick with more of them does without those that show next to nothing
const SLIVER = 0.15;            // of a cell's face: what those hold of the surface at most
const BAND   = 1.35;            // cells: all finer octaves together move the surface at most 0.75 in
const STANDS = 1.75;            // and out, with the stones still to come, which are half as large there
const STANDS_BROKEN = 2.8;      // and where rock is broken: each level may set a block that far forward (`in_all`, blocks.wgsl), and beds and loose stones go on top of it. With 1.75 a flight at 60 m/s saw through a thousand
                                // pixels of six million, square pieces of ledges that nobody had made; now through some twenty a million
const CUTS_IN = 2.2;            // and that far in where the next level makes the walls and benches of a mountainside or the low ones of hills, which moves the ground by three of its own cells (`most` of a `Layout`, bands.wgsl)
const SINK   = 1.3;             // cells: the hull stays this far below smooth ground, so it never shows,
const SINK_BROKEN = 1.65;       // and deeper behind broken rock and strata benches (`MOVES` and `Layout.most` in child cells are half as many parent cells)
const SINK_BANDED = 1.90;
const CLOSE  = 0.1;             // cells: a pull shorter than this ends on the surface. A place is kept in steps of 1/16
const CLOSE_THERE = 0.25;       // and on the parent's, whose cells are twice as large
const FROM_AFAR = 8u;           // below this level cells are kilometres, and the snow line lies within a part of one
const CLOSE_AFAR = 0.01;

fn weight(base: u32, c: vec3u) -> f32 { let o = base + c.x + SIDE * (c.y + SIDE * c.z); return half_at(field[o >> 1u], o); }

// The surface as it is drawn at a level: the ground, or a stone that stands out of it. `on` is that stone. Most stones of a brick lie
// nowhere near, so only those of `some` are asked, the bits of the block that p lies in, and those past the 32nd, of which there
// are seldom any. The others would be passed over here.
struct Surface { field : vec4f, on : i32 }
const STONE_REACH = 3.0;
fn with_stones(list: u32, some: u32, near: u32, land: vec4f, p: vec3f, level: u32) -> Surface {
    var r = Surface(land, -1);
    let cut = lists[list].worked != 0u;
    var bits = some;
    var next = 32u;
    while (bits != 0u || next < near) {
        var k = next;
        if (bits != 0u) { k = firstTrailingBit(bits); bits &= bits - 1u; } else { next++; }
        let size = lists[list].stones[k].size;
        if (size > level || size + SWALLOWED <= level) { continue; }
        let off = p - lists[list].stones[k].at;
        let bound = lists[list].stones[k].bound;
        let most = min(bound + STONE_REACH, stone_within(bound, r.field.w));
        if (most <= 0.0 || dot(off, off) > most * most) { continue; }
        let d = stone_at(lists[list].stones[k], p);
        if (d.w >= r.field.w) { continue; }
        var there = Surface(d, i32(k));
        if (DUG) { if (cut) { there = trimmed(list, size, there, p, level); } }
        if (there.field.w < r.field.w) { r = there; }
    }
    return r;
}
// What is left of a stone of that size where somebody has dug: spares.wgsl, and here with the way out as well. The ground has it all already.
fn trimmed(list: u32, size: u32, whole: Surface, p: vec3f, level: u32) -> Surface {
    var r = whole;
    let own = lists[list].job.level;
    let h = cell_size(own);
    let corner = corner_of(lists[list].job.at, own);
    for (var k = 0u; k < lists[list].shape_count; k++) {
        let s = lists[list].shapes[k];
        if (first_of(s) > level || !stone_heeds(s, size, whole.field.w, r.field.w)) { continue; }
        let off = from_end(s, corner) + p * h;
        let d = worked_from(s, off, level) / h;
        let now = stone_after(s, size, whole.field.w, r.field.w, d);
        if (now == r.field.w) { continue; }
        if (now == whole.field.w) { r = whole; continue; }
        let axis = axis_from(s, off);
        r = Surface(vec4f(axis.xyz * (select(-1.0, 1.0, now == d) * turned(s) / max(length(axis.xyz), 1e-6)), now), -1);
    }
    return r;
}
// The bits of the stones that reach a block, or `margin` beyond it: of the near ones, or of the far.
fn stones_near(list: u32, far: bool, block: vec3u, margin: f32) -> u32 {
    let low = vec3f(block * 4u) - margin;
    let high = vec3f(block * 4u + 4u) + margin;
    let count = select(lists[list].near, lists[list].far, far);
    var bits = 0u;
    for (var k = 0u; k < min(count, 32u); k++) {
        let i = select(k, ROOM_ - 1u - k, far);
        let at = lists[list].stones[i].at;
        let bound = lists[list].stones[i].bound;
        let most = max(bound + STONE_REACH, 1.23 * bound) + 0.01;       // `with_stones` and `skin` look no further
        let gap = at - clamp(at, low, high);
        if (dot(gap, gap) <= most * most) { bits |= 1u << k; }
    }
    return bits;
}
// Two levels side by side seldom agree to the point about where the ground ends. Where the finer one has it beyond their border and the coarser one on its own side, neither of them has any of it, and there one looked
// into the ground: a slit on a slope, and all of a wall that runs along the border. So where levels can differ by more than splats overlap a brick closes its own rim: the rock in its border faces, down to `RIM_DEEP` cells,
// gives splats as well. Beside a brick of its own level they lie in the ground, and nobody sees them. Only where the ground runs along the border more than across it: a step across is no higher than a splat is wide, and
// the hull says that it is there. `rims`: does this brick need them?
const RIM_DEEP = 2.0;
const RIM_FROM = 0.08;          // cells: what lies less deep the surface's own splats cover
const RIM_ALONG = 0.15;         // the least square of the cosine between the way out of the ground and that out of the brick
const DISC = 1.3;               // cells, a little more than a splat is wide: so far from the surface one may face any way, and nearer to it it has to lie as the ground does, or its edge looks out
fn rims(job: Job, moves: f32) -> bool { return moves > 0.0 || (WORLD_TREE && job.level >= 6u && job.level <= WOOD_TO && near_tree_grid(corner_of(job.at, job.level))); }
fn is_rim(corners: vec4f) -> bool { let most = max(max(corners.x, corners.y), max(corners.z, corners.w)); return most < -RIM_FROM && most > -RIM_DEEP; }
// Which way a splat of the rim faces: out of the brick, as far as the ground over it allows. `n`: the way out of the ground, `deep`: cells under it.
fn rim_faces(n: vec3f, out: vec3f, deep: f32) -> vec3f {
    let up = select(n, -n, dot(n, out) < 0.0);
    let c = min(dot(up, out), 1.0);
    let most = clamp(deep / DISC, 0.0, 1.0);
    if (1.0 - c * c <= most * most) { return out; }
    return normalize(up * sqrt(1.0 - most * most) + most * normalize(out - c * up));
}
// How far a place lies within the reach of a great hole or heap (`Frame.sinks`), 0 to 1: so far the ground round it sinks.
const SINKS_TO = vec2f(1.8, 2.4);      // of its radius
fn by_great(way: vec3f) -> f32 {
    var most = 0.0;
    for (var k = 0u; k < min(F.sink_count, MOST_SINKS); k++) {
        let ball = F.sinks[k];
        most = max(most, 1.0 - smoothstep(SINKS_TO.x, SINKS_TO.y, distance(ball.xyz, way * RADIUS * 0.001) / ball.w));
    }
    return most;
}
// For `Page.owner`. `p`: kilometres from the middle of the world. The first cells of a great shape carry the ground with them for a good way beyond its edge, into bricks that it does not touch. Those
// must go by the same rule: in the gap between two heaps the ground was white but for some squares, which took it for the land it had been.
fn remade_in(list: u32, p: vec3f) -> u32 {
    var most = 0.0;
    for (var k = 0u; k < min(F.sink_count, MOST_SINKS); k++) { if (distance(F.sinks[k].xyz, p) < SINKS_TO.x * F.sinks[k].w) { most = max(most, 1000.0 * F.sinks[k].w); } }
    if (lists[list].shape_count == 0u && most == 0.0) { return 0u; }
    for (var k = 0u; k < lists[list].shape_count; k++) { most = max(most, max(lists[list].shapes[k].radius, lists[list].shapes[k].end)); }
    return remade_word(SAGS * most / REMADE_FROM.x);
}
fn block_of(c: vec3u) -> u32 { let b = min(c >> vec3u(2u), vec3u(3u)); return b.x + 4u * (b.y + 4u * b.z); }

// The parent's surface, in cells of the child. Beyond the parent's edge it goes straight on.
fn elder_at(list: u32, some: u32, near: u32, job: Job, p: vec3f) -> Surface {
    let q = vec3f(vec3u(job.octant & 1u, (job.octant >> 1u) & 1u, (job.octant >> 2u) & 1u)) * 16.0 + p;
    let c = clamp(q, vec3f(0.0), vec3f(31.998));
    let v = curve_at(job.source * STRIDE, c * 0.5);
    return with_stones(list, some, near, vec4f(v.xyz, 2.0 * v.w + dot(v.xyz, q - c)), p, job.level - 1u);
}

// Where a brick is small beside a wave, its corners say enough for all splats between.
fn share_of(p: vec3f, c: u32) -> f32 {
    let w = select(1.0 - p / 16.0, p / 16.0, (vec3u(c, c >> 1u, c >> 2u) & vec3u(1u)) == vec3u(1u));
    return w.x * w.y * w.z;
}
// All waves a splat asks for go through a few loops, with `noise_in` once in each. Written out at the thirty places that want one, waves and what they were
// asked for twice over were half of this program, and a first visit waits for it to be compiled.
//
// Those of the land that are not long beside a large brick: of `WIDE` the first five and the last two, or the four of the kind of rock. `kind`: the longest of
// those alone, for cells that show no other (`kind_seen`).
struct Far { a : vec4f, b : vec3f, kind : f32 }
fn far_waves(spot: Spot, level: u32) -> Far {
    var r = Far(vec4f(0.0), vec3f(0.0), 0.0);
    if (level >= KINDS_SMOOTH) { return r; }
    let kinds = level >= LAND_SMOOTH;
    for (var k = 0u; k < select(select(7u, 8u, level >= KIND_SHOWS), 4u, kinds); k++) {
        let wave = WIDE[select(select(select(k, k + 16u, k > 4u), 5u, k == 7u), k + 5u, kinds)];
        let n = noise_in(spot, wave.x, wave.y);
        r.a = select(r.a, vec4f(n), vec4u(0u, 1u, 2u, 3u) == vec4u(k));
        r.b = select(r.b, vec3f(n), vec3u(4u, 5u, 6u) == vec3u(k));
        r.kind = n;
    }
    return r;
}
// The shorter ones, those that are not in the sums of its brick's corners: of what (blotches, ripples, folds, rock that comes through, moss), how long, their
// seeds, and what each counts for. `blotch_at`, `ripple_at`, `depth_at`, `rock_waves` and `moss_at` (field.wgsl) ask for the same.
const OWN = array<vec3u, 11>(vec3u(0u, 15u, 38u), vec3u(0u, 13u, 37u), vec3u(1u, 10u, 33u), vec3u(1u, 7u, 35u),
    vec3u(2u, 20u, 60u), vec3u(2u, 17u, 61u), vec3u(2u, 14u, 62u), vec3u(2u, 12u, 63u), vec3u(3u, 12u, 91u), vec3u(3u, 11u, 92u), vec3u(4u, 10u, 34u));
const OWN_COUNTS = array<f32, 11>(1.0, 0.6, RIPPLE, RIPPLE_FINE, FOLDS[0].y, FOLDS[1].y, FOLDS[2].y, FOLDS[3].y, 1.0, 0.4, 1.0);
struct Own { sums : vec4f, moss : f32 }
fn own_waves(spot: Spot, h: f32, land: Land) -> Own {
    var r = Own(vec4f(land.blotch, land.ripple, 0.0, land.rock), land.moss);
    // Shorter than this, or it is in the sums already, or shows in no cell of this size.
    let below = vec4u(select(vec2u(0u), vec2u(land.from_, land.from_ + 1u), h <= 16.0), select(0u, land.folds_from, h < BANDS_TO), select(0u, land.from_, kept(16.0, h).x > 0.0));
    let below_moss = select(0u, land.from_, kept(3.0, h).x > 0.0);
    for (var k = 0u; k < 11u; k++) {
        let wave = OWN[k];
        let of_ = vec4u(0u, 1u, 2u, 3u) == vec4u(wave.x);
        if (wave.y >= select(dot(select(vec4u(0u), below, of_), vec4u(1u)), below_moss, wave.x == 4u) || (k == 3u && h >= 0.1)) { continue; }
        let n = OWN_COUNTS[k] * noise_in(spot, wave.y, wave.z);
        r.sums = select(r.sums, r.sums + n, of_);
        r.moss = select(r.moss, r.moss + n, wave.x == 4u);
    }
    return r;
}
// The land there in three parts, each asked for when it is needed: all at once they took a quarter of the room a splat has.
fn lands_between(list: u32, spot: Spot, p: vec3f, level: u32, far: Far) -> vec4f {
    if (level < LAND_SMOOTH) { return vec4f(relief_of(far.a.xyz), arid_of(spot, vec2f(far.a.w, far.b.x)), 0.0, 0.0); }
    var sum = vec4f(0.0);
    for (var c = 0u; c < 8u; c++) { sum += share_of(p, c) * made[list].lands[c]; }
    return sum;
}
fn kinds_between(list: u32, p: vec3f) -> vec4f {
    var sum = vec4f(0.0);
    for (var c = 0u; c < 8u; c++) { sum += share_of(p, c) * made[list].kinds[c]; }
    return sum;
}
fn sorts_between(list: u32, p: vec3f, level: u32, far: Far) -> vec4f {
    if (level < LAND_SMOOTH) { return vec4f(far.b.y + 0.5 * far.b.z, 0.0, 0.0, 0.0); }
    var sum = vec4f(0.0);
    for (var c = 0u; c < 8u; c++) { sum += share_of(p, c) * made[list].sorts[c]; }
    return sum;
}
fn clumps_between(list: u32, p: vec3f, level: u32) -> f32 {
    if (level < LAND_SMOOTH) { return 0.0; }
    var sum = 0.0;
    for (var c = 0u; c < 8u; c++) { sum += share_of(p, c) * made[list].clumps[c]; }
    return sum;
}
fn tints_between(list: u32, p: vec3f) -> vec4f {
    var sum = vec4f(0.0);
    for (var c = 0u; c < 8u; c++) { sum += share_of(p, c) * made[list].tints[c]; }
    return sum;
}
// Its waves are 256 m long and more. A brick of 32 m says enough of them at its corners; in those of 64 and more each splat asks for itself, where there is a hollow at all.
const FANS_SEEN = 16u;          // cells of 4 m
fn hollows_between(list: u32, spot: Spot, p: vec3f, level: u32) -> vec4f {
    var sum = vec4f(0.0);
    var most = 0.0;
    for (var c = 0u; c < 8u; c++) {
        let one = made[list].hollows[c];
        sum += share_of(p, c) * one;
        most = max(most, one.x);
    }
    if (level > FANS_SEEN || most <= 0.0) { return sum; }
    return hollow_in(elders_of(spot), spot);
}
// Of the shorter waves, those that may be long beside a brick, by its level: how long, in bits, and their seeds. Two of blotches, one of
// moss, two of ripples, one of patches of stones, and the tones.
const FINE = array<vec2u, 11>(vec2u(15u, 38u), vec2u(13u, 37u), vec2u(10u, 34u), vec2u(10u, 33u), vec2u(7u, 35u), vec2u(0u),
    vec2u(9u, 309u), vec2u(8u, 308u), vec2u(7u, 307u), vec2u(6u, 306u), vec2u(5u, 305u));
fn fine_wave(job: Job, l: u32) -> f32 {
    let k = l >> 3u;
    var wave = FINE[k];
    if (k == 5u) { wave = vec2u(PATCH_BITS - job.level, 400u + job.level); }
    if (wave.x < land_from(job.level) + select(0u, 1u, k == 3u || k == 4u) || job.level < BIGGEST) { return 0.0; }
    return noise_in(Spot(corner_of(job.at + vec3i(vec3u(l & 1u, (l >> 1u) & 1u, (l >> 2u) & 1u)), job.level), vec3f(0.0)), wave.x, wave.y);
}

// The beds a brick may meet, in nine lists: the tones of those of each size, how much thinner ones show within those of the two
// thickest, and the rust in the same two. Asked for at each splat, they took a quarter of the time a splat takes. In a word: where one ends,
// 12 bits, its number and the next one's, 10 bits each. A brick with a fault goes without: `beds_at`.
fn bed_size(slot: u32) -> u32 { return select(slot, (slot - 5u) & 1u, slot > 4u); }
fn first_bed(deep: f32, slot: u32) -> f32 { return floor(deep / thickness(bed_size(slot)) + select(0.0, RUST_LAG, slot > 6u)) - f32(BEDS_KEPT / 2u); }
fn bed_word(deep: f32, l: u32) -> u32 {
    let slot = l / BEDS_KEPT;
    let seed = select(70u, 80u, slot > 6u) + bed_size(slot);
    let i = i32(first_bed(deep, slot)) + i32(l % BEDS_KEPT);
    let here = bed_of(i, seed);
    let there = bed_of(i + 1, seed);
    let two = select(0.5 + 0.5 * vec2f(here.y, there.y), vec2f(here.z, there.z), slot == 5u || slot == 6u);
    return u32(round(here.x * 4095.0)) | (u32(round(two.x * 1023.0)) << 12u) | (u32(round(two.y * 1023.0)) << 22u);
}
fn bed_in(list: u32, slot: u32, d: f32, deep: f32, soft: f32) -> f32 {
    let t = d / thickness(bed_size(slot)) + select(0.0, RUST_LAG, slot > 6u);
    let i = floor(t);
    let idx = i32(i) - i32(first_bed(deep, slot));
    var word = 0u;
    if (idx < 0 || idx >= i32(BEDS_KEPT)) {
        let seed = select(70u, 80u, slot > 6u) + bed_size(slot);
        var here = vec3f(0.0);
        var there = vec3f(0.0);
        for (var n = 0; n < 2; n++) {
            let b = bed_of(i32(i) + n, seed);
            if (n == 0) { here = b; } else { there = b; }
        }
        let two = select(0.5 + 0.5 * vec2f(here.y, there.y), vec2f(here.z, there.z), slot == 5u || slot == 6u);
        word = u32(round(here.x * 4095.0)) | (u32(round(two.x * 1023.0)) << 12u) | (u32(round(two.y * 1023.0)) << 22u);
    } else {
        word = made[list].beds[BEDS_KEPT * slot + u32(idx)];
    }
    let end = f32(word & 4095u) / 4095.0;
    return mix(f32((word >> 12u) & 1023u), f32(word >> 22u), smoothstep(end - soft, end + soft, t - i)) / 1023.0;
}
// `beds_at` (field.wgsl), read from there.
fn beds_in(list: u32, high: f32, land: Land, h: f32, own: Own, hidden: Hides) -> Beds {
    let blotch = own.sums.x;
    let depth = high + land.fold + own.sums.z + own.sums.y;
    let rock = made[list].rock;
    if (h > 16.0 || (rock & 2u) != 0u) { return beds_of(blotch, own.sums.y, depth, land, h, hidden); }
    var r = blotched(blotch, land.kind.x, h, hidden);
    r.ripple = own.sums.y;
    r.deep = depth;
    if (land.kind.x <= 0.0) { return r; }
    let deep = made[list].deep;
    let d = r.deep + 0.5 * f32(rock >> 8u);
    var weight = 0.50 * laid_bare(blotch, land.kind.x);
    for (var k = 0u; k < BEDS; k++) {
        let keep = beds_left(thickness(k), hidden.through);
        if (keep.x <= 0.0) { break; }
        r.tone += keep * weight * (2.0 * bed_in(list, k, d, deep, 0.03) - 1.0);
        if (k < 2u) {
            r.rust += keep * 0.6 * land.kind.x * (2.0 * bed_in(list, 7u + k, d, deep, 0.08) - 1.0);
            weight *= mix(0.12, 1.25, bed_in(list, 5u + k, d, deep, 0.03));         // of all thinner ones
        }
        weight *= 0.88;
    }
    return r;
}

// A cell's turn. The coarsest choice of eighth changes fastest, so the first cells in line are spread over
// the whole brick; which eighth comes first is scrambled by the path so far.
fn rank_of(c: vec3u, seed: u32) -> u32 {
    var path = seed;
    var rank = 0u;
    for (var l = 0u; l < 4u; l++) {
        let s = 3u - l;
        let o = ((c.x >> s) & 1u) | (((c.y >> s) & 1u) << 1u) | (((c.z >> s) & 1u) << 2u);
        rank |= (o ^ (hash(path) >> 29u)) << (3u * l);
        path = hash2(path, o + 1u);
    }
    return rank;
}

// Where the surface only cuts a corner off a cell, the splats of the cells around lie over that corner already. On ground that slants
// to all three axes that is every fourth cell. The surface is taken for a plane, and its piece in the cell measured: a cube cut by a plane is a
// triangle, less what of it lies past each face, and what lies past two was taken off twice. `false` where no plane tells which corners are in the ground.
fn is_sliver(c: vec3u) -> bool {
    let o = c.x + POINTS * (c.y + POINTS * c.z);
    let a = vec4f(point[o], point[o + POINTS], point[o + POINTS * POINTS], point[o + POINTS * POINTS + POINTS]);
    let b = vec4f(point[o + 1u], point[o + POINTS + 1u], point[o + POINTS * POINTS + 1u], point[o + POINTS * POINTS + POINTS + 1u]);
    let both = a + b;
    let mid = 0.125 * (both.x + both.y + both.z + both.w);
    let rise = 0.25 * vec3f(dot(b - a, vec4f(1.0)), both.y + both.w - both.x - both.z, both.z + both.w - both.x - both.y);
    let plane = mid + 0.5 * vec4f(-rise.y - rise.z, rise.y - rise.z, rise.z - rise.y, rise.y + rise.z);
    if (any((plane - 0.5 * rise.x < vec4f(0.0)) != (a < vec4f(0.0))) || any((plane + 0.5 * rise.x < vec4f(0.0)) != (b < vec4f(0.0)))) { return false; }
    let n = max(abs(rise), vec3f(0.05 * dot(abs(rise), vec3f(1.0))));
    let into = 0.5 * (n.x + n.y + n.z) - abs(mid);
    let past = max(vec3f(into) - n, vec3f(0.0));
    let twice = max(vec3f(into) - n.xxy - n.yzz, vec3f(0.0));
    return (into * into - dot(past, past) + dot(twice, twice)) * length(n) < SLIVER * 2.0 * n.x * n.y * n.z;
}

// The three rows of weights round a corner in one layer, each summed along x.
fn rows_at(base: u32, foot: vec2u, z: u32) -> vec3f {
    var r : vec3f;
    for (var y = 0u; y < 3u; y++) {
        let o = base + foot.x + SIDE * (foot.y + y + SIDE * z);
        let h = three_at(field[o >> 1u], field[(o >> 1u) + 1u], o);
        r[y] = h.x + 4.0 * h.y + h.z;
    }
    return r;
}
// The least and the most of the four corners of a cell in one layer.
fn level_at(foot: vec2u, z: u32) -> vec2f {
    let o = foot.x + POINTS * (foot.y + POINTS * z);
    let v = vec4f(point[o], point[o + 1u], point[o + POINTS], point[o + POINTS + 1u]);
    return vec2f(min(min(v.x, v.y), min(v.z, v.w)), max(max(v.x, v.y), max(v.z, v.w)));
}

// Lowers a column of corners to the stones that stand there. Each stone is asked once which corners of the column it reaches, and all
// columns ask the same one at a time. With the question put at each corner, stones took half of this step. Those deep in the
// ground are passed over: nothing below asks how deep they lie.
fn stones_over(list: u32, level: u32, near: u32, i: u32, from_: u32, to: u32) {
    let foot = vec2f(vec2u(i % POINTS, i / POINTS));
    let cut = lists[list].worked != 0u;
    var close = 0u;
    for (var k = 0u; k < near; k++) {
        let size = lists[list].stones[k].size;
        if (size > level || size + SWALLOWED <= level) { continue; }
        let at = lists[list].stones[k].at;
        let bound = lists[list].stones[k].bound;
        let aside = foot - at.xy;
        let most = bound + STONE_REACH;
        let up = most * most - dot(aside, aside);
        if (up <= 0.0) { continue; }
        let reach = sqrt(up);
        var z = u32(clamp(ceil(at.z - reach), f32(from_), f32(to)));
        let last = u32(clamp(floor(at.z + reach) + 1.0, f32(from_), f32(to)));
        if (z >= last) { continue; }
        let s = lists[list].stones[k];
        for (; z < last; z++) {
            let o = i + POINTS * POINTS * z;
            let value = point[o];
            let within = stone_within(bound, value);
            let off = vec3f(aside, f32(z) - at.z);
            if (value <= -BAND || within <= 0.0 || dot(off, off) > within * within) { continue; }
            var d = stone_at(s, vec3f(foot, f32(z))).w;
            if (cut && d < value) { d = trimmed(list, size, Surface(vec4f(0.0, 0.0, 0.0, d), 0), vec3f(foot, f32(z)), level).field.w; }
            if (abs(d) < STANDS) { close |= 1u << z; }
            point[o] = min(value, d);
        }
    }
    if (close != 0u) { atomicOr(&by_stones[i], close); }
}

var<workgroup> point : array<f32, 4913>;
var<workgroup> by_stones : array<atomic<u32>, 289>; // the corners close to the skin of a stone, a bit each
var<workgroup> mask : array<atomic<u32>, 128>;      // the cells that give a splat, by rank
var<workgroup> eights : array<u32, 16>;             // how many of them in each eight words of it, and before those
var<workgroup> before : array<u32, 16>;
var<workgroup> total : u32;
var<workgroup> chunks : array<u32, PER_PAGE>;
var<workgroup> many : atomic<u32>;                 // cells that the surface crosses
var<workgroup> octants : atomic<u32>;
var<workgroup> prints : array<atomic<u32>, PRINTS>;  // what the children are made from
var<workgroup> fine : array<f32, 88>;               // the waves of `FINE` at the brick's corners
var<workgroup> hollow : array<atomic<u32>, 2>;      // a bit for each block of 4 x 4 x 4 cells that is not solid
// For each such block a bit for each of the first 32 stones that the block can meet.
var<workgroup> meeting : array<u32, 64>;

// Does rock come through the soil at any corner? One answer for all columns, for both the hull and the next level.
var<workgroup> exposed : atomic<u32>;

// Two weights share a word, and go in together: the same in both twins.
fn take_prints(list: u32, base: u32, l: u32) {
    var sums = array<u32, PRINTS>();
    for (var i = l; i < WORDS; i += 256u) {
        let value = hash2(field[base + i], i);
        for (var for_ = children_of(2u * i) | children_of(2u * i + 1u); for_ != 0u; for_ &= for_ - 1u) { sums[firstTrailingBit(for_)] += value; }
    }
    for (var i = l; i < lists[list].near; i += 256u) {
        let value = print_of(lists[list].stones[i]);
        for (var for_ = children_by(lists[list].stones[i]); for_ != 0u; for_ &= for_ - 1u) { sums[firstTrailingBit(for_)] += value; }
    }
    for (var o = 0u; o < PRINTS; o++) { atomicAdd(&prints[o], sums[o]); }
}

@compute @workgroup_size(256)
fn cells(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let list = group.x;
    let job = lists[list].job;
    let base = job.target_ * STRIDE;
    let seed = corner_hash(job.at, job.level);
    let next = job.level + 1u;
    let near = lists[list].near;
    if (l < 192u) {
        let i = l & 63u;
        let bits = stones_near(list, l >= 128u, vec3u(i & 3u, (i >> 2u) & 3u, i >> 4u), select(0.25 + SLIDE, 0.0, l < 64u));
        if (l < 64u) { meeting[i] = bits; } else { made[list].touching[i][(l >> 6u) - 1u] = bits; }
    } else if (l < 200u && next > GREAT_AT && next <= BLOCKS_TO) {
        let land = made[list].lands[l - 192u];
        if (soil_holds(R.rule.meadows * deep_soil(land.x, land.y), 0.0) < 1.0) { atomicStore(&exposed, 1u); }
    }
    take_prints(list, job.target_ * WORDS, l);
    workgroupBarrier();
    if (l < PRINTS) { table[prints_from(F) + PRINTS * job.node + l] = max(1u, atomicLoad(&prints[l])); }        // 0: nobody can tell

    // The field at the 17 x 17 x 17 corners of the cells. Each thread takes a column of them: going up, a corner shares two of
    // its three layers of weights with the one before. The last 33 columns are shared out, three corners a thread: with a
    // second round of whole columns 223 threads waited as long again.
    for (var turn = 0u; turn < 2u; turn++) {
        var i = l;
        var from_ = 0u;
        var to = POINTS;
        if (turn == 1u) {
            i = 256u + l % 33u;
            from_ = 3u * (l / 33u);
            to = min(from_ + 3u, POINTS);
        }
        if (from_ >= to) { break; }
        let foot = vec2u(i % POINTS, i / POINTS);
        var a = rows_at(base, foot, from_);
        var b = rows_at(base, foot, from_ + 1u);
        for (var z = from_; z < to; z++) {
            let d = rows_at(base, foot, z + 2u);
            let s = a.x + 4.0 * a.y + a.z + 4.0 * b.x + 16.0 * b.y + 4.0 * b.z + d.x + 4.0 * d.y + d.z;
            point[i + POINTS * POINTS * z] = s / 216.0;
            a = b;
            b = d;
        }
        stones_over(list, job.level, near, i, from_, to);
        if ((lists[list].role & NOTHING) != 0u) { for (var z = from_; z < to; z++) { point[i + POINTS * POINTS * z] = 60.0; } }
    }
    workgroupBarrier();

    // Which cells the surface crosses, a column a thread. What only some cells need is asked after the whole column, one after
    // the other: asked on the way, all 32 columns that run together waited in every cell where one of them had to.
    let foot = vec2u(l & 15u, l >> 4u);
    var crossings = 0u;
    var close = 0u;
    var worth = 0u;
    var deep = 0u;
    let open_ = atomicLoad(&exposed) != 0u;
    let broken = open_ && R.rule.breaks > 0.0 && block_level(next) >= 0;
    let sunk = open_ && (R.rule.breaks > 0.0 || R.rule.bands > 0.0 || R.rule.gullies > 0.0);
    let banded = next == BANDS_AT || next == LOW_AT;
    // Where somebody has dug, the face of the hole still moves further in than all waves of the land do, and that of a heap further out (`still_moves`, edits.wgsl). Finer bricks have to be there before it comes,
    // and the hull must not stand in front of it.
    let moves = moves_of(lists[list].eighths);
    var wood = vec2f(0.0);
//! tree-begin
    if (job.level <= WOOD_TO && made[list].wood != 0u) { wood = WOOD_MOVES[job.level]; }
//! tree-end
    let stands = max(select(STANDS, STANDS_BROKEN, broken), wood.y) + moves.y;
    let band = max(select(BAND, CUTS_IN, broken && banded), wood.x) + moves.x;
    let sink = select(SINK, select(SINK_BROKEN, SINK_BANDED, banded), sunk) + moves.x;
    var air = 0u;
    var under = level_at(foot, 0u);
    for (var z = 0u; z < 16u; z++) {
        let over = level_at(foot, z + 1u);
        let lo = min(under.x, over.x);
        let hi = max(under.y, over.y);
        if (hi >= -sink) { air |= 1u << (z >> 2u); }
        if (lo < stands && hi > -band) { worth |= 1u << (z >> 3u); }
        if (hi < 0.0) { deep |= 1u << (z >> 3u); }
        if (lo < 0.0 && hi >= 0.0) { crossings |= 1u << z; }
        else if (lo < 1.0 && hi > -1.0) { close |= 1u << z; }
        under = over;
    }
    // What closes the rim: of each axis the cells at either end, if none of the ground's own is in them.
    var rim = vec3u(0u);
    if (rims(job, moves.x)) {
        if (foot.x == 0u || foot.x == 15u) { rim.x = 0xffffu; }
        if (foot.y == 0u || foot.y == 15u) { rim.y = 0xffffu; }
        rim.z = 0x8001u;
        for (var a = 0u; a < 3u; a++) {
            var some = rim[a] & ~crossings;
            rim[a] = 0u;
            for (; some != 0u; some &= some - 1u) {
                let c = vec3u(foot, firstTrailingBit(some));
                var o = c;
                if (c[a] == 15u) { o[a] = 16u; }
                let i = o.x + POINTS * (o.y + POINTS * o.z);
                let b = select(1u, POINTS, a == 0u);
                let d = select(POINTS * POINTS, POINTS, a == 2u);
                let v = vec4f(point[i], point[i + b], point[i + d], point[i + b + d]);
                if (!is_rim(v)) { continue; }
                let e = array<u32, 3>(1u, POINTS, POINTS * POINTS)[a];
                let in_ = select(i + e, i - e, o[a] == 16u);
                let rise = vec3f(v.x + v.y + v.z + v.w - point[in_] - point[in_ + b] - point[in_ + d] - point[in_ + b + d], v.y + v.w - v.x - v.z, v.z + v.w - v.x - v.y) * vec3f(1.0, 2.0, 2.0);
                if (rise.x * rise.x >= RIM_ALONG * dot(rise, rise)) { rim[a] |= some & (~some + 1u); }
            }
        }
        rim.y &= ~rim.x;
        rim.z &= ~(rim.x | rim.y);
        crossings |= rim.x | rim.y | rim.z;
    }
    // A small stone can look out between the corners. Without those cells it was an arc or a few specks.
    var small = 0u;
    for (close &= atomicLoad(&by_stones[foot.x + POINTS * foot.y]); close != 0u; close &= close - 1u) {
        let c = vec3u(foot, firstTrailingBit(close));
        let some = meeting[block_of(c)];
        let a = level_at(foot, c.z);
        let b = level_at(foot, c.z + 1u);
        let d = with_stones(list, some, near, vec4f(0.0, 0.0, 0.0, 0.5 * (min(a.x, b.x) + max(a.y, b.y))), vec3f(c) + 0.5, job.level);
        if (d.on >= 0 && abs(d.field.w) < 0.45 * dot(abs(d.field.xyz), vec3f(1.0))) { small |= close & (~close + 1u); }
    }
    crossings |= small;
    // Several walls in one brick, and more cells than most have.
    atomicAdd(&many, countOneBits(crossings));
    workgroupBarrier();
    if (atomicLoad(&many) > FULL) {
        for (var bits = crossings & ~(small | rim.x | rim.y | rim.z); bits != 0u; bits &= bits - 1u) {
            if (is_sliver(vec3u(foot, firstTrailingBit(bits)))) { crossings &= ~(bits & (~bits + 1u)); }
        }
    }
    for (var bits = crossings; bits != 0u; bits &= bits - 1u) {
        let rank = rank_of(vec3u(foot, firstTrailingBit(bits)), seed);
        atomicOr(&mask[rank >> 5u], 1u << (rank & 31u));
    }
    let eighth = (foot.x >> 3u) | ((foot.y >> 3u) << 1u);
    worth |= deep << 8u;
    if (worth != 0u) { atomicOr(&octants, ((worth & 0x101u) << eighth) | (((worth >> 1u) & 0x101u) << (eighth + 4u))); }
    let block = (foot.x >> 2u) + 4u * (foot.y >> 2u);
    if ((air & 3u) != 0u) { atomicOr(&hollow[0], ((air & 1u) | ((air & 2u) << 15u)) << block); }
    if ((air & 12u) != 0u) { atomicOr(&hollow[1], (((air >> 2u) & 1u) | ((air & 8u) << 13u)) << block); }
    workgroupBarrier();

    if (l < 16u) {
        var sum = 0u;
        for (var k = 0u; k < 8u; k++) { sum += countOneBits(atomicLoad(&mask[8u * l + k])); }
        eights[l] = sum;
    }
    // Meanwhile the others prepare the colours: they would only wait.
    else if (l < 104u) { fine[l - 16u] = fine_wave(job, l - 16u); }
    else if (l < 104u + 9u * BEDS_KEPT && (made[list].rock & 3u) == 1u) { made[list].beds[l - 104u] = bed_word(made[list].deep, l - 104u); }
    workgroupBarrier();
    if (l >= 16u && l < 24u) {
        let c = l - 16u;
        made[list].tints[c] = vec4f(fine[c] + 0.6 * fine[8u + c], fine[16u + c], RIPPLE * fine[24u + c] + RIPPLE_FINE * fine[32u + c], fine[40u + c]);
        made[list].lands[c].z += fine[48u + c] + fine[56u + c] + fine[64u + c] + fine[72u + c] + fine[80u + c];
        var crusts = vec4f(0.0);
        for (var j = 0u; j < 5u; j++) { crusts += COUNTS[9u - j] * fine[48u + 8u * j + c]; }
        made[list].sorts[c].y = crusts.x;
        made[list].sorts[c].z = crusts.y;
        made[list].clumps[c] = crusts.w;
        made[list].hollows[c] = vec4f(0.0);
        if (job.level >= FANS_SEEN) {
            let at = Spot(corner_of(job.at + vec3i(vec3u(c & 1u, (c >> 1u) & 1u, c >> 2u)), job.level), vec3f(0.0));
            made[list].hollows[c] = hollow_in(elders_of(Spot(corner_of(job.at, job.level) + (1 << (ROOT_BITS - 1u - job.level)), vec3f(0.0))), at);
        }
    }
    if (l < 16u) {
        var sum = 0u;
        for (var k = 0u; k < l; k++) { sum += eights[k]; }
        before[l] = sum;
        if (l == 15u) {
            // Room for the splats. There always is: `govern` lets in no family that could find none (choose.wgsl).
            sum += eights[15];
            let want = i32((min(sum, MOST) + CHUNK - 1u) / CHUNK);
            let top = atomicSub(&control.chunks, want);
            let got = clamp(top, 0, want);
            if (got < want) { atomicAdd(&control.chunks, want - got); }
            let count = min(sum, u32(got) * CHUNK);
            let dug = select(0u, 1u, lists[list].shape_count != 0u);
            let turn = atomicAdd(&queue.turns[dug].count, u32(got));
            atomicMax(&queue.turns[dug].x, (turn + u32(got) + AT_ONCE - 1u) / AT_ONCE);
            for (var k = 0u; k < u32(got); k++) {
                let chunk = control.stacks[arrayLength(&control.stacks) - chunks_from(F) + u32(top) - 1u - k];
                chunks[k] = chunk;
                made[list].chunks[k] = chunk;
                table[chunks_from(F) + job.node * PER_PAGE + k] = chunk;
                table[chunk] = job.node;
                queue.list[select(turn + k, arrayLength(&queue.list) - 1u - turn - k, dug == 1u)] = vec2u(list | (k << 12u) | (min(count - k * CHUNK, CHUNK) << 16u), chunk);
            }
            total = count;
            made[list].count = count;
            // More cells than there is room for even so: those that are kept stand for the others, and are drawn as much wider. Where few are missing that is next to nothing, and a wall that was cut has nothing behind it: it
            // was open wherever a single cell was left out. So for want of room in the brick they reach over the cell beside theirs from the first one on, and finer ground comes sooner (`crowded`, forest.wgsl).
            let apart = sqrt(f32(max(sum, 1u)) / f32(max(count, 1u)));
            made[list].apart = select(apart, min(ONE_MISSING * apart, MOST_APART), sum > MOST);
            let solid = known_solid(~vec2u(atomicLoad(&hollow[0]), atomicLoad(&hollow[1])), lists[list].eighths);
            table[hull_from(F) + 2u * job.node] = solid.x;      // a bit for each solid block of 4 cells
            table[hull_from(F) + 2u * job.node + 1u] = solid.y;
            let below = (atomicLoad(&octants) | lists[list].eighths) & 255u;
            let rocks = atomicLoad(&octants) >> 8u;
            nodes[job.node].state = BUILT | (below << 8u) | (rocks << ROCK_FROM) | select(0u, PACKED, sum > MOST) | select(0u, LONE, below == 0u && (lists[list].eighths & BEGINS) != 0u) | select(0u, FILLED, below == 0u && rocks != 0u) | select(0u, BEGUN, (lists[list].eighths & BEGINS) != 0u);
        }
    }
    workgroupBarrier();

    // Each cell's place is how many come before it, by rank.
    for (; crossings != 0u; crossings &= crossings - 1u) {
        let cell = vec3u(foot, firstTrailingBit(crossings));
        let rank = rank_of(cell, seed);
        let word = rank >> 5u;
        var i = before[word >> 3u] + countOneBits(atomicLoad(&mask[word]) & ((1u << (rank & 31u)) - 1u));
        for (var k = word & 0x78u; k < word; k++) { i += countOneBits(atomicLoad(&mask[k])); }
        let bit = 1u << cell.z;
        let of_rim = select(0u, 1u, (rim.x & bit) != 0u) | select(0u, 2u, (rim.y & bit) != 0u) | select(0u, 3u, (rim.z & bit) != 0u);
        if (i < total) { place[chunks[i / CHUNK] * CHUNK + i % CHUNK] = start_in_cell(cell, seed) | (of_rim << 30u); }
    }
}

// Where a splat starts: somewhere in its cell, and from there pulled to the surface as the cell's corners have it. Mostly that is
// so close that one look at the field itself does the rest. The cell, 4 bits an axis, and the place in it, 6 bits an axis.
fn start_in_cell(cell: vec3u, seed: u32) -> u32 {
    let id = cell.x | (cell.y << 4u) | (cell.z << 8u);
    let dice = hash2(seed, id);
    var t = 0.1 + 0.8 * vec3f(unit(dice), unit(hash(dice)), unit(hash(dice + 1u)));
    let o = cell.x + POINTS * (cell.y + POINTS * cell.z);
    let a = vec4f(point[o], point[o + POINTS], point[o + POINTS * POINTS], point[o + POINTS * POINTS + POINTS]);
    let b = vec4f(point[o + 1u], point[o + POINTS + 1u], point[o + POINTS * POINTS + 1u], point[o + POINTS * POINTS + POINTS + 1u]);
    let along = b - a;
    let v = a + along * t.x;
    let low = mix(v.xz, v.yw, t.y);
    let rise = mix(along.xz, along.yw, t.y);
    let slope = vec3f(mix(rise.x, rise.y, t.z), mix(v.y - v.x, v.w - v.z, t.z), low.y - low.x);
    t -= slope * (mix(low.x, low.y, t.z) / max(dot(slope, slope), 0.05));
    let q = vec3u(clamp(t, vec3f(0.0), vec3f(0.999)) * 64.0);
    return id | (q.x << 12u) | (q.y << 18u) | (q.z << 24u);
}

const ON_STONE = 0.0012;    // the least that is kept as more than nothing: so a flat side of a stone still reads as stone
// A stone has faces where it broke. While it is a few cells across they are too small to be shapes, and it looked like soap: so only the light on it tells of them. Each lies round one of the places
// that are strewn over the stone, and leans its own way. Once the ground has taken a stone in it is broken as all rock is (`breaks_too`, blocks.wgsl). `cells`: how large it is in cells of the level that asks.
const FACES = 2.6;              // to a radius
fn hewn(s: Stone, p: vec3f, n: vec3f, cells: f32) -> vec3f {
    if (s.cuts.x == 0u) { return n; }
    let much = mix(0.17, 0.33, smoothstep(3.0, 12.0, s.power)) * smoothstep(2.0, 5.0, cells);
    if (much <= 0.0) { return n; }
    let d = p - s.at;
    let g = FACES * vec3f(dot(s.x, d), dot(s.y, d), dot(s.z, d));
    let low = floor(g - 0.5);
    var near = 9.0;
    var who = 0u;
    for (var j = 0u; j < 8u; j++) {
        let c = low + vec3f(vec3u(j, j >> 1u, j >> 2u) & vec3u(1u));
        let h = corner_hash(vec3i(c), s.look >> 8u);
        let v = g - c - 0.25 - 0.5 * vec3f(vec3u(h, h >> 10u, h >> 20u) & vec3u(1023u)) / 1023.0;
        if (dot(v, v) < near) { near = dot(v, v); who = h; }
    }
    let other = hash(who);
    let lean = 2.0 * vec3f(vec3u(other, other >> 10u, other >> 20u) & vec3u(1023u)) / 1023.0 - 1.0;
    return normalize(n + much * (lean - n * dot(lean, n)));
}
var<workgroup> leans : array<vec4i, 256>;
var<workgroup> spots : array<vec3i, 256>;

@compute @workgroup_size(256)
fn splats(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) thread: u32) {
    let l = thread % CHUNK;
    let first = thread - l;
    let which = group.x * AT_ONCE + thread / CHUNK;
    let turn = turns.list[select(which, arrayLength(&turns.list) - 1u - which, DUG)];
    let list = turn.x & 0xfffu;
    let count = select(0u, turn.x >> 16u, which < turns.turns[u32(DUG)].count);
    if (l < count) {
        let job = lists[list].job;
        let base = job.target_ * STRIDE;
        let h = cell_size(job.level);
        let corner = corner_of(job.at, job.level);
        let near = lists[list].near;
        let splat = turn.y * CHUNK + l;
        let id = place[splat];
        let cell = vec3u(id & 15u, (id >> 4u) & 15u, (id >> 8u) & 15u);
        let c = vec3f(cell);
        let some = made[list].touching[block_of(cell)][0];
        var p = c + (vec3f(vec3u(id >> 12u, id >> 18u, id >> 24u) & vec3u(63u)) + 0.5) / 64.0;
        // Down to the surface: a look at the field, and a pull, until a pull is short. That is twice for most. How the surface faces
        // where the last pull ends follows from how that changed over the pull before.
        var on = -1;
        var slope = vec3f(0.0);
        var last = vec3f(0.0);
        var left = 0.0;         // how far it is still off where it ends, because it may not leave its cell by more, nor the brick
        let close = select(CLOSE, CLOSE_AFAR, job.level < FROM_AFAR);
        // One of the rim stays where it is, in the border face.
        let of_rim = id >> 30u;
        var out = vec3f(0.0);
        if (of_rim != 0u) { let high = c[of_rim - 1u] > 8.0; p[of_rim - 1u] = select(0.0, 15.998, high); out[of_rim - 1u] = select(-1.0, 1.0, high); }
        for (var turn_ = 0u; turn_ < 5u; turn_++) {
            let s = with_stones(list, some, near, curve_at(base, p), p, job.level);
            if (of_rim != 0u) { slope = s.field.xyz; left = s.field.w; break; }
            let far = s.field.xyz * (s.field.w / max(dot(s.field.xyz, s.field.xyz), 0.05));
            let pull = clamp(p - far, max(c - 0.25, vec3f(0.0)), min(c + 1.25, vec3f(15.998))) - p;
            p += pull;
            let on_by = select(0.0, clamp(dot(pull, last) / max(dot(last, last), 1e-3), -0.5, 0.5), turn_ > 0u && s.on == on);
            slope = s.field.xyz + (s.field.xyz - slope) * on_by;
            last = pull;
            on = s.on;
            left = s.field.w + dot(s.field.xyz, pull);
            if (dot(far, far) < close * close) { break; }
        }
        var n = normalize(slope + vec3f(0.0, 1e-5, 0.0));
        if (on >= 0) { n = hewn(lists[list].stones[on], p, n, lists[list].stones[on].bound); }
        // The same spot on the parent: along the parent's normal to where its field is zero. All that asks the fields comes before the
        // colours: a thread that holds both at once needs twice the room, and half as many run side by side.
        if (of_rim != 0u) { n = rim_faces(n, out, -left / max(length(slope), 0.5)); }
        var slide = 0.0;
        var way = n;
        var q = p;
        var on_there = -1;
        if (job.source != NONE && of_rim == 0u) {
            // The way is kept in few bits, and it leans no further from the splat's own than they allow: how far to go is
            // measured along the way as it is kept.
            let own_way = unpack_normal(pack_normal(n, 0.0));
            var kept_way = own_way;
            for (var turn_ = 0u; turn_ < 5u; turn_++) {
                let there = elder_at(list, some, near, job, q);
                let off = q - p;
                on_there = there.on;
                if (turn_ < 3u) {       // on ground that turns faster than this can follow, the way is left as it is in the end
                    way = normalize(there.field.xyz + vec3f(0.0, 1e-5, 0.0));
                    if (on_there >= 0) { way = hewn(lists[list].stones[on_there], q, way, 0.5 * lists[list].stones[on_there].bound); }
                    kept_way = elder_normal(pack_elder(own_way, vec3f(0.0), way, vec3f(0.0)), own_way);
                }
                let rise = dot(there.field.xyz, kept_way);
                slide = clamp(dot(there.field.xyz, off) / max(rise, 0.05) - there.field.w / max(rise, 0.2), -SLIDE, SLIDE);
                q = p + kept_way * slide;
                let on_by = q - p - off;
                if (dot(on_by, on_by) < CLOSE_THERE * CLOSE_THERE) { break; }
            }
        }
        // From here on the splat's own look and its parent's are worked out in turn by the same lines. With two copies of all that, the program took a third longer to compile.
        let looks = select(2u, 1u, job.source == NONE);
        var bend = vec2f(0.0);
        for (var k = 0u; k < looks; k++) {
            let stone = select(on, on_there, k == 1u);
            var one = 0.0;
            if (stone >= 0) { one = max(stone_bend(lists[list].stones[stone], select(p, q, k == 1u)), ON_STONE); }
            bend = select(vec2f(one), vec2f(bend.x, one), k == 1u);
        }
        let apart = made[list].apart;       // both are told in what the page says lies between two splats
        let bends = pack_bend(bend.x * apart, bend.y * apart);

        let spot = Spot(corner, p * h);
        let high = altitude(spot) - left * h;           // of the ground, not of the splat
        var land : Land;
        land.from_ = land_from(job.level);
        land.folds_from = folds_from(job.level);
        let far = far_waves(spot, job.level);
        let lands = lands_between(list, spot, p, job.level, far);
        land.relief = lands.x; land.arid = lands.y; land.tone = lands.z; land.fold = lands.w;
        let sorts = sorts_between(list, p, job.level, far);
        land.province = sorts.x; land.crust = sorts.yz; land.wander = sorts.w;
        land.clump = clumps_between(list, p, job.level);
        let grain = grain_at(spot, h, land);
        let kinds = kinds_between(list, p);
        land.kind = kinds.xyz; land.rock = kinds.w;
        let tints = tints_between(list, p);
        land.blotch = tints.x; land.moss = tints.y; land.ripple = tints.z; land.patch_ = tints.w;
        let own_ = own_waves(spot, h, land);
        let waves = own_.sums.w;
        let rock = bareness_at(waves, h, land);
        let moss = 0.5 + kept(3.0, h) * 0.5 * own_.moss;
        let radial = normalize(metres(spot));
        // The coarse colour belongs to the surface at the far end of the slide. A few metres of shelf relief can change the entire material.
        var heights = high_in(radial, land.relief, vec2f(high, high + select(h * (dot(q - p, radial) + left), 0.0, of_rim != 0u)), h, job.level, by_great(radial));
        let sags = remade_of(remade_in(list, radial * (0.001 * (RADIUS + altitude(spot)))));
        if (sags > 0.0) {
            heights = vec2f(height_seen(high, heights.x, 0.0, h, sags), height_seen(high, heights.y, 0.0, 2.0 * h, sags));
        }
        var cuts_ : array<Cut, 2>;
        var formations : Strata;
        var opened = false;
        var bared = false;
        let hidden = hides(land.relief, heights, sqrt(max(1.0 - dot(n, radial) * dot(n, radial), 0.0)), h);
        // Where the kind of rock comes into sight the parent knows less of it, and has other beds.
        var elder_kind = land.kind;
        if (job.level < KINDS_SMOOTH) {
            let seen_ = select(vec4f(far.kind, vec3f(0.0)), far.a, job.level >= LAND_SMOOTH);
            land.kind = kind_seen(seen_, job.level);
            elder_kind = kind_seen(seen_, job.level - 1u);
        }
        let kind = land.kind;
        var beds : Beds;
        for (var k = 0u; k < select(1u, 2u, looks == 2u && (job.level == KIND_SHOWS || job.level == KIND_WHOLE)); k++) {
            if (k == 1u) { land.kind = elder_kind; }
            let one = beds_in(list, high, land, h, own_, hidden);
            if (k == 0u) { beds = one; } else { beds.tone.y = one.tone.y; beds.rust.y = one.rust.y; }
        }
        land.kind = kind;
        var place_ = place_of(spot, h, land, elder_kind, heights, n, grain, waves, rock, moss, beds);
        if (job.level >= FANS_SEEN) { place_.fans += fans_shown(place_, hollows_between(list, spot, p, job.level), spot, h); }
        if (DUG) {
            for (var k = 0u; k < looks; k++) {
                let cut = cut_at(list, Spot(corner, select(p, q, k == 1u) * h), radial, select(n, way, k == 1u), h * f32(1u + k), job.level - k, place_.deep, clamp(1.3 * grain.wander[k] + 0.7 * grain.grain[k], -1.0, 1.0));
                place_.fresh[k] = cut.fresh; place_.earth[k] = cut.earth;
                cuts_[k] = cut;
                opened |= cut.fresh > 0.0 && cut.deep > TINTED.x;
                bared |= cut.fresh > 0.0;
            }
            if (opened) { formations = strata_at(spot, h); }
        }
//! tree-begin
        var rings : Rings;
        if (DUG) { if (bared) { rings = rings_at(spot, h, grain.grain.x); } }
//! tree-end
        let elder_place = for_parent(place_);
        let stuff = stuff_of(lies_in(place_, 0u));
        let elder_stuff = stuff_of(lies_in(elder_place, 0u));      // its own, at every level: where two rocks meet, the short waves come into the parent's look a level or two later
        let strewn = strewn_in(place_, vec4f(stuff.breaks, elder_stuff.breaks), spot, land, job.level);
        var ground : Lie;
        var ground_there : Lie;
        var place_now = place_;
        var stuff_now = stuff;
        for (var k = 0u; k < looks; k++) {
            var one = lie_of(place_now, stuff_now, 0u, look_of(strewn, k), select(n, way, k == 1u), job.level - k);
            if (DUG) { if (opened) { one.colour = cut_through(one.colour, cuts_[k], formations, k, 1.0 + 0.45 * place_now.beds.x + 0.4 * place_now.grain.x); } }
//! tree-begin
            if (DUG) { one.colour = mix(one.colour, rings.colour[k], rings.part * cuts_[k].fresh * (1.0 - cuts_[k].put)); }
//! tree-end
            if (k == 0u) { ground = one; place_now = elder_place; stuff_now = elder_stuff; } else { ground_there = one; }
        }
        // What both have in common is said to be so: kept twice, it takes room that other threads could use.
        ground.up = place_.up; ground_there.up = place_.up;
        ground.lichen = place_.lichen[0]; ground_there.lichen = place_.lichen[1];
        let touching = vec2u(some, made[list].touching[block_of(cell)][1]);
        var own : Skin;
        var there : Skin;
        for (var k = 0u; k < looks; k++) {
            var ground_now = ground;
            if (k == 1u) { ground_now = ground_there; }
            there = skin(list, touching, ground_now, select(p, q, k == 1u), select(n, way, k == 1u), job.level - k, select(on, on_there, k == 1u));
            if (k == 0u) { own = there; }
        }
        let colour = pack_colour(own.colour);
        let faces = pack_normals(n, own.rough, there.rough);
        place[splat] = pack_place(p / 16.0, slide / apart);
        look[splat] = vec2u(faces, colour | bends);
        place[elder_from(F) + splat] = pack_elder(unpack_normal(faces), unpack_colour(colour), way, there.colour);
        leans[thread] = vec4i(vec3i(n * 4096.0), select(0, i32(65536.0 * shows_in(own.colour, there.colour, n, way)), looks == 2u));
        spots[thread] = vec3i(p * 256.0);
    }
    workgroupBarrier();
    // Three threads for each of the axes: the normals' sum, and the least and the most of the places. And one for what shows.
    if (l < 10u && count > 0u) {
        let k = l % 3u;
        let part = (turn.x >> 12u) & 15u;
        var sum = 0;
        var low = 1 << 20u;
        var high = 0;
        for (var i = 0u; i < count; i++) {
            if (l < 3u) { sum += leans[first + i][k]; }
            else if (l == 9u) { sum += leans[first + i].w; }
            else { low = min(low, spots[first + i][k]); high = max(high, spots[first + i][k]); }
        }
        if (l < 3u) { made[list].parts[part].lean[k] = sum; }
        else if (l == 9u) { made[list].parts[part].shows = sum; }
        else if (l < 6u) { made[list].parts[part].low[k] = low; }
        else { made[list].parts[part].high[k] = high; }
    }
}

// How much another picture a splat gives than its parent at the same spot: by the colour, and by how it faces, for that changes the light. Squared, 0 to 1.
fn shows_in(a: vec3f, b: vec3f, n: vec3f, m: vec3f) -> f32 {
    let colour = (a - b) / (dot(a + b, vec3f(0.5 / 3.0)) + 0.02);
    let light = n - m;
    return min(dot(colour, colour) / 3.0 + 0.5 * dot(light, light), 1.0);
}

var<workgroup> sums : Part;
var<workgroup> least : atomic<i32>;

@compute @workgroup_size(64)
fn page(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let list = group.x;
    let count = made[list].count;
    let full = (count + CHUNK - 1u) / CHUNK;
    if (l < 3u) {
        var sum = 0;
        var low = 1 << 20u;
        var high = 0;
        for (var k = 0u; k < full; k++) {
            sum += made[list].parts[k].lean[l];
            low = min(low, made[list].parts[k].low[l]);
            high = max(high, made[list].parts[k].high[l]);
        }
        sums.lean[l] = sum;
        sums.low[l] = low;
        sums.high[l] = high;
    }
    if (l == 3u) {
        var sum = 0;
        for (var k = 0u; k < full; k++) { sum += made[list].parts[k].shows; }
        sums.shows = sum;
    }
    if (l == 0u) { atomicStore(&least, 1 << 20u); }
    workgroupBarrier();

    let sum = vec3f(f32(sums.lean[0]), f32(sums.lean[1]), f32(sums.lean[2]));
    let axis = normalize(sum + vec3f(0.0, 1e-3, 0.0));
    var mine = 1 << 20u;
    for (var k = 0u; k * CHUNK + l < count; k++) {
        mine = min(mine, i32(dot(unpack_normal(look[made[list].chunks[k] * CHUNK + l].x), axis) * 65536.0));
    }
    atomicMin(&least, mine);
    workgroupBarrier();

    if (l == 0u) {
        let job = lists[list].job;
        let h = cell_size(job.level);
        let a = vec3f(f32(sums.low[0]), f32(sums.low[1]), f32(sums.low[2])) / 256.0;
        let b = vec3f(f32(sums.high[0]), f32(sums.high[1]), f32(sums.high[2])) / 256.0;
        let close = f32(atomicLoad(&least)) / 65536.0;
        var middle = (a + b) * 0.5;
        var reach = length(b - a) * 0.5 + 1.2 + SLIDE;
        if (count == 0u) { middle = vec3f(8.0); reach = 13.9; }
        let spread = select(sqrt(max(0.0, 1.0 - close * close)), 2.0, close <= 0.05 || count == 0u);
        let uneven = sqrt(max(0.0, 1.0 - dot(sum, sum) / pow(4096.0 * f32(max(count, 1u)), 2.0)));
        var bench = 0u;
        var asks = 1.0;
        if (count > 0u && job.level >= 10u && job.level <= 24u) {
            var open_ = 0.0;
            var bedded = 0.0;
            var high_ = 0.0;
            for (var c = 0u; c < 8u; c++) {
                let land = made[list].lands[c];
                let kind = made[list].kinds[c];
                let rocky = smoothstep(0.08, 0.38, kind.w + 0.4 * (land.x - 0.4));
                open_ += 0.125 * (1.0 - soil_holds(deep_soil(land.x, land.y), 0.12));
                bedded += 0.125 * max(bedded_of(kind.xyz), smoothstep(0.58, 0.85, land.x) * rocky);
                high_ += 0.125 * max(bedded_of(kind.xyz) * smoothstep(0.22, 0.48, land.x), smoothstep(0.52, 0.82, land.x));
            }
            let level_f = f32(job.level);
            let bench_env = smoothstep(11.0, 15.0, level_f) * (1.0 - smoothstep(21.0, 25.0, level_f));
            let crag_env = smoothstep(10.5, 13.5, level_f) * (1.0 - smoothstep(16.0, 19.0, level_f));
            let b0 = u32(round(15.0 * clamp(open_ * bedded * bench_env, 0.0, 1.0)));
            let s = clamp(R.rule.breaks + R.rule.bands, 0.0, 1.0);
            bench = u32(round(f32(b0) * s)) << 24u;
            asks = 1.0 + (CRAG_NEED - 1.0) * clamp(open_ * high_ * crag_env, 0.0, 1.0) * s;
        }
        // Never less than its rock asks for: one ledge in a brick of turf changes little in it on the whole, and came late.
        if (count > 0u && job.source != NONE && job.level <= WORTH_TO) { asks *= max(1.0, pow(sqrt(f32(sums.shows) / (65536.0 * f32(count))) / SHOWS_USUAL + 0.05, SHOWS_COUNTS)); }
        let parent = nodes[job.node].parent;
        pages[job.node] = Page(
            corner_of(job.at, job.level), 16.0 * h,
            middle * h, reach * h,
            axis, spread,
            h * made[list].apart, count, select(job.node, parent, parent != NONE) | bench | worth_word(asks) | remade_in(list, metres(Spot(corner_of(job.at, job.level), vec3f(8.0 * h))) * 0.001), uneven,
        );
    }
}
