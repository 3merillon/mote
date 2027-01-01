// WHY: a boulder stands on the ground of the level before its own, and looks for it in the brick it stands in (gather.wgsl). Where that one was not split yet its ground was reckoned from a coarser one, and five boulders in a hundred came to
// stand elsewhere than they did once it was. A brick that was split in the meantime kept them where they had been, in its field and in all that was made from that. So at its edge the one beside it had a boulder, or half of one, where it had
// none: a hollow stone, and rock that broke otherwise, for the rock keeps off boulders.
//
// So a brick is not split before all ground is there that the boulders of its field stand on. Whatever lacks is asked for, and comes as soon as the one that asks would have: nearly always it was on its way anyway, for it is coarser, and only
// at the edge of what is hidden or behind the eye would nobody have made it. It is held as long as anybody asks, and goes again after.
//
// Each brick has a number for this, after its notes in `sight`: for how many rounds somebody has not asked any more, in the lowest bits, and how urgent it was (`choose`, its buckets).
const HELD_FOR = 3u;            // rounds: who asks comes after whom he asks in one and before him in the next
const HELD_BITS = 3u;
const REFUSED = 0x80000000u;    // it cannot be split, whoever asks. Then a guess has to do

fn footing_at(e: u32) -> u32 { return arrayLength(&nodes) + e; }
// How urgently is it asked for, if at all? Each round counts.
fn footing_asked(e: u32) -> u32 {
    let told = atomicLoad(&sight[footing_at(e)]);
    if (told == 0u) { return 0u; }
    if ((told & REFUSED) != 0u) { atomicStore(&sight[footing_at(e)], 0u); return 0u; }
    let left = (told & ((1u << HELD_BITS) - 1u)) - 1u;
    atomicStore(&sight[footing_at(e)], select(0u, told - 1u, left > 0u));
    return told >> HELD_BITS;
}
fn footing_asked_now(e: u32) -> bool { return atomicLoad(&sight[footing_at(e)]) != 0u; }
fn refuse_footing(e: u32) { atomicStore(&sight[footing_at(e)], REFUSED); }

// Is the brick of level `to` split over a place, or is there nothing that could be? From a brick near it up, and down again on the other side.
fn is_split_at(from_: u32, at: vec3i, to: u32, fresh: bool, urgent: u32) -> bool {
    var e = from_;
    while (any((at >> vec3u(to - nodes[e].level)) != nodes[e].at)) {
        if (nodes[e].parent == NONE) {
            let r = (at >> vec3u(to)) - ROOT_LOW;
            if (any(r < vec3i(0)) || any(r >= ROOTS)) { return true; }
            e = u32(r.x + ROOTS.x * (r.y + ROOTS.y * r.z));
            break;
        }
        e = nodes[e].parent;
    }
    for (;;) {
        var n = nodes[e];
        if (fresh) {
            if ((n.spare & SHARED) != 0u) { e = n.spare & INDEX; n = nodes[e]; }
            else if ((n.spare & HAS_NEXT) != 0u) { n.kids = n.spare & INDEX; }
            else if ((n.spare & AWAITS) != 0u) { return false; }
        }
        if ((n.state & BUILT) == 0u) { return false; }
        let whole = n.level == to;
        let o = select((vec3u(at) >> vec3u(to - 1u - n.level)) & vec3u(1u), vec3u(0u), whole);
        let octant = o.x | (o.y << 1u) | (o.z << 2u);
        if (n.kids == NONE) {
            // Rock or air all through: nothing stands there.
            if (((n.state >> 8u) & select(1u << octant, 255u, whole)) == 0u) { return true; }
            if ((atomicMax(&sight[footing_at(e)], (urgent << HELD_BITS) | HELD_FOR) & REFUSED) != 0u) { return true; }
            return false;
        }
        // Also who is in the picture: it may close now, and what stands below it would go with it.
        atomicMax(&sight[footing_at(e)], (urgent << HELD_BITS) | HELD_FOR);
        if (whole) { return true; }
        e = n.kids * 8u + octant;
    }
}
// Is all ground there that the boulders in the field of a brick stand on? They reach less than half a brick of the level they stand on: so of each level those beside the one it lies in, towards it.
fn footing_there(n: Node, urgent: u32) -> bool {
    var last = min(n.level, SMALLEST);
    if (block_level(n.level) < 0) { last = n.level - min(n.level, SWALLOWED); }
    if (last < BIGGEST) { return true; }
    let fresh = (n.spare & PENDING) != 0u;
    var up = n.parent;
    var all_ = true;
    while (nodes[up].level >= last) { up = nodes[up].parent; }
    for (var level = last - 1u; level + 1u >= BIGGEST; level--) {
        let way = vec3i((n.at >> vec3u(n.level - 1u - level)) & vec3i(1)) * 2 - 1;
        for (var k = 1u; k < 8u; k++) {
            let beside_ = nodes[up].at + way * vec3i(vec3u(k & 1u, (k >> 1u) & 1u, k >> 2u));
            if (!is_split_at(up, beside_, level, fresh, urgent)) { all_ = false; }
        }
        up = nodes[up].parent;
    }
    return all_;
}
