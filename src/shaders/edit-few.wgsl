//! uses field edits forest stones layers ruins wood firm spares opens
// WHY: works what somebody dug or put there into the fields of the bricks that only a few shapes touch, nearly all that were ever dug in. It comes right after the field is made without any of them (refine.wgsl, refine-plain.wgsl)
// and before anybody reads it. Those with many go through edit-crowd.wgsl in its place, by the same rules and to the same end, so a brick of the one kind has the same ground at its border as one of the other beside it.
//
// Once this was part of refine.wgsl. It was a third of that program, written out twice, and every first visit waited for it, though nobody had dug anything yet.
//
// The field holds halves by now. That comes to the same: every step here takes the greater or the lesser of two numbers, and it makes no difference whether they are rounded before that or after.

struct Crowd {
    crowded : array<u32, 8>,        // edit-crowd.wgsl
    x : u32, y : u32, z : u32, none : u32,      // the size of this dispatch, a group for each brick
    list : array<u32>,              // the crowded ones from the front, these from the back
}
@group(0) @binding(3) var<storage, read> lists : array<List>;
@group(0) @binding(4) var<storage, read> crowd : Crowd;
@group(0) @binding(5) var<uniform> F : Frame;                       // forest.wgsl names it. Not asked for here
@group(0) @binding(6) var<storage, read_write> field : array<u32>;

fn kept_word(i: u32) -> u32 { return field[i]; }

const LANES = 256u;
const WEIGHTS = SIDE * SIDE * SIDE;

@compute @workgroup_size(LANES)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let list = crowd.list[arrayLength(&crowd.list) - 1u - group.x];
    let job = lists[list].job;
    let origin = corner_of(job.at, job.level);
    // Two weights share a word, so a thread has both.
    for (var i = l; i < WORDS; i += LANES) {
        let word = job.target_ * WORDS + i;
        let there = field[word];
        var pair = unpack2x16float(there);
        for (var k = 0u; k < 2u && 2u * i + k < WEIGHTS; k++) {
            pair[k] = nearest_half(clamp(worked_on(list, job, origin, 2u * i + k, pair[k]), -60.0, 60.0));
        }
        // The last has only one, and in the other half refine.wgsl keeps something of its own (`footing`).
        let now = insertBits(pack2x16float(pair), there >> 16u, 16u, select(0u, 16u, 2u * i + 1u == WEIGHTS));
        if (now != there) { field[word] = now; }
    }
}

// Where something was taken out, the stones stay that are part of the ground by now, or what is left of them: spares.wgsl. `was`: the field there before any shape, `r`: with all of them.
fn round_stones(list: u32, at: vec3i, p: vec3f, level: u32, back: bool, was: f32, r: f32) -> f32 {
    var best = r;
    let h = cell_size(level);
    for (var j = 0u; j < lists[list].near + lists[list].far; j++) {
        let i = stone_place(list, j);
        let far = stone_in_ground(list, i, p, level, best);
        if (far >= best) { continue; }
        let size = lists[list].stones[i].size;
        var left = was;
        for (var k = 0u; k < lists[list].shape_count; k++) {
            let s = lists[list].shapes[k];
            // What was cut further up is cut in the parent's field.
            if (!stone_heeds(s, size, was, left) || (first_of(s) >= size && level > done_at(s) && !back)) { continue; }
            let off = from_end(s, at);
            if (is_clear(s, axis_from(s, off), h)) { continue; }
            left = stone_after(s, size, was, left, worked_from(s, off, level) / h);
        }
        best = min(best, max(left, far));
    }
    return best;
}
// A weight with all that was dug out there or put in since.
fn worked_on(list: u32, job: Job, origin: vec3i, i: u32, value: f32) -> f32 {
    var r = value;
    let steps = 1 << (ROOT_BITS - 4u - job.level);
    let row = i / SIDE;
    let w = vec3u(i % SIDE, row % SIDE, row / SIDE);
    let at = origin + (vec3i(w) - 1) * steps;
    let h = cell_size(job.level);
    let back = grows_back(at, job.level);
    var parent = NOT_ASKED;
    for (var k = 0u; k < lists[list].shape_count; k++) {
        let s = lists[list].shapes[k];
        // By the place and not by the brick, for the next one has this weight as well.
        let role = select(s.role, TRIMS, s.role == WORKED && job.level > done_at(s) && !back);
        if (role > TRIMS) { continue; }
        let off = from_end(s, at);
        if (is_clear(s, axis_from(s, off), h)) { continue; }
        var d = 0.0;
        if (role == WORKED) { d = brought(s, job, w, at, off, r, &parent); } else { d = dug_from(s, at, off, job.level) / h; }
        r = with_shape(role, is_solid(s), d, r, value);
    }
    return select(r, round_stones(list, at, vec3f(w) - 1.0, job.level, back, value, r), r > value);
}
