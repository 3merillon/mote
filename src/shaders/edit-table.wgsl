// WHY: where every shape that was ever dug out or put in is found again, however many there are. A brick asks only for its own place and for those above it, so what an edit costs
// has nothing to do with how many came before: 26 places at most, and those of levels at which no shape begins are not asked for. Only what somebody dug in the very same spot over and over costs more
// there, edit-crowd.wgsl, and edit-thin.wgsl finds out which of it does nothing any more.
//
// One buffer in two parts, both hash tables. First the marks: for a brick, the eighths of it in which a shape lies that begins further down, so that bricks are split there although no
// ground comes near. Then the cells: for a brick of the level at which a shape begins, the numbers of the shapes that touch it. A cell that is full goes on in another with the same key and the next `part`.
// With all of its parts full it would forget the oldest it has, and the cell beside it would not: that is a cut through the ground there. So before it comes to that the spade takes nothing more in that place (src/world/full.ts).
//
// A place is taken by the hash of its key, and found by another hash of the same: no two keys of a world full of holes ever share both. Whoever looks at a cell must still test each
// shape against its own brick.

const HEAD = 16u;               // words before the first part: `Told`
const MARK_WORDS = 2u;          // the tag, then the eighths
const CELL_WORDS = 56u;         // the tag, the count, whether there is another part, 0; the level and which part, and its place; then the numbers, and for each of them the `UNTIL`
const IN_CELL = 24u;
const FROM  = 8u;
const UNTIL = 32u;              // later shapes with lower numbers than this one cover it in this cell: where they all count, it does not. NONE: nobody knows of any
const PARTS = 128u;             // what somebody works at for an hour without moving on has a thousand that all still show, and another thousand that can be taken back
const THIN_FROM = 2u;           // a cell that has this part holds more than the list of a brick
const TRIES = 48u;              // places tried one after the other
// What the table says of itself, by word: places taken in either part, shapes and marks that found none, numbers held, cells that have the part `THIN_FROM`, and how many parts the fullest cell has.
const TOLD_CELLS = 0u; const TOLD_MARKS = 1u; const TOLD_LOST = 2u; const TOLD_HELD = 3u; const TOLD_CROWD = 4u; const TOLD_FULL = 5u;

fn key_hash(at: vec3i, level: u32, part: u32, seed: u32) -> u32 {
    return hash(corner_hash(at, seed + level + 32u * part) ^ (u32(at.x) * 0x9e3779b1u + u32(at.y) * 0x85ebca77u + u32(at.z) * 0xc2b2ae3du));
}
fn tag_of(at: vec3i, level: u32, part: u32) -> u32 { return max(key_hash(at, level, part, 7001u), 1u); }
fn place_in(at: vec3i, level: u32, part: u32) -> u32 { return key_hash(at, level, part, 9103u); }
fn mark_from(i: u32) -> u32 { return HEAD + MARK_WORDS * (i & E.marks); }
fn cell_from(i: u32) -> u32 { return HEAD + MARK_WORDS * (E.marks + 1u) + CELL_WORDS * (i & E.cells); }
// Where the place with this tag begins, or NONE. `word` reads one of the table: each shader has its own, for some of them write there too.
fn find(from_: u32, words: u32, last: u32, start: u32, tag: u32) -> u32 {
    for (var i = 0u; i < TRIES; i++) {
        let at = from_ + words * ((start + i) & last);
        let there = word(at);
        if (there == tag) { return at; }
        if (there == 0u) { break; }
    }
    return NONE;
}
fn find_cell(at: vec3i, level: u32, part: u32) -> u32 { return find(cell_from(0u), CELL_WORDS, E.cells, place_in(at, level, part), tag_of(at, level, part)); }
fn held_in(cell: u32) -> u32 { return min(word(cell + 1u), IN_CELL); }
// Number `i` in it, or NONE if that does nothing to a ground that has the shapes before `below`.
fn live_in(cell: u32, i: u32, below: u32) -> u32 {
    let n = word(cell + FROM + i);
    return select(NONE, n, n < below && word(cell + UNTIL + i) > below);
}
