// WHY: a change makes a second family only for the bricks in which something will be another way. All others stay as they are, with all that hangs below them, or every hole would make a hillside anew. But a brick that stays and is not
// what it would be if it were made now does not fit the one beside it: the ground ends at the edge of one and goes on lower or higher in the other, and the sky shows between the two.
//
// Which bricks those are was once only reckoned, from how far off the change lies. Three times something carried it further than that. A shape went as deep into the rock as the brick did, and moved bark 19 m from a hole of 14 m. Which
// way the ground faces at a brick's corner goes into how the rock breaks all over the brick, and the hole may lie at that corner. And a boulder that lost its footing reaches as far as it is large.
//
// So now a brick is asked and not the distance alone. Of each of its eighths it keeps a number, worked out of all that its child there is made from: the weights, to the bit, and the stones that still have a shape of their own. A child
// stays only if that number is the same in the brick that is made anew as in its twin in the picture, and no shape is near (`reached`, choose.wgsl). What is the same is made the same, so there is nothing to reckon and nothing to forget.

// Which children are made from a weight? Each takes eleven to a side (`from_parent`, refine-core.wgsl), so the three in the middle serve both.
fn children_of(o: u32) -> u32 {
    let w = vec3u(o % SIDE, (o / SIDE) % SIDE, o / (SIDE * SIDE));
    let low = select(vec3u(0u), vec3u(0x55u, 0x33u, 0x0fu), w <= vec3u(10u));
    let high = select(vec3u(0u), vec3u(0xaau, 0xccu, 0xf0u), w >= vec3u(8u));
    let all_ = low | high;
    return all_.x & all_.y & all_.z;
}
// And which can meet a stone, in the cells of the brick? With room for a smaller stone on it.
const STONES_BY = 3.0;
fn children_by(s: Stone) -> u32 {
    var r = 0u;
    for (var o = 0u; o < 8u; o++) {
        let low = 8.0 * vec3f(vec3u(o & 1u, (o >> 1u) & 1u, o >> 2u));
        let gap = s.at - clamp(s.at, low, low + 8.0);
        if (dot(gap, gap) <= (s.bound + STONES_BY) * (s.bound + STONES_BY)) { r |= 1u << o; }
    }
    return r;
}
fn print_of(s: Stone) -> u32 {
    let a = bitcast<vec3u>(s.at); let b = bitcast<vec3u>(vec3f(s.bound, s.x.x, s.y.y));
    return hash2(hash2(hash2(a.x, a.y), hash2(a.z, b.x)), hash2(hash2(b.y, b.z), hash2(s.look, s.size)));
}
