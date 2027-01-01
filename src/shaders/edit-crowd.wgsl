//! uses field edits forest stones edit-table layers ruins wood firm spares opens
// WHY: where somebody has dug for a long time dozens of shapes touch a brick, or hundreds. Such a brick gets its field without any of them (refine.wgsl), and here, before anybody else reads it, all of them are
// worked in, with the same rules and the same result: two bricks side by side have the same ground at their border, whichever way each of them was made.
//
// They are gone through from the last one back. All that shapes do to a weight is to hold it above one number and below another, so once the later ones have settled that it lies deep in the air or deep in the
// ground, no earlier one matters.
//
// There are three steps. `main` finds the shapes of a brick and puts them in order, `work` goes over its weights, and `finish` sums up: the brick's list gets those that one can see, which are the ones that made
// the surface here, and stones that stood where there is air now are taken off it, for they are not part of the ground yet. A brick is shared out among a hundred groups of threads in the second. With one group
// for all of it the card waited for the one brick with the most shapes, step after step, and had nothing else to do: that took eight times as long.

struct Crowd {
    x : u32, y : u32, z : u32, none : u32,                      // the size of the dispatch, a group for each brick
    blocks : u32, bricks : u32, one : u32, nothing : u32,       // and with one for each block of it
    few : array<u32, 4>,                                        // edit-few.wgsl
    list : array<u32>,
}

@group(0) @binding(0) var<uniform> E : Edits;
@group(0) @binding(1) var<storage, read> shapes : array<Edit>;
@group(0) @binding(2) var<storage, read> filed : array<u32>;
@group(0) @binding(3) var<storage, read_write> lists : array<List>;
@group(0) @binding(4) var<storage, read> crowd : Crowd;
@group(0) @binding(5) var<uniform> F : Frame;                       // forest.wgsl names it. Not asked for here
@group(0) @binding(6) var<storage, read_write> field : array<atomic<u32>>;
// What the steps hand on. Of each brick: where its shapes lie in here, and how many. Then room for as many as a list holds of each brick, and after it more for those that have more, given out as they come.
@group(0) @binding(7) var<storage, read_write> pile : array<u32>;
// In the same places how much of the surface each of them made. The first word says how much of the rest is given out.
@group(0) @binding(8) var<storage, read_write> marks : array<atomic<u32>>;

fn word(i: u32) -> u32 { return filed[i]; }
fn kept_word(i: u32) -> u32 { return atomicLoad(&field[i]); }

const MOST  = 4096u;            // shapes, a power of two, and more than a cell of the table holds. Should there be more, the oldest are left out
const LANES = 64u;              // threads: each takes some parts of a cell of the table, and one weight of a block
const EDGE  = 5u;               // blocks of four weights along the edge of a brick, the last a weight shorter
const HALF_BLOCK = 2.6;         // cells from its middle to its corner
const DEEP  = 4.0;              // cells: a weight that far from the surface may be further from it still, and nobody asks
const TURNS = 24u;
const NEAR  = 3.0;              // cells: a weight that close to the surface has a say in who made it
const SPOTS = 15u;              // of a stone, at which it is asked whether it still stands: its middle, and round it

fn slot_of(turn: u32) -> u32 { return 2u * arrayLength(&crowd.list) + ROOM_SHAPES * turn; }

var<workgroup> numbers : array<u32, MOST>;      // of the shapes, in the end in the order in which they came
var<workgroup> found : atomic<u32>;
var<workgroup> cleared : atomic<u32>;           // nothing that came before this one matters: edit-find.wgsl
var<workgroup> told : u32;

// The shapes from number `least` on that touch the brick, into `numbers`; or only which of them clears it. The parts of a cell are shared out among the threads.
fn look(job: Job, l: u32, least: u32, keep: bool) {
    let below = select(E.shown, E.coming, (job.octant & JOB_FRESH) != 0u);
    for (var levels = E.levels & ((2u << job.level) - 1u); levels != 0u; levels &= levels - 1u) {
        let level = firstTrailingBit(levels);
        for (var part = l; part < PARTS; part += LANES) {
            let cell = find_cell(job.at >> vec3u(job.level - level), level, part);
            if (cell == NONE) { break; }
            for (var i = 0u; i < held_in(cell); i++) {
                let n = live_in(cell, i, below);
                if (n != NONE) { consider(job, n, least, keep); }
            }
        }
    }
}
fn consider(job: Job, n: u32, least: u32, keep: bool) {
    if (n < least) { return; }
    let s = shapes[n];
    if (!box_near(s, job.at, job.level, FIELD_HALF, TAKES_TO * cell_size(job.level))) { return; }
    if (!keep) { if (cuts_stones(s) && box_inside(s, job.at, job.level, FIELD_HALF, shows_to(s, cell_size(job.level)))) { atomicMax(&cleared, n); } return; }
    let k = atomicAdd(&found, 1u);
    if (k < MOST) { numbers[k] = n; }
}
fn in_order(a: u32, b: u32) {
    let one = numbers[a];
    let other = numbers[b];
    if (one > other) { numbers[a] = other; numbers[b] = one; }
}

@compute @workgroup_size(LANES)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let list = crowd.list[group.x];
    let job = lists[list].job;
    // Up to so many the list has them all, and their numbers.
    if (l == 0u) { told = lists[list].shape_count; }
    var count = workgroupUniformLoad(&told);
    if (count == NONE) {
        look(job, l, 0u, false);
        workgroupBarrier();
        if (l == 0u) { told = atomicLoad(&cleared); }
        var least = workgroupUniformLoad(&told);
        for (var turn = 0u; turn < TURNS; turn++) {
            look(job, l, least, true);
            workgroupBarrier();
            if (l == 0u) { told = atomicLoad(&found); }
            count = workgroupUniformLoad(&told);
            if (count < MOST) { break; }
            least = (least + E.coming + 1u) / 2u;
            if (l == 0u) { atomicStore(&found, 0u); }
            workgroupBarrier();
        }
        count = min(count, MOST - 1u);
        // In the order in which they came: a net that sorts any power of two.
        let size = 1u << (32u - countLeadingZeros(max(count, 2u) - 1u));
        for (var i = l; i < size; i += LANES) { if (i >= count) { numbers[i] = NONE; } }
        workgroupBarrier();
        for (var wide = 2u; wide <= size; wide *= 2u) {
            for (var i = l; i < size / 2u; i += LANES) {
                let first = 2u * i - i % (wide / 2u) * 2u;
                in_order(first + i % (wide / 2u), first + wide - 1u - i % (wide / 2u));
            }
            workgroupBarrier();
            for (var gap = wide / 4u; gap > 0u; gap /= 2u) {
                for (var i = l; i < size / 2u; i += LANES) { let a = 2u * i - i % gap; in_order(a, a + gap); }
                workgroupBarrier();
            }
        }
    } else {
        if (l < count) { numbers[l] = lists[list].shapes[l].role; }
        workgroupBarrier();
    }

    // On to the next step.
    if (l == 0u) {
        told = slot_of(group.x);
        if (count > ROOM_SHAPES) {
            let rest = slot_of(arrayLength(&crowd.list));
            let taken = atomicAdd(&marks[0], count);
            if (rest + taken + count <= arrayLength(&pile)) { told = rest + taken; } else { told = NONE; }
        }
    }
    var from_ = workgroupUniformLoad(&told);
    var skipped = 0u;
    // Nothing left: then the last of them, as many as its own place has room for.
    if (from_ == NONE) { from_ = slot_of(group.x); skipped = count - ROOM_SHAPES; count = ROOM_SHAPES; }
    if (l == 0u) { pile[2u * group.x] = from_; pile[2u * group.x + 1u] = count; }
    for (var i = l; i < count; i += LANES) { pile[from_ + i] = numbers[skipped + i]; atomicStore(&marks[from_ + i], 0u); }
}

// The shapes of a brick, as the first step has left them.
struct Shapes { from_ : u32, count : u32, total : u32 }
fn shapes_of(turn: u32, level: u32) -> Shapes {
    let count = pile[2u * turn + 1u];
    // The shape a piece was cut out with goes over all others: edit-find.wgsl.
    let last = (E.flags & PIECE) != 0u && level >= E.begins;
    return Shapes(pile[2u * turn], count, count + select(0u, 1u, last));
}
fn shape_of(all_: Shapes, k: u32) -> Edit { if (k >= all_.count) { return E.change[CUT_WITH]; } return shapes[pile[all_.from_ + k]]; }

const WORDS_ = MOST / 32u + 1u;
var<workgroup> reaching : array<atomic<u32>, WORDS_>;       // a bit for each that reaches the block
var<workgroup> behind : atomic<u32>;            // and one that holds all of it, so that no earlier one matters
// The same to read: to ask an atomic is to lock it, and here all threads ask the same one again and again.
var<workgroup> reaches : array<u32, WORDS_>;
var<workgroup> oldest : u32;

// A block of sixty-four weights, one to a thread. First the threads share out the shapes: which of them reach this block at all is asked in its middle, once and not at every weight. In most blocks a few of
// hundreds are left.
@compute @workgroup_size(LANES)
fn work(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let list = crowd.list[group.y];
    let job = lists[list].job;
    let all_ = shapes_of(group.y, job.level);
    let low = 4u * vec3u(group.x % EDGE, group.x / EDGE % EDGE, group.x / (EDGE * EDGE));
    let steps = 1 << (ROOT_BITS - 4u - job.level);
    let corner = corner_of(job.at, job.level) + (vec3i(low) - 1) * steps;
    for (var k = l; k < all_.total; k += LANES) { ask_block(shape_of(all_, k), k, corner, job.level); }
    workgroupBarrier();
    for (var i = l; i < WORDS_; i += LANES) { reaches[i] = atomicLoad(&reaching[i]); }
    if (l == 0u) { oldest = atomicLoad(&behind); }
    workgroupBarrier();
    let c = vec3u(l, l >> 2u, l >> 4u) & vec3u(3u);
    if (all(low + c < vec3u(SIDE))) { make_weight(list, all_, job, low + c, corner + vec3i(c) * steps); }
}
// As in refine.wgsl, but for all shapes that reach the block, from the first one on that matters.
fn round_stones(list: u32, all_: Shapes, at: vec3i, p: vec3f, level: u32, back: bool, was: f32, r: f32) -> f32 {
    var best = r;
    let h = cell_size(level);
    for (var j = 0u; j < lists[list].near + lists[list].far; j++) {
        let i = stone_place(list, j);
        let far = stone_in_ground(list, i, p, level, best);
        if (far >= best) { continue; }
        let size = lists[list].stones[i].size;
        var left = was;
        for (var word_ = oldest >> 5u; word_ < (all_.total + 31u) / 32u; word_++) {
            for (var bits = reaches[word_]; bits != 0u; bits &= bits - 1u) {
                let k = 32u * word_ + firstTrailingBit(bits);
                if (k < oldest) { continue; }
                let s = shape_of(all_, k);
                if (!stone_heeds(s, size, was, left) || (first_of(s) >= size && level > done_at(s) && !back)) { continue; }
                let off = from_end(s, at);
                if (is_clear(s, axis_from(s, off), h)) { continue; }
                left = stone_after(s, size, was, left, worked_from(s, off, level) / h);
            }
        }
        best = min(best, max(left, far));
    }
    return best;
}
fn make_weight(list: u32, all_: Shapes, job: Job, c: vec3u, place: vec3i) {
    let i = c.x + SIDE * (c.y + SIDE * c.z);
    let h = cell_size(job.level);
    let words = job.target_ * WORDS;
    let there = extractBits(atomicLoad(&field[words + (i >> 1u)]), 16u * (i & 1u), 16u);
    let was = unpack2x16float(there).x;
    let back = grows_back(place, job.level);
    // It ends up no lower than the one and no higher than the other, and who said so.
    var least = -1e9;
    var most = 1e9;
    var least_by = NONE;
    var most_by = NONE;
    var stuff = NONE;                       // what ground that was put there it lies in
    var lends = NONE;                       // or which lends it its colour. Neither if a later hole is so much nearer that it took that back (cut_at, cuts.wgsl): then that hole
    var takes = NONE;                       // has to be known, for the brick may know of that ground by another of its weights
    var parent = NOT_ASKED;
    var at_word = (all_.total + 31u) / 32u;
    var left = 0u;
    while (least < DEEP && most > -DEEP && least < most) {
        while (left == 0u && at_word > oldest >> 5u) { at_word--; left = reaches[at_word]; }
        if (left == 0u) { break; }
        let high = firstLeadingBit(left);
        left ^= 1u << high;
        let k = 32u * at_word + high;
        if (k < oldest) { break; }
        let s = shape_of(all_, k);
        let solid = is_solid(s);
        let off = from_end(s, place);
        let axis = axis_from(s, off);
        if (is_clear(s, axis, h)) { continue; }
        // No nearer than that, whatever its lumps do.
        let nearest = (turned(s) * (length(axis.xyz) - axis.w) - rough_of(s) * axis.w) / h;
        if (select(-nearest <= max(least, -DEEP), nearest >= min(most, DEEP), solid)) { continue; }
        let own = back || job.level <= done_at(s);
        var d = 0.0;
        if (own) { d = brought(s, job, c, place, off, select(least, min(was, most), solid), &parent); } else { d = dug_from(s, place, off, job.level) / h; }
        if (solid) {
            if (stuff == NONE && d * h < lent_to(axis.w, h)) {
                if ((d + least) * h >= takes_back(axis.w, h)) { if (takes == NONE) { takes = least_by; } }
                else if (d < 1.0) { stuff = k; }
                else if (lends == NONE) { lends = k; }
            }
            let next = max(min(most, select(max(d, was), d, own)), least);
            if (next != most) { most = next; most_by = k; }
        } else {
            let next = min(max(least, select(min(-d, was), -d, own)), most);
            if (next != least) { least = next; least_by = k; }
        }
    }
    // Two weights share a word, and they may be of two threads. So each turns over the bits of its own half that are to change.
    var r = min(max(was, least), most);
    if (r > was) { r = round_stones(list, all_, place, vec3f(c) - 1.0, job.level, back, was, r); }
    let turn = (pack2x16float(vec2f(nearest_half(clamp(r, -60.0, 60.0)), 0.0)) & 0xffffu) ^ there;
    if (turn != 0u) { atomicXor(&field[words + (i >> 1u)], turn << (16u * (i & 1u))); }
    if (abs(r) > NEAR) { return; }
    // Where both say the same the later one has said it.
    var by = NONE;
    if (r == least) { by = least_by; }
    if (r == most && most_by != NONE && (by == NONE || most_by > by)) { by = most_by; }
    if (by < all_.count) { atomicAdd(&marks[all_.from_ + by], 1u); }
    if (stuff == NONE) { stuff = lends; }
    if (stuff < all_.count) { atomicAdd(&marks[all_.from_ + stuff], 1u); }
    if (takes < all_.count) { atomicAdd(&marks[all_.from_ + takes], 1u); }
}

// Does this one reach the block of weights that begins there, or even hold all of it?
fn ask_block(s: Edit, k: u32, corner: vec3i, level: u32) {
    let h = cell_size(level);
    let off = from_end(s, corner) + 1.5 * h;
    let axis = axis_from(s, off);
    let plain = turned(s) * (length(axis.xyz) - axis.w);
    let rough = rough_of(s) * axis.w;
    if (plain - rough > (DEEP + HALF_BLOCK + 1.0) * h) { return; }
    // Asked for its lumps however far off it is.
    let finest = select(0.0, LUMPS_SHOW * h, level < done_at(s));
    let d = put_from(s, off, level, 1e9) / h;
    // So much more or less it can be at the block's corners.
    let more = (1.0 + steep_of(s, axis.w, finest)) * HALF_BLOCK;
    if (d - more >= DEEP) { return; }
    atomicOr(&reaching[k >> 5u], 1u << (k & 31u));
    // One that goes round the stones may leave some that an earlier one cuts, and so may ground.
    if (d + more <= -DEEP && level <= done_at(s) && cuts_stones(s)) { atomicMax(&behind, k); }
}

var<workgroup> stays : array<atomic<u32>, 3>;   // a bit for each stone
var<workgroup> many : array<atomic<u32>, 16>;   // shapes that own so much, by the bits of the number

@compute @workgroup_size(LANES)
fn finish(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let list = crowd.list[group.x];
    let job = lists[list].job;
    let all_ = shapes_of(group.x, job.level);
    ask_stones(all_, list, job, l);
    storageBarrier();
    workgroupBarrier();
    // Those that own most of it get onto the list, as many as it has room for.
    for (var i = l; i < all_.count; i += LANES) {
        let much = atomicLoad(&marks[all_.from_ + i]);
        if (much > 0u) { atomicAdd(&many[min(firstLeadingBit(much), 15u)], 1u); }
    }
    for (var k = l; k < lists[list].near; k += LANES) {
        let size_of = lists[list].stones[k].size;
        if (standing(size_of, job.level) && (atomicLoad(&stays[k >> 5u]) & (1u << (k & 31u))) == 0u) { lists[list].stones[k].at = vec3f(1e6); }
    }
    workgroupBarrier();
    if (l != 0u) { return; }
    let back = grows_in(job.at, job.level);
    var room = ROOM_SHAPES - (all_.total - all_.count);
    var from_ = 16u;
    while (from_ > 0u && atomicLoad(&many[from_ - 1u]) <= room) { from_--; room -= atomicLoad(&many[from_]); }
    var kept = 0u;
    for (var k = 0u; k < all_.total; k++) {
        if (k < all_.count) {
            let much = atomicLoad(&marks[all_.from_ + k]);
            if (much == 0u) { continue; }
            let bits = min(firstLeadingBit(much), 15u);
            if (bits < from_) { if (bits + 1u < from_ || room == 0u) { continue; } room--; }
        }
        var s = shape_of(all_, k);
        s.role = select(SEEN, WORKED, back || job.level <= done_at(s));
        lists[list].shapes[kept] = s;
        kept++;
    }
    lists[list].shape_count = kept;
    lists[list].worked = CROWDED;
}

// A stone of this size has a form of its own at this level, or at the parent's, whose look the splats begin with.
fn standing(size: u32, level: u32) -> bool { return size <= level && size + SWALLOWED >= level; }
// Is there anything left of the stones? Whoever cut one gets onto the list before all others, and whoever undid that, for there its splats are cut once more: `trimmed`, emit.wgsl.
fn ask_stones(all_: Shapes, list: u32, job: Job, l: u32) {
    let corner = corner_of(job.at, job.level);
    let h = cell_size(job.level);
    for (var j = l; j < SPOTS * lists[list].near; j += LANES) {
        let i = j / SPOTS;
        if (!standing(lists[list].stones[i].size, job.level)) { continue; }
        let k = j % SPOTS;
        // The middle, six faces of a box and its eight corners, all in the ball round the stone.
        var way = vec3f(0.0);
        if (k >= 7u) { way = 0.577 * (2.0 * vec3f(vec3u(k + 1u, (k + 1u) >> 1u, (k + 1u) >> 2u) & vec3u(1u)) - 1.0); }
        else if (k > 0u) { way[(k - 1u) >> 1u] = select(-1.0, 1.0, (k & 1u) == 0u); }
        let p = (lists[list].stones[i].at + lists[list].stones[i].bound * way) * h;
        // From the last one back. The first that holds this place and does anything to stones has made it what it is: one that cuts, or one the stone came to lie on later.
        let size = lists[list].stones[i].size;
        var left = true;
        var on = NONE;
        for (var m = all_.total; m > 0u;) {
            m--;
            let s = shape_of(all_, m);
            let lies = first_of(s) < size;
            if (!lies && !cuts_stones(s)) { continue; }
            if (lies && on != NONE) { continue; }
            let off = from_end(s, corner) + p;
            let axis = axis_from(s, off);
            if (turned(s) * (length(axis.xyz) - axis.w) > rough_of(s) * axis.w || worked_from(s, off, job.level) >= 0.0) { continue; }
            if (lies) { on = m; continue; }
            if (m < all_.count) { atomicAdd(&marks[all_.from_ + m], 256u); }
            if (on < all_.count) { atomicAdd(&marks[all_.from_ + on], 256u); }
            left = on != NONE;
            break;
        }
        if (left) { atomicOr(&stays[i >> 5u], 1u << (i & 31u)); }
    }
}
