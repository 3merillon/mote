// WHY: what grows on bare stone. A crust of lichen begins as a speck and widens by a millimetre a year, so a rock that has lain still for centuries carries
// hundreds of discs of every age, a few centimetres wide at most: grey ones that have met all over, like the fields of a map, with a thin black line between
// two, and yellow-green or orange ones strewn over them, each with a dark rim. The outline of a wave cut at one height looks like none of that: it
// gives one large smooth patch with holes. So the discs are sown one by one, and further off than some metres, where they are too small to see, stone takes on
// as much of their colour as there is of them.
//
// Old crusts do crack into tiles of 1 to 2 mm, and once they were drawn so, each with its dark line round it. It is true, and it looked like the skin of a snake: the eye takes a net of
// even meshes for something made. So a crust is a crumbly thing here, without a line in it, and its rim is frayed at three sizes. The same net at 25 cm is right for dried mud (pans.wgsl).

// Where a disc begins, one in each cell of a grid: `first` is how old lichen there must be to reach this far, `next` the same for the one that comes after it.
const GREY_BITS = 4u;           // cells of 6 cm
const BRIGHT_BITS = 3u;         // and of 3
const REACH = 0.75;             // of a cell, the radius of the oldest: any wider and it would reach past the eight cells that are asked
const WIDEST = vec2f(0.0469, 0.0234);       // metres
struct Disc { first : f32, next : f32, odd : f32 }
fn discs_at(s: Spot, bits: u32, seed: u32) -> Disc {
    let f = (vec3f(s.at & vec3i((1 << bits) - 1)) * STEP + s.rest) / (f32(1u << bits) * STEP);
    let low = floor(f - 0.5);
    let c = (s.at >> vec3u(bits)) + vec3i(low);
    var r = Disc(9.0, 9.0, 0.0);
    for (var k = 0u; k < 8u; k++) {
        let o = vec3i(vec3u(k, k >> 1u, k >> 2u) & vec3u(1u));
        let a = corner_hash(c + o, seed); let b = hash(a); let d = hash(b);
        let off = length(f - low - vec3f(o) - 0.25 - 0.5 * vec3f(unit(a), unit(b), unit(d))) / REACH;
        if (off >= 1.0) { continue; }
        let born = off + unit(hash(d + 1u));
        if (born < r.first) { r = Disc(born, r.first, unit(hash(d + 2u))); } else { r.next = min(r.next, born); }
    }
    return r;
}
// How rough a crust is there, about -1 to 1: warts and crumbs, in waves of 8 and 4 mm. And how far its rim runs out or stays behind, metres, in waves of 3 cm and less.
fn crumbs_at(s: Spot, h: f32) -> f32 {
    let keep = vec2f(kept(0.0078, h).x, kept(0.0039, h).x);
    if (keep.x <= 0.0) { return 0.0; }
    var sum = 0.0;
    for (var k = 0u; k < 2u; k++) { if (keep[k] > 0.0) { sum += select(1.0, 0.8, k == 1u) * keep[k] * noise_in(s, 1u - k, 873u + k); } }
    return 2.6 * sum;
}
fn frayed_at(s: Spot) -> f32 {
    var sum = 0.0;
    for (var k = 0u; k < 3u; k++) { sum += (0.016 - 0.005 * f32(k)) * noise_in(s, 3u - k, 875u + k); }
    return sum;
}
// How old they must be to cover so much of a stone. Fitted to a count of a hundred thousand spots.
fn age_for(share: f32) -> f32 {
    let x = -0.565 * log(1.0 - min(share, 0.93));
    return 1.363 * pow(x, 0.245) + 0.055 * x * x * x * x;
}

// All a stone needs to know of a spot, for cells of `h`. `a`, `b`: where the bright ones and the grey ones are thick, in parts of a wave's spread, and what
// of that these cells cannot show.
struct Lichen { spot : Spot, grey : Disc, bright : Disc, a : f32, b : f32, unseen : vec2f, shown : vec2f, h : f32, speck : f32 }

const GREY_CRUST = vec3f(0.320, 0.325, 0.292);
const MAP_CRUST = vec3f(0.235, 0.255, 0.085);
const OLD_MAP = vec3f(0.280, 0.305, 0.198);       // a map lichen that has lost its yellow
const ORANGE_CRUST = vec3f(0.420, 0.185, 0.045);
const BETWEEN = vec3f(0.030, 0.030, 0.026);
const RIM = 0.0014;             // metres
const RIMS = 0.20;              // of a bright disc is rim, on the whole
const SEAMS = 0.025;            // and of the grey ones seam
fn thick(share: f32, z: f32, unseen: f32) -> f32 { return parted(share, 0.75 * z, sqrt(1.0 - 0.5625 * (1.0 - unseen * unseen)), 0.0); }
// A line of `wide` at a distance `off` from its middle: where cells are wider than that it is paler by as much.
fn thin_line(off: f32, wide: f32, h: f32) -> f32 { let b = max(wide, 0.8 * h); return wide / b * (1.0 - smoothstep(0.25 * b, 1.2 * b, off)); }

// `bears`: how much of map lichen, grey crusts and orange ones the rock carries. `old`: 0 to 1, how long it has lain there, and in what light and damp.
fn with_crusts(stone: vec3f, bears: vec3f, old: f32, l: Lichen) -> vec3f {
    let much = clamp(bears * old, vec3f(0.0), vec3f(1.0));
    if (all(much <= vec3f(0.03))) { return stone; }
    let grey = 0.75 * much.y * much.y; let map = 0.65 * much.x * much.x; let orange = 0.65 * much.z * much.z;
    let share = vec2f(thick(grey, l.b, l.unseen.y), thick(map + orange, l.a, l.unseen.x));
    let of_map = map / max(map + orange, 1e-4);
    let bright = mix(ORANGE_CRUST, mix(MAP_CRUST, OLD_MAP, 0.25), of_map);
    let greys = mix(stone, mix(GREY_CRUST, BETWEEN, SEAMS), share.x);
    let brights = mix(bright, BETWEEN, RIMS * of_map);
    if (l.shown.x <= 0.0) { return mix(greys, brights, share.y); }
    // Close by, each by itself. How far the spot lies within its disc, metres, and how far from where that meets the next.
    let age = vec2f(age_for(share.x), age_for(share.y));
    let ragged = frayed_at(l.spot) + 0.0011 * clamp(l.speck, -1.5, 1.5);
    let in_ = min(age - vec2f(l.grey.first, l.bright.first), vec2f(1.0)) * WIDEST + ragged;
    let meets = 0.5 * (vec2f(l.grey.next - l.grey.first, l.bright.next - l.bright.first)) * WIDEST;
    let soft = 0.4 * l.h;
    let there = smoothstep(vec2f(-soft), vec2f(soft), in_);
    let seam = vec2f(select(0.0, 1.0, l.grey.next < age.x), select(0.0, 1.0, l.bright.next < age.y));
    if (all(there <= vec2f(0.0))) {
        let bare = mix(greys, stone, l.shown.x);
        return mix(mix(bare, brights, share.y), bare, l.shown.y);
    }
    let crumbs = (1.0 + 0.35 * clamp(l.speck, -1.0, 1.0)) * (1.0 + 0.30 * clamp(crumbs_at(l.spot, l.h), -1.5, 1.5));
    let edge = 1.0 - smoothstep(0.0015, 0.0050, min(in_.x, mix(1.0, meets.x, seam.x)));
    let own = mix(0.60, 1.40, l.grey.odd) * crumbs * (0.92 + 0.25 * edge);
    var near = mix(stone, mix(GREY_CRUST * own, BETWEEN, 0.40 * seam.x * thin_line(abs(meets.x + 0.5 * ragged), 0.0007, l.h)), there.x);
    near = mix(greys, near, l.shown.x);
    let is_map = l.bright.odd < of_map;
    let rim = max(1.0 - smoothstep(RIM - soft, RIM + soft, in_.y), seam.y * thin_line(meets.y, 0.0012, l.h));
    // Some are a fresh yellow, some old and grey green.
    let tone = mix(0.75, 1.25, fract(l.bright.odd * 17.0)) * crumbs;
    let map_ = mix(MAP_CRUST, OLD_MAP, 0.5 * fract(l.bright.odd * 41.0));
    return mix(mix(near, brights, share.y), mix(near, select(ORANGE_CRUST * tone, mix(map_ * tone, BETWEEN, rim), is_map), there.y), l.shown.y);
}
