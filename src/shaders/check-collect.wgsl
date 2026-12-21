//! uses field forest stones
// WHY: for `npm run check` only. The finest bricks keep no field, so before the rays are sent, the field of
// every brick on screen is made again by the passes that made its splats. This lists those bricks.

struct Found { families : u32, fields : u32, chunks : u32, splits : atomic<u32>, kids : atomic<u32>, pre1 : atomic<u32>, pre2 : atomic<u32>, pre3 : atomic<u32> }
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read_write> lists : array<List>;    // the jobs are written here; gather.wgsl fills in the stones
@group(0) @binding(3) var<storage, read_write> found : Found;
@group(0) @binding(4) var<storage, read_write> slots : array<atomic<u32>>;      // of each node: its place in the list, from 1
@group(0) @binding(5) var<storage, read_write> orders : array<u32>;
@group(0) @binding(6) var<storage, read> pages : array<Page>;
@group(0) @binding(7) var<storage, read_write> preLists : array<List>;  // 3 stages (PRE_STAGE each) for level % 4 == 1, 2, 3

// Bricks in the first part. The second is bound PART lists further on, which keeps its offset on a 256-byte line.
const PART = 65520u;
// Each rematerialization stage (level % 4 == 1, 2, 3) gets its own 256-byte-aligned slice of preLists / preFresh.
const PRE_STAGE = 12288u;

fn visible_leaf(e: u32) -> bool {
    let n = nodes[e];
    if ((n.state & BUILT) == 0u || (n.state & OPEN) != 0u) { return false; }
    if (n.parent != NONE && (nodes[n.parent].state & OPEN) == 0u) { return false; }
    let edge = 16.0 * cell_size(n.level);
    if (!in_view(F, from_eye(F, corner_of(n.at, n.level)) + 0.5 * edge, 0.87 * edge)) { return false; }
    if (F.width > 1000.0 && pages[e].count == 0u) { return false; }
    return true;
}

@compute @workgroup_size(64)
fn mark(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x;
    if (e >= arrayLength(&nodes)) { return; }
    if (!visible_leaf(e)) { return; }
    var cur = nodes[e].parent;
    while (cur != NONE && nodes[cur].field == NONE) {
        atomicStore(&slots[cur], 1u);
        cur = nodes[cur].parent;
    }
}

@compute @workgroup_size(64)
fn collect_pre1(@builtin(global_invocation_id) id: vec3u) {
    let p_idx = id.x;
    if (p_idx >= arrayLength(&nodes)) { return; }
    if (atomicLoad(&slots[p_idx]) == 0u) { return; }
    let p = nodes[p_idx];
    if ((p.level & 3u) != 1u) { return; }
    let i = atomicAdd(&found.pre1, 1u);
    if (i >= PRE_STAGE) { atomicStore(&slots[p_idx], 0u); return; }
    let gp_field = select(NONE, nodes[p.parent].field, p.parent != NONE);
    let octant = u32(p.at.x & 1) | (u32(p.at.y & 1) << 1u) | (u32(p.at.z & 1) << 2u);
    preLists[i].job = Job(i, gp_field, octant, p.level, p.at, p_idx);
    atomicStore(&slots[p_idx], i + 1u);
}

@compute @workgroup_size(64)
fn collect_pre2(@builtin(global_invocation_id) id: vec3u) {
    let p_idx = id.x;
    if (p_idx >= arrayLength(&nodes)) { return; }
    if (atomicLoad(&slots[p_idx]) == 0u) { return; }
    let p = nodes[p_idx];
    if ((p.level & 3u) != 2u) { return; }
    let src = atomicLoad(&slots[p.parent]);
    if (src == 0u) { atomicStore(&slots[p_idx], 0u); return; }
    let i = atomicAdd(&found.pre2, 1u);
    if (i >= PRE_STAGE) { atomicStore(&slots[p_idx], 0u); return; }
    let slot = PRE_STAGE + i;
    let octant = u32(p.at.x & 1) | (u32(p.at.y & 1) << 1u) | (u32(p.at.z & 1) << 2u);
    preLists[slot].job = Job(slot, src - 1u, octant, p.level, p.at, p_idx);
    atomicStore(&slots[p_idx], slot + 1u);
}

@compute @workgroup_size(64)
fn collect_pre3(@builtin(global_invocation_id) id: vec3u) {
    let p_idx = id.x;
    if (p_idx >= arrayLength(&nodes)) { return; }
    if (atomicLoad(&slots[p_idx]) == 0u) { return; }
    let p = nodes[p_idx];
    if ((p.level & 3u) != 3u) { return; }
    let src = atomicLoad(&slots[p.parent]);
    if (src == 0u) { atomicStore(&slots[p_idx], 0u); return; }
    let i = atomicAdd(&found.pre3, 1u);
    if (i >= PRE_STAGE) { atomicStore(&slots[p_idx], 0u); return; }
    let slot = 2u * PRE_STAGE + i;
    let octant = u32(p.at.x & 1) | (u32(p.at.y & 1) << 1u) | (u32(p.at.z & 1) << 2u);
    preLists[slot].job = Job(slot, src - 1u, octant, p.level, p.at, p_idx);
    atomicStore(&slots[p_idx], slot + 1u);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x;
    if (e >= arrayLength(&nodes)) { return; }
    if (!visible_leaf(e)) { return; }
    let n = nodes[e];
    var source = NONE;
    if (n.parent != NONE) {
        let pf = nodes[n.parent].field;
        if (pf != NONE) {
            source = pf;
        } else {
            let pre_slot = atomicLoad(&slots[n.parent]);
            if (pre_slot == 0u) { return; }
            source = 0x80000000u | (pre_slot - 1u);
        }
    }
    let i = atomicAdd(&found.kids, 1u);
    if (i >= arrayLength(&lists)) { return; }
    let octant = u32(n.at.x & 1) | (u32(n.at.y & 1) << 1u) | (u32(n.at.z & 1) << 2u);
    lists[i].job = Job(i, source, octant, n.level, n.at, e);
    atomicStore(&slots[e], i + 1u);
}

@compute @workgroup_size(1)
fn order() {
    // In two parts: a dispatch stops at 65535 groups, and beyond that it was left out without a word. With the whole
    // picture at full detail, more bricks than that are on screen at 1440 lines, and the exact picture lost its stones.
    let n = min(atomicLoad(&found.kids), arrayLength(&lists));
    let first = min(n, PART);
    let p1 = min(atomicLoad(&found.pre1), PRE_STAGE);
    let p2 = min(atomicLoad(&found.pre2), PRE_STAGE);
    let p3 = min(atomicLoad(&found.pre3), PRE_STAGE);
    orders[0] = first; orders[1] = 1u; orders[2] = 1u;
    orders[3] = first; orders[4] = 1u; orders[5] = 1u;
    orders[6] = n - first; orders[7] = 1u; orders[8] = 1u;
    orders[9] = n - first; orders[10] = 1u; orders[11] = 1u;
    orders[12] = p1; orders[13] = 1u; orders[14] = 1u;
    orders[15] = p2; orders[16] = 1u; orders[17] = 1u;
    orders[18] = p3; orders[19] = 1u; orders[20] = 1u;
}
