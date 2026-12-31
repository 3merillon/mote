//! uses field
// WHY: for `npm run check` only. The store that holds the ground's fields cannot be copied from, so this writes out those that are asked for (`fieldsNear`, src/check/untouched.ts).
@group(0) @binding(0) var<storage, read> field : array<u32>;
@group(0) @binding(1) var<storage, read> which : array<u32>;
@group(0) @binding(2) var<storage, read_write> copies : array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let i = 64u * group.x + l;
    if (i < WORDS) { copies[group.y * WORDS + i] = field[which[group.y] * WORDS + i]; }
}
