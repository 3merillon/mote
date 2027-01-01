//! uses field curve forest
// WHY: for `npm run check` only. A brick is made only where the one above it expects a surface, and one that is not made says of itself that it is rock or air all through (`FILLED`). Where that is not so nothing is drawn,
// and one sees the sky through the rock. No field tells, for that brick has none. The bricks beside it do: where one of them has air right up to the face between the two, there is no solid rock behind it.
//
// Asked by whoever has a field, for every corner of its cells on each of its six sides: who is drawn on the other side, and does that one hold it for what it is here? Only where nobody finer on this side has a field too.

@group(0) @binding(0) var<uniform> F : Frame;       // forest.wgsl names it
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read> field : array<u32>;       // halves, two to a word
@group(0) @binding(3) var<storage, read> pages : array<Page>;
@group(0) @binding(4) var<storage, read_write> tally : Tally;

const PLACES = 64u;
struct Place { at : vec3i, level : u32, beside : vec3i, finer : u32, off : f32, node : u32, asks : u32, where_ : u32 }     // the brick that draws nothing; the one that knows better, and how far, in its cells. `where_`: bit 0 if the first is rock, then the side of the second in 3 bits, and which of its corners
struct Tally { asked : atomic<u32>, wrong : atomic<u32>, bricks : atomic<u32>, worst : atomic<u32>, near : array<atomic<u32>, 4>, places : array<Place, PLACES> }     // `worst`, and the steps of `near`, in thousandths and quarters of a cell

// And so much further off where finer ground is drawn on this side too, whose own field is gone. A last layer of soft ground gives way there, or the ground has taken in a stone that this field knows nothing of: beside untouched
// boulders that came to 5.4 cells. What such a small gap lets through is for the rays to find (check-through.wgsl).
const MOVED = 5.0;
override SURE : f32 = 1.0;      // cells of the brick that asks. The finest ones have let their fields go, and move the ground by less than that

fn is_drawn(e: u32) -> bool { return (nodes[e].state & (BUILT | OPEN)) == BUILT; }
fn shows_nothing(e: u32) -> bool { return is_drawn(e) && pages[e].count == 0u && ((nodes[e].state >> 8u) & 255u) == 0u; }

// From `e` down to whoever is drawn at a place, but no further than a level.
fn down_to(e: u32, spot: vec3i, last: u32) -> u32 {
    var r = e;
    for (var level = nodes[e].level; level < last && (nodes[r].state & OPEN) != 0u; level++) {
        let o = (spot >> vec3u(ROOT_BITS - 1u - level)) & vec3i(1);
        r = nodes[r].kids * 8u + u32(o.x | (o.y << 1u) | (o.z << 2u));
    }
    return r;
}

// Does a shape begin at a place in `e` that only the finer bricks there know of? Then its own field says what was there before.
fn is_behind(e: u32, spot: vec3i) -> bool {
    var r = e;
    for (var level = nodes[e].level; level < DEEPEST && (nodes[r].state & OPEN) != 0u; level++) {
        r = down_to(r, spot, level + 1u);
        if ((nodes[r].state & BEGUN) != 0u) { return true; }
    }
    return false;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x / 6u + id.y * 65536u;
    let side = id.x % 6u;
    if (e >= arrayLength(&nodes) || id.x >= 6u * 65536u) { return; }
    let n = nodes[e];
    if ((n.state & BUILT) == 0u || n.field == NONE || (n.spare & PENDING) != 0u || n.level > ROOT_BITS - 5u) { return; }
    // Is it in the picture at all?
    for (var up = n.parent; up != NONE; up = nodes[up].parent) { if ((nodes[up].state & OPEN) == 0u) { return; } }
    let open = (n.state & OPEN) != 0u;
    let along = side >> 1u;
    let after = side & 1u;
    var way = vec3i(0);
    way[along] = select(-1, 1, after == 1u);
    let there = n.at + way;
    let r = (there >> vec3u(n.level)) - ROOT_LOW;
    if (any(r < vec3i(0)) || any(r >= ROOTS)) { return; }
    let low = corner_of(there, n.level);
    let next = down_to(u32(r.x + ROOTS.x * (r.y + ROOTS.y * r.z)), low, n.level);
    if (!shows_nothing(next) && (nodes[next].state & OPEN) == 0u) { return; }
    let step_ = 1i << (ROOT_BITS - 4u - n.level);
    var worst = 0.0;
    var who = NONE;
    var corner = 0u;
    var asked = 0u;
    for (var i = 0u; i < 289u; i++) {
        var c = vec3u(0u);
        c[(along + 1u) % 3u] = i % 17u;
        c[(along + 2u) % 3u] = i / 17u;
        // In the cell beside it, for the corners of the last one belong to the next brick.
        let cell = min(c, vec3u(15u));
        c[along] = 16u * after;
        if (open) {
            var o = cell >> vec3u(3u);
            o[along] = after;
            if (nodes[n.kids * 8u + (o.x | (o.y << 1u) | (o.z << 2u))].field != NONE) { continue; }
        }
        var over = cell;
        over[along] = 15u * (1u - after);
        let other = down_to(next, low + vec3i(over) * step_ + select(vec3i(0), vec3i(step_ - 1), way < vec3i(0)), DEEPEST);
        if (!shows_nothing(other)) { continue; }
        var here = cell;
        here[along] = 15u * after;
        let spot = corner_of(n.at, n.level) + vec3i(here) * step_ + select(vec3i(0), vec3i(step_ - 1), way > vec3i(0));
        if (is_behind(e, spot)) { continue; }
        // Finer ground on this side may have moved on, and say just what the other side does: then no face is missing between the two.
        let mine = down_to(e, spot, DEEPEST);
        if (mine != e && shows_nothing(mine) && ((nodes[mine].state ^ nodes[other].state) & FILLED) == 0u) { continue; }
        let moved = select(0.0, MOVED, mine != e && !shows_nothing(mine));
        asked++;
        let value = surface_off(curve_at(n.field * STRIDE, vec3f(c)));
        let off = select(-value, value, (nodes[other].state & FILLED) != 0u) - moved;
        if (off > worst) { worst = off; who = other; corner = i; }
        if (off > SURE) { atomicAdd(&tally.wrong, 1u); }
        if (off > 0.0) { atomicAdd(&tally.near[min(u32(4.0 * off), 3u)], 1u); }
    }
    atomicAdd(&tally.asked, asked);
    if (who == NONE) { return; }
    atomicMax(&tally.worst, u32(1000.0 * worst));
    if (worst > SURE) {
        let k = atomicAdd(&tally.bricks, 1u);
        if (k < PLACES) { tally.places[k] = Place(nodes[who].at, nodes[who].level, n.at, n.level, worst, who, e, select(0u, 1u, (nodes[who].state & FILLED) != 0u) | (side << 1u) | (corner << 4u)); }
    }
}
