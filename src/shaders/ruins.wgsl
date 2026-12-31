// WHY: halls that somebody built here before there was a tree. It grew round them, closed over them and carried some of them up into its crown, and there they stand in the dark: two rows of columns with arches from one to
// the next, broken here and there, on a floor of slabs. From outside nothing tells of them but the years in the wood (wood.wgsl), which run round whatever was in their way. Whoever digs into one opens it.
//
// In the world as it grew there is only wood in these places, so they cost nothing and no level of detail has to know of them. The first spade that comes near one digs the hollow round it at the same time, as a shape like any
// other, before its own (`meets`, src/world/ruins.ts): a ball drawn out along the rows, which leaves the stones standing. So there is one kind of hole, with one set of rules.

//! tree-begin
struct Ruin { at : vec3i, radius : f32, to : vec3f, deep : f32 }        // as in `Edit`, and how deep under the bark its middle lies, metres
const RUINS = 32u;
struct Ruins { all : array<Ruin, RUINS> }                               // those that are not there have no radius
@group(0) @binding(18) var<uniform> ruins : Ruins;

// All that follows is in radii of the hollow: x along the rows from their middle, y up, z across.
const PITCH = 0.52;             // from column to column
const ROW = 0.46;               // from the middle to either row
const FLOOR = -0.60;
const SPRING = 0.02;            // where the arches begin
const ARCH = 0.205;             // how wide they are, from their middle
const WALL_TOP = 0.42;
const SLAB = vec2f(0.17, 0.115);
const STANDS_OUT = 1.05;        // so far from the line of the hollow there are stones: its wall is about as far off, and those at its edge are grown into the wood
const ROWS_END = 0.58;          // beyond either end of that line there are no more columns, or the wood would hold the head of one and not its foot

fn in_ruin(off: vec3f, to: vec3f, radius: f32) -> vec3f {
    let along = normalize(to);
    let side = normalize(cross(along, TREE_UP));
    let p = (off - 0.5 * to) / radius;
    return vec3f(dot(p, along), dot(p, cross(side, along)), dot(p, side));
}
fn slab_of(q: vec3f) -> vec2f { let row = q.z / SLAB.y; return vec2f(q.x / SLAB.x + 0.5 * floor(row), row); }
fn slab_chance(g: vec2f, seed: u32) -> f32 { return chance_of(i32(floor(g.x)) + 131 * i32(floor(g.y)), 9211u + seed); }
fn chance_of(i: i32, seed: u32) -> f32 { return unit(hash2(bitcast<u32>(i), seed)); }
fn box_from(p: vec3f, half_: vec3f) -> f32 {
    let q = abs(p) - half_;
    return length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0);
}
// How far from the stones a place is. `half_`: from the middle to either end of the hollow's line, `seed`: which ruin it is.
fn stones_from(q: vec3f, half_: f32, seed: u32) -> f32 {
    let row = select(0u, 500u, q.z > 0.0) + 7u * seed;
    let z = abs(q.z) - ROW;
    let i = i32(floor(q.x / PITCH));
    let near = select(1, -1, fract(q.x / PITCH) < 0.5);
    // Slabs that no longer lie quite level, and a step down all round.
    let lies = 0.007 * (slab_chance(slab_of(q), seed) - 0.5);
    var d = box_from(vec3f(0.0, q.y - (FLOOR - 0.06 + lies), q.z), vec3f(1.0, 0.06, 0.64));
    d = min(d, box_from(vec3f(0.0, q.y - (FLOOR - 0.12), q.z), vec3f(1.0, 0.06, 0.72)));
    let fluted = chance_of(1, 9209u + 7u * seed) < 0.6;
    // Which columns do not stand, of the two beside it and the next to either side: what they carried has come down as well.
    var down : array<bool, 4>;
    for (var k = 0; k < 4; k++) { down[k] = chance_of(i + k - 1, 9203u + row) < 0.22 || abs(PITCH * f32(i + k - 1)) > half_ + ROWS_END; }
    for (var k = 0; k < 2; k++) {
        // The column at the one side of it and at the other.
        let c = i + k;
        let x = q.x - PITCH * f32(c);
        let broken = down[k + 1];
        let r = length(vec2f(x, z));
        let up = clamp((q.y - FLOOR) / (SPRING - FLOOR), 0.0, 1.0);
        var round_ = r - (0.060 - 0.012 * up * up);
        if (fluted) { round_ += 0.0024 * cos(16.0 * atan2(z, x)) * smoothstep(0.10, 0.14, up) * (1.0 - smoothstep(0.80, 0.84, up)); }
        var column = max(round_, max(FLOOR - q.y, q.y - SPRING));
        column = min(column, box_from(vec3f(x, q.y - (FLOOR + 0.03), z), vec3f(0.084, 0.03, 0.084)));
        // Its head widens up to a slab.
        let head = clamp((q.y - (SPRING - 0.09)) / 0.06, 0.0, 1.0);
        column = min(column, max(0.7 * (r - (0.050 + 0.034 * head * head)), max(SPRING - 0.09 - q.y, q.y - SPRING)));
        column = min(column, box_from(vec3f(x, q.y - (SPRING - 0.012), z), vec3f(0.086, 0.016, 0.086)));
        if (broken) {
            let end = mix(-0.50, -0.12, chance_of(c, 9204u + row));
            column = max(column, 0.8 * (q.y - end + 0.45 * x - 0.3 * z + 0.02 * sin(70.0 * x + 40.0 * z)));
            // A drum of it lies on the floor, towards the middle of the hall.
            let turn = 6.283185 * chance_of(c, 9210u + row);
            let way = vec2f(cos(turn), sin(turn));
            let lain = vec2f(x + 0.10 * way.y, z + 0.13 + 0.12 * chance_of(c, 9212u + row));
            column = min(column, max(length(vec2f(dot(lain, vec2f(-way.y, way.x)), q.y - (FLOOR + 0.044))) - 0.049, abs(dot(lain, way)) - mix(0.045, 0.085, chance_of(c, 9213u + row))));
        }
        if (abs(PITCH * f32(c)) <= half_ + ROWS_END) { d = min(d, column); }
        // From every other one a rib goes over to the opposite row.
        if (!broken && chance_of(c, 9205u + 7u * seed) < 0.60) {
            let half_way = chance_of(c, 9206u + 7u * seed) * select(1.0, 0.45, chance_of(c, 9703u + 14u * seed - row) < 0.22);
            var rib = max(abs(length(vec2f(q.z, q.y - SPRING)) - ROW) - 0.040, max(abs(x) - 0.042, SPRING - q.y));
            // Of some only the ends are left.
            if (half_way < 0.5) { rib = max(rib, 0.8 * (q.y - mix(0.12, 0.38, 2.0 * half_way) - 0.4 * abs(q.z) + 0.1)); }
            d = min(d, rib);
        }
        // And the arch over the nearer two of the gaps, with the wall on it.
        let bay = i + select(0, near, k == 1);
        let mid = PITCH * (f32(bay) + 0.5);
        let from_ = vec2(down[bay - i + 1], down[bay - i + 2]);
        if (chance_of(bay, 9207u + row) < 0.90 && !all(from_)) {
            let p = vec3f(q.x - mid, q.y, z);
            let ring = length(vec2f(p.x, p.y - SPRING));
            var wall = box_from(p - vec3f(0.0, 0.5 * (SPRING + WALL_TOP), 0.0), vec3f(0.5 * PITCH, 0.5 * (WALL_TOP - SPRING), 0.044));
            wall = min(wall, box_from(p - vec3f(0.0, WALL_TOP - 0.025, 0.0), vec3f(0.5 * PITCH, 0.025, 0.068)));
            wall = min(wall, max(box_from(p - vec3f(0.0, 0.5 * (SPRING + WALL_TOP), 0.0), vec3f(0.5 * PITCH, 0.5 * (WALL_TOP - SPRING), 0.058)), ring - ARCH - 0.040));
            // Something has fallen out of the top of it.
            let bite = chance_of(bay, 9208u + row);
            wall = max(wall, 0.06 + 0.26 * bite - length(vec2f(p.x - 0.4 * (bite - 0.5), 0.9 * (p.y - WALL_TOP - 0.12 + 0.08 * bite))));
            // Over a column that is down there is only what the other one holds.
            if (any(from_)) { wall = max(wall, 0.8 * (0.5 * PITCH + select(1.0, -1.0, from_.x) * p.x - mix(0.09, 0.19, bite) + 0.35 * (p.y - SPRING) + 0.012 * sin(60.0 * p.y + 45.0 * z))); }
            d = min(d, max(wall, ARCH - ring));
        }
    }
    let worn = 0.0007 * dot(swing(4.3 * q + f32(seed)), swing(6.1 * q.yzx));
    return max(d - worn, length(vec3f(max(abs(q.x) - half_, 0.0), q.yz)) - STANDS_OUT);
}

// Of the hollow that a spade has opened: `Edit.seed` says which it is. Metres.
fn stones_in(s: Edit, off: vec3f) -> f32 { return s.radius * stones_from(in_ruin(off, s.to, s.radius), 0.5 * length(s.to) / s.radius, s.seed); }
// A coarse level leaves more standing than there is, or a finer one would have to put back what was taken away, and the last one leaves just that. So a row of columns opens like a curtain.
const LEAVES = vec2f(0.9, 0.5);         // cells more, and on the last but one
fn leaves_of(s: Edit, h: f32) -> f32 {
    let last = cell_size(done_at(s));
    return select(select(LEAVES.x, LEAVES.y, h < 3.0 * last), 0.0, h < 1.5 * last) * h;
}
// And a bite that takes only what gives way lays them bare: it takes nothing of a stone. At each level it leaves as much more as that one does, which takes it off again.
const CRUMBS = 2.5;                     // a bite so many times as wide as a hall takes all in its way, or the halls would hang in the sky when the land round them has gone
// The place last asked for: how far it lies in the stones, metres, and how wide a bite they stand up to.
var<private> hall_asked : vec4i = vec4i(0x7fffffff);
var<private> hall_there : vec2f;
// How far a place lies in what such a shape leaves, metres, seen in cells of `h`; below zero outside.
fn hall_left(s: Edit, at: vec3i, h: f32) -> f32 {
    let asked = vec4i(at, bitcast<i32>(h));
    if (any(hall_asked != asked)) {
        hall_asked = asked;
        hall_there = vec2f(-1e9, 0.0);
        // The one whose hollow it is deepest in, or nearest to: no two of them touch.
        var which = 0u;
        var in_ = -1e9;
        for (var k = 0u; k < RUINS && near_tree_grid(at); k++) {
            let one = ruins.all[k];
            if (one.radius <= 0.0) { break; }
            let off = vec3f(at - one.at) * STEP;
            let deep = STANDS_OUT * one.radius - length(off - clamp(dot(off, one.to) / dot(one.to, one.to), 0.0, 1.0) * one.to);
            if (deep > in_) { in_ = deep; which = k; }
        }
        let one = ruins.all[which];
        if (in_ >= -4.0 * h - 0.1 * one.radius) {
            let hollow = Edit(one.at, one.radius, one.to, one.radius, RUIN, begins_at(one.radius), 0u, which);
            hall_there = vec2f(leaves_of(hollow, h) - stones_in(hollow, vec3f(at - one.at) * STEP), CRUMBS * one.radius);
        }
    }
    return select(-1e9, hall_there.x, is_ruin(s) || min(s.radius, s.end) <= hall_there.y);
}

// What of them is at a place: which one, whether any stone is there, and where in it that is.
struct Stood { k : u32, from_ : f32, q : vec3f, half_ : f32 }
fn ruin_at(at: vec3i) -> Stood {
    for (var k = 0u; k < RUINS; k++) {
        let one = ruins.all[k];
        if (one.radius <= 0.0) { break; }
        let off = vec3f(at - one.at) * STEP;
        let half_ = 0.5 * length(one.to);
        if (length(off - 0.5 * one.to) > half_ + 1.5 * one.radius) { continue; }
        let q = in_ruin(off, one.to, one.radius);
        return Stood(k, one.radius * stones_from(q, half_ / one.radius, k), q, half_ / one.radius);
    }
    return Stood(RUINS, 1e9, vec3f(0.0), 0.0);
}

// How deep the wood lies as it grew, metres, where one of them was in its way: what came later went round it. `p`: as in `wood_at`, `deep`: without any of them.
const BENDS_TO = 3.2;           // radii off its middle line there is nothing to see of it
fn grown_round(p: vec3f, deep: f32) -> f32 {
    var r = deep;
    for (var k = 0u; k < RUINS; k++) {
        let one = ruins.all[k];
        if (one.radius <= 0.0) { break; }
        let off = p - tree_local(vec3f(one.at - TREE_ORIGIN) * STEP);
        let to = tree_local(one.to);
        let far = length(off - clamp(dot(off, to) / dot(to, to), 0.0, 1.0) * to) / one.radius;
        if (far >= BENDS_TO) { continue; }
        // The tree met it at that depth, and from there on wood grew off it as well as off the old bark. Whichever came first.
        let own = one.deep - one.radius * (far - 0.75);
        let soft = 0.55 * one.radius;
        let blend = max(0.0, 1.0 - abs(own - r) / soft);
        r = mix(r, max(own, r) + 0.25 * soft * blend * blend, 1.0 - smoothstep(1.1, BENDS_TO, far));
    }
    return r;
}

// Pale limestone in courses, with wedges round the arches, brown where the sap ran over it. `h`: the cell it is seen in, metres.
fn ruin_colour(s: Stood, h: f32, grain: f32) -> vec3f {
    let radius = ruins.all[s.k].radius;
    let q = s.q;
    let bay = PITCH * (floor(q.x / PITCH) + 0.5);
    let ring = vec2f(q.x - bay, q.y - SPRING);
    let wedge = ring.y > 0.0 && length(ring) < ARCH + 0.040 && abs(abs(q.z) - ROW) < 0.07;
    let floor_ = q.y < FLOOR + 0.004;
    // Which block it is, and how far its edges are off.
    var g = vec2f(q.x / 0.13 + 0.5 * floor(q.y / 0.046), q.y / 0.046);
    if (floor_) { g = slab_of(q); }
    if (wedge) { g = vec2f(atan2(ring.y, ring.x) * 3.5, 0.5); }
    let size = radius * select(select(vec2f(0.13, 0.046), SLAB, floor_), vec2f(0.065, 10.0), wedge);
    let edge = min(abs(fract(g) - 0.5) * -1.0 + 0.5, vec2f(0.5)) * size;
    let seen = kept(1.2 * min(size.x, size.y), h).x;
    // A joint thinner than a cell is as much fainter as it is drawn wider.
    let thin = 0.0016 * radius;
    let wide = max(thin, 0.6 * h);
    let joint = (1.0 - smoothstep(0.5 * wide, 1.5 * wide, min(edge.x, edge.y))) * thin / wide * seen;
    let tone = (slab_chance(g, s.k) - 0.5) * seen;
    let ran = smoothstep(0.05, 0.75, 0.5 + 0.5 * dot(swing(vec3f(2.3, 0.45, 2.3) * q + 0.17 * f32(s.k)), swing(vec3f(3.1, 0.6, 3.1) * q.zxy)));
    var c = vec3f(0.500, 0.415, 0.305) * (1.0 + 0.40 * tone + 0.16 * grain);
    c = mix(c, vec3f(0.330, 0.190, 0.090) * (1.0 + 0.2 * grain), 0.62 * ran);
    // A gilded line under the heads of the columns, and one along the wall.
    let line = max(1.0 - smoothstep(0.006, 0.009, abs(q.y - (SPRING - 0.098))), 1.0 - smoothstep(0.004, 0.007, abs(q.y - (WALL_TOP - 0.060))));
    let rubbed = smoothstep(-0.6, 0.5, dot(swing(vec3f(5.3, 3.1, 4.7) * q), vec3f(0.6)));
    c = mix(c, vec3f(0.560, 0.315, 0.070), 0.85 * line * kept(0.05 * radius, h).x * rubbed);
    return c * (1.0 - 0.60 * joint);
}
//! tree-end
