// WHY: the book-keeping of the ground, all of it on the card. A node is a brick that exists. Its children
// are a family of eight nodes, side by side, made together in one frame.
//
// Three things are handed out from stacks of free places: families, fields and chunks of 64 splats. A brick keeps its
// field only while one of its children is split, or a walker is about to need it (`under_foot`, choose.wgsl): a third of
// those with children. The others let it go, and it is made again when a child splits: always in one step from its
// parent's, which is kept, and from the stones it was made with, which are written down (`Stock`, stones.wgsl), so it comes
// back the same to the bit. HYowshi's idea (pull request 5). That is what leaves room for the ground in every direction.

// How much of all this there is room for follows from the size of the stores, and no program is compiled for one size of them: so the little grounds of pieces that have come loose use the very same ones.
// The lists of a frame lie in one store, in eleven parts as large as the number of families that are made in a frame: eight for the bricks that are made, one for those that are split, two for the fields that are
// made again. `all_`: the length of that store.
const SPLITS_PART = 8u;
const AGAIN_PART = 9u;
fn lists_from(part: u32, all_: u32) -> u32 { return all_ / 11u * part; }

const ROOT_COUNT = 64u;
const BUILT = 1u;       // node state
const OPEN  = 2u;       // its children are drawn in its place
const HIDDEN = 4u;      // below the skyline: kept coarser on purpose
const LONE  = 8u;       // no surface comes near it, for a shape that begins at its own level holds all of it: its parent's field knows nothing of that. So it keeps one of its own
const FILLED = 16u;     // no surface comes into it, and all of it is ground, not air
const PACKED = 32u;     // the surface crosses more of its cells than it has room for splats
const MOST_APART = 2.0; // so it draws them wider: so much at the most, which is a level
const BEGUN = 64u;      // a shape begins at its level: its parent has nothing of that one, however large it is. For the sun's view, which must have it on its coarser levels too
                        // bits 8 to 15: eighths in which a finer surface can appear
const ROCK_FROM = 16u;  // bits 16 to 23: and of the others, which are rock. Nobody makes those, so this is all that is ever known of them
struct Node {
    at     : vec3i,     // its place among the bricks of its level
    level  : u32,
    parent : u32,       // node, or NONE
    kids   : u32,       // family, or NONE
    field  : u32,       // or NONE
    state  : u32,
    born   : f32,       // seconds: `now_in`
    slide  : f32,       // 0: looks like its parent. 1: looks like itself
    kin    : u32,       // of its children, a bit for each: is it open? From bit 8: does it have children itself? And from bit 16: is it `LONE`?
    spare  : u32,       // marks of a change that is on its way
}
// The time in one round of a frame. While a change is on its way up to three levels are made in one frame, one after the other, and each must see what the one before it has made: so every round is the least bit later than the last.
// With one time for all of them a stone looked for its ground among what had just been made, took it for what is still to come and lay on a guess of it. The rock breaks another way beside a stone that lies elsewhere, and metres from
// a crater, at the edge of what is made anew for it, a step of 6 cm ran through ground that nobody had touched.
fn now_in(round_: u32) -> f32 { return bitcast<f32>(bitcast<u32>(F.time) + round_); }
// Node.spare, while a change is on its way.
const PENDING  = 1u << 31u;     // made beside what is in the picture, and not drawn yet. Below, its twin there or NOBODY
const SHARED   = 1u << 30u;     // and nothing changes in it: it takes over all its twin has
const HAS_NEXT = 1u << 29u;     // of the brick in the picture above the change: the family that will take the place of its own
const DOOMED   = 1u << 28u;     // in the picture, and gone after the swap
const GIVEN    = 1u << 27u;     // in the picture, and handed over at the swap
const AWAITS   = 1u << 26u;     // of the same brick before it has one. No mark: it is as free as any other
const MARKS    = PENDING | SHARED | HAS_NEXT | DOOMED | GIVEN;
const INDEX    = 0x1fffffu;
const NOBODY   = 0x1fffffu;
const JOB_NEXT  = 8u;           // Job.octant: this split makes the next family of a brick that has one
const JOB_FRESH = 16u;          // its field has the shapes that are coming too

// A brick's solid blocks are bits, x, y and z in twos from the lowest: those of one eighth of it.
fn eighth(o: u32) -> vec2u {
    let m = 0x00330033u << (((o & 1u) * 2u) + (((o >> 1u) & 1u) * 8u));
    return select(vec2u(0u, m), vec2u(m, 0u), o < 4u);
}
// And what they are to the brick that lies in that eighth: each block is eight of its own.
fn solid_in(solid: vec2u, o: u32) -> vec2u {
    var r = vec2u(0u);
    for (var q = 0u; q < 8u; q++) {
        let x = ((o & 1u) << 1u) | (q & 1u);
        let y = (o & 2u) | ((q >> 1u) & 1u);
        if (((solid[o >> 2u] >> (x | (y << 2u) | ((q >> 2u) << 4u))) & 1u) != 0u) { r |= eighth(q); }
    }
    return r;
}
// Where something was dug out that only the levels below know of, a brick still takes its rock for whole. Its blocks there hung in the air of a crater and hid all of its floor.
fn known_solid(solid: vec2u, below: u32) -> vec2u {
    var r = solid;
    for (var o = 0u; o < 8u; o++) { if (((below >> o) & 1u) != 0u) { r &= ~eighth(o); } }
    return r;
}

struct Job {            // one field to make
    target_ : u32,      // where it goes
    source  : u32,      // the parent's field, or NONE for a root
    octant  : u32,
    level   : u32,
    at      : vec3i,
    node    : u32,
}

struct Control {
    families : atomic<i32>,     // free places
    fields   : atomic<i32>,
    chunks   : atomic<i32>,
    splits   : atomic<u32>,     // jobs this frame
    kids     : atomic<u32>,
    left     : atomic<i32>,     // families still allowed in the last bucket. Between frames `unready`, and above bit 20 the change it is of
    bar      : u32,             // the last bucket served
    waiting  : u32,             // families wanted but not made
    keep     : f32,             // families needed less than this are let go
    strain   : f32,             // above 1 when even that is not enough
    made     : u32,             // families since the start
    dropping : atomic<u32>,     // families already unwanted and on their way out
    wish     : array<atomic<u32>, 64>,      // families wanted, by how badly
    again    : atomic<u32>,     // fields to make again this frame
    room     : f32,    // smallest fraction free in any store last frame
    unready  : atomic<u32>,     // what the ground that is to come after a change still lacks: how many cells too many each of its bricks would cover, as areas
    behind   : atomic<u32>,     // and the same of the ground in the picture that the change does not touch
    aside    : atomic<u32>,     // families wanted for ground that is not in the picture yet
    round    : u32,             // which of the rounds of this frame it is: `Edits.rounds`
    spent    : u32,             // families made in those before it
    stacks   : array<u32>,      // the free places: families, then fields, then chunks
}

// How fine a brick is made goes by what one sees of it. Each knows how much another picture it gives than its parent did (`shows_in`, emit.wgsl), and its children will do about as much again: where that is much
// it opens sooner. With one size of cell for all of it edges and strata came late.
const WORTH = vec2f(1.0, 1.51);      // the least and the most: so many times its size on the screen a cell counts
const SHOWS_USUAL = 0.17;       // middle of all bricks in sight, from the ground to orbit
const SHOWS_COUNTS = 0.33;      // a cell half as wide shows half as much of what changes, and costs four times as many
const WORTH_TO = 13u;           // the last level that asks by what shows, cells of 32 m. From 60 and 400 km up that brings the picture 7 and 9 parts in a hundred closer to one with much finer cells, for no more splats. In finer cells it cost
                                // 3 in a hundred more splats and brought nothing, and below 6 cm a stone's ground, which is looked up in the bricks that are there when it is made, lay up to 3 cm higher in one brick than in the next
const CRAG_NEED = 1.13;         // strata walls and benches move a cell by three of its widths, smooth soil by a seventh: they enter sooner. Their first level knows nothing yet to go by
fn worth_word(much: f32) -> u32 { return u32(round(15.0 * clamp(log2(much / WORTH.x) / log2(WORTH.y / WORTH.x), 0.0, 1.0))) << 28u; }
fn worth_of(page: Page) -> f32 { return WORTH.x * pow(WORTH.y / WORTH.x, f32(page.owner >> 28u) / 15.0); }

// Ground seen at a shallow angle is pressed flat: its cells are far thinner on screen than wide. They may
// be wider then, down to about half the detail. `slope_allows` says by how much, from the brick's normals:
// where two faces meet at a bedded ledge (`uneven > 0.38`), the bench top is never blurred for the wall beside it.
fn slope_allows(page: Page, spot: vec3f) -> f32 {
    let rel = spot - from_eye(F, page.origin) - page.centre;
    let away = length(rel);
    if (page.count == 0u) { return 1.0; }
    let asks = worth_of(page);
    if (away < 2.0 * page.reach) { return max(asks, 1.0); }
    let bedded = f32((page.owner >> 24u) & 15u) / 15.0;
    let bench = 0.50 * bedded * smoothstep(0.32, 0.65, page.uneven);
    // Steep bare rock sinks and rises by more than its normals say, so it may not be pressed as flat: 0.05 where all it asks for is from its rock (`CRAG_NEED`), and no more for what shows. With 0.15 far ledges
    // were four in a hundred finer again, for 5 to 11 in a hundred more splats: at 2560 x 1440 the store did not hold them, and the ground took over 900 pictures to come to rest.
    let steep = min(0.05, 0.17 * f32(page.owner >> 28u) / 15.0) * smoothstep(2.0 * page.reach, 4.0 * page.reach, away);
    let facing = clamp(dot(rel, page.axis) / away + 0.8 * page.uneven + bench + steep, 0.12, 1.0);
    return asks * pow(facing, 0.3);
}

// A brick that has more ground than room draws its splats wider (`apart`, emit.wgsl), and asks for finer ones as much sooner. Not one that went without because the store was empty: it would fill it further.
fn crowded(state: u32, page: Page) -> f32 { return select(1.0, clamp(16.0 * page.spacing / page.size, 1.0, MOST_APART), (state & PACKED) != 0u); }

// How many times too large a brick's cells look from `spot`, before the slope. Above 1 it should be split.
//
// Ground that streams past is not asked for detail nobody can see: while the picture of a brick moves more
// than 32 of its cells in a hundredth of a second, finer ones would be gone before they were made. It counts
// the sideways speed only, so ground straight ahead stays sharp. Walking does not reach it.
fn too_large(at: vec3i, level: u32, spot: vec3f, strain: f32) -> f32 {
    if (level < F.begins) { return 8.0; }       // there is nothing to see of it yet
    let h = cell_size(level);
    let half_ = 8.0 * h;
    let middle = from_eye(F, corner_of(at, level)) + half_ - spot;
    let off = abs(middle) - half_;
    let per_metre = F.focal / max(length(max(off, vec3f(0.0))), 0.15);
    let towards = normalize(middle + vec3f(1e-5));
    let sideways = length(F.speed - towards * dot(F.speed, towards));
    // Prepare the grain on approach. Keep the original budget at flight speed.
    let near = smoothstep(17.0,21.0,f32(level)) * (1.0-smoothstep(6.0,52.0,length(F.speed)));
    let need = h * per_metre / max(F.detail * strain * (1.0-0.14*near), sideways * 0.01 * per_metre / 32.0);
//! tree-begin
    // A 10 pixel high crown can be narrower than one cell. At the limb
    // ordinary 16 km cells lose it altogether. Keep the 1 km field where
    // the trunk can show, down to 512 m once its forks separate. All of
    // choose, slide and show use this rule. Splat density still falls normally.
    if (level <= 8u && need < 4.0 && -dot(F.middle,TREE_UP) + 0.24*(abs(dot(F.middle,TREE_NORTH))+abs(dot(F.middle,TREE_EAST))) > 6200000.0) {
        let offset = abs(tree_local(middle+spot-F.middle)-vec3f(6445000.0,0.0,0.0)) - 1.74*half_;
        let gap = max(offset - vec3f(86000.0,118000.0,64000.0), vec3f(0.0));
        let weight = 1.0 - smoothstep(0.0, half_ * 1.8, length(gap));
        let height = 136000.0 * per_metre;
        let seen = select(smoothstep(2.0,6.0,height),smoothstep(14.0,36.0,height),level == 8u);
        return max(need, 4.0 * seen * weight / strain);
    }
//! tree-end
    return need;
}

// Is a ball in the picture, or nearly? Asked by those who want finer ground and by those who count what is late.
fn in_sight(rel: vec3f, reach: f32, ahead: vec3f) -> bool {
    let away = length(rel);
    if (away < reach * 1.5) { return true; }
    let corner = atan(length(vec2f(F.width, F.height)) * 0.5 / F.focal);
    return acos(clamp(dot(rel, ahead) / away, -1.0, 1.0)) < corner + asin(min(1.0, reach / away)) + 0.08;
}
