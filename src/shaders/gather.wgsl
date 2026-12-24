//! uses field forest stones owner
// WHY: lists the stones that touch a brick, before its field and splats are made. Looking them up for every
// point would cost a hundred times more: a brick has thousands of points and meets a handful of stones.
//
// A stone stands on the ground as it is one level before the stone's own. That ground is in the store, for
// the brick being made lies within it. Its place must come out the same in every brick that meets the stone,
// so it is never worked out from the brick, only from the number of its grid cell. (A formula for the height
// of the ground was tried: its small errors at every level came to a metre, and pebbles hung in the air.)

override FOR_SPLITS : bool = false;

@group(0) @binding(0) var<storage, read_write> lists : array<List>;    // each with its job
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read> field : array<u32>;      // halves, two to a word
@group(0) @binding(3) var<uniform> F : Frame;

var<workgroup> near_ : atomic<u32>;
var<workgroup> far_ : atomic<u32>;
var<workgroup> gone : array<atomic<u32>, 3>;
var<workgroup> anc_node : array<u32, 31>;
var<workgroup> anc_field : array<u32, 30>;
var<workgroup> anc_depth : u32;

fn floor_div(a: vec3i, b: i32) -> vec3i { return vec3i(floor(vec3f(a) / f32(b))); }

// Same result as `below`, starting from the deepest ancestor this brick shares with cell `c`.
fn below_fast(c: vec3i, size: u32, job_at: vec3i, job_level: u32, depth: u32) -> Below {
    var lv = min(size, depth);
    while (lv > 0u && any((c >> vec3u(1u + size - lv)) != (job_at >> vec3u(job_level - lv)))) {
        lv--;
    }
    if (lv == 0u) { return below(c, size); }
    var at = job_at >> vec3u(job_level - lv);
    var found = Below(anc_field[lv - 1u], lv - 1u, job_at >> vec3u(job_level - (lv - 1u)));
    var node = anc_node[lv];
    for (var level = lv; level < size; level++) {
        let n = nodes[node];
        if (n.kids == NONE) { break; }
        if (FOR_SPLITS && nodes[n.kids * 8u].born >= F.time) { break; }
        found = Below(n.field, level, at);
        let o = (c >> vec3u(size - level)) & vec3i(1);
        node = n.kids * 8u + u32(o.x | (o.y << 1u) | (o.z << 2u));
        at = at * 2 + o;
    }
    return found;
}

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let slot = select(group.x, MOST_KIDS + group.x, FOR_SPLITS);
    let job = lists[slot].job;
    // All 27 groups refining the brick use the same eight samples. Gather them once,
    // including the rock and its long folds only at levels that cut ledges.
    if (job.level >= RELIEF_SMOOTH && l < 8u) {
        let spot = Spot(corner_of(job.at + vec3i(vec3u(l & 1u, (l >> 1u) & 1u, l >> 2u)), job.level), vec3f(0.0));
        let relief = relief_at(spot);
        var rock = 0.0;
        if (job.level >= ROCK_SMOOTH) { rock = rockiness(spot, relief); }
        lists[slot].corners[l] = vec2f(relief, rock);
        if (EARTHLIKE && job.level >= PATCH_SMOOTH) { lists[slot].patches[l] = patch_at(spot); }
        if (ledge_level(job.level) >= 0) { lists[slot].kinds[l] = vec4f(rock_kind(spot), folds(spot, FOLD_BITS - job.level, 99u)); }
    }
    if (l == 0u) {
        var max_l = 0u;
        let root_at = job.at >> vec3u(job.level);
        let r = root_at - ROOT_LOW;
        if (all(r >= vec3i(0)) && all(r < ROOTS)) {
            var node = u32(r.x + ROOTS.x * (r.y + ROOTS.y * r.z));
            anc_node[0] = node;
            for (var lv = 0u; lv < job.level; lv++) {
                let n = nodes[node];
                if (n.kids == NONE) { break; }
                if (FOR_SPLITS && nodes[n.kids * 8u].born >= F.time) { break; }
                anc_field[lv] = n.field;
                let o = (job.at >> vec3u(job.level - 1u - lv)) & vec3i(1);
                node = n.kids * 8u + u32(o.x | (o.y << 1u) | (o.z << 2u));
                max_l = lv + 1u;
                anc_node[max_l] = node;
            }
        }
        anc_depth = max_l;
    }
    workgroupBarrier();
    let depth = workgroupUniformLoad(&anc_depth);
    // A brick that is only split needs the stones its ground swallows, and all larger ones: whether a stone is
    // left out must be judged the same here. Once it was not, and rocks on rocks appeared three levels late.
    let first = BIGGEST;
    var last = min(job.level, SMALLEST);
    if (FOR_SPLITS) { last = job.level - min(job.level, SWALLOWED); }
    let corner = job.at * CELLS;        // wraps round in a world this large; only differences of it are used
    var turn = l;               // the places of all classes, dealt out over the threads
    for (var size = first; size <= last; size++) {
        let finer = job.level - size;
        let times = 1 << finer;                     // cells of the brick in one of the class
        let wide = APART * times;
        let reach = i32(ceil(6.0 * f32(times))) + 2;
        // The grid cell the brick's corner lies in, and how far in, in cells of the brick.
        let home = (job.at * 2) >> vec3u(finer);
        let in_ = ((job.at * 2) & vec3i(times - 1)) * 8;
        let low = home + floor_div(in_ - reach, wide);
        let span = vec3u(home + floor_div(in_ + CELLS + reach, wide) - low + 1);
        let all = span.x * span.y * span.z;
        for (; turn < all; turn += 64u) {
            let c = low + vec3i(vec3u(turn % span.x, (turn / span.x) % span.y, turn / (span.x * span.y)));
            consider(slot, job.level, size, c, corner, f32(times), job.at, depth);
        }
        turn -= all;
    }
    workgroupBarrier();
    if (l == 0u) {
        let n = atomicLoad(&near_);
        let f = atomicLoad(&far_);
        lists[slot].near = min(n, ROOM_ - ROOM_FAR);
        lists[slot].far = min(f, ROOM_FAR);
        lists[slot].lost = n + f - lists[slot].near - lists[slot].far;
    }
    // Most stones that lie on a larger one are left out, as rain and wind keep boulders clean, and all that are
    // stuck in one. So is every stone that only came along for this test and does not touch the brick.
    storageBarrier();
    let count = min(atomicLoad(&near_), ROOM_ - ROOM_FAR);
    let last_far = ROOM_ - min(atomicLoad(&far_), ROOM_FAR);
    for (var i = l; i < ROOM_; i += 64u) {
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
        if (out) { atomicOr(&gone[i >> 5u], 1u << (i & 31u)); }
    }
    workgroupBarrier();
    if (l == 0u) {
        // Compact surviving near stones, then partition swallowed ones to [swallow .. near) so refine and skin skip the rest.
        var left = 0u;
        for (var i = 0u; i < count; i++) {
            if (is_gone(i)) { continue; }
            if (left < i) { lists[slot].stones[left] = lists[slot].stones[i]; }
            left++;
        }
        var lo = 0u;
        var hi = left;
        while (lo < hi) {
            if (lists[slot].stones[lo].size + SWALLOWED == job.level) {
                hi--;
                if (lo < hi) {
                    let tmp = lists[slot].stones[lo];
                    lists[slot].stones[lo] = lists[slot].stones[hi];
                    lists[slot].stones[hi] = tmp;
                }
            } else {
                lo++;
            }
        }
        lists[slot].swallow = hi;
        lists[slot].near = left;
        left = 0u;
        for (var i = ROOM_ - 1u; i >= last_far; i--) {
            if (is_gone(i)) { continue; }
            left++;
            if (ROOM_ - left > i) { lists[slot].stones[ROOM_ - left] = lists[slot].stones[i]; }
        }
        lists[slot].far = left;
    }
}
fn is_gone(i: u32) -> bool { return (atomicLoad(&gone[i >> 5u]) & (1u << (i & 31u))) != 0u; }

fn consider(slot: u32, level: u32, size: u32, c: vec3i, corner: vec3i, times: f32, job_at: vec3i, depth: u32) {
    let cand = candidate_seed(size, c, corner, times, level, true);
    if (!cand.alive) { return; }
    let s = candidate_finish(size, c, corner, times, cand, below_fast(c, size, job_at, level, depth));
    if (s.size == 0u) { return; }
    // Does it reach the brick, with its margin, or a smaller stone that does?
    let gap = s.at - clamp(s.at, vec3f(-1.0), vec3f(17.0));
    let most = s.bound + 2.0 + 2.0 * times * select(0.0, 1.0, size < level);
    if (dot(gap, gap) > most * most) { return; }
    if (size + SWALLOWED >= level) {
        let place = atomicAdd(&near_, 1u);
        if (place < ROOM_ - ROOM_FAR) { lists[slot].stones[place] = s; }
    } else {
        let place = atomicAdd(&far_, 1u);
        if (place < ROOM_FAR) { lists[slot].stones[ROOM_ - 1u - place] = s; }
    }
}
