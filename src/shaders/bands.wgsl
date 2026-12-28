// WHY: the large shape of a mountainside. Its beds are of very different thickness, and of very different hardness: a hard one stands as a wall, one of 60 m over ten thin ones, and between two walls lies a bench, where
// soil, scree and snow stay. How hard a bed must be for that goes by how steep the land is. On a gentle slope hardly any does, on a steep one nearly all do, and then one wall stands on the next. Before, blocks of 80 m made all
// of that, each as high as the next, and whole ranges wore even steps like the lines of a map, on gentle slopes as well as on cliffs.
//
// A wall follows the joints, in piers of some 30 m that stand further forward or lie further back, each with its own lot for each bed; and water has cut gullies through all of them, from top to bottom. One level does it, whose cells of 8 m
// can hold it, and it moves the ground by three cells at most. The next ones break the walls into blocks (blocks.wgsl).
//
// Hills and benches have the same in small, with beds of 4 and 13 m, by a level whose cells are of 2 m: low walls that follow a bed for a hundred metres and end, and between them whole ground. There rock used to be broken wherever it crops
// out, in patches of 16 m, and dry hills were like a sponge.
//
// The hard beds here are the light ones of the colours (`bed_of`, field.wgsl), so painted bands and walls are the same ones. Uses field.wgsl and blocks.wgsl.

struct Stratum { low : f32, high : f32, hard : f32, lot : u32 }         // from where to where, metres in the beds
struct BedAt { low : f32, high : f32, tone : f32, thin : f32, i : i32 }
fn laid_at(t: f32, seed: u32) -> BedAt {
    let i = i32(floor(t));
    let here = bed_of(i, seed);
    let below = t - f32(i) < here.x;
    let j = select(i + 1, i - 1, below);
    let beside = bed_of(j, seed);
    if (below) { return BedAt(f32(j) + beside.x, f32(i) + here.x, here.y, here.z, i); }
    return BedAt(f32(i) + here.x, f32(j) + beside.x, beside.y, beside.z, j);
}
// How a mountainside is laid out. `size`: which of the three that is, from the cliffs on. `beds`: metres, how thick they are on the whole, and the thin ones that some are piles of, 0 for none; the last two sizes have those that the
// colours show (`thickness`, field.wgsl). `whole`: rock that has no beds, only joints: its walls are higher, and of one piece.
// `pier`: how wide those are, metres. `out`: how far a whole pier stands forward or lies back, and each of its beds. `need`: how hard a bed must be to stand up on level ground, and on steep, from and to which tilt. `lasts`: the
// waves by which walls end and begin again along their bed, in bits, and how much they count.
// `most`: cells, no further is the ground moved, nor so far in that the bricks before do not reach there (`CUTS_IN`, emit.wgsl). `rugged`: how far the land is high mountains, 0 to 1: more of the rock is bare there.
struct Layout { size : u32, beds : vec2f, pier : f32, out : vec2f, need : vec4f, lasts : vec2f, most : f32 }
fn layout_of(level: u32, whole: bool, rugged: f32) -> Layout {
    if (level == GREAT_AT) { return Layout(0u, vec2f(160.0, 0.0), 110.0, vec2f(20.0, 10.0), vec4f(0.95, 0.35, 0.03, 0.30), vec2f(18.0, 0.6), 1.6); }
    var r = Layout(1u, vec2f(thickness(0u), thickness(1u)), 34.0, vec2f(7.0, 4.0), vec4f(0.95, -0.15, 0.03, 0.36), vec2f(17.0, 0.4), 3.2);
    if (level == LOW_AT) { r = Layout(2u, vec2f(thickness(1u), thickness(2u)), 20.0, vec2f(3.0, 1.5), vec4f(mix(vec2f(0.80, 0.65), vec2f(0.65, 0.40), rugged), 0.0, 0.15), vec2f(15.0, 1.3), 3.2); }
    if (whole) { r.beds = vec2f(1.7 * r.beds.x, 0.0); r.pier *= 1.6; r.out *= 1.3; }
    return r;
}
const THIN_BEDS = 0.62;         // a thick bed that shows thin ones at least this much is a pile of those
fn bed_at_depth(deep: f32, l: Layout) -> Stratum {
    var r = Stratum(0.0, 0.0, 0.0, 0u);
    for (var k = 0u; k < 2u; k++) {         // the thick one, and in a pile the thin one in it. In a loop, as all that is asked twice in this file is: compilers write a function out wherever it is called, and four programs have this in them
        let wide = select(l.beds.x, l.beds.y, k == 1u);
        let t = laid_at(deep / wide, 69u + l.size + k);
        let one = Stratum(t.low * wide, t.high * wide, 0.5 + 0.5 * t.tone * abs(t.tone), hash2(bitcast<u32>(t.i), 7101u + k));      // so that all are as many: `bed_of` has few between hard and soft
        if (k == 1u) { return Stratum(max(r.low, one.low), min(r.high, one.high), 0.35 * r.hard + 0.65 * one.hard, one.lot); }
        r = one;
        if (t.thin < THIN_BEDS || l.beds.y <= 0.0) { break; }
    }
    return r;
}
// How far a bed stands up as a wall, 0 to 1. `tilt`: 1 less the cosine of the slope.
fn stands_up(hard: f32, tilt: f32, need: vec4f) -> f32 { return smoothstep(0.0, 0.2, hard - mix(need.x, need.y, smoothstep(need.z, need.w, tilt))); }

// Gullies: where a wave is zero that is drawn out four times down the slope. Counted along the joints, as they are.
fn drawn_out(at: vec3u, bits: u32, seed: u32) -> f32 {
    let b = vec3u(bits, bits, bits + 2u);
    return noise(vec3i(at >> b), vec3f(at & ((vec3u(1u) << b) - 1u)) / vec3f(vec3u(1u) << b), seed);
}
fn gully_at(ways: Ways, s: Spot) -> f32 {
    let at = vec3u(across_way(ways.a, s, 0.0), across_way(ways.b, s, 0.0), across_way(ways.c, s, 0.0));
    var sum = 0.0;
    for (var k = 0u; k < 2u; k++) { sum += select(1.0, 0.25, k == 1u) * drawn_out(at, 21u - k, 801u + k); }        // 128 m and 64 m
    return 1.0 - smoothstep(0.02, 0.16, abs(sum));
}
const GULLY = 14.0;             // metres deep
fn pier_end(i: i32) -> f32 { return f32(i) + 0.35 * (2.0 * unit(hash2(bitcast<u32>(i), 930u)) - 1.0); }        // in piers
fn lot_of(h: u32) -> f32 { return 2.0 * unit(hash(h)) - 1.0; }

// What all four parts round a place have in common: the slope, along the plumb line, along the joint that the wall follows and across it; how deep in the beds it lies, and how far along the wall.
struct Face { d : f32, rise : f32, along : f32, aside : f32, tilt : f32, cut : f32, deep : f32, x : f32, more : f32 }
// How far off the wall is of bed `b` in pier number `i`, for a place at depth `at`.
fn wall_of(f: Face, l: Layout, how: vec3f, b: Stratum, at: f32, i: i32) -> f32 {
    let k = how.x * stands_up(b.hard + f.more, f.tilt, l.need) * smoothstep(0.015, 0.075, f.tilt) * (1.0 - f.cut);
    let q = bitcast<u32>(i);
    let high = i32(floor(f.deep / 170.0 + unit(hash2(q, 940u))));   // a pier stands forward as a whole for so long, and each bed of it a little more or less
    let along = select(max(abs(f.along), 0.2), max(abs(f.along), 0.25), l.size > 0u);
    let scale = select(along, select(1.0, min(1.0, along / 0.45), l.size > 0u), l.beds.y <= 0.0);
    let out = how.z * scale * dot(l.out, vec2f(lot_of(hash2(q, bitcast<u32>(high))), lot_of(hash2(q, b.lot))));
    let middle = 0.5 * (pier_end(i - 1) + pier_end(i)) * l.pier;
    return (f.d + f.rise * ((at - f.deep) + k * (0.5 * (b.low + b.high) - at)) + k * (out + f.aside * clamp(middle - f.x, -0.6 * l.pier, 0.6 * l.pier))) / mix(1.0, along, k);
}
// Where the ground should come to lie, `d_` and that in metres. `slope`: how it lies there, by the parent's weights. `kind`: `rock_kind`, field.wgsl. `joints`: of the blocks that the next levels break out. `how`: `bands`, `gullies` and `piers` of
// `RockRule`.
fn bands_at(s: Spot, d_: f32, slope: vec3f, kind: vec3f, ways: Ways, joints: Ways, how: vec3f, l: Layout) -> f32 {
    let up = normalize(vec3f(ways.c));
    let n = normalize(slope);
    let rise = dot(n, up);
    let tilt = 1.0 - rise;
    var cut = 0.0;
    if (l.size == 1u && tilt > 0.06) { cut = min(how.y, 1.0) * smoothstep(0.06, 0.20, tilt) * gully_at(ways, s); }
    // The joints as they run over the level ground, and what lies square to each.
    let a = normalize(vec3f(joints.a) - up * dot(vec3f(joints.a), up));
    let b = normalize(vec3f(joints.b) - up * dot(vec3f(joints.b), up));
    let to_a = cross(b, up) / dot(a, cross(b, up));
    let to_b = cross(up, a) / dot(b, cross(up, a));
    let by_a = abs(dot(n, to_a)) > abs(dot(n, to_b));
    let place = vec3f(s.at & vec3i(0xffffff)) * STEP + s.rest;      // within its block of the world, where the joints run straight on
    let deep = altitude(s) + folds(s, 0u, 99u) + select(0.0, SLIPS.x, kind.y > 0.0) + select(0.0, SLIPS.y, kind.z > 0.0);
    let f = Face(d_ + GULLY * max(how.y, 1.0) * cut, rise, dot(n, select(to_b, to_a, by_a)), dot(n, select(to_a, to_b, by_a)), tilt, cut, deep, dot(place, select(a, b, by_a)), l.lasts.y * noise_in(s, u32(l.lasts.x), 960u));
    // Of four parts it lies in one: of two piers and two beds. As far as the nearest that is not what the place itself is.
    var i = i32(round(f.x / l.pier));
    var end = pier_end(i) * l.pier;
    let before = pier_end(i - 1) * l.pier;
    let after = pier_end(i + 1) * l.pier;
    if (abs(before - f.x) < abs(end - f.x)) { i -= 1; end = before; } else if (abs(after - f.x) < abs(end - f.x)) { i += 1; end = after; }
    let own = select(i + 1, i, f.x < end);
    let next = select(i, i + 1, f.x < end);
    var bed_ : Stratum;
    var other : Stratum;
    var line = deep;
    for (var k = 0u; k < 2u; k++) {
        let one = bed_at_depth(line, l);
        if (k == 1u) { other = one; break; }
        bed_ = one;
        let low = deep - one.low < one.high - deep;
        line = select(one.high + 0.01, one.low - 0.01, low);
    }
    let off = vec2f(abs(deep - line), abs(f.x - end));
    var here = 0.0;
    var r = 0.0;
    for (var j = 0u; j < 4u; j++) {
        let up_ = (j & 1u) != 0u;
        let across_ = j > 1u;
        var b_ = bed_;
        if (up_) { b_ = other; }
        let there = wall_of(f, l, how, b_, select(deep, line, up_), select(own, next, across_));
        if (j == 0u) { here = there; r = abs(here); continue; }
        let far = length(select(vec2f(0.0), off, vec2<bool>(up_, across_)));
        r = min(r, select(length(vec2f(there, far)), far, (there < 0.0) != (here < 0.0)));
    }
    return select(r, -r, here < 0.0);
}
// The same as a level does it, in its cells and outwards. `much`: how far there are any (`breaks_there`); the walls of a mountain have no low ones on them. `rock`: which it is, as in `style_at`.
fn bands_out(s: Spot, level: u32, d: f32, slope: vec3f, kind: vec3f, ways: Ways, joints: Ways, how: vec3f, rock: Broken, much: f32, relief: f32) -> f32 {
    let cell = cell_size(level);
    var there = smoothstep(LEAST_BROKEN, ALL_BROKEN, much) * rock.much;
    if (level == LOW_AT) { there *= 1.0 - smoothstep(0.08, 0.25, tilt_of(slope, vec3f(ways.c) / WAY)); }
    if (there <= 0.0) { return 0.0; }
    let l = layout_of(level, rock.kind == 0u, smoothstep(0.5, 1.0, relief));
    return there * clamp(d - bands_at(s, d * cell, slope, kind, ways, joints, how, l) / cell, -l.most, l.most) * far_from_turn(s.at + vec3i(floor(s.rest / STEP)), 16384.0);
}
