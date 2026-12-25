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
    let e = max(i32((bitcast<u32>(v) >> 23u) & 0xffu) - 127, -14);     // halves below 2^-14 are spaced as there
    let step = bitcast<f32>(u32(e - 10 + 127) << 23u);                // 10 bits after the point
    return round(v / step) * step;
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
    return hash(WORLD_SEED ^ (u32(c.x) * 73856093u) ^ (u32(c.y) * 19349663u) ^ (u32(c.z) * 83492791u) ^ (seed * 2654435761u));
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
// Noise whose waves are 2^bits steps long, so 2^(bits - 8) metres. Each seed is shifted, or the waves of all
// sizes would have their zeros in the same places.
fn noise_in(s: Spot, bits: u32, seed: u32) -> f32 {
    let wave = f32(1u << bits) * STEP;
    let f = (vec3f(s.at & vec3i((1 << bits) - 1)) * STEP + s.rest) / wave + fract(f32(seed) * vec3f(0.618, 0.414, 0.732));
    let whole = floor(f);
    return noise((s.at >> vec3u(bits)) + vec3i(whole), f - whole, seed);
}

// The lie of the land, in waves of 33 km and more: where mountains are, and where it is dry. Each of these comes in two: what is
// made of the waves, and the same with the waves asked for. A small brick asks for the wide ones at its corners only (`WIDE`).
const ROUGH = 450.0;            // metres by which mountains stray from the map of the Earth
fn relief_of(s: Spot, n: vec3f) -> f32 {
    let up = normalize(metres(s));
    if (MAPPED) { return min(1.0, pow(earth_rough(up) / ROUGH, 0.6)); }
    let mountain = smoothstep(0.02, 0.40, n.x + 0.5 * n.y + 0.35 * n.z + 0.04);
    let hills = region(up,BANK_UP)*smoothstep(0.004,0.016,length(up-BANK_UP));
    let sheltered = max(lowland(up),max(region(up,SITE_BASALT)*0.85,region(up,BANK_UP)));
    return mountain*(1.0-sheltered)+hills*(0.28+0.43*mountain);
}
fn relief_at(s: Spot) -> f32 {
    if (MAPPED) { return relief_of(s, vec3f(0.0)); }
    return relief_of(s, vec3f(noise_in(s, 27u, 11u), noise_in(s, 25u, 12u), noise_in(s, 23u, 15u)));
}
fn relief_2(s: Spot) -> f32 {
    if (MAPPED) { return relief_of(s, vec3f(0.0)); }
    return relief_of(s, vec3f(noise_in(s, 27u, 11u), 0.0, 0.0));
}
fn relief_4(s: Spot) -> f32 {
    if (MAPPED) { return relief_of(s, vec3f(0.0)); }
    return relief_of(s, vec3f(noise_in(s, 27u, 11u), noise_in(s, 25u, 12u), 0.0));
}
fn arid_of(s: Spot, n: vec2f) -> f32 {
    let up = normalize(metres(s));
    if (max(max(basin(up), region(up, SITE_TUNDRA)), max(region(up, SITE_BASALT), region(up, SITE_LAGOON))) >= 1.0) { return 0.0; }
    if (MAPPED) { return moisture(up, 0.0); }
    let belt = (abs(up.y) - 0.40) / 0.22;
    return moisture(up, smoothstep(0.0, 0.3, n.x + 0.5 * n.y + 0.35 * exp(-belt * belt) - 0.12));
}
fn arid_at(s: Spot) -> f32 {
    if (MAPPED) { return arid_of(s, vec2f(0.0)); }
    return arid_of(s, vec2f(noise_in(s, 28u, 13u), noise_in(s, 24u, 14u)));
}
// How rocky a place is, 0 to 1, in waves of 16 and 8 m, and more so in the mountains.
fn rockiness_of(n: vec2f, relief: f32) -> f32 { return smoothstep(-0.05, 0.30, n.x + 0.4 * n.y + 0.4 * (relief - 0.4)); }
fn rockiness(s: Spot, relief: f32) -> f32 { return rockiness_of(vec2f(noise_in(s, 12u, 91u), noise_in(s, 11u, 92u)), relief); }
// The same, for cells too large to show it.
fn rocky_on_the_whole(relief: f32) -> f32 { return smoothstep(-0.35, 0.60, 0.4 * (relief - 0.4)); }

// A pocket of sediment along the measured bay. Keep the frame fixed as the eye
// turns or the water rises. Subtract in whole steps before converting to metres.
override BEACH : f32 = 1.0;
override OUTCROPS : f32 = 1.0;

fn bay_local(s: Spot) -> vec3f {
    let d = vec3f(s.at - BANK_ROOT)*STEP + s.rest;
    return vec3f(dot(d,BANK_X),dot(d,BANK_UP),dot(d,BANK_Z));
}
fn sand_cover(p: vec3f) -> f32 {
    if (BEACH == 0.0 || any(abs(p)>vec3f(55,6,55))) { return 0.0; }
    let x = p.x - 0.74*p.z + 5.5 + 1.2*sin(0.39*p.z);
    let z = p.z + 15.0;
    let bank = vec2f(x/19.0,z/26.0);
    let edge = dot(bank,bank) + 0.08*sin(p.x*1.23+p.z*0.3)*sin(p.z*0.85);
    let shallows = smoothstep(-3.7,-1.1,p.y)*(1.0-smoothstep(2.3,4.9,p.y));
    return BEACH*shallows*(1.0-smoothstep(0.36,1.0,edge));
}

// Warped crests. Cross seas break the train into patches and backwash
// softens the ridge at the tide line. Each scale enters the field only once.
fn sand_detail(p: vec3f, level: u32, fine: f32, cover: f32) -> f32 {
    var wave = 0.0;
    if (level == 23u) {
        let swash = 0.8*p.x - 0.6*p.z;
        let turn = 1.7*sin(p.z*1.6+p.x) + 0.46*sin(3.4*p.x);
        wave = 0.18*sin(18.8*swash + turn) * (0.55+0.45*cos(1.12*p.z-0.32*p.x));
    }
    if (level == 25u) {
        let cross_ = 0.6*p.x + 0.8*p.z;
        let run = 0.8*p.x - 0.6*p.z;
        let drift = 2.1*sin(1.7*cross_+0.83*run) + 1.05*sin(3.9*cross_-1.4*run) + 0.38*sin(10.0*cross_+3.0*run);
        let phase = run*49.5 + drift + 2.8*sin(1.74*run+cross_);
        let other = run*42.0 + 9.4*cross_ + drift*0.75;
        let train = smoothstep(-0.8,1.1,sin(1.5*run)+cos(2.3*cross_+0.8*run));
        let strength = 0.18+0.82*smoothstep(-0.18,0.74,p.y);
        wave = strength*mix(0.32*sin(other),0.55*sin(phase)+0.09*sin(2.0*phase-0.6),train);
    }
    return mix(fine, fine*select(0.21,0.46,level>=27u) - wave,cover);
}

// The coarsest shape: a ball, in metres above the ground.
fn base_height(p: vec3f) -> f32 { return length(p) - RADIUS; }

// How steep the waves are that a level adds, and how much they are ridges instead of hills. From 130 km down to
// 250 m the mountains and the plains differ; below that it is rock that matters.
// `high` is how high the ground lies there: valleys fill up and are smooth, peaks are rough.
fn steepness(level: u32, relief: f32, rock: f32, high: f32) -> vec2f {
    if (level >= 14u) { return vec2f(mix(0.034, 0.088, rock), 0.75 * rock); }
    let e = f32(level);
    if (MAPPED) {
        // The map holds waves down to some 20 km, so the first of ours are 16 km long. Finer ones stray from it by as much as the Earth does there: `STRAYS` is what all the
        // levels below add up to at a strength of 0.165 for each. Flat land has little of it in long waves and more in short ones.
        if (level <= LAST_SET - 1u) { return vec2f(0.0); }
        // Mountains are steepest over a kilometre or two. Measured from straight above, place by place: the numbers are in docs/log.md.
        let strays = 0.165 * ROUGH * pow(relief, 1.0 / 0.6) / STRAYS * mix(0.5, 0.95, relief) * exp2(0.36 * max(0.0, e - 8.0) * (1.0 - relief))
            * mix(1.0, 1.75, relief * smoothstep(8.0, 10.0, e));
        let least = 0.010 * exp2(-0.36 * (14.0 - e)) * clamp(abs(high) / 80.0, 0.3, 1.0);
        return vec2f(clamp(max(strays, least), 0.0, 0.245), 0.75 * relief);
    }
    if (level <= 3u) { return vec2f(0.0015, 0.0); }
    let wild = select(clamp((high - 100.0) / 1900.0, 0.25, 1.5), 1.0, level < 7u);
    let mountain = 0.165 * wild * exp2(-0.62 * max(0.0, 8.0 - e));
    let plain = max(0.0030, 0.042 * exp2(-0.36 * (14.0 - e)));
    return vec2f(mix(plain, mountain, relief), 0.75 * relief);
}
// Mountain ranges stand on land that is lifted as a whole. One level does it, coarse enough to hold it and fine
// enough for the shape of the ranges.
const STRAYS = 430.0;
const LIFTED = 6u;              // cells of 4 km
fn lift(relief: f32) -> f32 { return select(2300.0 * relief * relief, 0.0, MAPPED); }

fn octave(n: f32, steep: vec2f) -> f32 {
    let ridge = 0.34 - abs(n) * 1.5;
    return 8.0 * steep.x * mix(n, ridge, steep.y);
}
// The octave a level adds is worked out in refine.wgsl. Its waves are 8 cells long: shorter ones would not survive on its lattice.
const DETAIL_REACH = 1.60;      // cells: no octave moves the surface further

const KEEP = 4.0;       // cells: colour waves shorter than this are left out, and twice as long ones are whole
fn kept(wave: f32, h: f32) -> vec2f {       // for cells of h, and of 2 h
    return clamp((wave / vec2f(h, 2.0 * h) - KEEP) / KEEP, vec2f(0.0), vec2f(1.0));
}

// All that a colour depends on but the slope. A splat and its parent's look share it: the noise is what costs.
// Where there are two numbers, the second is for the parent.
struct Place {
    mineral : vec4f,
    deposit : f32,
    soil : vec3f,           // what lies bare between the plants
    up    : vec3f,
    relief : f32,
    sand  : f32,
    beach : f32,
    elevation : f32,
    alluvium : f32,
    lowland : f32,      // `basin`
    strand : vec2f,
    fleck : vec2f,
    snow  : f32,
    alpine : f32,       // too high for moss
    peaks : vec2f,      // how much the snow line is blurred by peaks and valleys too small to show
    rock  : vec2f,
    beds  : vec2f,      // layers in the rock, dark to light, -1 to 1
    rust  : vec2f,      // and grey to rust
    moss  : vec2f,      // light or dark
    grain : vec2f,
    coat  : Coat,       // grounds.wgsl
}

// The wide waves of the colour, from 16 km to 16 m, each a quarter of the one before. In steps, as the power of two.
const WIDEST_TONE = 22u;
const LAST_TONE   = 12u;

const FOLD_BITS = ROOT_BITS + 6u;       // a fold must be 64 bricks long: the thinnest layer shows any error
const ROCK_SMOOTH = 22u;        // a brick is a metre wide, the shortest wave 8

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
fn rock_kind(s: Spot) -> vec3f { return kind_of(vec4f(noise_in(s, 21u, 71u), noise_in(s, 18u, 72u), noise_in(s, 19u, 73u), noise_in(s, 17u, 74u))); }
// From this level on a brick is small beside all waves of the land, and asks for them at its corners only.
const LAND_SMOOTH = 10u;        // it is 4 km wide, the shortest wave 33
// Every wave a brick may ask for at its corners: how long it is, in bits, and its seed. In this order: relief, dryness, the kind of
// rock, how rocky, the folds, the wide tones.
const WIDE = array<vec2u, 21>(vec2u(27u, 11u), vec2u(25u, 12u), vec2u(23u, 15u), vec2u(28u, 13u), vec2u(24u, 14u),
    vec2u(21u, 71u), vec2u(18u, 72u), vec2u(19u, 73u), vec2u(17u, 74u), vec2u(12u, 91u), vec2u(11u, 92u),
    vec2u(20u, 60u), vec2u(17u, 61u), vec2u(14u, 62u), vec2u(12u, 63u),
    vec2u(22u, 322u), vec2u(20u, 320u), vec2u(18u, 318u), vec2u(16u, 316u), vec2u(14u, 314u), vec2u(12u, 312u));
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
    return vec3f(0.12 + 0.76 * unit(h), sign(tone) * sqrt(abs(tone)), unit(hash(h + 2u)));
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
struct Beds { tone : vec2f, rust : vec2f }
fn blotch_at(s: Spot, land: Land) -> f32 { return land.blotch + rest(s, land, 15u, 38u) + 0.6 * rest(s, land, 13u, 37u); }
fn depth_at(s: Spot, high: f32, land: Land, h: f32) -> f32 {
    var d = high + land.fold + folds(s, 0u, land.folds_from) + land.ripple;
    if (10u <= land.from_) { d += RIPPLE * noise_in(s, 10u, 33u); }
    if (7u <= land.from_ && h < 0.1) { d += RIPPLE_FINE * noise_in(s, 7u, 35u); }
    return d;
}
fn blotched(blotch: f32, bedded: f32, h: f32) -> Beds {        // rock of one piece is blotched, not banded
    let whole = kept(32.0, h) * (1.0 - bedded);
    return Beds(whole * 0.55 * blotch, whole * 1.1 * (blotch - 0.4));
}
// They show where the rock was laid bare lately, and drown in dust and cracks elsewhere.
fn laid_bare(blotch: f32, bedded: f32) -> f32 { return bedded * mix(0.35, 1.0, smoothstep(-0.35, 0.20, blotch)); }
fn beds_kept(k: u32, h: f32) -> vec2f { return kept(1.6 * thickness(k), h); }
fn beds_at(s: Spot, high: f32, land: Land, h: f32) -> Beds {
    if (h > 16.0) { return Beds(vec2f(0.0), vec2f(0.0)); }
    let blotch = blotch_at(s, land);
    var r = blotched(blotch, land.kind.x, h);
    if (land.kind.x <= 0.0) { return r; }
    let d = depth_at(s, high, land, h);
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
const RUST_LAG = 7.3;           // beds
// How far the beds stand out of the rock at one level, in its cells. Each size of bed is cut into the rock
// once, at the first level whose cells can hold it.
fn ledge_level(level: u32) -> i32 {
    for (var k = 0u; k < BEDS; k++) { if (level == 16u + 2u * k) { return i32(k); } }
    return -1;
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
const RIPPLE = 0.30;            // metres
const RIPPLE_FINE = 0.05;

const NO_PATCH = -99.0;         // `special` is not known: ask for it where it matters
// The land at a spot. A small brick asks for the waves that are long beside it at its corners only, and the sums here hold those:
// all of at least 2^from_ steps, the folds from 2^folds_from. The shorter ones are added where they are needed (`rest`).
struct Land {
    relief : f32,
    arid   : f32,
    kind   : vec3f,             // of rock: `rock_kind`
    tone   : f32,
    fold   : f32,
    rock   : f32,               // how rocky, before `rockiness_of`
    blotch : f32,
    moss   : f32,
    ripple : f32,               // metres, only of those twice as long
    patch_ : f32,               // of the stones of the brick's own class
    special : f32,              // of the grounds with a shape of their own: `patch_at`, grounds.wgsl
    from_  : u32,
    folds_from : u32,
}
fn land_at(s: Spot) -> Land { return Land(relief_at(s), arid_at(s), rock_kind(s), 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, NO_PATCH, 99u, 99u); }
fn rest(s: Spot, land: Land, bits: u32, seed: u32) -> f32 {
    if (bits >= land.from_) { return 0.0; }
    return noise_in(s, bits, seed);
}
// At four bricks long a wave bends by a thirteenth at most between the corners, which no colour shows. The folds move the beds by metres:
// they must be sixteen bricks long.
fn land_from(level: u32) -> u32 { return ROOT_BITS + 2u - level; }
const LEAST_TONE = 5u;
fn folds_from(level: u32) -> u32 { return ROOT_BITS + 4u - level; }

fn snow_on(up: vec3f, high: f32) -> f32 {
    // A windswept belt at the tree line leaves the low ground bare.
    // Snow lies all year where the warmest month stays below some 2.5 degrees. Around the tree line the ground is bare.
    if (MAPPED) { return high / 3200.0 + 0.875 - (earth_climate(up).z - 2.5) / 20.8; }
    let frost = mix(1.5*smoothstep(0.60,1.0,abs(up.y)),0.69,region(up,SITE_TUNDRA));
    return high / 3200.0 + frost;
}

// Every wave keeps its strength whatever the size of the cells, or the contrast would change on the way.
//
// A place is worked out in steps, each from the waves it needs and no others: a splat asks for them one after the other (emit.wgsl).
fn grain_at(s: Spot, h: f32, land: Land) -> vec2f {
    var grain = vec2f(land.tone);
    for (var bits = WIDEST_TONE; bits >= LAST_TONE; bits -= 2u) {
        if (bits >= land.from_) { continue; }
        let keep = kept(f32(1u << bits) * STEP, h);
        if (keep.x <= 0.0) { break; }
        grain += keep * noise_in(s, bits, 300u + bits);
    }
    // 2 m down to 4 mm. After 0 it wraps round. The sums hold none shorter than 2^5 steps (`FINE`, emit.wgsl), though at the two finest
    // levels one or two more are long beside a brick: those were in neither, and a sixth of the rock's pattern went out as you knelt.
    for (var bits = min(9u, max(land.from_, LEAST_TONE) - 1u); bits < 10u; bits--) {
        let keep = kept(f32(1u << bits) * STEP, h);
        if (keep.x <= 0.0) { break; }
        grain += keep * noise_in(s, bits, 300u + bits);
    }
    return clamp(grain * 0.28, vec2f(-1.0), vec2f(1.0));
}
fn bareness_at(s: Spot, h: f32, land: Land) -> vec2f {
    let rock = vec2f(rocky_on_the_whole(land.relief));
    let keep = kept(16.0, h);
    if (keep.x <= 0.0) { return rock; }
    return mix(rock, vec2f(rockiness_of(vec2f(land.rock + rest(s, land, 12u, 91u), rest(s, land, 11u, 92u)), land.relief)), keep);
}
fn moss_at(s: Spot, h: f32, land: Land) -> vec2f {
    let keep = kept(3.0, h);
    if (keep.x <= 0.0) { return vec2f(0.5); }
    return 0.5 + keep * 0.5 * (land.moss + rest(s, land, 10u, 34u));
}
// `high`: how high the ground lies at the spot, in metres. Not the spot itself, which may miss the ground by a part of its cell: from
// orbit that is kilometres, and such splats shone white, in dotted rings where bricks meet.
fn place_of(s: Spot, h: f32, land: Land, high: f32, grain: vec2f, rock: vec2f, moss: vec2f, beds: Beds) -> Place {
    var r : Place;
    r.up = normalize(metres(s));
    r.relief = land.relief;
    r.grain = grain;
    r.rock = rock;
    r.moss = moss;
    r.beds = beds.tone;
    r.rust = beds.rust;
    let bay = bay_local(s);
    r.mineral = minerals(r.up, land.arid, high);
    r.elevation = high-lake_level(r.up);
    r.lowland = basin(r.up);
    r.alluvium = r.lowland*(1.0-smoothstep(-0.14,0.46,r.elevation));
    r.deposit = sediment(r.up,high);
    r.soil = vec3f(0.155, 0.100, 0.060);
    if (MAPPED) { r.soil = soil_by(climate_of(r.up, high, land.arid), r.up); }
    r.beach = max(sand_cover(bay),r.deposit);
    if (EARTHLIKE && h <= 16.0) {
        var patch_ = land.special;
        if (patch_ == NO_PATCH && (r.rock.x > 0.6 || basin(r.up) > 0.0 || region(r.up, SITE_BASALT) > 0.0)) { patch_ = patch_at(s); }
        r.coat = coat_at(s, r.up, r.elevation, h, r.rock.x, patch_);
    }
    r.sand = land.arid * (1.0 - 0.8 * land.relief);
    if (r.deposit > 0.0) {
        // Flecks stay locked to whole steps even on the far side of the globe.
        r.fleck = 0.51*(unit(corner_hash(s.at+vec3i(floor(s.rest/STEP)),804u))-0.5)*kept(0.01,h);
        r.strand = vec2f(0.58*(1.0-smoothstep(0.06,1.34,high)));
    } else if (r.beach == 0.0) {
        if (WITH_SOIL && EARTHLIKE && h < 0.008) { r.fleck = 0.6*(unit(corner_hash(s.at+vec3i(floor(s.rest/STEP)),805u))-0.5)*kept(0.03,h); }
    } else {
        // Two sizes of quartz fragments, counted from the same place in the
        // bay at every level. Average the contrast away as a cell covers more.
        if (h < 0.008) {
            let grit = vec3i(floor(bay*1024.0));
            let fine = unit(corner_hash(grit,803u))-0.5;
            // Break up the edges of larger chips with the smaller grains.
            let cell = vec3i(floor(bay*210.0 + fine*0.85));
            let chips = unit(corner_hash(cell,804u))-0.5;
            r.fleck = 0.49*fine*kept(0.0078125,h) + 0.18*chips*kept(0.024,h);
        }
        // Fine dark grains collect along the high water mark.
        let wash = bay.y + 0.035*sin(1.3*bay.z+bay.x) + 0.012*sin(5.6*bay.x);
        let line = (1.0-smoothstep(0.01,0.085,abs(wash-0.42)))*kept(0.19,h);
        r.strand = (1.0-smoothstep(0.05,0.82,wash))*0.47 + line*0.25;
    }
    // Where cells are too large for the ranges to stand on lifted land, they lie lower than they will. The snow
    // knows better. On seeded worlds levels 2 and 4 already hold the wide parts of `lift`, so add only what is left.
    var snow_lift = 0.0;
    if (!MAPPED && h > 1.01 * cell_size(LIFTED)) {
        if (!EARTHLIKE || h > 1.01 * cell_size(2u)) {
            snow_lift = lift(land.relief);
        } else {
            let already = select(relief_4(s), relief_2(s), h > 1.01 * cell_size(4u));
            let beach_w = select(0.0, max(region(r.up, BANK_UP), max(region(r.up, SITE_LAGOON), region(r.up, SITE_BASALT))), h > 1.01 * cell_size(5u));
            let share = clamp(1.0 - landmark_weight(r.up) + beach_w, 0.0, 1.0);
            snow_lift = share * (lift(land.relief) - lift(already));
        }
    }
    r.snow = snow_on(r.up, high + snow_lift);
    r.alpine = smoothstep(1300.0, 2600.0, high);
    r.peaks = land.relief * 9.5 * sqrt(vec2f(h, 2.0 * h)) / 3200.0;
    return r;
}
// All of it, from the waves themselves.
fn place_at(s: Spot, h: f32, high: f32) -> Place {
    let land = land_at(s);
    return place_of(s, h, land, high, grain_at(s, h, land), bareness_at(s, h, land), moss_at(s, h, land), beds_at(s, high, land, h));
}

// Optional static snow trial. The poleward component of the slope reverses
// across the equator. The permanent snow that places stones stays unchanged.
override SNOW_ASPECT : f32 = 0.0;
fn snow_cover(s: Place, n: vec3f, k: u32, level: f32) -> f32 {
    var snow = s.snow;
    if (SNOW_ASPECT != 0.0) {
        let poleward = s.up.y * (n.y - level * s.up.y);
        snow += SNOW_ASPECT * poleward / (1.0 + 8.0 * s.peaks[k]);
    }
    return smoothstep(0.80 - s.peaks[k], 1.05 + s.peaks[k], snow - 0.25 * s.peaks[k] + 0.15 * s.grain[k]) * smoothstep(0.5, 0.75, level);
}

// Colour in linear light, for the splat itself (0) or for its parent (1).
fn ground_colour(s: Place, n: vec3f, k: u32) -> vec3f {
    let grain = s.grain[k];
    let rock = s.rock[k];
    let sort = mix(vec3f(0.262, 0.248, 0.232), vec3f(0.318, 0.238, 0.166), 0.5 + 0.5 * clamp(s.rust[k], -1.0, 1.0));
    let stone = stone_colour(s.mineral) * sort * (1.0 + 0.58 * clamp(s.beds[k], -1.3, 1.5)) * (1.0 + 0.55 * grain);
    // Dead leaves and wet black earth gather in patches between the living.
    let litter = select(0.0, smoothstep(-0.06, 0.34, grain + 0.75 * (s.moss[k] - 0.5)), WITH_SOIL && EARTHLIKE);
    let soil = mix(s.soil, vec3f(0.062, 0.042, 0.027), 0.72 * litter) * (1.0 + 0.6 * grain);
    let moss = mix(vec3f(0.085, 0.130, 0.035), vec3f(0.175, 0.190, 0.060), s.moss[k]) * (1.0 + 0.7 * grain);
    let level = dot(n, s.up);
    let flat_ = smoothstep(0.62, 0.86, level + 0.12 * grain) * (1.0 - 0.75 * s.alpine);
    let plants = mix(moss,vec3f(0.24,0.156,0.055)*(1.0+grain*0.6),s.mineral.x);
    var life = mix(plants,vec3f(0.128,0.114,0.072)*(1.0+grain*0.6),s.mineral.w);
    life = mix(life, mix(vec3f(0.070, 0.047, 0.028), vec3f(0.215, 0.148, 0.074), clamp(0.5 + 1.5 * grain + 1.6 * s.fleck[k], 0.0, 1.0)), 0.55 * litter * (1.0 - s.mineral.x));
    let upland = mix(mix(stone, soil, 0.35 * (1.0 - rock)*(1.0-s.mineral.y)), life,
        flat_ * (1.0 - 0.8 * rock)*(1.0-0.93*s.mineral.y));
    // Grey shingle in fast clear water, finer dark silt in the marsh.
    // Keep exposed bedrock on the steep sides of a cut.
    let silt = select(vec3f(0.176,0.153,0.119),vec3f(0.092,0.068,0.036),s.up.y<0.0);
    let gravel = mix(silt*(1.0+0.81*grain),0.72*stone,0.17+0.54*rock);
    let ground = mix(upland,gravel,s.alluvium*smoothstep(0.38,0.84,level));
    let snow = snow_cover(s, n, k, level);
    let ripple = 0.16 * select(0.0, s.coat.tone[k], s.coat.kind == DUNE);
    var dust = mix(vec3f(0.46,0.35,0.21),vec3f(0.52,0.216,0.079),s.mineral.x);
    if (MAPPED) { dust = mix(s.soil, dust, s.deposit); }
    let sand = dust * (1.0 + 0.25 * grain + ripple);
    let all = mix(mix(ground, sand, s.sand * smoothstep(0.55, 0.8, level)), vec3f(0.80, 0.83, 0.88), snow);
    let beach = mix(vec3f(0.62,0.493,0.325),vec3f(0.245,0.154,0.084),s.strand[k]);
    var grains = mix(vec3f(0.75,0.68,0.52),vec3f(0.61,0.265,0.091),s.mineral.x);
    grains = mix(grains,vec3f(0.042,0.043,0.049),s.mineral.y);
    let quartz = mix(beach,grains*(1.0-0.84*s.strand[k]),s.deposit)*(1.0 + 0.33*grain + s.fleck[k] + ripple);
    return clamp(coated(s, mix(all, quartz, s.beach*smoothstep(0.52,0.83,level)), level, k), vec3f(0.0), vec3f(1.0));
}

// The grounds with a shape of their own go over the plain ones.
fn coated(s: Place, under: vec3f, level: f32, k: u32) -> vec3f {
    let c = s.coat;
    if (!EARTHLIKE || c.kind == PLAIN || c.kind == DUNE) { return under; }
    let grain = s.grain[k];
    var colour = under;
    if (c.kind == BLOCK) {
        // Moss and dirt lie in the cracks of rock that is not too high for them.
        let dirt = mix(vec3f(0.030, 0.027, 0.023), vec3f(0.060, 0.085, 0.026), (1.0 - s.alpine) * smoothstep(0.35, 0.75, level) * s.moss[k]);
        // What lies bare is the rock itself, washed clean of soil.
        let bare = stone_colour(s.mineral) * mix(vec3f(0.262, 0.248, 0.232), vec3f(0.318, 0.238, 0.166), 0.5 + 0.5 * clamp(s.rust[k], -1.0, 1.0))
            * (1.0 + 0.40 * grain + 0.22 * c.tone[k] + 0.35 * clamp(s.beds[k], -1.0, 1.0));
        colour = mix(mix(colour, bare, 0.8 * c.cover[k]), dirt, 0.85 * c.joint[k]);
    }
    if (c.kind == COLUMN) {
        // Grey where it broke lately, browner where it has weathered, rusty along the joints of some columns.
        let fresh = mix(vec3f(0.062, 0.066, 0.074), vec3f(0.128, 0.121, 0.111), 0.5 + 0.38 * c.tone[k] + 0.42 * grain);
        let iron = smoothstep(0.62, 0.90, c.iron + 0.30 * grain) * (0.45 + 0.55 * smoothstep(0.02, 0.30, c.joint[k]));
        var rock = mix(fresh, vec3f(0.205, 0.098, 0.046) * (1.0 + 0.5 * grain), 0.62 * iron);
        // Lichen keeps off what the sea reaches.
        let lichen = (1.0 - c.shore) * smoothstep(0.62, 0.86, s.moss[k] + 0.22 * grain) * smoothstep(0.55, 0.85, level);
        rock = mix(rock, vec3f(0.262, 0.268, 0.196), 0.50 * lichen);
        rock = mix(rock, vec3f(0.017, 0.016, 0.016), 0.92 * min(1.0, c.joint[k] / max(c.cover[k], 0.02)));
        colour = mix(colour, rock * (1.0 - 0.45 * c.shore), c.cover[k]);
    }
    if (c.kind == PLATE) {
        let damp = 1.0 - smoothstep(0.10, 0.62, s.elevation + 0.10 * grain);
        let pale = select(vec3f(0.345, 0.312, 0.262), vec3f(0.330, 0.268, 0.190), s.up.y < 0.0);
        let mud = mix(pale, vec3f(0.118, 0.090, 0.062), damp) * (1.0 + 0.13 * c.tone[k] + 0.20 * grain);
        colour = mix(colour, mix(mud, vec3f(0.036, 0.028, 0.020), 0.9 * min(1.0, c.joint[k] / max(c.cover[k], 0.02))), c.cover[k] * smoothstep(0.55, 0.8, level));
    }
    return colour;
}

fn spline(t: f32) -> vec4f {
    let u = 1.0 - t;
    return vec4f(u * u * u, 3.0 * t * t * t - 6.0 * t * t + 4.0, -3.0 * t * t * t + 3.0 * t * t + 3.0 * t + 1.0, t * t * t) / 6.0;
}
fn spline_slope(t: f32) -> vec4f {
    let u = 1.0 - t;
    return vec4f(-u * u, 3.0 * t * t - 4.0 * t, -3.0 * t * t + 2.0 * t + 1.0, t * t) * 0.5;
}
