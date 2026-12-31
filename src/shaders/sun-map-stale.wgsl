//! uses field forest sun-map sun-map-bricks
// WHY: finds the tiles in which something is another than when they were drawn. Every brick keeps a word of how it stood in the frame before. Where that has changed (it has split, or was closed, or its children are
// others after somebody dug), the tiles over it are drawn anew, those that are still needed. What nobody looks at only gets the mark.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> pages : array<Page>;
@group(0) @binding(2) var<storage, read> nodes : array<Node>;
@group(0) @binding(3) var<uniform> levels : array<SunLevel, SUN_MAPS>;
@group(0) @binding(4) var<storage, read_write> tiles : array<SunTile>;
@group(0) @binding(5) var<storage, read_write> stood : array<u32>;
@group(0) @binding(6) var<storage, read_write> work : SunWork;

const SLIDES = 12u;      // steps in which a brick slides in,
const GRAINS = 3u;       // and so many of them at a time where nobody sees the shadow go along
const AT_ONCE = 0.2;     // seconds: a brick that came late has slid in by then (choose.wgsl)
const GRAZED = 0.4;      // light that comes in flatter than this throws the shadow of a hand's breadth over more than two
const FINER = 7;        // levels: below its own a brick was drawn on so many at most, or its children were

// The word of a brick. Bit 0: it stands. Four bits: how far it has slid in, or that it has split. 13 bits of when it was made, and of one that has split 13 more of which children it has: not of others, for
// children are also made in store, long before anybody sees them. The last bit is not compared: among its children is one with something that it knows nothing of, and that is drawn on coarser levels than its own.
const NEW_BELOW = 1u << 31u;
const SPLIT = 15u;
// Ground that came late slides in within a few frames, and where the light only grazes it its shadows would go along in two or three jumps.
fn jumps(index: u32) -> bool { return F.time - nodes[index].born < AT_ONCE && pages[index].count != 0u && abs(dot(pages[index].axis, F.sun)) < GRAZED; }
fn word_of(index: u32) -> u32 {
    let n = nodes[index];
    let open = (n.state & OPEN) != 0u;
    let slid = u32(n.slide * f32(SLIDES));
    return 1u | (select(select(slid - slid % GRAINS, slid, jumps(index)), SPLIT, open) << 1u) | ((hash2(bitcast<u32>(n.born), 7u) & 0x1fffu) << 5u) | (select(0u, hash2(n.kids, 1u) & 0x1fffu, open) << 18u);
}
fn new_below(index: u32) -> u32 {
    let n = nodes[index];
    if ((n.state & OPEN) == 0u || n.kids == NONE) { return 0u; }
    var any = pages[index].count == 0u;
    for (var o = 0u; o < 8u; o++) { any = any || (nodes[n.kids * 8u + o].state & BEGUN) != 0u; }
    return select(0u, NEW_BELOW, any);
}
fn stage(word: u32) -> u32 { return (word >> 1u) & 15u; }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let index = id.x;
    if (index >= F.pages) { return; }
    let there = stands(index);
    var word = select(0u, word_of(index), there);
    let was = stood[index];
    if (((was ^ word) & ~NEW_BELOW) == 0u) { return; }
    if (there) { word |= new_below(index); }
    stood[index] = word;
    // What is gone was in a brick that is closed now, and that one says it.
    if (!there) { return; }
    // Ground that splits, slides in or closes looks at first as it did before, so its tiles can wait for their turn, and one drawing does for all that goes on in a tile. But not what would jump. And where
    // somebody has dug it is another ground, at once: other children where there were some, or a brick out of nowhere that does not slide.
    let same = (was & 1u) != 0u && ((was ^ word) & 0x3ffe0u) == 0u;
    let mark = select(select(WAITS, PRESSES, stage(word) >= SLIDES), select(WAITS, PRESSES, jumps(index) || (stage(was) == SPLIT && stage(word) == SPLIT)), same);
    // A brick with no splats of its own may have children that have some: then all of its cube counts.
    let h = cell_size(nodes[index].level);
    var rel = from_eye(F, corner_of(nodes[index].at, nodes[index].level)) + 8.0 * h;
    var reach = 14.0 * h;
    if (pages[index].count != 0u) {
        rel = from_eye(F, pages[index].origin) + pages[index].centre;
        reach = pages[index].reach;
    } else if (nodes[index].kids == NONE) { return; }
    let own = own_level(index);
    // A brick that only split still stands on its own level as it did. What its children have begun is on their coarser levels, and so is what was dug away with others.
    let split = same && stage(was) >= SLIDES && stage(word) >= SLIDES;
    var first = select(own + select(0, SMALLER, begins(index)), own - 1, split);
    if (((was | word) & NEW_BELOW) != 0u || (split && mark == PRESSES)) { first = max(first, own + SMALLER - 1); }
    let held = atomicLoad(&work.held);
    for (var level = min(first, i32(SUN_LEVELS) - 1); level >= max(0, own - FINER); level--) {
        if (((held >> u32(level)) & 1u) == 0u) { continue; }
        for (var on = u32(level); on < SUN_MAPS; on += SUN_LEVELS) {
            let m = levels[on];
            if (m.used == 0u) { continue; }
            let span = tiles_under(m, rel, reach);
            for (var y = span.y; y <= span.w; y++) {
                for (var x = span.x; x <= span.z; x++) {
                    let e = sun_entry(on, m.tile + vec2i(x, y));
                    if (atomicLoad(&tiles[e].stale) < mark) { atomicMax(&tiles[e].stale, mark); }
                }
            }
        }
    }
}
