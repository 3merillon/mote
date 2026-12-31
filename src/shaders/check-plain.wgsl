//! uses field edits forest stones refine-queue
// WHY: refine-plain.wgsl makes most fine bricks, and says that it makes them as refine.wgsl does, to the bit. This holds the two against each other over the same list of bricks: every word
// of the field, and every word of what is kept of the land for its splats. One group for each brick the plain one took on; those it gave back are only counted, at which levels as well:
// they are made twice, and where it gives back all of them it is of no use.

override MADE_WORDS : u32 = 1u;      // of a `Made`, stones.wgsl

struct Queue { x : u32, y : u32, z : u32, pad : u32, list : array<u32> }
struct Told { bricks : atomic<u32>, given : atomic<u32>, field : atomic<u32>, land : atomic<u32>, last : atomic<u32>, landed : atomic<u32>, levels : array<atomic<u32>, 32>, given_at : array<atomic<u32>, 32> }
@group(0) @binding(0) var<storage, read> plain : Queue;
@group(0) @binding(1) var<storage, read> full : array<u32>;     // what the plain one would not take, and what it gave back: `queue_from`, refine-queue.wgsl
@group(0) @binding(2) var<storage, read> field_plain : array<u32>;
@group(0) @binding(3) var<storage, read> field_full : array<u32>;
@group(0) @binding(4) var<storage, read> made_plain : array<u32>;
@group(0) @binding(5) var<storage, read> made_full : array<u32>;
@group(0) @binding(6) var<storage, read_write> told : Told;
@group(0) @binding(7) var<storage, read> lists : array<List>;
@group(0) @binding(8) var<uniform> F : Frame;       // forest.wgsl asks for it

var<workgroup> given : atomic<u32>;

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let brick = plain.list[group.x];
    let level = min(lists[brick].job.level, 31u);
    let part = part_of(level);
    for (var i = l; i < full[4u * part]; i += 64u) { if (full[queue_from(part, arrayLength(&full)) + i] == brick) { atomicOr(&given, 1u); } }
    workgroupBarrier();
    if (l == 0u) { atomicAdd(&told.bricks, 1u); atomicAdd(&told.levels[level], 1u); }
    if (atomicLoad(&given) != 0u) {
        if (l == 0u) { atomicAdd(&told.given, 1u); atomicAdd(&told.given_at[level], 1u); }
        return;
    }
    var wrong = 0u;
    for (var i = l; i < WORDS; i += 64u) { wrong += select(0u, 1u, field_plain[brick * WORDS + i] != field_full[brick * WORDS + i]); }
    if (wrong > 0u) { atomicAdd(&told.field, wrong); }
    var other = 0u;
    var kept = 0u;
    for (var i = l; i < MADE_WORDS; i += 64u) {
        let a = made_plain[brick * MADE_WORDS + i];
        kept |= a;
        if (a != made_full[brick * MADE_WORDS + i]) {
            other++;
            atomicMax(&told.last, i + 1u);
        }
    }
    if (other > 0u) { atomicAdd(&told.land, other); }
    if (kept != 0u) { atomicOr(&told.landed, 1u); }
}
