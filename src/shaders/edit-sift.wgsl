//! uses field edits forest stones edit-table
// WHY: takes the stones off a brick's list that holes have left no ground for. It has its own step, for it can only come when the stones are listed (gather.wgsl) and must come before anybody makes them part of the
// ground. Done where the shapes are listed, before that, it judged the stones of whichever brick had used the list last, and those that should have gone hung in the air over the floor.
//
// All bricks that meet a stone must say the same of it, so the brick is not asked, only the stone's own middle.

@group(0) @binding(0) var<uniform> E : Edits;
@group(0) @binding(1) var<storage, read> shapes : array<Edit>;
@group(0) @binding(2) var<storage, read> filed : array<u32>;
@group(0) @binding(3) var<storage, read_write> lists : array<List>;
@group(0) @binding(5) var<uniform> F : Frame;                       // forest.wgsl names it. Not asked for here
override PART : u32 = 0u;       // which part of the lists: `lists_from`, forest.wgsl

fn word(i: u32) -> u32 { return filed[i]; }

// Is a stone gone? Its middle says so, whichever brick asks. Only the last shape that holds this place and is older than the stone matters: what lies there is its floor, or its flank. The levels right after its first
// still move that face by cells of the stone's own, and stones that were laid on it before hung in the air over the floor in the end: of those classes there are none. A finer one finds the ground as it stays.
// After that whoever takes stones may have taken it.
fn taken(size: u32, bound: f32, middle: vec3i, brick: u32, below: u32) -> bool {
    var last = 0u;              // one more than the number of the one it lies on,
    var gone = false;           // which is too young for it
    var by = 0u;                // and of the last that takes it
    for (var levels = E.levels & ((2u << min(brick, size + 1u)) - 1u); levels != 0u; levels &= levels - 1u) {
        let level = firstTrailingBit(levels);
        let at = middle >> vec3u(ROOT_BITS - level);
        for (var part = 0u; part < PARTS; part++) {
            let cell = find_cell(at, level, part);
            if (cell == NONE) { break; }
            for (var i = 0u; i < held_in(cell); i++) {
                let n = live_in(cell, i, below);
                if (n == NONE || n < select(by, last, level < size)) { continue; }
                let s = shapes[n];
                if (level >= size && takes_stones_to(s) < bound) { continue; }
                if (shape_from(s, from_end(s, middle), 0.0) >= 0.0) { continue; }
                if (level >= size) { by = n + 1u; continue; }
                last = n + 1u;
                gone = size <= level + LEVELS_IN;
            }
            if (filed[cell + 2u] == 0u) { break; }
        }
    }
    // What a piece was cut out with is the last of all.
    if ((E.flags & PIECE) != 0u && size > E.begins && size <= E.begins + LEVELS_IN && shape_from(E.change[CUT_WITH], from_end(E.change[CUT_WITH], middle), 0.0) < 0.0) { return true; }
    return gone || by > last;
}

var<workgroup> gone : array<atomic<u32>, 3>;        // a bit for each place on the list

@compute @workgroup_size(ROOM_)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let list = lists_from(PART, arrayLength(&lists)) + group.x;
    let job = lists[list].job;
    let near = lists[list].near;
    let last = ROOM_ - lists[list].far;
    if (l < near || l >= last) {
        let h = cell_size(job.level);
        let s = lists[list].stones[l];
        if (taken(s.size, s.bound * h, corner_of(job.at, job.level) + vec3i(round(s.at * (h / STEP))), job.level, select(E.shown, E.coming, (job.octant & JOB_FRESH) != 0u))) {
            atomicOr(&gone[l >> 5u], 1u << (l & 31u));
        }
    }
    workgroupBarrier();
    storageBarrier();
    if (l != 0u) { return; }
    // The others move up.
    var left = 0u;
    for (var i = 0u; i < near; i++) {
        if (is_gone(i)) { continue; }
        if (left < i) { lists[list].stones[left] = lists[list].stones[i]; }
        left++;
    }
    lists[list].near = left;
    left = ROOM_;
    for (var i = ROOM_; i > last; i--) {
        if (is_gone(i - 1u)) { continue; }
        left--;
        if (left > i - 1u) { lists[list].stones[left] = lists[list].stones[i - 1u]; }
    }
    lists[list].far = ROOM_ - left;
}
fn is_gone(i: u32) -> bool { return (atomicLoad(&gone[i >> 5u]) & (1u << (i & 31u))) != 0u; }
