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
const MAP_CRUST = vec3f(0.199, 0.223, 0.085);
const OLD_MAP = vec3f(0.280, 0.305, 0.198);       // a map lichen that has lost its yellow
const ORANGE_CRUST = vec3f(0.348, 0.149, 0.047);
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
    // Far orange crust includes the dark lip, bare pores and the stone between lobes.
    let bright = mix(ORANGE_CRUST * vec3f(0.887,0.935,1.046), mix(MAP_CRUST, OLD_MAP, 0.25), of_map);
    let greys = mix(stone, mix(GREY_CRUST, BETWEEN, SEAMS), share.x);
    let brights = mix(bright, BETWEEN, RIMS * of_map);
    if (l.shown.x <= 0.0) { return mix(greys, brights, share.y); }
    // Close by, each by itself. How far the spot lies within its disc, metres, and how far from where that meets the next.
    let age = vec2f(age_for(share.x), age_for(share.y));
    // Different lobes fringe adjacent colonies. Edges split around tiny bare pockets.
    let fibre = clamp(0.88*l.speck+0.29*l.b-0.17*l.a,-1.0,1.0);
    let ragged = 1.12*frayed_at(l.spot) + 0.0019*fibre;
    let in_ = min(age - vec2f(l.grey.first, l.bright.first), vec2f(1.0)) * WIDEST + ragged;
    let meets = 0.5 * (vec2f(l.grey.next - l.grey.first, l.bright.next - l.bright.first)) * WIDEST;
    let soft = 0.4 * l.h;
    let there = smoothstep(vec2f(-soft),vec2f(soft),in_);
    let seam = vec2f(select(0.0, 1.0, l.grey.next < age.x), select(0.0, 1.0, l.bright.next < age.y));
    if (all(there <= vec2f(0.0))) {
        let bare = mix(greys, stone, l.shown.x);
        return mix(mix(bare, brights, share.y), bare, l.shown.y);
    }
    let micro = clamp(crumbs_at(l.spot,l.h),-1.2,1.2);
    let flecks = kept(0.016,l.h).x;
    let pore = flecks*smoothstep(0.45,1.19,micro-0.40*fibre);
    let crumbs = (1.0 + 0.23*fibre)*(1.0 + 0.22*micro);
    let edge = 1.0-smoothstep(0.0008,0.0050,min(in_.x,mix(1.0,meets.x,seam.x)));
    let own = mix(0.74,1.24,l.grey.odd)*crumbs*(0.90+0.29*edge);
    var near = mix(stone, mix(GREY_CRUST * own, BETWEEN, 0.40 * seam.x * thin_line(abs(meets.x + 0.5 * ragged), 0.0007, l.h)), there.x);
    near = mix(greys,mix(near,stone,0.65*pore*there.x),l.shown.x);
    let is_map = l.bright.odd < of_map;
    let rim = max(1.0 - smoothstep(RIM - soft, RIM + soft, in_.y), seam.y * thin_line(meets.y, 0.0012, l.h));
    // Some are a fresh yellow, some old and grey green.
    let tone = mix(0.75, 1.25, fract(l.bright.odd * 17.0)) * crumbs;
    let map_ = mix(MAP_CRUST, OLD_MAP, 0.5 * fract(l.bright.odd * 41.0));
    let lip = thin_line(abs(in_.y-0.0028),0.0014,l.h);
    let pigment = mix(select(ORANGE_CRUST,map_,is_map)*tone*(0.90+0.28*lip), BETWEEN, rim*select(0.41,0.81,is_map));
    let flake = mix(near,pigment,(1.0-0.73*pore)*there.y);
    return mix(mix(near,brights,share.y),flake,l.shown.y);
}

// What raises a tuft: the waves of the bright crusts, of the grey ones, the speck and the grain. `turf.wgsl` counts with the same.
const TUFT_WAVES = vec4f(0.56, -0.32, 0.35, 0.24);
const TUFT_LIGHT = vec3f(0.74, 0.63, 0.44);
const TUFTS_IN_MEADOW = 0.28;
fn tufts_show(h: f32) -> vec2f { return 0.32 * kept(0.98, h) + 0.40 * kept(0.47, h) + 0.28 * kept(0.21, h); }
// Shaded moss pillows, tiny lighter shoot tips and bare creases. Both present and parent
// reuse the existing filtered grains. The broad colour survives when the detail disappears.
fn moss_on(colour: vec3f, l: Lichen, grain: f32, meadow: f32) -> vec3f {
    // Each band inherits its own footprint filter from the surface grains.
    // Keep the octave means neutral, especially across a continuous meadow.
    let tuft = tufts_show(l.h).x;
    if (tuft <= 0.0) { return colour; }
    let raised = smoothstep(-0.83,0.83,dot(TUFT_WAVES,vec4f(l.a,l.b,l.speck,grain))) - 0.5;
    let tips = kept(0.023,l.h).x*(smoothstep(-0.48,0.48,l.speck+0.10*l.a)-0.5);
    let light = TUFT_LIGHT*raised*tuft + vec3f(0.36,0.26,0.08)*tips;
    return colour * (1.0 + light * mix(1.0,TUFTS_IN_MEADOW,meadow));
}
