//! uses field forest stones owner
// WHY: lists the stones that touch a brick, before its field and splats are made. Looking them up for every
// point would cost a hundred times more: a brick has thousands of points and meets a handful of stones.
//
// A stone stands on the ground as it is one level before the stone's own. That ground is in the store, for
// the brick being made lies within it. Its place must come out the same in every brick that meets the stone,
// so it is never worked out from the brick, only from the number of its grid cell. (A formula for the height
// of the ground was tried: its small errors at every level came to a metre, and pebbles hung in the air.)

// The children of a brick find theirs together. Their searches overlap, and what lies beside them, where the ground is not as
// fine, takes long to look up: one child after another, that was done three times over.
override ONE : bool = false;            // a brick by itself, not a family: one that is split, or one of a check
override FOR_SPLITS : bool = false;
override THREADS : u32 = 256u;

@group(0) @binding(0) var<storage, read_write> lists : array<List>;    // each with its job
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read> field : array<u32>;      // halves, two to a word
@group(0) @binding(3) var<uniform> F : Frame;
@group(0) @binding(4) var<storage, read_write> stock : array<Stock>;      // of each family's parent

var<workgroup> near_ : array<atomic<u32>, 8>;
var<workgroup> far_ : array<atomic<u32>, 8>;
var<workgroup> gone : array<atomic<u32>, 24>;
// The grid cells whose stones must be looked up anew, three words each: class and place, from the bricks' own; the field to
// look in, 27 bits, and its level; the family of `with_grown`, or none. Listed first and then dealt out, for they are few, and
// one takes as long as fifty of the others: the rest of the threads waited for the few that had met one. Only one in three has
// ground near it, so those are dealt out once more.
const ASKED = 677u;             // cells of all classes round a family, at most
var<workgroup> asked : array<array<u32, 3>, ASKED>;
var<workgroup> asks : atomic<u32>;
var<workgroup> looks : array<Look, ASKED>;      // the `first_look` at each
var<workgroup> close_ : array<u32, ASKED>;      // those with ground near them, by their place in `asked`
var<workgroup> closes : atomic<u32>;

// The bricks whose stones are looked up together, and the first of their lists, which lie side by side.
struct Bricks { first : u32, count : u32, level : u32, at : vec3i, wide : i32 }
fn bricks_of(turn: u32) -> Bricks {
    let job = lists[MOST_KIDS + turn].job;
    if (ONE) { return Bricks(MOST_KIDS + turn, 1u, job.level, job.at, 1); }
    let kids = lists[MOST_KIDS + turn].kids;
    return Bricks(kids & 0xffffu, kids >> 16u, job.level + 1u, job.at * 2, 2);
}

fn floor_div(a: vec3i, b: i32) -> vec3i { return vec3i(floor(vec3f(a) / f32(b))); }

@compute @workgroup_size(THREADS)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let b = bricks_of(group.x);
    // A brick that is only split needs the stones its ground swallows, and all larger ones: whether a stone is
    // left out must be judged the same here. Once it was not, and rocks on rocks appeared three levels late.
    var last = min(b.level, SMALLEST);
    if (FOR_SPLITS) { last = b.level - min(b.level, SWALLOWED); }
    var turn = l;               // the places of all classes, dealt out over the threads
    for (var size = BIGGEST; size <= last; size++) {
        let finer = b.level - size;
        let times = 1 << finer;                     // cells of the brick in one of the class
        let wide = APART * times;
        let reach = i32(ceil(6.0 * f32(times))) + 2;
        // The grid cell the bricks' corner lies in, and how far in, in their cells.
        let home = (b.at * 2) >> vec3u(finer);
        let in_ = ((b.at * 2) & vec3i(times - 1)) * 8;
        let low = home + floor_div(in_ - reach, wide);
        let span = vec3u(home + floor_div(in_ + b.wide * CELLS + reach, wide) - low + 1);
        let all = span.x * span.y * span.z;
        for (; turn < all; turn += THREADS) {
            consider(b, size, low + vec3i(vec3u(turn % span.x, (turn / span.x) % span.y, turn / (span.x * span.y))), f32(times));
        }
        turn -= all;
    }
    workgroupBarrier();
    for (var i = l; i < atomicLoad(&asks); i += THREADS) {
        let size = asked[i][0] & 31u;
        let c = cell_of(b, i);
        let look = first_look(field_of(i, c), c, size);
        if (look.far == NO_STONE) { continue; }
        looks[i] = look;
        close_[atomicAdd(&closes, 1u)] = i;
    }
    workgroupBarrier();
    for (var j = l; j < atomicLoad(&closes); j += THREADS) {
        let i = close_[j];
        let c = cell_of(b, i);
        let size = asked[i][0] & 31u;
        add(b, size, c, f32(1u << (b.level - size)), stand_at(field_of(i, c), c, size, looks[i]));
    }
    workgroupBarrier();
    if (l < b.count) {
        let slot = b.first + l;
        let n = atomicLoad(&near_[l]);
        let f = atomicLoad(&far_[l]);
        lists[slot].near = min(n, ROOM_ - ROOM_FAR);
        lists[slot].far = min(f, ROOM_FAR);
        lists[slot].lost = n + f - lists[slot].near - lists[slot].far;
    }
    // Most stones that lie on a larger one are left out, as rain and wind keep boulders clean, and all that are
    // stuck in one. So is every stone that only came along for this test and does not touch the brick.
    storageBarrier();
    for (var j = l; j < b.count * ROOM_; j += THREADS) {
        let i = j % ROOM_;
        let slot = b.first + j / ROOM_;
        let count = min(atomicLoad(&near_[j / ROOM_]), ROOM_ - ROOM_FAR);
        let last_far = ROOM_ - min(atomicLoad(&far_[j / ROOM_]), ROOM_FAR);
        if (i >= count && i < last_far) { continue; }
        let s = lists[slot].stones[i];
        let gap = s.at - clamp(s.at, vec3f(-1.0), vec3f(17.0));
        var out = dot(gap, gap) > (s.bound + 2.0) * (s.bound + 2.0);
        for (var k = 0u; k < ROOM_ && !out; k++) {
            if (k >= count && k < last_far) { continue; }
            let big = lists[slot].stones[k];
            if (big.size >= s.size) { continue; }
            let off = s.at - big.at;
            let most = big.bound + s.bound;
            if (dot(off, off) > most * most) { continue; }
            let d = stone_at(big, s.at).w / s.bound;
            // Only a stone four classes smaller knows the larger one as ground, and truly lies on it.
            let lies = big.size + SWALLOWED < s.size && d > -0.5 && fract(s.tint * 97.0) < PERCHED;
            out = d < 0.3 && !lies;
        }
        if (out) { atomicOr(&gone[3u * (j / ROOM_) + (i >> 5u)], 1u << (i & 31u)); }
    }
    workgroupBarrier();
    if (l < b.count) {
        let slot = b.first + l;
        let count = min(atomicLoad(&near_[l]), ROOM_ - ROOM_FAR);
        let last_far = ROOM_ - min(atomicLoad(&far_[l]), ROOM_FAR);
        var left = 0u;
        for (var i = 0u; i < count; i++) {
            if (is_gone(l, i)) { continue; }
            if (left < i) { lists[slot].stones[left] = lists[slot].stones[i]; }
            left++;
        }
        lists[slot].near = left;
        left = 0u;
        for (var i = ROOM_ - 1u; i >= last_far; i--) {
            if (is_gone(l, i)) { continue; }
            left++;
            if (ROOM_ - left > i) { lists[slot].stones[ROOM_ - left] = lists[slot].stones[i]; }
        }
        lists[slot].far = left;
    }
}
fn is_gone(brick: u32, i: u32) -> bool { return (atomicLoad(&gone[3u * brick + (i >> 5u)]) & (1u << (i & 31u))) != 0u; }

fn cell_of(b: Bricks, i: u32) -> vec3i {
    let word = asked[i][0];
    return ((b.at * 2) >> vec3u(b.level - (word & 31u))) + vec3i(vec3u(word >> 5u, word >> 9u, word >> 13u) & vec3u(15u)) - 2;
}
fn field_of(i: u32, c: vec3i) -> Below {
    let level = asked[i][1] >> 27u;
    return Below(asked[i][1] & 0x7ffffffu, level, c >> vec3u(1u + (asked[i][0] & 31u) - level), asked[i][2], level + 1u);
}

fn consider(b: Bricks, size: u32, c: vec3i, times: f32) {
    // Straight down, or up, to the ground. The brick one level coarser than the class looked its own stones up when it was
    // split, from its exact field, and every brick near it takes them from there. Only ground not made that fine is asked here.
    let ground = below(c, size);
    if (ground.family != NONE && ground.last + 1u == size) {
        let i = dot(vec3u(c & vec3i(3)), vec3u(1u, 4u, 16u));
        let there = stock[ground.family].there;
        if ((there[i >> 5u] & (1u << (i & 31u))) == 0u) { return; }
        let k = before_in(there, i);
        if (k < ON_IT && !is_broken(c, size)) { add(b, size, c, times, stock[ground.family].stands[k]); }
    } else if (ground.field != NONE && size - ground.level <= 8u && may_reach(b, size, c, times)) {
        let d = vec3u(c - ((b.at * 2) >> vec3u(b.level - size)) + 2);
        asked[atomicAdd(&asks, 1u)] = array(size | (d.x << 5u) | (d.y << 9u) | (d.z << 13u), ground.field | (ground.level << 27u),
            select(NONE, ground.family, ground.last == ground.level + 1u));
    }
}
// Can the stone of a grid cell reach the bricks at all, whatever the ground? From where it starts it goes straight up or down, and
// stays in its cell; how large it may be is known. That rules out half the cells there are to look up, for nearly nothing.
fn may_reach(b: Bricks, size: u32, c: vec3i, times: f32) -> bool {
    let s = start_in(c, size);
    let e = hash(s.last);
    let r = mix(LEAST_R, MOST_R, unit(e) * unit(hash(e)));
    let slant = max(abs(s.up), vec3f(1e-4));
    let toward = select(s.at, f32(APART) - s.at, s.up > vec3f(0.0)) / slant;     // how far up it goes before it leaves its cell
    let back = select(f32(APART) - s.at, s.at, s.up > vec3f(0.0)) / slant;       // and down
    let one = s.at + s.up * min(min(toward.x, toward.y), toward.z);
    let other = s.at - s.up * min(min(back.x, back.y), back.z);
    let corner = vec3f(c * APART * i32(times) - b.at * CELLS);
    let low = corner + min(one, other) * times;
    let high = corner + max(one, other) * times;
    let gap = max(max(low - vec3f(f32(b.wide * CELLS) + 1.0), vec3f(-1.0) - high), vec3f(0.0));
    // Half sunk, its middle lies up to 0.36 of its radius further. With a little for rounding.
    let most = (1.25 + 0.36) * r * times + 2.05 + 2.0 * times * select(0.0, 1.0, size < b.level);
    return dot(gap, gap) <= most * most;
}
// Puts a stone on the list of each brick it reaches.
fn add(b: Bricks, size: u32, c: vec3i, times: f32, stands: Stand) {
    if (stands.r == 0.0) { return; }
    var s = stone_of(stands, c, size, times);
    let off = s.at;
    for (var k = 0u; k < b.count; k++) {
        let slot = b.first + k;
        s.at = vec3f(c * APART * i32(times) - lists[slot].job.at * CELLS) + off;       // wraps round in a world this large; only the difference is used
        // Does it reach the brick, with its margin, or a smaller stone that does?
        let gap = s.at - clamp(s.at, vec3f(-1.0), vec3f(17.0));
        let most = s.bound + 2.0 + 2.0 * times * select(0.0, 1.0, size < b.level);
        if (dot(gap, gap) > most * most) { continue; }
        if (size + SWALLOWED >= b.level) {
            let place = atomicAdd(&near_[k], 1u);
            if (place < ROOM_ - ROOM_FAR) { lists[slot].stones[place] = s; }
        } else {
            let place = atomicAdd(&far_[k], 1u);
            if (place < ROOM_FAR) { lists[slot].stones[ROOM_ - 1u - place] = s; }
        }
    }
}
// The stones a field was made with, laid out as they were, so that it can be made again: the same to the bit, whatever the
// ground around has become since. Looked up again they would stand on today's ground, and some would come or go.
override RECALLED : u32 = 0u;       // the first of these lists
@compute @workgroup_size(1)
fn recall(@builtin(workgroup_id) group: vec3u) {
    let slot = RECALLED + group.x;
    let job = lists[slot].job;
    lists[slot].near = 0u;
    lists[slot].far = 0u;
    if (job.node == NONE) { return; }
    let family = nodes[job.node].kids;
    var near = 0u;
    var far = 0u;
    for (var k = 0u; k < stock[family].grown; k++) {
        let s = stock[family].stones[k];
        if (s.size + SWALLOWED == job.level) { lists[slot].stones[near] = s; near++; }
        else { lists[slot].stones[ROOM_ - 1u - far] = s; far++; }
    }
    lists[slot].near = near;
    lists[slot].far = far;
    lists[slot].lost = 0u;
}

// What a brick keeps as it is split, once its own field is made: the stones that stand on it, looked up here once for all
// the bricks around, and those its field was made with. One thread for each of its 64 grid cells.
var<workgroup> stood : array<Stand, 64>;
var<workgroup> there_ : array<atomic<u32>, 2>;
@compute @workgroup_size(64)
fn keep(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let slot = MOST_KIDS + group.x;
    let job = lists[slot].job;
    let family = nodes[job.node].kids;
    let size = job.level + 1u;
    if (size >= BIGGEST && size <= SMALLEST) {
        let c = job.at * 4 + vec3i(vec3u(l & 3u, (l >> 2u) & 3u, l >> 4u));
        let own = Below(job.target_, job.level, job.at, family, job.level);
        let look = first_look(own, c, size);
        if (look.far != NO_STONE) {
            stood[l] = stand_at(own, c, size, look);
            if (stood[l].r > 0.0) { atomicOr(&there_[l >> 5u], 1u << (l & 31u)); }
        }
    }
    workgroupBarrier();
    let there = vec2u(atomicLoad(&there_[0]), atomicLoad(&there_[1]));
    if ((there[l >> 5u] & (1u << (l & 31u))) != 0u) {
        let k = before_in(there, l);
        if (k < ON_IT) { stock[family].stands[k] = stood[l]; }
    }
    if (l != 0u) { return; }
    // Of the list, those that refine.wgsl made part of the ground, and those it kept shapes of the ground's own off: beds, at a level
    // where they are cut, and in the visitor's world ridges, columns, clay and sand at every fine one (`clear_of_stones`). Left
    // out, wind ridges ran over the boulders of every field that was made again, and stopped where the next brick's was not.
    let shapes = ledge_level(job.level) >= 0 || (EARTHLIKE && job.level >= FIRST_RELIEF);
    var grown = 0u;
    let near = lists[slot].near;
    for (var j = 0u; j < near + lists[slot].far; j++) {
        let s = lists[slot].stones[select(ROOM_ - 1u - (j - near), j, j < near)];
        if (s.size + SWALLOWED > job.level) { continue; }
        if (s.size + SWALLOWED < job.level) {
            let gap = s.at - clamp(s.at, vec3f(-1.0), vec3f(17.0));     // the same question as in refine.wgsl
            let most = s.bound + 4.01;
            if (!shapes || dot(gap, gap) >= most * most) { continue; }
        }
        if (grown < GROWN) { stock[family].stones[grown] = s; }
        grown++;
    }
    stock[family].there = there;
    stock[family].grown = min(grown, GROWN);
    stock[family].lost = max(grown, GROWN) - GROWN + max(countOneBits(there.x) + countOneBits(there.y), ON_IT) - ON_IT;
}
