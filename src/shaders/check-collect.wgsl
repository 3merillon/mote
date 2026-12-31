//! uses field edits forest stones
// WHY: for `npm run check` only. The finest bricks keep no field, so before the rays are sent, the field of
// every brick on screen is made again by the passes that made its splats. This lists those bricks.

struct Found { families : u32, fields : u32, chunks : u32, splits : u32, kids : atomic<u32>, spare0 : u32, spare1 : u32, spare2 : u32 }
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read_write> lists : array<List>;    // the jobs are written here; gather.wgsl fills in the stones
@group(0) @binding(3) var<storage, read_write> found : Found;
@group(0) @binding(4) var<storage, read_write> slots : array<u32>;      // of each node: its place in the list, from 1
@group(0) @binding(5) var<storage, read_write> orders : array<u32>;
@group(0) @binding(6) var<storage, read> pages : array<Page>;
@group(0) @binding(7) var<storage, read> field : array<u32>;       // halves, two to a word

// Bricks in the first part. The second is bound PART lists further on, which keeps its offset on a 256-byte line.
const PART = 65520u;

// Does the parent's surface come into that eighth of it? The surface lies between the least and the most of the weights round it.
fn met(source: u32, octant: u32) -> bool {
    let from_ = vec3u(octant & 1u, (octant >> 1u) & 1u, octant >> 2u) * 8u;
    var low = 1e9;
    var high = -1e9;
    for (var p = 0u; p < 1331u; p++) {
        let o = source * STRIDE + from_.x + p % 11u + SIDE * (from_.y + (p / 11u) % 11u + SIDE * (from_.z + p / 121u));
        let v = half_at(field[o >> 1u], o);
        low = min(low, v);
        high = max(high, v);
    }
    return low < 0.0 && high > 0.0;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x;
    if (e >= arrayLength(&nodes)) { return; }
    slots[e] = 0u;
    let n = nodes[e];
    if ((n.state & BUILT) == 0u || (n.state & OPEN) != 0u) { return; }
    var source = NONE;
    if (n.parent != NONE) {
        if ((nodes[n.parent].state & OPEN) == 0u) { return; }
        source = nodes[n.parent].field;
    }
    let edge = 16.0 * cell_size(n.level);
    if (!in_view(F, from_eye(F, corner_of(n.at, n.level)) + 0.5 * edge, 0.87 * edge)) { return; }
    let octant = u32(n.at.x & 1) | (u32(n.at.y & 1) << 1u) | (u32(n.at.z & 1) << 2u);
    // Empty ones are all searched in small pictures only: in large ones they would not fit. There it is those that the parent's surface comes into. Where a block has fallen out it is not there any more, and the rays
    // went by the parent's as long as they had none of the brick's own: so a flight over broken rock had holes by the thousand that nobody could see.
    if (F.width > 1000.0 && pages[e].count == 0u && (source == NONE || !met(source, octant))) { return; }
    let i = atomicAdd(&found.kids, 1u);
    if (i >= arrayLength(&lists)) { return; }
    lists[i].job = Job(i, source, octant, n.level, n.at, e);
    slots[e] = i + 1u;
}

@compute @workgroup_size(1)
fn order() {
    // In two parts: a dispatch stops at 65535 groups, and beyond that it was left out without a word. With the whole
    // picture at full detail, more bricks than that are on screen at 1440 lines, and the exact picture lost its stones.
    let n = min(atomicLoad(&found.kids), arrayLength(&lists));
    let first = min(n, PART);
    orders[0] = first; orders[1] = 1u; orders[2] = 1u;
    orders[3] = first; orders[4] = 1u; orders[5] = 1u;
    orders[6] = n - first; orders[7] = 1u; orders[8] = 1u;
    orders[9] = n - first; orders[10] = 1u; orders[11] = 1u;
}
