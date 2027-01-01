// WHY: no level may open ground that the one before did not reckon with. A brick is made only where its parent finds the surface so near that this level or a finer one may still bring it there (`band`, emit.wgsl). What
// lies deeper in the rock is never made, and stands for rock. So where a shape came further in from one level to the next than its parent had looked, its face ended at the edge of a brick, and behind the edge was sky.
//
// How far shapes come in can be reckoned (`still_moves`, edits.wgsl), and twice the reckoning was wrong. Lumps were left out of walls of hard ground. And by the great tree a root runs through the wall of a hole like a
// slot, some hundred metres wide and kilometres deep: no cell sees it that is wider, and the first level whose cells do opened all of it at once. So here the shape is held to what was looked for. A place that lies
// deeper in the parent's rock than that stays rock, and a slot is as deep as bricks were made for it.
//
// The same holds for ground that is heaped up, which comes further out from level to level. A brick looks for that as far as it can come (`moves.y`, emit.wgsl), but by the field. And where the ground beside a heap was dug,
// hard beds stand and soft ones are gone, the field climbs by four cells from one to the next. There it said two and a half cells of air where the heap was half a cell away, and the heap's flank came out into a brick that
// nobody had made: a cut, open and straight, of a heap of 370 m under a dig of 1,200 m.
//
// Whoever uses this file says how a word of `field` is read: `kept_word`.

// All finer waves of the land together take 0.75 cells of the 1.35 that every brick looks for. These are left for shapes.
const LEFT_TO_TAKE = 0.6;
// How much nearer to the air than its parent has it a level may bring a place, in its own cells, or nearer to the rock where ground was put. That and all the finer ones after it can add come to no more than the parent looked for.
fn may_open(s: Edit, level: u32) -> f32 { return LEFT_TO_TAKE + 2.0 * still_moves(s, level - 1u) - still_moves(s, level); }
// Does the parent's field know of the shape? Not where it begins: there all bricks round it are made. And a piece that was cut out has air round it that its parent never had.
fn is_known(s: Edit, level: u32) -> bool { return level > first_of(s) && (s.kind & KEEPS) == 0u; }

const NOT_ASKED = 1e9;
// The parent's field at a weight, in cells of this level: halfway between two of its weights the mean of them, and on one of them three quarters of that and an eighth of either neighbour, along each axis.
fn from_parent(job: Job, w: vec3u) -> f32 {
    let on = (w & vec3u(1u)) == vec3u(1u);
    let low = vec3u(job.octant & 1u, (job.octant >> 1u) & 1u, (job.octant >> 2u) & 1u) * 8u + (w >> vec3u(1u));
    let first = select(vec3f(0.5), vec3f(0.125), on);
    let second = select(vec3f(0.5), vec3f(0.75), on);
    let count = select(vec3u(2u), vec3u(3u), on);
    var r = 0.0;
    for (var k = 0u; k < count.z; k++) {
        for (var j = 0u; j < count.y; j++) {
            for (var i = 0u; i < count.x; i++) {
                let g = select(first, second, vec3u(i, j, k) == vec3u(1u));
                let o = low.x + i + SIDE * (low.y + j + SIDE * (low.z + k));
                r += g.x * g.y * g.z * unpack2x16float(kept_word(job.source * WORDS + (o >> 1u)))[o & 1u];
            }
        }
    }
    return 2.0 * r;
}
// How far outside a shape a weight lies, cells, as `dug_from` has it (firm.wgsl), but held to what the parent's field has there. `over`: how far in the air it is without this shape. A hole that leaves it nearer to the rock
// does nothing to it, nor does a heap that leaves it nearer to the air, so then nobody has to ask the parent.
// `parent` is asked at most once for a weight.
//
// Near the tree it is held the other way too. Elsewhere what one level has made air stays so, for the next one begins with its field. There each level works out anew where the wood is, and in hard ground beside a slot the
// curve of a coarse one cuts off more than the finer leave: they brought rock back where nobody looked for any.
fn brought(s: Edit, job: Job, w: vec3u, at: vec3i, off: vec3f, over: f32, parent: ptr<function, f32>) -> f32 {
    let h = cell_size(job.level);
    if (job.source == NONE || !is_known(s, job.level)) { return dug_from(s, at, off, job.level) / h; }
    if (is_solid(s)) {
        let d = dug_from(s, at, off, job.level) / h;
        if (d >= over) { return d; }
        if (*parent == NOT_ASKED) { *parent = from_parent(job, w); }
        return max(d, *parent - may_open(s, job.level));
    }
    let plain = worked_from(s, off, job.level);
    var d = (plain + kept_back(s, at, off, plain, h)) / h;
    let again = plain < 0.0 && d * h > plain && grows_back(at, job.level);
    if (*parent == NOT_ASKED && (again || -d > over)) { *parent = from_parent(job, w); }
    if (again) {
        d = min(d, max(plain / h, GROWS - *parent));
//! tree-begin
        if (spares_halls(s) || is_ruin(s)) { d = max(d, hall_left(s, at, h) / h); }
//! tree-end
    }
    if (-d > over) { d = max(d, -(*parent + may_open(s, job.level))); }
    return d;
}
const GROWS = 1.0;      // cells: so much rock may come back. Bricks are made for 1.75 of the parent's, and the land's own waves want some of that
