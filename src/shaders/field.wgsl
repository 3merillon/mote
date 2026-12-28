// WHY: what the ground is. One recipe, used by the bricks, by the splats' colours and by the exact view,
// so the three can be compared. Positive is air, negative is solid.
//
// The field is a pyramid. A brick is 16 cells on a side; its children are 8 bricks of half the cell. A
// child is its parent, refined without any error, plus one octave of new detail that the parent was too
// coarse to hold. So every brick costs the same, whether its cells are kilometres or millimetres.
//
// A brick keeps 19 x 19 x 19 weights of a cubic B-spline, for the lattice points -1 to 17, in units of its
// own cell.
//
// The world is as large as the Earth. There a 32-bit fraction is good to half a metre only. So a place is
// never kept as metres from the middle: it is a whole number of steps of 1/256 m, and a small rest.

const CELLS     = 16;
const SIDE      = 19u;
const STRIDE    = 6860u;        // 19 cubed, and one more: an even number of halves
const WORDS     = 3430u;        // STRIDE / 2: the words a brick's weights take
const ROOT_CELL = 262144.0;     // metres
const ROOT_LOW  = vec3i(-2, -2, -2);
const ROOTS     = vec3i(4, 4, 4);
const RADIUS    = 6371000.0;    // of the world, metres. The host reads it from here
const DEEPEST   = 29u;          // cells of half a millimetre
const STEP      = 0.00390625;   // metres
const ROOT_BITS = 30u;          // a brick of level 0 is 2^30 steps wide, one of level 29 is two

const NONE = 0xffffffffu;

// The weights are kept as 16-bit floats, two to a 32-bit word: `refine` writes them in pairs. They are unpacked here,
// so no card needs 16-bit floats in its shaders and every card keeps the same world in the same room. `o` counts
// weights; the words given are those from o / 2 on.
// The half nearest to v, ties to even, as a cast to f16 rounds. Packing it is then exact however the card's own
// packing rounds. Without it, on an RTX 3080 under D3D12 the ground came out different from the one made with f16,
// a little more at each level.
fn nearest_half(v: f32) -> f32 {
    // The exponent of the grid spacing and its exact reciprocal. Subnormals share the spacing at 2^-14.
    let e = max((bitcast<u32>(v) >> 23u) & 255u, 113u);
    return round(v * bitcast<f32>((264u - e) << 23u)) * bitcast<f32>((e - 10u) << 23u);
}
fn half_at(a: u32, o: u32) -> f32 { return unpack2x16float(a)[o & 1u]; }
fn three_at(a: u32, b: u32, o: u32) -> vec3f {
    let x = unpack2x16float(a); let y = unpack2x16float(b);
    return select(vec3f(x, y.x), vec3f(x.y, y), (o & 1u) == 1u);
}
fn four_at(a: u32, b: u32, c: u32, o: u32) -> vec4f {
    let x = unpack2x16float(a); let y = unpack2x16float(b); let z = unpack2x16float(c);
    return select(vec4f(x, y), vec4f(x.y, y, z.x), (o & 1u) == 1u);
}

fn cell_size(level: u32) -> f32 { return ROOT_CELL / f32(1u << level); }
fn corner_of(at: vec3i, level: u32) -> vec3i { return at << vec3u(ROOT_BITS - level); }

struct Spot { at : vec3i, rest : vec3f }        // steps, and metres beyond
fn metres(s: Spot) -> vec3f { return vec3f(s.at) * STEP + s.rest; }     // good to half a metre

// How high above the round world's surface, good to a millimetre: |p| - R = (|p|^2 - R^2) / (|p| + R), with
// the squares taken in whole numbers of 1/16 m, in two halves of 14 bits.
const R_WHOLE = 101936000;      // RADIUS * 16
fn altitude(spot: Spot) -> f32 {
    // First the rest becomes small too. In a brick of 500 km the way from its corner is so long that the sum at
    // the end, which is good for short ways only, was two kilometres off: the snow followed the grid of bricks.
    let steps = floor(spot.rest / STEP);
    let s = Spot(spot.at + vec3i(steps), spot.rest - steps * STEP);
    let p = s.at >> vec3u(4u);
    let hi = p >> vec3u(14u);
    let lo = p & vec3i(16383);
    let a = dot(hi, hi) - (R_WHOLE >> 14u) * (R_WHOLE >> 14u);
    let b = dot(hi, lo) - (R_WHOLE >> 14u) * (R_WHOLE & 16383);
    let c = dot(lo, lo) - (R_WHOLE & 16383) * (R_WHOLE & 16383);
    let away = length(vec3f(p));
    let whole = (f32(a) * 268435456.0 + f32(b) * 32768.0 + f32(c)) / (away + f32(R_WHOLE)) / 16.0;
    let rest = vec3f(s.at & vec3i(15)) * STEP + s.rest;
    let rise = dot(vec3f(p) / away, rest);
    return whole + rise + (dot(rest, rest) - rise * rise) * 8.0 / away;
}

fn corner_hash(c: vec3i, seed: u32) -> u32 {
    return hash((u32(c.x) * 73856093u) ^ (u32(c.y) * 19349663u) ^ (u32(c.z) * 83492791u) ^ (seed * 2654435761u));
}
// One of twelve ways a wave slopes at a lattice point, in two parts: so whoever asks for a point often can keep the first.
fn slope_of(c: vec3i, seed: u32) -> u32 { let h = corner_hash(c, seed); return (h % 12u) | (h & 48u); }
fn along_slope(way: u32, f: vec3f) -> f32 {
    let k = way & 15u;
    let u = select(f.y, f.x, k < 8u);
    let v = select(select(f.x, f.z, k >= 4u), f.y, k < 4u);
    return select(u, -u, (way & 16u) != 0u) + select(v, -v, (way & 32u) != 0u);
}
fn slope_at(c: vec3i, seed: u32, f: vec3f) -> f32 { return along_slope(slope_of(c, seed), f); }
// Gradient noise at cell c plus fraction f, about -0.9 to 0.9.
fn noise(c: vec3i, f: vec3f, seed: u32) -> f32 {
    let w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    var v : array<f32, 4>;
    for (var k = 0; k < 4; k++) {
        let o = vec3i(0, k & 1, k >> 1);
        v[k] = mix(slope_at(c + o, seed, f - vec3f(o)), slope_at(c + o + vec3i(1, 0, 0), seed, f - vec3f(o) - vec3f(1.0, 0.0, 0.0)), w.x);
    }
    return mix(mix(v[0], v[1], w.y), mix(v[2], v[3], w.y), w.z);
}
// The same in `w`, and in `xyz` how it rises along each axis from cell to cell.
fn noise_rising(c: vec3i, f: vec3f, seed: u32) -> vec4f {
    let w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    let by = 30.0 * f * f * (f * (f - 2.0) + 1.0);
    var r = vec4f(0.0);
    for (var k = 0u; k < 8u; k++) {
        let o = (vec3u(k, k >> 1u, k >> 2u) & vec3u(1u)) == vec3u(1u);
        let way = slope_of(c + vec3i(select(vec3u(0u), vec3u(1u), o)), seed);
        let v = along_slope(way, f - select(vec3f(0.0), vec3f(1.0), o));
        let on = select(1.0 - w, w, o);
        let more = select(-by, by, o);
        let rises = vec3f(along_slope(way, vec3f(1.0, 0.0, 0.0)), along_slope(way, vec3f(0.0, 1.0, 0.0)), along_slope(way, vec3f(0.0, 0.0, 1.0)));
        r += vec4f(on.x * on.y * on.z * rises + v * vec3f(more.x * on.y * on.z, on.x * more.y * on.z, on.x * on.y * more.z), on.x * on.y * on.z * v);
    }
    return r;
}
// Noise whose waves are 2^bits steps long, so 2^(bits - 8) metres. Each seed is shifted, or the waves of all
// sizes would have their zeros in the same places.
fn noise_in(s: Spot, bits: u32, seed: u32) -> f32 {
    let wave = f32(1u << bits) * STEP;
    let f = (vec3f(s.at & vec3i((1 << bits) - 1)) * STEP + s.rest) / wave + fract(f32(seed) * vec3f(0.618, 0.414, 0.732));
    let whole = floor(f);
    return noise((s.at >> vec3u(bits)) + vec3i(whole), f - whole, seed);
}
// Up to four waves, one after the other: with `noise_in` written out for each, waves were a quarter of the text of all programs that make ground and stones,
// and a first visit waits until all of it is compiled. Where fewer are asked for the last ones are 0 bits.
fn waves_in(s: Spot, bits: vec4u, seeds: vec4u) -> vec4f {
    var r = vec4f(0.0);
    var wave = bits;
    var seed = seeds;
    for (var k = 0u; k < 4u; k++) {
        var n = 0.0;
        if (wave.x != 0u) { n = noise_in(s, wave.x, seed.x); }
        r = vec4f(r.yzw, n);
        wave = wave.yzwx;
        seed = seed.yzwx;
    }
    return r;
}

// The lie of the land, in waves of 33 km and more: where mountains are, and where it is dry. Each of these comes in two: what is
// made of the waves, and the same with the waves asked for. A small brick asks for the wide ones at its corners only (`WIDE`).
fn relief_of(n: vec3f) -> f32 { return smoothstep(0.02, 0.40, n.x + 0.5 * n.y + 0.35 * n.z + 0.04); }
fn relief_at(s: Spot) -> f32 { return relief_of(waves_in(s, vec4u(27u, 25u, 23u, 0u), vec4u(11u, 12u, 15u, 0u)).xyz); }
fn arid_of(s: Spot, n: vec2f) -> f32 {
    let belt = (abs(normalize(metres(s)).y) - 0.40) / 0.22;
    return n.x + 0.5 * n.y + 0.35 * exp(-belt * belt) - 0.12;
}
fn sand_from(arid: f32) -> f32 { return smoothstep(0.0, 0.3, arid); }
fn arid_in(s: Spot) -> f32 { return arid_of(s, waves_in(s, vec4u(28u, 24u, 0u, 0u), vec4u(13u, 14u, 0u, 0u)).xy); }
fn arid_at(s: Spot) -> f32 { return sand_from(arid_in(s)); }
// Where a meadow closes, 0 to 1: on gentle, moist land, soil lies deep over the rock, so turf leaves little of it bare and few stones come through. That
// a place is steep it does not say: who asks knows the slope. It follows from what is known of a
// place already, and costs no wave of its own. `arid`: `arid_of`.
fn deep_soil(relief: f32, arid: f32) -> f32 { return smoothstep(0.80, 0.42, relief) * smoothstep(0.03, -0.11, arid); }
// How rocky a place is, 0 to 1, in waves of 16 and 8 m, and more so in the mountains.
fn rockiness_of(n: vec2f, relief: f32) -> f32 { return smoothstep(-0.05, 0.30, n.x + 0.4 * n.y + 0.4 * (relief - 0.4)); }
// The same, for cells too large to show it.
fn rocky_on_the_whole(relief: f32) -> f32 { return smoothstep(-0.35, 0.60, 0.4 * (relief - 0.4)); }

// The coarsest shape: a ball, in metres above the ground.
fn base_height(p: vec3f) -> f32 { return length(p) - RADIUS; }

// How steep the waves are that a level adds, and how much they are ridges instead of hills. From 130 km down to
// 250 m the mountains and the plains differ; below that it is rock that matters.
// `high` is how high the ground lies there: valleys fill up and are smooth, peaks are rough.
const CRAGS = 0.040;            // and how much steeper there, down to waves of a metre
fn steepness(level: u32, relief: f32, rock: f32, high: f32) -> vec2f {
    if (level >= 14u) {
        // In the mountains the ground is rock whether it crops out or not: under a hand of rubble a face is as craggy as beside it. With `rock` alone, which comes in patches of 16 m, half of every
        // mountainside was as smooth as a meadow.
        let crag = smoothstep(0.40, 0.85, relief);
        return vec2f(mix(0.034, 0.088 + CRAGS * crag * f32(level < 20u), max(rock, 0.70 * crag)), 0.75 * max(rock, 0.70 * crag));
    }
    let e = f32(level);
    if (level <= 3u) { return vec2f(0.0015, 0.0); }
    let wild = select(clamp((high - 100.0) / 1900.0, 0.25, 1.5), 1.0, level < 7u);
    let mountain = 0.165 * wild * exp2(-0.62 * max(0.0, 8.0 - e));
    let plain = max(0.0030, 0.042 * exp2(-0.36 * (14.0 - e)));
    return vec2f(mix(plain, mountain, relief), 0.75 * relief);
}
// Mountain ranges stand on land that is lifted as a whole. One level does it, coarse enough to hold it and fine
// enough for the shape of the ranges.
const LIFTED = 6u;              // cells of 4 km
fn lift(relief: f32) -> f32 { return 2300.0 * relief * relief; }

fn octave(n: f32, steep: vec2f) -> f32 {
    let ridge = 0.34 - abs(n) * 1.5;
    return 8.0 * steep.x * mix(n, ridge, steep.y);
}
// How far the land leans on the whole, whatever has been broken out of it: by its waves from 32 km down to 128 m. A mountainside that has come to be a flight of stairs is steep on its treads as well.
const LAND_LEANS_FROM = 6u;
const LAND_LEANS = 9u;               // levels from there on
fn lean_wave(at: vec3i, k: u32) -> vec4f {
    let bits = ROOT_BITS - 1u - (LAND_LEANS_FROM + k);
    return noise_rising(at >> vec3u(bits), vec3f(at & vec3i((1 << bits) - 1)) / f32(1u << bits), 200u + LAND_LEANS_FROM + k);
}
fn lean_in(wave: vec4f, k: u32, relief: f32, high: f32) -> vec3f {
    let steep = steepness(LAND_LEANS_FROM + k, relief, 0.0, high);
    return 0.9 * steep.x * mix(1.0, select(1.5, -1.5, wave.w > 0.0), steep.y) * wave.xyz;
}
fn tilt_of(face: vec3f, up: vec3f) -> f32 { return 1.0 - dot(face, up) / max(length(face), 1e-3); }     // 1 less the cosine of the slope
fn land_face(s: Spot, relief: f32) -> vec3f {
    let up = normalize(metres(s));
    let high = altitude(s);
    var face = up;
    for (var k = 0u; k < LAND_LEANS; k++) { face += lean_in(lean_wave(s.at, k), k, relief, high); }
    return face;
}
// How high the land lies in one direction from the middle of the world, out of the waves themselves: what `refine` adds level by level, but for one place and
// whatever level is drawn there. Of the waves only those that are long enough for cells of h show, and those little by little, so nothing changes in steps as the eye goes away. Of the
// others what they come to on the whole: ridges are no even waves, and without that the highest ranges stood 300 m higher from orbit than from the air, and were whiter.
// A weight of the lattice is a mean of what lies round it, which takes a tenth off a wave of eight cells. And what stands on a slope is moved along with it, so mountains come out
// higher than the sum of their waves: by 200 m, measured against the ground as drawn from 300 to 1200 km up. The two then differ by 70 m on the whole, in cells of any size.
const RIDGE_MEAN = 0.043;       // of `ridge` in `octave`, over all of the noise
fn land_height(up: vec3f, relief: f32, h: f32) -> f32 {
    var high = 0.0;
    for (var level = 1u; level <= 11u; level++) {
        let bits = ROOT_BITS - 1u - level;
        let keep = smoothstep(3.0, 7.0, f32(1u << bits) * STEP / h);
        let steep = steepness(level, relief, 0.0, high);
        var wave = 8.0 * steep.x * steep.y * RIDGE_MEAN;
        if (keep > 0.0) {
            let p = up * (RADIUS + high) / STEP;
            let at = vec3i(floor(p));
            let f = vec3f(at & vec3i((1 << bits) - 1)) / f32(1u << bits);
            wave = mix(wave, octave(0.9 * noise(at >> vec3u(bits), f, 200u + level), steep), keep);
        }
        high -= cell_size(level) * wave;
        if (level == LIFTED) { high += lift(relief); }
    }
    return high + 200.0 * relief;
}
// How high a place lies whose own cells are h wide and give it `high`: for them, and for cells twice as large. Small ones are right about it. Of large ones see `high_at` (snow-far.wgsl).
const LAND_FROM = vec2f(120.0, 600.0);      // metres a pixel is wide, or a cell nearly so
const A_PIXEL = 0.9;                        // of a cell: cells are 0.75 to 1.5 pixels wide
fn high_in(up: vec3f, relief: f32, high: f32, h: f32) -> vec2f {
    let wide = A_PIXEL * vec2f(h, 2.0 * h);
    let far = smoothstep(vec2f(LAND_FROM.x), vec2f(LAND_FROM.y), wide);
    var r = vec2f(high);
    for (var k = 0u; k < 2u; k++) { if (far[k] > 0.0) { r[k] = mix(high, land_height(up, relief, wide[k]), far[k]); } }
    return r;
}
// The octave a level adds is worked out in refine.wgsl. Its waves are 8 cells long: shorter ones would not survive on its lattice.
const DETAIL_REACH = 1.60;      // cells: no octave moves the surface further

const KEEP = 4.0;       // cells: colour waves shorter than this are left out, and twice as long ones are whole
fn kept(wave: f32, h: f32) -> vec2f {       // for cells of h, and of 2 h
    return clamp((wave / vec2f(h, 2.0 * h) - KEEP) / KEEP, vec2f(0.0), vec2f(1.0));
}

// Where a thing lies of which there is `share`: 0 or 1 at a point, as a sum of waves is higher there than all but so much of itself.
// `z`: those waves that are long enough for these cells, in parts of the whole sum's spread; `unseen`: the spread of the others, in the same
// parts. What comes out is the share within the cell, so its mean is `share` in cells of every size, and nothing jumps: it comes into focus.
// `soft`: how wide its edge is where nothing is unseen. Let no one wave lead in the sum, or it draws round spots, all of one size.
fn parted(share: f32, z: f32, unseen: f32, soft: f32) -> f32 {
    let p = clamp(share, 0.001, 0.999);
    return 1.0 / (1.0 + exp(-(log(p / (1.0 - p)) + 1.702 * z) / max(unseen, soft)));
}

// The wide waves of the colour, from 16 km to 16 m, each a quarter of the one before. In steps, as the power of two.
const WIDEST_TONE = 22u;
const LAST_TONE   = 12u;

// Layers of rock. They were laid down level, each as thick as it happened to be, and then tilted, folded and
// broken. So `depth` is not height, but how high a place lay before all that. Not all rock has layers: whole
// massifs are of one piece. Light beds are hard and dark ones soft, so the light ones stand out (refine.wgsl).

// The folds at least `least` steps long and shorter than `most`: in a small brick its corners say enough of
// the long ones. Bits, metres.
const FOLDS = array<vec2f, 4>(vec2f(20.0, 820.0), vec2f(17.0, 95.0), vec2f(14.0, 8.5), vec2f(12.0, 1.3));
fn folds(s: Spot, least: u32, most: u32) -> f32 {
    var sum = 0.0;
    for (var k = 0u; k < 4u; k++) {
        let bits = u32(FOLDS[k].x);
        if (bits >= least && bits < most) { sum += FOLDS[k].y * noise_in(s, bits, 60u + k); }
    }
    return sum;
}
// Of the rock at large: how far it has layers, 0 to 1, in waves of 8 and 1 km; and two smooth numbers whose
// zeros are faults, where one side has slipped against the other.
fn kind_of(n: vec4f) -> vec3f { return vec3f(smoothstep(-0.02, 0.16, n.x + 0.55 * n.y), n.z - 0.06, n.w + 0.05); }
fn rock_kind(s: Spot) -> vec3f { return kind_of(waves_in(s, vec4u(21u, 18u, 19u, 17u), vec4u(71u, 72u, 73u, 74u))); }
// From this level on a brick is small beside all waves of the land, and asks for them at its corners only.
const LAND_SMOOTH = 10u;        // it is 4 km wide, the shortest wave 33
const KINDS_SMOOTH = 14u;       // the same for the kind of rock: 256 m and 512 m, so only just
// Every wave a brick may ask for at its corners: how long it is, in bits, and its seed. In this order: relief, dryness, the kind of
// rock, how rocky, the folds, the wide tones, the provinces of rock.
const WIDE = array<vec2u, 23>(vec2u(27u, 11u), vec2u(25u, 12u), vec2u(23u, 15u), vec2u(28u, 13u), vec2u(24u, 14u),
    vec2u(21u, 71u), vec2u(18u, 72u), vec2u(19u, 73u), vec2u(17u, 74u), vec2u(12u, 91u), vec2u(11u, 92u),
    vec2u(20u, 60u), vec2u(17u, 61u), vec2u(14u, 62u), vec2u(12u, 63u),
    vec2u(22u, 322u), vec2u(20u, 320u), vec2u(18u, 318u), vec2u(16u, 316u), vec2u(14u, 314u), vec2u(12u, 312u),
    vec2u(25u, 75u), vec2u(23u, 76u));
// What these waves say of the land, for who wants more than one thing of it at a place: through one loop, for `noise_in` is long and the compiler writes it out wherever it is called. What was not asked
// for says nothing. `dry`: `arid_of`; `kind`: `rock_kind`; `rocky`: for `rockiness_of`; `province`: `province_in`, rocks.wgsl.
struct LandThere { relief : f32, dry : f32, kind : vec3f, rocky : vec2f, province : f32 }
const HOW_HIGH    = 0x0007u;    // the bits of the waves, as they stand in `WIDE`; the last two of that are its bits 11 and 12
const HOW_DRY     = 0x0018u;
const WHICH_KIND  = 0x01e0u;
const HOW_ROCKY   = 0x0600u;
const WHICH_ROCKS = 0x1800u;
fn land_there(s: Spot, asked: u32) -> LandThere {
    // Handed on from place to place: written to by number, they would lie in the card's slow memory.
    var a = vec4f(0.0);
    var b = a;
    var c = a;
    var last = 0.0;
    for (var k = 0u; k < 13u; k++) {
        let wave = WIDE[select(k, k + 10u, k > 10u)];
        var n = 0.0;
        if (((asked >> k) & 1u) != 0u) { n = noise_in(s, wave.x, wave.y); }
        a = vec4f(a.yzw, b.x);
        b = vec4f(b.yzw, c.x);
        c = vec4f(c.yzw, last);
        last = n;
    }
    return LandThere(relief_of(a.xyz), arid_of(s, vec2f(a.w, b.x)), kind_of(vec4f(b.yzw, c.x)), c.yz, dot(vec2f(c.w, last), vec2f(1.0, 0.5)));
}
// Across a fault the beds of one side are not pushed through the slip, metres in a few: that crowded them to a cell
// apart, the field grew five times steeper than a distance, and bricks with ground in them were taken for empty (holes
// along the fault, a ragged edge against the sky). The beds of either side fade into each other instead, over a zone
// as narrow as the fault looks but no narrower than the level that cuts beds of size k can hold: four of its cells,
// in units of the noise whose zero the fault is (its slope is at most 1.5e-3 and 5.9e-3 a metre).
const SLIPS = vec2f(31.0, 8.5);         // metres, of the two faults
fn fault_zone(k: u32) -> vec2f {
    let cell = 4.0 / f32(1u << (2u * k));                               // of level 16 + 2k
    return max(vec2f(0.004, 0.008), 2.0 * cell * vec2f(1.5e-3, 5.9e-3));
}
// How far across the two faults a place lies, 0 to 1; and of each of the four sides how far its beds have slipped, and how much it
// counts there.
fn across_faults(kind: vec3f, k: u32) -> vec2f {
    let zone = fault_zone(k);
    return vec2f(smoothstep(-zone.x, zone.x, kind.y), smoothstep(-zone.y, zone.y, kind.z));
}
fn side_of(past: vec2f, j: u32) -> vec2f {
    let beyond = vec2<bool>((j & 1u) == 1u, j > 1u);
    let slip = select(vec2f(0.0), SLIPS, beyond);
    let share = select(1.0 - past, past, beyond);
    return vec2f(slip.x + slip.y, share.x * share.y);
}

const BEDS = 5u;
fn thickness(k: u32) -> f32 { return array<f32, 5>(46.0, 13.2, 3.8, 1.09, 0.31)[k]; }      // of a mean bed, metres
// A number for the bed at depth `d`, in beds. Each ends where it likes, so they are a fifth to nearly twice as
// thick as the mean. `soft` is the width of the line between two. x: -1 soft and dark to 1 hard and light,
// and few are between. y: 0 to 1, how much thinner beds show within this one.
fn bed(d: f32, seed: u32, soft: f32) -> vec2f {
    let i = floor(d);
    return between_beds(bed_of(i32(i), seed), bed_of(i32(i) + 1, seed), d - i, soft);
}
fn bed_of(i: i32, seed: u32) -> vec3f {         // where it ends, and the two numbers
    let h = hash2(bitcast<u32>(i), seed);
    let tone = unit(hash(h + 1u)) * 2.0 - 1.0;
    // Rounded as the tables of refine.wgsl and emit.wgsl keep them. A brick with a fault in it asks here and the one beside it there, and both must come to the same ground: a hair apart, one had a block that the other had not.
    return vec3f(round((0.12 + 0.76 * unit(h)) * 4095.0) / 4095.0, 2.0 * round((0.5 + 0.5 * sign(tone) * sqrt(abs(tone))) * 1023.0) / 1023.0 - 1.0, round(unit(hash(h + 2u)) * 1023.0) / 1023.0);
}
fn between_beds(here: vec3f, there: vec3f, f: f32, soft: f32) -> vec2f {
    return mix(here.yz, there.yz, smoothstep(here.x - soft, here.x + soft, f));
}
// How much the beds of size k show at depth d: some thick ones are all of a piece, others finely banded.
fn banded(d: f32, k: u32) -> f32 {
    var show = 1.0;
    for (var j = 0u; j < min(k, 2u); j++) { show *= mix(0.12, 1.25, bed(d / thickness(j), 70u + j, 0.03).y); }
    return show;
}

// The beds in the colours. `depth`: see `folds`. Small ripples along every line, or the thin ones look ruled.
// `deep`: how deep in them the place lies, metres; `ripple` and `blotch`: how its lines are bent, for the marks of the rock (rocks.wgsl).
struct Beds { tone : vec2f, rust : vec2f, deep : f32, ripple : f32, blotch : f32 }
fn blotch_at(s: Spot, land: Land) -> f32 { return land.blotch + rest(s, land, 15u, 38u) + 0.6 * rest(s, land, 13u, 37u); }
fn ripple_at(s: Spot, land: Land, h: f32) -> f32 {
    var d = land.ripple;
    if (10u <= land.from_) { d += RIPPLE * noise_in(s, 10u, 33u); }
    if (7u <= land.from_ && h < 0.1) { d += RIPPLE_FINE * noise_in(s, 7u, 35u); }
    return d;
}
fn depth_at(s: Spot, high: f32, land: Land, ripple: f32) -> f32 { return high + land.fold + folds(s, 0u, land.folds_from) + ripple; }
fn unstained(bedded: f32) -> f32 { return -0.44 * (1.0 - bedded); }     // so rust is rare there, in cells of any size
fn blotched(blotch: f32, bedded: f32, h: f32) -> Beds {        // rock of one piece is blotched, not banded
    let whole = kept(32.0, h) * (1.0 - bedded);
    return Beds(whole * 0.55 * blotch, whole * 1.1 * blotch + unstained(bedded), 0.0, 0.0, blotch);
}
// They show where the rock was laid bare lately, and drown in dust and cracks elsewhere.
fn laid_bare(blotch: f32, bedded: f32) -> f32 { return bedded * mix(0.35, 1.0, smoothstep(-0.35, 0.20, blotch)); }
fn beds_kept(k: u32, h: f32) -> vec2f { return kept(1.6 * thickness(k), h); }
fn beds_at(s: Spot, high: f32, land: Land, h: f32) -> Beds {
    if (h > 16.0) { return Beds(vec2f(0.0), vec2f(unstained(land.kind.x)), select(0.0, depth_at(s, high, land, 0.0), h < BANDS_TO), 0.0, 0.0); }
    let ripple = ripple_at(s, land, h);
    return beds_of(blotch_at(s, land), ripple, depth_at(s, high, land, ripple), land, h);
}
fn beds_of(blotch: f32, ripple: f32, d: f32, land: Land, h: f32) -> Beds {
    var r = blotched(blotch, land.kind.x, h);
    r.ripple = ripple;
    r.deep = d;
    if (land.kind.x <= 0.0) { return r; }
    var weight = 0.50 * laid_bare(blotch, land.kind.x);
    for (var k = 0u; k < BEDS; k++) {
        let thick = thickness(k);
        let keep = beds_kept(k, h);
        if (keep.x <= 0.0) { break; }
        let past = across_faults(land.kind, k);
        var tone = 0.0;
        var rust = 0.0;
        for (var j = 0u; j < 4u; j++) {
            let side = side_of(past, j);
            if (side.y <= 0.0) { continue; }
            tone += side.y * bed((d + side.x) / thick, 70u + k, 0.03).x * banded(d + side.x, k);
            if (k < 2u) { rust += side.y * bed((d + side.x) / thick + RUST_LAG, 80u + k, 0.08).x; }
        }
        r.tone += keep * weight * tone;
        r.rust += keep * 0.6 * land.kind.x * rust;
        weight *= 0.88;
    }
    return r;
}
const BANDS_TO = 128.0;          // metres: in larger cells not even bands of rock show (`LIME_SHOWS`, cover.wgsl)
const RUST_LAG = 7.3;           // beds
// How far the beds stand out of the rock at one level, in its cells. Each size of bed is cut into the rock
// once, at the first level whose cells can hold it.
fn ledge_level(level: u32) -> i32 {
    let d = level - 16u;
    return select(-1, i32(d >> 1u), d < 2u * BEDS && (d & 1u) == 0u);
}
fn ledge(s: Spot, high: f32, bent: f32, kind: vec3f, k: u32) -> f32 {
    var d = high + bent;
    if (k >= 2u) { d += RIPPLE * noise_in(s, 10u, 33u); }         // asked with `select`, it was paid for by the thick beds too
    return ledge_at(d, kind, k);
}
fn ledge_at(d: f32, kind: vec3f, k: u32) -> f32 {
    let past = across_faults(kind, k);
    var sum = 0.0;
    for (var j = 0u; j < 4u; j++) {
        let side = side_of(past, j);
        if (side.y > 0.0) { sum += side.y * bed((d + side.x) / thickness(k), 70u + k, 0.04).x * banded(d + side.x, k); }
    }
    return kind.x * sum * LEDGES[k];
}
const LEDGES = array<f32, 5>(0.85, 0.80, 0.70, 0.60, 0.50);
// Wind and water work on steep rock in the mountains; under moss the beds lie as they were. And in the mountains the thickest beds stand as walls already (bands.wgsl).
fn ledges_show(relief: f32, k: u32) -> f32 { return mix(0.15, 1.0, relief) * select(1.0, 1.0 - smoothstep(0.40, 0.50, relief), k == 0u); }
const RIPPLE = 0.30;            // metres
const RIPPLE_FINE = 0.05;

// The land at a spot. A small brick asks for the waves that are long beside it at its corners only, and the sums here hold those:
// all of at least 2^from_ steps, the folds from 2^folds_from. The shorter ones are added where they are needed (`rest`).
struct Land {
    relief : f32,
    arid   : f32,               // `arid_of`: sand lies where it is more than 0
    kind   : vec3f,             // of rock: `rock_kind`
    tone   : f32,
    fold   : f32,
    rock   : f32,               // how rocky, before `rockiness_of`
    blotch : f32,
    moss   : f32,
    ripple : f32,               // metres, only of those twice as long
    patch_ : f32,               // of the stones of the brick's own class
    province : f32,             // which rocks there are: `province_in`, rocks.wgsl. All of it, not a sum
    crust  : vec2f,             // the two sums that lichen follows, and the wide waves of `tone` alone
    wander : f32,
    clump  : f32,               // and the sum that tussocks follow
    from_  : u32,
    folds_from : u32,
}
fn rest(s: Spot, land: Land, bits: u32, seed: u32) -> f32 {
    if (bits >= land.from_) { return 0.0; }
    return noise_in(s, bits, seed);
}
// At four bricks long a wave bends by a thirteenth at most between the corners, which no colour shows. The folds move the beds by metres:
// they must be sixteen bricks long.
fn land_from(level: u32) -> u32 { return ROOT_BITS + 2u - level; }
const LEAST_TONE = 5u;
fn folds_from(level: u32) -> u32 { return ROOT_BITS + 4u - level; }

// How far a slope turns from the noon sun, -1 to 1: snow stays longer there.
fn from_noon(n: vec3f, up: vec3f) -> f32 { return dot(n, vec3f(0.0, 1.0, 0.0) - up * up.y) * sign(up.y) * smoothstep(0.05, 0.4, abs(up.y)); }
// How cold it is on the whole over the year, in heights of 3200 m. Where snow lies, and when: snow.wgsl.
fn snow_on(up: vec3f, high: f32) -> f32 { return high / 3200.0 + polar_at(up); }    // more than 1: all white
fn polar_at(up: vec3f) -> f32 {
    var front = 0.0;            // `polar` asks for it only there
    if (abs(up.y) > 0.71) { front = front_at(up); }
    return polar(up, front);
}
// The part of it that comes from how far north or south a place lies. `front`: `front_at`, two dozen sines, for who needs it twice.
fn polar(up: vec3f, front: f32) -> f32 {
    let lat = abs(up.y);
    // Its edge on low land runs in tongues (`front_at`). Not in the mountains nearer the middle of the world, where the ground alone draws it.
    let ahead = select(0.0, front * smoothstep(0.71, 0.80, lat), lat > 0.71);
    return 1.5 * smoothstep(0.60, 1.0, lat + ahead);
}

// Every wave keeps its strength whatever the size of the cells, or the contrast would change on the way.
//
// A place is worked out in steps, each from the waves it needs and no others: a splat asks for them one after the other (emit.wgsl).
//
// The same waves say more than how light the rock is: what of it is as fine as crystals (`speck`), and where lichen grows, by two sums
// that have little to do with each other. A wave costs, a sum of waves does not. What each of the short ones, from 4 mm to 2 m, counts for:
struct Grains { grain : vec2f, speck : vec2f, crust_a : vec2f, crust_b : vec2f, wander : vec2f, clump : vec2f }
const COUNTS = array<vec4f, 10>(vec4f(0.0, 0.0, 0.8, 0.0), vec4f(0.0, 0.0, 0.9, 0.0), vec4f(0.20, 0.0, 0.9, 0.0), vec4f(0.35, 0.45, 0.8, 0.15), vec4f(0.50, -0.45, 0.45, 0.25),
    vec4f(0.75, 0.60, 0.0, 0.40), vec4f(0.70, -0.45, 0.0, 0.60), vec4f(0.0, 0.60, 0.0, 0.90), vec4f(0.35, -0.30, 0.0, 0.80), vec4f(0.0, 0.0, 0.0, 0.55));
// And the wide ones, from 16 km to 16 m, in what makes one stretch of land differ from the next and bends the lines on it: the shorter, the less.
// With all of them alike a line ran in circles 16 m wide.
const WANDERS = array<f32, 6>(1.0, 1.0, 0.7, 0.35, 0.13, 0.045);
fn grain_at(s: Spot, h: f32, land: Land) -> Grains {
    var r = Grains(vec2f(0.0), vec2f(0.0), vec2f(land.crust.x), vec2f(land.crust.y), vec2f(land.wander), vec2f(land.clump));
    var grain = vec2f(land.tone);
    // From 16 km down to 16 m, and from 2 m to 4 mm. The sums hold none shorter than 2^5 steps (`FINE`, emit.wgsl), though at the two finest
    // levels one or two more are long beside a brick: those were in neither, and a sixth of the rock's pattern went out as you knelt.
    let fine = min(9u, max(land.from_, LEAST_TONE) - 1u);
    for (var bits = WIDEST_TONE; ;) {
        if (bits < LAST_TONE || bits < land.from_) {
            let keep = kept(f32(1u << bits) * STEP, h);
            if (keep.x <= 0.0) { break; }
            let own = keep * noise_in(s, bits, 300u + bits);
            grain += own;
            if (bits >= LAST_TONE) { r.wander += WANDERS[(WIDEST_TONE - bits) >> 1u] * own; }
            else {
                r.crust_a += COUNTS[bits].x * own;
                r.crust_b += COUNTS[bits].y * own;
                r.speck += COUNTS[bits].z * own;
                r.clump += COUNTS[bits].w * own;
            }
        }
        if (bits == 0u) { break; }
        bits = select(select(bits - 1u, fine, bits == LAST_TONE), bits - 2u, bits > LAST_TONE);
    }
    r.grain = clamp(grain * 0.28, vec2f(-1.0), vec2f(1.0));
    return r;
}
// The mean of `rockiness_of` over its waves, measured. The guess above, which shapes the ground, is half of that on the plains, and as a colour
// it showed: rectangles of another tint where the cells become small enough for the patches.
fn bare_on_the_whole(relief: f32) -> f32 { return 0.179 + relief * (0.36 + 0.10 * relief); }
// The two waves that say where rock comes through, in one sum: `rockiness_of`.
fn rock_waves(s: Spot, land: Land) -> f32 { return land.rock + rest(s, land, 12u, 91u) + 0.4 * rest(s, land, 11u, 92u); }
fn bareness_at(waves: f32, h: f32, land: Land) -> vec2f {
    let rock = vec2f(bare_on_the_whole(land.relief));
    let keep = kept(16.0, h);
    if (keep.x <= 0.0) { return rock; }
    return mix(rock, vec2f(rockiness_of(vec2f(waves, 0.0), land.relief)), keep);
}
fn moss_at(s: Spot, h: f32, land: Land) -> vec2f {
    let keep = kept(3.0, h);
    if (keep.x <= 0.0) { return vec2f(0.5); }
    return 0.5 + keep * 0.5 * (land.moss + rest(s, land, 10u, 34u));
}

fn spline(t: f32) -> vec4f {
    let u = 1.0 - t;
    return vec4f(u * u * u, 3.0 * t * t * t - 6.0 * t * t + 4.0, -3.0 * t * t * t + 3.0 * t * t + 3.0 * t + 1.0, t * t * t) / 6.0;
}
fn spline_slope(t: f32) -> vec4f {
    let u = 1.0 - t;
    return vec4f(-u * u, 3.0 * t * t - 4.0 * t, -3.0 * t * t + 2.0 * t + 1.0, t * t) * 0.5;
}
