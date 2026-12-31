// WHY: what a stone has to do with holes and heaps. All bricks that meet a stone must say the same of it, or it stands cut in half at the edge of one, and a hole is open there. They meet other shapes, though, and
// shapes are forgotten one by one once later ones went over them. So nothing here goes by what happens to be on a brick's list, but by rules that come to the same with a covered shape and without it (`outdoes`,
// edits.wgsl, says which may cover which).
//
// A stone comes to lie on the ground as it is one level before its own (gather.wgsl). So it is younger than any shape that begins further up, whenever that was made, and older than one that begins at its level or
// further down.
//  - Older: a spade that takes everything cuts it, and one that spares stones goes round it.
//  - Younger: none of those shapes does anything to it. It lies on what they left, and what an earlier one had cut out there it does not know.
// Whether it is there at all is asked of the stone's middle (`taken`, edit-sift.wgsl).

const SKIN_LEFT = 0.5;          // cells of earth stay on one that is spared, for the waves of the finer levels have moved its face
// What is left of a stone after one more shape. `whole`: how far off it is if nobody did anything, `now`: with what came before, `d`: how far off the shape's face, all in cells and below zero inside.
fn stone_after(s: Edit, size: u32, whole: f32, now: f32, d: f32) -> f32 {
    if (first_of(s) < size) { return max(whole, min(now, d)); }
    return select(now, max(now, -d), cuts_stones(s));
}
// Does this shape have to be asked at all?
fn stone_heeds(s: Edit, size: u32, whole: f32, now: f32) -> bool { return select(cuts_stones(s), now > whole, first_of(s) < size); }
// How far a place in the brick, in cells, lies from a stone that is part of the ground at this level by now, or `than` if it is no nearer than that.
fn stone_in_ground(list: u32, i: u32, p: vec3f, level: u32, than: f32) -> f32 {
    if (lists[list].stones[i].size + SWALLOWED > level) { return than; }
    if (length(p - lists[list].stones[i].at) - lists[list].stones[i].bound >= than + SKIN_LEFT) { return than; }
    return min(than, stone_at(lists[list].stones[i], p).w - SKIN_LEFT);
}
fn stone_place(list: u32, k: u32) -> u32 { let near = lists[list].near; return select(ROOM_ - 1u - (k - near), k, k < near); }
