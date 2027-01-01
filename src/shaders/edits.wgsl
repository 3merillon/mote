// WHY: what was dug out of the world or put into it, and how ground that is made anew stands beside the ground in the picture until all of it is there.
//
// A shape is a ball, or two balls and all between them, of air or of ground. Its number says when it came: a later one goes over an earlier one. It is worked into
// the field at the first level where it is some cells across and at the four after that. The finer levels inherit it as they inherit everything else, and add waves of their own.
// Where all of them lie: `filed`, edit-table.wgsl. What one brick has of them: `shapes` on its list, edit-find.wgsl.

struct Edit {
    at     : vec3i,         // of one end, steps
    radius : f32,           // there, metres
    to     : vec3f,         // from there to the other end, metres
    end    : f32,           // and its radius
    kind   : u32,           // bit 0: ground, not air. Bit 2: all outside it is air, not what is in it: a piece that has come loose. Bit 3: the hollow round a ruin (ruins.wgsl), and `seed` says which. Bit 4: it leaves the stones of ruins as they are. Bits 8 to 15: how rough, in 255ths. Bits 16 to 23: what it is made of. Bits 24 to 31: `hold_of`, in 255ths
    first  : u32,           // bits 0 to 7: the first level that has it. Bits 8 to 15: `layers_of`, and 8. Above bit 16, as half of a pair: how deep its first end lies under the ground as it was before anybody dug there, in 64 m
    role   : u32,           // on the list of a brick: `WORKED` and so on
    seed   : u32,
}
const SOLID   = 1u;
const KEEPS   = 4u;
const RUIN    = 8u;
const HALLS   = 16u;
const LEVELS_IN = 4u;       // levels after its first that work it in
const ROUGHEST = 0.5;       // of its radius
const CHANGED = 64u;        // shapes in one change, at most

// `shown`: the shapes in the picture are those with a lower number. `coming`: and those of the version that is being made. The two are the same while nothing changes.
struct Edits {
    shown : u32, coming : u32,
    count : u32,                    // shapes that the two versions do not share: `change`
    first : u32,                    // the level the change begins at
    mid : vec3i, reach : f32,       // a ball round all of it, metres
    levels : u32,                   // a bit for each level at which some shape begins
    cells : u32, marks : u32,       // how many places the two parts of the table have, less one
    flags : u32,
    stamp : u32,                    // of the change, for the answer that comes back frames later
    settled_from : u32, settled_to : u32,   // the shapes that nobody can take back any more since last time: edit-tidy.wgsl
    file_from : u32,                // and those to file: up to `coming`
    limit : u32,                    // numbers from here on were taken back
    last_air : u32, last_ground : u32,      // one more than the number of the last shape of either kind, or 0
    begins : u32,                   // of a piece: the first level that has any of it
    settled : u32,                  // the shapes before this one are there for good
    turn : u32,                     // counts the frames
    bears : f32,                    // while a change is on its way: so many times too large its cells may be, for the swap. `patience`, src/world/edits.ts
    rounds : u32,                   // so many levels are made in a frame, one after the other: more than one only while a change is on its way
    change : array<Edit, CHANGED + 1u>,     // and behind the last one `CUT_WITH`
}
const CUT_WITH = CHANGED;                // the shape a piece was cut out with
// A cell serves all bricks within its own, so it holds what touches the widest box any of them asks about: what the field of a brick reaches. In cells of its level.
const FIELD_HALF = 10.0;        // from the middle of a brick to the outermost of its weights, and a little
const SPARE_CELLS = 2.0;        // of a change's first level, along each axis: so far a curve through the weights carries on what a shape did to them, all finer levels together

const KEEPS_ROOM = 1u;      // Edits.flags: a part of the store is left free, so that a change finds room at once
const PIECE      = 2u;      // this is no world, but what was cut out of one with `CUT_WITH` (src/world/pieces.ts)
// What a brick is to a piece, on its list.
const NOTHING = 1u;         // it is too coarse to show it, and only leads down to where it begins

const BEGINS = 1u << 24u;   // List.eighths: some shape begins at the level of this brick, and its parent has none of it

// What a shape is to a brick, on its list.
const WORKED  = 0u;         // it goes into the field here
const TRIMS   = 1u;         // it is in the parent's field, and takes back what an earlier one would do to it
const SEEN    = 2u;         // it is in there, and shows by its colour
const CROWDED = 2u;         // List.worked: so many of them that none is worked in but by edit-crowd.wgsl. Until then the `role` of each is its number
const CROWD_FROM = 12u;     // shapes. As fast by either way

// Nothing is heaped up further than that from the middle of the world, metres along any axis: so far out a heap is cut off flat, and closed. The box the world is kept in ends 8388 km from its middle, and what stood out
// of that was open there: one looked into the ground from above. All levels find some cells of air before they come to the end of the box. Whoever goes on heaping up fills a cube.
const WORLD_ENDS = 8000000.0;
// How far a place lies out of that, metres. In whole numbers, and without a sign: the far edge of the box is one more than such a number can be, and comes round as the near one.
fn past_end(at: vec3i) -> f32 {
    let far = bitcast<vec3u>(abs(at));
    return f32(i32(max(far.x, max(far.y, far.z)) - u32(WORLD_ENDS / STEP))) * STEP;
}
fn is_solid(s: Edit) -> bool { return (s.kind & SOLID) != 0u; }
fn is_ruin(s: Edit) -> bool { return (s.kind & RUIN) != 0u; }
fn spares_halls(s: Edit) -> bool { return (s.kind & HALLS) != 0u; }
fn turned(s: Edit) -> f32 { return select(1.0, -1.0, (s.kind & KEEPS) != 0u); }
// The first level that has a shape so wide: there its radius is so many cells or up to twice as many. Fewer, and it is a dent that comes and goes with the lattice. The host writes it down (`firstOf`, src/world/shapes.ts).
const BROAD = 2.5;
fn begins_at(radius: f32) -> u32 { return u32(clamp(ceil(log2(ROOT_CELL * BROAD / radius)), 1.0, 22.0)); }
fn first_of(s: Edit) -> u32 { return s.first & 255u; }
fn buried(s: Edit) -> f32 { return 64.0 * unpack2x16float(s.first).y; }
// And how deep under that ground a place lies, metres, by the way from the shape's first end: how much nearer to the middle of the world, without taking one large number from another.
fn under_ground(s: Edit, off: vec3f) -> f32 {
    let c = metres(Spot(s.at, vec3f(0.0)));
    return buried(s) - dot(off, 2.0 * c + off) / (length(c + off) + length(c));
}
// How much of its radius the hardest ground keeps from it, and which layers show in it as ledges: firm.wgsl. 0: it takes all alike, and the stones with it.
fn hold_of(s: Edit) -> f32 { return f32(s.kind >> 24u) / 255.0; }
// What it does to stones it meets (spares.wgsl). One that takes everything alike cuts them.
fn cuts_stones(s: Edit) -> bool { return (s.kind & (SOLID | 0xff000000u)) == 0u; }
// Any but the one that takes nothing but earth also takes stones out whole, or they would hang in the air: up to so many metres in radius, if their middle lies in it. In steps, so that of a hundred bites of about one
// size each can stand for the others. No more than three quarters of its own radius: with it goes what stands out of the hole, and no brick further off than `SPARE_CELLS` and `TAKES_TO` would hear of that.
const SPARES_ALL = 0.6;         // `hold_of`: from here on it takes nothing but earth
fn takes_stones_to(s: Edit) -> f32 {
    if ((s.kind & (SOLID | KEEPS)) != 0u || hold_of(s) >= SPARES_ALL) { return 0.0; }
    return 0.75 * exp2(0.5 * floor(2.0 * log2(min(s.radius, s.end))));
}
// May a later shape stand for an earlier one that lies in it, so that nobody asks for that any more? Not if stones could tell: one that spares them does not stand for one that did not. Nor does one that leaves
// the stones of a ruin for anything but its like: what lies between those is still as the earlier one has it.
fn outdoes(later: Edit, s: Edit) -> bool {
    if (spares_halls(later) && !spares_halls(s)) { return false; }
    if (is_solid(s) || hold_of(s) >= SPARES_ALL) { return true; }
    return !is_solid(later) && (cuts_stones(later) || !cuts_stones(s)) && takes_stones_to(later) >= takes_stones_to(s);
}
fn layers_of(s: Edit) -> i32 { return i32((s.first >> 8u) & 255u) - 8; }
const LAYERS_BY = 3.5;      // each size of layer against the next smaller one
const LAYERS_FIT = 1.3;     // of a shape's radius: the thickest layers that show in it. The host picks them: shapes.ts
fn stuff_in(s: Edit) -> u32 { return (s.kind >> 16u) & 255u; }
fn rough_of(s: Edit) -> f32 { return f32((s.kind >> 8u) & 255u) * (ROUGHEST / 255.0); }

// From the shape's first end to a place. In whole numbers, but for shapes so large that half a metre is nothing to them: there a difference can be larger than whole numbers go.
const VAST = 10000.0;
fn from_end(s: Edit, at: vec3i) -> vec3f {
    if (s.radius > VAST) { return (vec3f(at) - vec3f(s.at)) * STEP; }
    return vec3f(at - s.at) * STEP;
}
// From a place to the nearest point between the ends, and how thick the shape is there.
fn to_axis(s: Edit, at: vec3i) -> vec4f { return axis_from(s, from_end(s, at)); }
fn axis_from(s: Edit, p: vec3f) -> vec4f {
    let t = clamp(dot(p, s.to) / max(dot(s.to, s.to), 1e-9), 0.0, 1.0);
    return vec4f(p - t * s.to, mix(s.radius, s.end, t));
}
// How far outside the shape a place lies, metres; below zero inside, and the other way round for one that keeps what is in it. `than`: further from its face than this nobody asks how rough it is.
fn shape_from(s: Edit, off: vec3f, than: f32) -> f32 { return turned(s) * outside(s, off, than, 0.0).x; }
// `finest`: lumps whose waves are shorter than this are left out, those up to twice as long are there in part, and `y` says how far what is missing may move the face.
//
// Hard ground keeps the face back, by up to `hold_of` of the radius, so on the way in it is that much further to where nobody asks. That was forgotten once. `than` is so many cells of a level, and so each level left
// the lumps out of more of such a wall than the one before: in a crater of 99 km the face went 8.5 km from one level to the next, into bricks that nobody had made, and in the wall stood a piece of sky.
fn outside(s: Edit, off: vec3f, than: f32, finest: f32) -> vec2f {
    let p = axis_from(s, off);
    let d = length(p.xyz) - p.w;
    let rough = rough_of(s) * p.w;
    if (rough <= 0.0 || d > rough + than || d < -(rough + hold_of(s) * p.w + than)) { return vec2f(d, 0.0); }
    var wave = LUMPS * p.w;
    var lumps = 0.0;
    var left = 0.0;
    var share = LUMPS_FIRST;
    for (var k = 0u; k < 3u; k++) {
        let much = shown_of(wave, finest);
        if (much > 0.0) { lumps += much * share * lumps_at(off / wave, s.seed + k); }
        left += (1.0 - much) * share;
        wave /= LUMPS_FINER;
        share *= LUMPS_LESS;
    }
    return vec2f(d - rough * lumps, rough * left);
}
fn shown_of(wave: f32, finest: f32) -> f32 { return clamp(log2(wave / max(finest, 1e-6)), 0.0, 1.0); }
// What makes a shape's face uneven, -1 to 1: three waves across three others, all of them bent by a slower one. It takes a fifth of the time that `noise` does, which looks up eight corners, and where many shapes
// meet nearly all the time went into that.
fn lumps_at(g: vec3f, seed: u32) -> f32 {
    let from_ = fract(f32(seed & 0xffffu) * vec3f(0.618034, 0.414214, 0.732051));
    let bent = 0.37 * g + from_;
    let q = bent + 0.23 * swing(0.71 * bent.yzx + from_.zxy);
    return dot(swing(q), swing(1.43 * q.yzx + from_.yzx + 0.25)) / 3.0;
}
// A wave one long, much like a sine.
fn swing(x: vec3f) -> vec3f {
    let t = abs(fract(x) - 0.5) * 4.0 - 1.0;
    return t * (1.5 - 0.5 * t * t);
}
const LUMPS = 0.85;             // of a shape's radius: the longest of the three waves that make it rough
const LUMPS_FINER = 2.3;        // so many times shorter is each than the one before
const LUMPS_FIRST = 0.55;       // how high the longest goes, of `rough_of`
const LUMPS_LESS = 0.52;        // and each of the others, of the one before
// How fast its lumps can rise, metres to a metre.
fn steep_of(s: Edit, thick: f32, finest: f32) -> f32 {
    var wave = LUMPS;
    var share = LUMPS_FIRST;
    var r = 0.0;
    for (var k = 0u; k < 3u; k++) {
        if (wave * thick >= finest) { r += share / wave; }
        wave /= LUMPS_FINER;
        share *= LUMPS_LESS;
    }
    return NOISE_RISES * rough_of(s) * r;
}
const NOISE_RISES = 2.5;        // to a wave: 98 of 100 places rise less, and three waves never do all at once
// The last level that works on it. Columns are thinner than any lump, and take more.
const RUIN_LEVELS = 2u;
fn done_at(s: Edit) -> u32 { return max(first_of(s) + LEVELS_IN + select(0u, RUIN_LEVELS, is_ruin(s)), LIFTED); }
// The great tree is no wave on top of what the parent says. Each level down to `WOOD_TO` works out anew where its wood is, and so filled up again what was dug there: of a hole a kilometre wide some was left,
// with square edges, and in the next brick none. So near the tree all of these levels work in every shape, to the point. Asked of a place, and the second one of a brick with all its weights.
fn grows_back(at: vec3i, level: u32) -> bool { return WORLD_TREE && level <= WOOD_TO && near_tree_grid(at); }
fn grows_in(at: vec3i, level: u32) -> bool {
    let half_ = f32(1 << (ROOT_BITS - 1u - level));
    return WORLD_TREE && level <= WOOD_TO && all(abs(vec3f(corner_of(at, level)) + half_ - vec3f(TREE_ORIGIN)) < vec3f(TREE_GRID + 1.25 * half_));
}
// How a level puts a shape into its field, metres. What one level has made air no finer one makes rock again, and the other way round where ground was put. So all but the last take a little too
// little: `SPARES` of a cell, for the curve through the weights cuts the corner of whatever is hollow, and as much as the lumps mostly do that are too short for its cells. The last one has it to the point,
// and a piece that was cut out lies in its hole without a gap.
//
// So the face moves on from level to level, and all that holds a brick to its parent wants that to be little: a splat slides from the parent's face to its own, `SLIDE` at most, and a finer brick is made only
// where the parent knows of a face nearby. With a whole cell to spare, and each wave of the lumps there all at once, the face went up to 2.4 cells of the coarser level in one step and 2.8 in all. It ran out of
// the bricks that had been made, and whoever went into a hole saw the sky through its floor. Now a wave comes in over two levels, a step is seldom longer than one cell, and `still_moves` says how far all of
// them can go together: so far a brick looks for ground that is not there yet (`cells`, emit.wgsl).
const SPARES = 0.5;
const LUMPS_SHOW = 2.5;         // cells: a wave of the lumps begins to show when it is longer
const LUMPS_REACH = 0.7;        // 99 of 100 places rise less, of 1. Where one rises more a coarse level has cut that much too deep, and it stays so
fn worked_from(s: Edit, off: vec3f, level: u32) -> f32 { return put_from(s, off, level, 4.0 * cell_size(level)); }
fn put_from(s: Edit, off: vec3f, level: u32, than: f32) -> f32 {
    let last = done_at(s);
    if (level >= last) { return shape_from(s, off, than); }
    let h = cell_size(level);
    let d = outside(s, off, than, LUMPS_SHOW * h);
    return turned(s) * d.x + LUMPS_REACH * d.y + h * select(SPARES, 0.5 * SPARES, level + 1u == last);
}
// How far the levels after this one can move a shape's face, all together, in cells of this one. Of the lumps no level leaves out more than three cells for each part of the radius that they are high
// (src/check/changes.ts goes through all sizes).
const LUMPS_LEFT = 3.0;
const LAYERS_LEFT = 4.1;        // and of what hard ground keeps, for all of the radius
const STONES_LEFT = 1.5;        // and round the stones of a ruin: `LEAVES`, ruins.wgsl
fn still_moves(s: Edit, level: u32) -> f32 {
    return select(SPARES + (1.0 + LUMPS_REACH) * LUMPS_LEFT * rough_of(s) + select(LAYERS_LEFT * hold_of(s), STONES_LEFT, is_ruin(s)), 0.0, level >= done_at(s));
}
// How far from its own surface a shape still lends the ground its colour, metres: the finer waves carry it about so far.
fn shows_to(s: Edit, h: f32) -> f32 { return 2.0 * h + (0.09 + rough_of(s)) * max(s.radius, s.end); }
// The finer waves carry a shape's face away from it, by so much of its radius. Twice as far it lends the ground outside its colour (`lent_to`). So a brick there has to know of it: where only those had it that the shape itself touches, the colour ended at their edges, in teeth.
const RISEN = 0.022;
const LENDS = 2.0 * RISEN;
// How far out of it its colour goes, metres, seen in cells of `h`. Every brick there knows of it, and that also at twice the cell, for the look its parent had.
fn lent_to(thick: f32, h: f32) -> f32 { return h + LENDS * thick; }
// And so much nearer than another a later shape has to be to take all of that back. So one is forgotten (edit-thin.wgsl) only where those that swallowed it go as much further than it did.
fn takes_back(thick: f32, h: f32) -> f32 { return RISEN * thick + 0.25 * lent_to(thick, h); }
// How much of it, `nearer` by so much, metres. None yet where the waves alone make the difference.
fn taken_back(thick: f32, h: f32, nearer: f32) -> f32 { return smoothstep(RISEN * thick, takes_back(thick, h), nearer); }
// Does any of a box of so many cells to either side of a brick's middle lie less than `than` metres outside a shape, however rough that is? A yes can be wrong by a little, a no never.
//
// It once looked at the point of the axis nearest to the middle of the box and nowhere else. But where a stroke grows wider towards one end, the part of it that reaches the box can lie much further along, and a brick
// that was told no kept ground its neighbour had lost: one looked through the edge into the sky. What is asked here is the way from the box to a point of the axis, less the radius there. Along the axis that
// has one lowest place, and a tangent never lies above it: so one place says yes for certain, and mostly one tangent says no.
fn box_near(s: Edit, at: vec3i, level: u32, cells: f32, than: f32) -> bool {
    let p = from_end(s, corner_of(at, level) + (1 << (ROOT_BITS - 1u - level)));
    let half_ = cells * cell_size(level);
    let more = 1.0 + rough_of(s) + LENDS;
    var low = 0.0;
    var high = 1.0;
    var t = clamp(dot(p, s.to) / max(dot(s.to, s.to), 1e-9), 0.0, 1.0);
    for (var i = 0u; i < 8u; i++) {
        let off = p - t * s.to;
        let out = max(abs(off) - half_, vec3f(0.0));
        let far = length(out);
        let gap = far - more * mix(s.radius, s.end, t);
        if (gap < than) { return true; }
        let rises = more * (s.radius - s.end) - dot(out * sign(off), s.to) / max(far, 1e-9);
        if (gap + min(rises * (low - t), rises * (high - t)) >= than) { return false; }
        if (rises > 0.0) { high = t; } else { low = t; }
        t = 0.5 * (low + high);
    }
    return true;
}
// How much wider a stroke grows on its way, metres to a metre.
fn widens(s: Edit) -> f32 { return select(0.0, abs(s.end - s.radius) / max(length(s.to), 1e-6), s.end != s.radius); }
// A stroke that grows wider towards one end is no cylinder. `x`: so many metres of its radius a metre further aside can be, for its side does not run along its axis. `y`: how deep the dent is where the ball at its narrow
// end goes over into that side, metres: there it is not quite true that whatever lies between two places in it lies in it too.
fn tapers(s: Edit) -> vec2f {
    let by = widens(s);
    let x = sqrt(1.0 + by * by);
    return vec2f(x, min(s.radius, s.end) * (x - 1.0));
}
// Further out than that, cells of a level, a shape changes nothing. Its own face wants the weights that lie so near, for a curve goes by two to either side, and no finer level brings it out of `box_near`.
//
// Once it went as far as the brick did. Deep rock lies further from the air than any hole, so there each weight was brought up to what the hole said, sixteen cells off. In a meadow nobody saw that: how deep a place lies says how
// far off the surface is, and what lies further from it than from the hole has no part in it. But the ribs and joints of the great tree are steep, three to ten cells deeper from one cell to the next. There a hole of 14 m
// moved the bark by a metre, 19 m from its edge. The bricks that were made anew had it so and the one beside them, which was kept, as it was before: a slit as long as the brick, and the sky in it. And two bricks made at
// the same time parted where the list of one had the hole and that of the other had not.
const TAKES_TO = 2.0;
fn is_clear(s: Edit, axis: vec4f, h: f32) -> bool { return turned(s) > 0.0 && length(axis.xyz) > (1.0 + rough_of(s) + LENDS) * axis.w + TAKES_TO * h; }
// Is all of such a box inside it, `under` metres deep? The shape has no hollows, but for that dent, so its eight corners say so.
fn box_inside(s: Edit, at: vec3i, level: u32, cells: f32, under: f32) -> bool {
    let h = cell_size(level);
    if (max(s.radius, s.end) < cells * h) { return false; }
    let middle = corner_of(at, level) + (1 << (ROOT_BITS - 1u - level));
    let half_ = i32(min(cells * h / STEP, 1e9));
    let lean = tapers(s);
    for (var c = 0u; c < 8u; c++) {
        let p = to_axis(s, middle + select(vec3i(-half_), vec3i(half_), (vec3u(c, c >> 1u, c >> 2u) & vec3u(1u)) == vec3u(1u)));
        if (length(p.xyz) + lean.x * under + lean.y > p.w * (1.0 - rough_of(s) - hold_of(s))) { return false; }
    }
    return true;
}
// Is all of shape a inside shape b? Both of its balls are inside then.
fn shape_inside(a: Edit, b: Edit) -> bool {
    let lean = tapers(b);
    let more = lean.x * (1.0 + rough_of(a));
    let less = 1.0 - rough_of(b);
    let one = to_axis(b, a.at);
    if (length(one.xyz) + a.radius * more + lean.y > one.w * less - keeps_more(a, b, a.radius, one.w)) { return false; }
    let other = to_axis(b, a.at + vec3i(a.to / STEP));
    return length(other.xyz) + a.end * more + lean.y <= other.w * less - keeps_more(a, b, a.end, other.w);
}
// How much more than a shape b leaves standing where the ground is hard, metres. Where both go by the same layers what the one could not take the other cannot either: a hundred bites in one place are covered by the last.
fn keeps_more(a: Edit, b: Edit, wide_a: f32, wide_b: f32) -> f32 {
    return max(0.0, hold_of(b) * wide_b - select(0.0, hold_of(a) * wide_a, layers_of(a) == layers_of(b)));
}
// The field with one more shape in it: cells, air above zero. `before`: as it was before the first. A shape that only trims leaves alone what no earlier one has touched.
fn with_shape(role: u32, solid: bool, d: f32, v: f32, before: f32) -> f32 {
    if (role == WORKED) { return select(max(v, -d), min(v, d), solid); }
    if (role != TRIMS) { return v; }
    return select(min(max(v, -d), max(v, before)), max(min(v, d), min(v, before)), solid);
}
