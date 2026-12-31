// WHY: the bricks that wait for refine.wgsl. Whoever fills that queue or reads it, on the graphics card or off it, must find the same place in it.

// What waits for one of the two programs, an entry for each group of threads: the brick's list, and in the top bit which half of its rows, where two groups share one.
const OTHER_HALF = 0x80000000u;
const TWO_GROUPS = 0x40000000u;     // that two share it. So it is for bricks that are split or made again: their children, one group each, get splats
const WHICH_LIST = 0x3fffffffu;
// One program that knows every level took 27 seconds to compile, and each first visit waited for it. What a level needs differs so much that refine.wgsl is compiled for these stretches of them apart, side by side:
// the shape of continents and of the tree; ranges, their valleys and shelters; the benches and walls of mountainsides; blocks; and splinters, with what lies loose. The first level of each.
const PARTS = 5u;
const PART_FROM = array<u32, PARTS>(0u, 10u, 15u, 18u, 24u);
fn part_of(level: u32) -> u32 {
    var part = 0u;
    for (var k = 1u; k < PARTS; k++) { part += select(0u, 1u, level >= PART_FROM[k]); }
    return part;
}
// Their queues lie in one store: first the size of the dispatch for each, four words, then the entries of each. `all_`: how long it is.
fn queue_from(part: u32, all_: u32) -> u32 { return 4u * PARTS + (all_ - 4u * PARTS) / PARTS * part; }
