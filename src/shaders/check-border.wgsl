//! uses field edits curve forest
// WHY: two bricks of one level that lie side by side share the corners of their cells on the face between them, and both must have the ground there at the same height. Where they do not it is torn open along the edge of a brick.
// Asked of all bricks that keep a field and have such a neighbour (src/check/borders.ts).

@group(0) @binding(0) var<uniform> F : Frame;                       // forest.wgsl names it. Not asked for here
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read> field : array<u32>;
struct Place { at : vec3i, level : u32, side : u32, one : f32, other : f32, corners : u32 }
struct Tally { asked : atomic<u32>, off : atomic<u32>, bricks : atomic<u32>, worst : atomic<u32>, places : array<Place, 64> }
@group(0) @binding(3) var<storage, read_write> tally : Tally;
@group(0) @binding(4) var<uniform> TO : vec4u;                      // x: the last level that is asked

const SKIN = 1.5;       // cells: so near to the ground a corner has a part in what is seen of it
const SAME = 0.05;      // and so much is rounding, for a field is kept in halves

// The brick of that level over a place, if the picture goes down so far there.
fn brick_over(spot: vec3i, level: u32) -> u32 {
    let r = (spot >> vec3u(ROOT_BITS)) - ROOT_LOW;
    if (any(r < vec3i(0)) || any(r >= ROOTS)) { return NONE; }
    var e = u32(r.x + ROOTS.x * (r.y + ROOTS.y * r.z));
    for (var l = 0u; l < level; l++) {
        if ((nodes[e].state & OPEN) == 0u || nodes[e].kids == NONE) { return NONE; }
        let o = (spot >> vec3u(ROOT_BITS - 1u - l)) & vec3i(1);
        e = nodes[e].kids * 8u + u32(o.x | (o.y << 1u) | (o.z << 2u));
    }
    return e;
}
fn has_ground(e: u32) -> bool { return e != NONE && (nodes[e].state & BUILT) != 0u && nodes[e].field != NONE && (nodes[e].spare & PENDING) == 0u; }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x / 3u;
    let along = id.x % 3u;
    if (e >= arrayLength(&nodes)) { return; }
    let n = nodes[e];
    if (n.level > TO.x || !has_ground(e) || brick_over(corner_of(n.at, n.level), n.level) != e) { return; }
    var there = n.at;
    there[along] += 1;
    let beside_ = brick_over(corner_of(there, n.level), n.level);
    if (!has_ground(beside_)) { return; }
    var worst = 0.0;
    var found = vec2f(0.0);
    var asked = 0u;
    var off = 0u;
    for (var i = 0u; i < 289u; i++) {
        var c = vec3f(0.0);
        c[(along + 1u) % 3u] = f32(i % 17u);
        c[(along + 2u) % 3u] = f32(i / 17u);
        let other = curve_at(nodes[beside_].field * STRIDE, c).w;
        c[along] = 16.0;
        let one = curve_at(n.field * STRIDE, c).w;
        if (min(abs(one), abs(other)) > SKIN) { continue; }
        asked++;
        let by = abs(one - other);
        if (by > SAME) { off++; }
        if (by > worst) { worst = by; found = vec2f(one, other); }
    }
    atomicAdd(&tally.asked, asked);
    if (off == 0u) { return; }
    atomicAdd(&tally.off, off);
    atomicMax(&tally.worst, u32(1000.0 * worst));
    let k = atomicAdd(&tally.bricks, 1u);
    if (k < 64u) { tally.places[k] = Place(n.at, n.level, along, found.x, found.y, off); }
}
