//! uses field edits curve forest stones rock-levels blocks bands rocks scree stone-form
// WHY: lists the stones that touch a brick, before its field and splats are made. Looking them up for every
// point would cost a hundred times more: a brick has thousands of points and meets a handful of stones.
//
// A stone stands on the ground as it is one level before the stone's own. That ground is in the store, for
// the brick being made lies within it. Its place must come out the same in every brick that meets the stone,
// so it is never worked out from the brick, only from the number of its grid cell. (A formula for the height
// of the ground was tried: its small errors at every level came to a metre, and pebbles hung in the air.)

// The children of a brick find theirs together. Their searches overlap, and what lies beside them, where the ground is not as
// fine, takes long to look up: one child after another, that was done three times over.
// `one`: a brick by itself, not a family: one that is split, or one of a check. `keeps`: what a split brick keeps is looked up, and no lists are made (`keep`). Told, and not three programs: a
// first visit waits for each, this is among the longest, and how a stone comes to stand on its ground is nearly all of them.
// `round`: of the frame, for the bricks that are split.
struct Asks { one : u32, for_splits : u32, keeps : u32, round : u32 }          // `gatherAsks`, ground.ts
override THREADS : u32 = 256u;

@group(0) @binding(0) var<storage, read_write> lists : array<List>;    // each with its job
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read> field : array<u32>;      // halves, two to a word
@group(0) @binding(3) var<uniform> F : Frame;
@group(0) @binding(4) var<storage, read_write> stock : array<Stock>;      // of each family's parent
@group(0) @binding(5) var<uniform> R : Rocks;
@group(0) @binding(6) var<uniform> A : Asks;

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
var<workgroup> looks : array<f32, 2708>;        // the `first_look` at each
var<workgroup> close_ : array<u32, ASKED>;      // those with ground near them, by their place in `asked`
var<workgroup> closes : atomic<u32>;
var<workgroup> stood : array<Stand, 64>;        // for `keep`: the stones of the 64 grid cells of one brick,
var<workgroup> there_ : array<atomic<u32>, 2>;  // and in which there is one

// The bricks whose stones are looked up together, and the first of their lists, which lie side by side.
override SPLIT : u32 = SPLITS_PART;      // which part of the lists tells of them: `lists_from`, forest.wgsl. The checks have lists of their own
struct Bricks { first : u32, count : u32, level : u32, at : vec3i, wide : i32 }
var<private> of_next : bool;     // are they of the version that is not in the picture yet?
fn family_of(job: Job) -> u32 { return select(nodes[job.node].kids, nodes[job.node].spare & INDEX, (job.octant & JOB_NEXT) != 0u); }
fn bricks_of(turn: u32) -> Bricks {
    let first = lists_from(SPLIT, arrayLength(&lists));
    let job = lists[first + turn].job;
    of_next = (job.octant & select(JOB_FRESH, JOB_FRESH | JOB_NEXT, A.one == 0u)) != 0u;
    if (A.keeps != 0u) { return Bricks(first + turn, 1u, job.level + 1u, job.at * 2, 2); }          // as its children, whose class of stones this is
    if (A.one != 0u) { return Bricks(first + turn, 1u, job.level, job.at, 1); }
    let kids = lists[first + turn].kids;
    return Bricks(kids & 0xffffu, kids >> 16u, job.level + 1u, job.at * 2, 2);
}

// The grid cells a family can meet, in the coordinates of a stone class. APART is eight, so a signed
// shift divides downwards even on the far side of zero.
struct Grid { low : vec3i, high : vec3i }
fn grid_of(b: Bricks, size: u32) -> Grid {
    let finer = b.level - size;
    let times = 1 << finer;
    let reach = 6 * times + 2;
    let home = (b.at * 2) >> vec3u(finer);
    let in_ = ((b.at * 2) & vec3i(times - 1)) * APART;
    let shift = vec3u(finer + 3u);
    return Grid(home + ((in_ - reach) >> shift), home + ((in_ + b.wide * CELLS + reach) >> shift));
}

// Four grid cells along each axis stand on the same parent field. Walk down to it once for all of them.
// At the finest class the family and its margins span at most 48 cells, so at most three parents of
// 32 cells each per axis. At every coarser class they span at most 30, so at most two.
struct Support { field : u32, family : u32, last : u32 }     // field and level as in `asked`, or NONE
var<workgroup> supports : array<Support, 27u + 8u * (SMALLEST - BIGGEST)>;
fn find_supports(b: Bricks, last: u32, l: u32) {
    if (last < BIGGEST) { return; }
    for (var i = l; i < 8u * (last - BIGGEST) + 27u; i += THREADS) {
        let size = min(BIGGEST + i / 8u, last);
        let k = i - 8u * (size - BIGGEST);
        let side = select(2u, 3u, size == last);
        let grid = grid_of(b, size);
        let parent = (grid.low >> vec3u(2u)) + vec3i(vec3u(k % side, (k / side) % side, k / (side * side)));
        if (all(parent <= (grid.high >> vec3u(2u)))) { supports[i] = below(parent << vec3u(2u), size); }
    }
}

fn look_up(b: Bricks, l: u32) {
    // A brick that is only split needs the stones its ground swallows, and all larger ones: whether a stone is
    // left out must be judged the same here. Once it was not, and rocks on rocks appeared three levels late. Where rock is broken it needs all, for under none of them it may be (`keeps_off`).
    var last = min(b.level, SMALLEST);
    if (A.for_splits != 0u && block_level(b.level) < 0) { last = b.level - min(b.level, SWALLOWED); }
    find_supports(b, last, l);
    workgroupBarrier();
    var turn = l;               // the places of all classes, dealt out over the threads
    for (var size = BIGGEST; size <= last; size++) {
        let times = 1 << (b.level - size);
        let grid = grid_of(b, size);
        let span = vec3u(grid.high - grid.low + 1);
        let side = select(2u, 3u, size == last);
        let all = span.x * span.y * span.z;
        for (; turn < all; turn += THREADS) {
            let c = grid.low + vec3i(vec3u(turn % span.x, (turn / span.x) % span.y, turn / (span.x * span.y)));
            let parent = vec3u((c >> vec3u(2u)) - (grid.low >> vec3u(2u)));
            let i = 8u * (size - BIGGEST) + parent.x + side * (parent.y + side * parent.z);
            consider(b, size, c, f32(times), supports[i]);
        }
        turn -= all;
    }
}

@compute @workgroup_size(THREADS)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let b = bricks_of(group.x);
    if (A.keeps != 0u) {
        if (l < 64u && b.level >= BIGGEST && b.level <= SMALLEST) {
            let job = lists[b.first].job;
            asked[l] = array(b.level | (((l & 3u) + 2u) << 5u) | ((((l >> 2u) & 3u) + 2u) << 9u) | (((l >> 4u) + 2u) << 13u), job.target_ | (job.level << 27u), family_of(job));
            atomicStore(&asks, 64u);
        }
    } else {
        look_up(b, l);
    }
    workgroupBarrier();
    // First whether there is a stone at all, and how far off the ground; then, of those it is near to, where they stand. Dealt out anew in between, for few are left.
    for (var again = 0u; again < 2u; again++) {
        for (var j = l; j < select(atomicLoad(&asks), atomicLoad(&closes), again == 1u); j += THREADS) {
            var i = j;
            var look = vec4f(0.0);
            if (again == 1u) {
                i = close_[j];
                look = vec4f(looks[4u * i], looks[4u * i + 1u], looks[4u * i + 2u], looks[4u * i + 3u]);
            }
            let size = asked[i][0] & 31u;
            let c = cell_of(b, i);
            var stand: Stand;
            if (!stand_at(field_of(i, c), c, size, again == 0u, &look, &stand)) { continue; }
            if (again == 1u) {
                if (A.keeps == 0u) { add(b, size, c, f32(1u << (b.level - size)), stand); } else { stood[i] = stand; atomicOr(&there_[i >> 5u], 1u << (i & 31u)); }
                continue;
            }
            for (var k = 0u; k < 4u; k++) { looks[4u * i + k] = look[k]; }
            close_[atomicAdd(&closes, 1u)] = i;
        }
        workgroupBarrier();
    }
    if (A.keeps != 0u) { keep(b.first, l); return; }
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
        // Two cells more for those that become ground at this level or are it by now: beds and blocks keep four off them (`keep_off_row`, refine.wgsl), and the ground takes their distance where it is less than its own.
        // With two for all, of two bricks that share a weight only one knew of the stone beside it.
        let margin = s.bound + select(2.0, 4.02, s.size + SWALLOWED <= b.level);
        var out = dot(gap, gap) > margin * margin;
        // Visit both ends of the list in order, skipping the empty middle in one step.
        let gap_size = last_far - count;
        for (var k = 0u; k < ROOM_ - gap_size && !out; k++) {
            let big = lists[slot].stones[select(k, k + gap_size, k >= count)];
            if (big.size >= s.size) { continue; }
            let off = s.at - big.at;
            let most = big.bound + s.bound;
            if (dot(off, off) > most * most) { continue; }
            let d = stone_at(big, s.at).w / s.bound;
            // Only a stone four classes smaller knows the larger one as ground, and truly lies on it.
            let lies = big.size + SWALLOWED < s.size && d > -0.5 && fract(shade_in(s.look) * 97.0) < PERCHED;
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

// The finest field in the store, up to the level before the class's own, over a grid cell of the class. The
// cell lies wholly within one brick of each of those levels. And the family of the finest split brick there, of level `last`:
// it may have let its own field go.
struct Below { field : u32, level : u32, at : vec3i, family : u32, last : u32 }
fn below(c: vec3i, size: u32) -> Support {
    let r = (c >> vec3u(1u + size)) - ROOT_LOW;
    var found = Support(NONE, NONE, 0u);
    if (any(r < vec3i(0)) || any(r >= ROOTS)) { return found; }
    var node = u32(r.x + ROOTS.x * (r.y + ROOTS.y * r.z));
    for (var level = 0u; level < size; level++) {
        var n = nodes[node];
        if (of_next) {
            if ((n.spare & SHARED) != 0u) { n = nodes[n.spare & INDEX]; }
            else if ((n.spare & HAS_NEXT) != 0u) { n.kids = n.spare & INDEX; }
        }
        // What stands below it is what the change takes away: a stone found its ground there, and stood cut in half beside its neighbour.
        if (of_next && (n.spare & AWAITS) != 0u) {
            if (n.field != NONE) { found.field = n.field | (level << 27u); }
            break;
        }
        if (n.kids == NONE) { break; }
        // Split in this very round: its field is not made yet when the splits look for their stones.
        if (A.for_splits != 0u && nodes[n.kids * 8u].born >= now_in(A.round)) { break; }
        if (n.field != NONE) { found.field = n.field | (level << 27u); }
        found.family = n.kids;
        found.last = level;
        let o = (c >> vec3u(size - level)) & vec3i(1);
        node = n.kids * 8u + u32(o.x | (o.y << 1u) | (o.z << 2u));
    }
    return found;
}

// What tells how the rock breaks round a stone. All of it goes by waves far longer than a stone's grid cell, so it is asked for once, where the stone starts, and not at every step down and for every level.
// `stand_at` asks before its first step. Asked for in `ground_at`, by the first level that needs it, Chrome's compiler did not get to an end with this program: no ground, no picture, no word of why.
struct Footing { kind : vec3f, province : f32, leans : f32, land : vec3f, soil : f32, climate : f32 }
var<private> footing : Footing;
fn know_footing(spot: Spot, relief: f32) {
    let there = land_there(spot, WHICH_KIND | HOW_DRY | WHICH_ROCKS);
    let land = land_face(spot, relief);
    let reach = province_of(there.province, relief, sand_from(there.dry), there.kind);
    footing = Footing(there.kind, reach, tilt_of(land, normalize(metres(spot))), land, R.rule.meadows * deep_soil(relief, there.dry), district(relief,there.dry,there.kind,reach));
}

// Slope and height at q, in cells of the class from the corner of its grid cell. `whole`: as if no rock were broken, for a first look.
fn ground_at(b: Below, c: vec3i, size: u32, q: vec3f, relief: f32, rock: f32, whole: bool) -> vec4f {
    let times = f32(1u << (size - b.level));
    let p = clamp((vec3f(c * APART - b.at * (CELLS << (size - b.level))) + q) / times, vec3f(0.0), vec3f(16.0));
    var r = curve_at(b.field * STRIDE, p);
    r.w *= times;
    // Where the ground has not been made that fine yet, its missing waves come from the recipe.
    for (var level = b.level + 1u; level < size; level++) {
        let h = f32(1u << (size - level));
        let finer = size - level;
        let g = (vec3f((c & vec3i((1 << finer) - 1)) * APART) + q) / (8.0 * h);
        let f = floor(g);
        // Likewise what the rock is broken into (blocks.wgsl).
        var broken = 0.0;
        if (!whole && block_level(level) >= 0 && R.rule.breaks > 0.0 && abs(r.w) < 5.0 * h) {
            let own = tilt_of(r.xyz, normalize(vec3f(c << vec3u(ROOT_BITS - 1u - size))));
            let holds = soil_holds(footing.soil, own);
            broken = R.rule.breaks * breaks_there(relief, rock, footing.kind.x, max(own, footing.leans), level, holds);
        }
        var detail = octave(0.9 * noise((c >> vec3u(finer)) + vec3i(f), g - f, 200u + level), on_faces(steepness(level, relief, rock, 0.0), broken, level));
//! tree-begin
        if (level>=14u) {
            let s = Spot(c << vec3u(ROOT_BITS - 1u - size), q * cell_size(size));
            let wood = bark_relief(s,level);
            detail = detail*wood.y + wood.x;
            broken *= wood.y;
        }
//! tree-end
        r.w += h*detail;
        let near = abs(r.w) < 4.0 * h;
        if (broken > 0.0 && abs(r.w) < goes_by(level) * h) {
            let spot = Spot(c << vec3u(ROOT_BITS - 1u - size), q * cell_size(size));
            r.w -= h * reaches(r.w / h, level) * breaks_at(spot, level, r.w / h, normalize(r.xyz), footing.province, footing.kind, broken, relief, footing.climate, footing.land);
        }
        // And then the ledges cut at that level (HYowshi, pull request 5), in this order as refine.wgsl has them. Without them a stone on bedded rock stood up to a
        // cell and a half from where the brick next to it, whose ground was made that fine, had it.
        let k = ledge_level(level);
        if (k >= 0 && near) {
            let spot = Spot(c << vec3u(ROOT_BITS - 1u - size), q * cell_size(size));
            let kind = rock_kind(spot);
            if (kind.x > 0.0) {
                r.w -= h * ledge(spot, altitude(spot) - r.w * cell_size(size), folds(spot, 0u, 99u), kind, u32(k)) * ledges_show(relief, u32(k));
            }
        }
        if (level == b.last && b.family != NONE) { r = with_grown(b.family, level, c, size, q, r); }
    }
    return r;
}

// A split brick lets its field go while none of its children is split, and the ground there is guessed from one level further down. The
// boulders that its field had taken in are written down with its family. Without them twice as many stones as on main, 8 in a
// hundred, were not where the bricks next to them had them once the ground there was split; with them 5.3, main has 4.3.
fn with_grown(family: u32, level: u32, c: vec3i, size: u32, q: vec3f, ground: vec4f) -> vec4f {
    var r = ground;
    let times = f32(1u << (size - level));
    let at = c >> vec3u(1u + size - level);
    let p = (vec3f(c * APART - at * (CELLS << (size - level))) + q) / times;
    for (var k = 0u; k < stock[family].grown; k++) {
        if (stock[family].stones[k].size + SWALLOWED != level) { continue; }
        let off = p - stock[family].stones[k].at;
        let most = stone_within(stock[family].stones[k].bound, r.w / times);
        if (most <= 0.0 || dot(off, off) > most * most) { continue; }
        let d = stone_at(stock[family].stones[k], p);
        if (d.w * times < r.w) { r = vec4f(d.xyz, d.w * times); }
    }
    return r;
}

fn consider(b: Bricks, size: u32, c: vec3i, times: f32, ground: Support) {
    // Straight down, or up, to the ground. The brick one level coarser than the class looked its own stones up when it was
    // split, from its exact field, and every brick near it takes them from there. Only ground not made that fine is asked here.
    let level = ground.field >> 27u;
    if (ground.family != NONE && ground.last + 1u == size) {
        let i = dot(vec3u(c & vec3i(3)), vec3u(1u, 4u, 16u));
        let there = stock[ground.family].there;
        if ((there[i >> 5u] & (1u << (i & 31u))) == 0u) { return; }
        let k = before_in(there, i);
        if (k < ON_IT) { add(b, size, c, times, stock[ground.family].stands[k]); }
    } else if (ground.field != NONE && size - level <= 8u && may_reach(b, size, c, times)) {
        let d = vec3u(c - ((b.at * 2) >> vec3u(b.level - size)) + 2);
        asked[atomicAdd(&asks, 1u)] = array(size | (d.x << 5u) | (d.y << 9u) | (d.z << 13u), ground.field,
            select(NONE, ground.family, ground.last == level + 1u));
    }
}
// Can the stone of a grid cell reach the bricks at all, whatever the ground? From where it starts it goes straight up or down, and
// stays in its cell; how large it may be is known. That rules out half the cells there are to look up, for nearly nothing.
fn may_reach(b: Bricks, size: u32, c: vec3i, times: f32) -> bool {
    let s = start_in(c, size);
    let r = radius_in(s);
    let slant = max(abs(s.up), vec3f(1e-4));
    let toward = select(s.at, f32(APART) - s.at, s.up > vec3f(0.0)) / slant;     // how far up it goes before it leaves its cell
    let back = select(f32(APART) - s.at, s.at, s.up > vec3f(0.0)) / slant;       // and down
    let one = s.at + s.up * min(min(toward.x, toward.y), toward.z);
    let other = s.at - s.up * min(min(back.x, back.y), back.z);
    let corner = vec3f(c * APART * i32(times) - b.at * CELLS);
    let low = corner + min(one, other) * times;
    let high = corner + max(one, other) * times;
    let gap = max(max(low - vec3f(f32(b.wide * CELLS) + 1.0), vec3f(-1.0) - high), vec3f(0.0));
    // Sunk or not, its middle lies up to half its height further. With a little for rounding.
    let most = (MOST_BOUND + SUNK * MOST_BOUND) * r * times + 2.05 + 2.0 * times * select(0.0, 1.0, size < b.level);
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
fn before_in(there: vec2u, i: u32) -> u32 {
    if (i < 32u) { return countOneBits(there.x & ((1u << i) - 1u)); }
    return countOneBits(there.x) + countOneBits(there.y & ((1u << (i - 32u)) - 1u));
}

// The stone of one grid cell of a class starts at a place in it, and is let down onto the ground, or up, in three steps. Is there one at all, whatever the ground? Then how mountainous and how rocky it is there
// comes after a 0; and of what rock it is, and how much of a fan of rubble it lies on.
const NO_STONE = 1e9;
fn first_look(s: Start, c: vec3i, size: u32) -> vec4f {
    let none = vec4f(NO_STONE, 0.0, 0.0, 0.0);
    let chance = unit(s.seed);
    let spot = Spot(c << vec3u(ROOT_BITS - 1u - size), s.at * cell_size(size));
    // Places are as many as grid cells, which lie closer where the grid stands askew.
    let askew = abs(s.up.x) + abs(s.up.y) + abs(s.up.z);
    // Most places stay empty, and it is cheapest to know that first: the kind of ground costs seven waves of noise, a
    // patch one, and this nothing. No ground takes more than `most_share`, and no patch more than twice that.
    // The old wood sheds the pale scree carried by the basin floor.
    var at_most = most_share(size) * askew;
//! tree-begin
    at_most *= 1.0-timber_at(spot).w;
//! tree-end
    if (chance > 2.0 * at_most) { return none; }
    let in_patch = stone_patch(spot, size);
    if (chance > in_patch * at_most) { return none; }
    let land = land_there(spot, HOW_HIGH | HOW_ROCKY | HOW_DRY);
    let relief = land.relief;
    let rock = rockiness_of(land.rocky, relief);
    let dry = land.dry;
    let arid = sand_from(dry);
    let sand = arid * (1.0 - 0.8 * relief);
    let high = altitude(spot);
    let snow = snow_on(s.up, high);
    let on = fan_at(spot, s.up, relief, arid, snow);
    let fan = on.x;
    var share = on_fans(stone_share(size,rock_for(size,rock,bare_on_the_whole(relief)),sand,snow),size,fan,on.y);
    let marine = 1.0 - smoothstep(-92.0,-2.0,high);
    if (marine > 0.0) {
        // The patch lottery and ownership are unchanged. Gravel lies in the
        // wash below a train of blocks. Long gaps expose clean sediment.
        let outcrop = noise_in(spot,16u,8574u)+0.56*land.rocky.x-0.32*land.rocky.y;
        let core = smoothstep(-0.04,0.48,outcrop);
        let skirt = 1.0-smoothstep(0.08,0.44,abs(outcrop-0.06));
        let coarse = 0.024+0.39*core*core;
        let gravel = 0.064+0.41*skirt+0.27*core;
        let bed = mix(coarse,gravel,smoothstep(18.0,22.0,f32(size)));
        share = mix(share,most_share(size)*bed,marine);
    }
    // Glacial erratics collect in long moraine trains. Leave wide expanses
    // between them open, especially for the smallest classes of gravel.
    let valley = R.rule.meadows*upland_soil(relief,dry,vec2f(high),vec2f(0.0)).x;
    var moraine = 0.0;
    if (valley>0.0) {
        let ridge = noise_in(spot,17u,8582u) + 0.21*land.rocky.x;
        moraine = valley*smoothstep(0.02,0.39,ridge);
        let blocks = 0.018+0.94*moraine;
        let gravel = 0.027+0.35*moraine;
        let target_ = most_share(size)*mix(blocks,gravel,smoothstep(18.0,21.0,f32(size)));
        share = mix(share,target_,valley*(1.0-0.62*fan));
    }
    // Same boulder grid and support rules. Fresh rockfall can fill even
    // the largest classes, graded into a thinner apron between tongues.
    var toe = 0.0;
    if (size<22u && on.z>8.0 && on.y>0.68 && marine<1.0 && R.rule.fans>0.0) {
        // A steep mountain at 128 m resolution has become a deep floor
        // at 32 m. Heavy slabs can roll beyond the apron of fine scree.
        let fall = smoothstep(8.0,35.0,on.z)*smoothstep(0.68,0.80,on.y);
        let wet = smoothstep(-0.14,0.26,noise_in(spot,18u,9061u));
        let path = 1.0-smoothstep(0.18,0.54,abs(noise_in(spot,17u,9062u)));
        toe = fall*wet*path*min(1.0,R.rule.fans*R.rule.gullies*R.rule.breaks)*(1.0-marine);
    }
    share = mix(share,most_share(size),toe*(1.0-smoothstep(19.0,22.0,f32(size))));
    let at_best = share * in_patch * askew;
    if (chance > at_best) { return none; }
    var from_ = spot;
    var kind = 0u;
    for (var carried = 0u; ; carried = CARRIED) {
        kind = carried + rock_at(from_, high, relief, dry, unit(hash(s.last + 21u)));
        if (carried != 0u) { break; }
        if (chance > at_best * often(R.kinds[kind].small, R.kinds[kind].large, size) * mix(above_soil(size, rock, sand, snow, deep_soil(relief, dry)), 1.0, max(max(fan,marine),max(toe,moraine)))) { return none; }
        // Ice carried stones down from everywhere and left them on the gentle ground among the mountains: there they are of the rocks for
        // miles around. At the foot of a cliff they are the cliff's.
        if (unit(hash(s.last + 22u)) >= R.rule.carried * (1.0 - rock) * (1.0 - max(fan,toe)) * smoothstep(0.10, 0.50, relief)) { break; }
        let way = vec3f(unit(hash(s.last + 23u)), unit(hash(s.last + 24u)), unit(hash(s.last + 25u))) - 0.5;
        from_ = Spot(spot.at + vec3i(way * FAR_OFF / STEP), spot.rest);
    }
    return vec4f(0.0, relief, rock, f32(kind + KINDS_TOLD * u32(255.0 * fan)));
}
const KINDS_TOLD = 64u;         // in the last word: the rock, and from here on how much of a fan it lies on
const CARRIED = ROCK_CAPACITY;            // more than there are rocks: it came with the ice, and is worn
const FAR_OFF = 24000.0;        // metres: from within half of this
// The `first` look goes as far as how far the ground is from the start, in `look.x`; with what it found the next one says where the stone stands. No: there is none. The ground is asked for in one place for both,
// or the program is a third longer, and the first ground of a visit waits for it.
fn stand_at(ground: Below, c: vec3i, size: u32, first: bool, look_: ptr<function, vec4f>, stand: ptr<function, Stand>) -> bool {
    let s = start_in(c, size);
    let up = s.up;
    if (first) {
        *look_ = first_look(s, c, size);
        if ((*look_).x == NO_STONE) { return false; }
    }
    let look = *look_;
    let rock = look.z;
    // An exact parent field leaves no missing levels in ground_at. In particular this holds for every stone in `keep`.
    if (!first && ground.level + 1u < size && R.rule.breaks > 0.0) { know_footing(Spot(c << vec3u(ROOT_BITS - 1u - size), s.at * cell_size(size)), look.y); }
    // It must land in its own grid cell, so every stone has one owner.
    var q = s.at - up * look.x;
    var g = vec4f(0.0);
    // Two steps find even ground. Broken rock goes up and down like stairs: there it takes more, and a stone whose ground was not found hung in the air, by up to eight cells.
    var last = 0.0;
    for (var step = 0u; step < 2u || (step < 6u && abs(last) > 0.4); step++) {
        g = ground_at(ground, c, size, q, look.y, rock, first);
        if (abs(g.w) > 2.5 * f32(APART)) { return false; }
        last = g.w / max(dot(g.xyz, up), 0.4);
        if (first) { (*look_).x = last; return true; }
        q -= up * last;
    }
    // Near the end of its grid cell, and on steep ground, a stone shrinks to nothing. So if two bricks see the
    // ground a hair differently, they never disagree on whether there is a stone.
    let rise = select((q - f32(APART)) / min(up, vec3f(-1e-4)), q / max(up, vec3f(1e-4)), up > vec3f(0.0));
    let fall = select(q / -min(up, vec3f(-1e-4)), (f32(APART) - q) / max(up, vec3f(1e-4)), up > vec3f(0.0));
    let spare = min(min(min(rise.x, rise.y), rise.z), min(min(fall.x, fall.y), fall.z));
    let n = normalize(g.xyz);
    let full = smoothstep(0.0, 0.6, spare) * smoothstep(0.71, 0.82, dot(n, up)) * (1.0 - smoothstep(0.6, 1.2, abs(last)));
    let e = hash(s.last); let f = hash(e);
    let r = full * mix(LEAST_R, MOST_R, unit(e) * unit(f));        // more small ones than large
    if (r < 0.5) { return false; }
    // Fresh from the cliff its edges are sharp, and so they are all over the mountains. On gentle ground it has lain long, and the ice has ground it round.
    let kind = u32(look.w) % KINDS_TOLD;
    let fan = f32(u32(look.w) / KINDS_TOLD) / 255.0;
    let x = unit(hash(s.last + 26u));
    var fresh = mix(0.75 * x * x, 1.0 - (1.0 - x) * (1.0 - x), max(max(rock, fan), smoothstep(0.15, 0.60, look.y)));
    if (kind >= CARRIED) { fresh *= 0.35; }
    *stand = Stand(q, r, n, (kind % CARRIED) | (u32(round(255.0 * fresh)) << 8u));
    return true;
}

// The stones a field was made with, laid out as they were, so that it can be made again: the same to the bit, whatever the
// ground around has become since. Looked up again they would stand on today's ground, and some would come or go.
override AGAIN : u32 = 0u;          // which part of the lists: `lists_from`, forest.wgsl
@compute @workgroup_size(1)
fn recall(@builtin(workgroup_id) group: vec3u) {
    let slot = lists_from(AGAIN, arrayLength(&lists)) + group.x;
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
    for (var k = 0u; k < stock[family].ball_count; k++) {
        let ball = unpacked_ball(stock[family].balls[k]);
        lists[slot].stones[near].at = ball.xyz;
        lists[slot].stones[near].bound = ball.w;
        lists[slot].stones[near].size = job.level;
        near++;
    }
    lists[slot].near = near;
    lists[slot].far = far;
    lists[slot].lost = 0u;
}

// What a brick keeps as it is split, once its own field is made: the stones that stand on it, looked up here once for all
// the bricks around, and those its field was made with. One thread for each of its 64 grid cells.
fn keep(slot: u32, l: u32) {
    let job = lists[slot].job;
    let family = family_of(job);
    let there = vec2u(atomicLoad(&there_[0]), atomicLoad(&there_[1]));
    if (l < 64u && (there[l >> 5u] & (1u << (l & 31u))) != 0u) {
        let k = before_in(there, l);
        if (k < ON_IT) {
            stock[family].stands[k] = stood[l];
        }
    }
    if (l != 0u) { return; }
    // Of the list, those that refine.wgsl made part of the ground, and at a level where rock is broken or cut along its beds those it kept that off.
    let beds = block_level(job.level) >= 0;
    var grown = 0u;
    var balls = 0u;
    let near = lists[slot].near;
    for (var j = 0u; j < near + lists[slot].far; j++) {
        let s = lists[slot].stones[select(ROOM_ - 1u - (j - near), j, j < near)];
        if (beds && s.size + SWALLOWED > job.level && keeps_off(s.size, job.level)) {
            let gap = s.at - clamp(s.at, vec3f(-1.0), vec3f(17.0));
            let most = s.bound + CLEAR_OF + 0.02;
            if (dot(gap, gap) > most * most) { continue; }
            if (balls < CLEARED) { stock[family].balls[balls] = packed_ball(s.at, s.bound); }
            balls++;
        }
        if (s.size + SWALLOWED > job.level || (s.size + SWALLOWED < job.level && !beds)) { continue; }
        if (grown < GROWN) { stock[family].stones[grown] = s; }
        grown++;
    }
    stock[family].there = there;
    stock[family].grown = min(grown, GROWN);
    stock[family].ball_count = min(balls, CLEARED);
    stock[family].lost = max(balls, CLEARED) - CLEARED + max(grown, GROWN) - GROWN + max(countOneBits(there.x) + countOneBits(there.y), ON_IT) - ON_IT;
}
