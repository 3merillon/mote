//! uses field forest
// WHY: for `npm run check` only. A place in the store that is handed out again still has all that was written of the brick that had it before. What nobody tells the new one it takes from there, and it only shows
// where the old one happened to lie in the picture. So every free place gets the worst that can stand in it: a brick right before the eye, of rock all through.

struct Litter { at : vec3i, size : f32 }
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read_write> pages : array<Page>;
@group(0) @binding(3) var<storage, read_write> table : array<u32>;
@group(0) @binding(4) var<uniform> litter : Litter;
@group(0) @binding(5) var<storage, read_write> places : atomic<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x;
    if (e >= F.pages || nodes[e].state != 0u) { return; }
    // Its count stays at none, or its rooms would be given back twice.
    pages[e] = Page(litter.at, litter.size, vec3f(0.5 * litter.size), litter.size, vec3f(0.0, 1.0, 0.0), 2.0, litter.size / 16.0, 0u, 0u, 0.0);
    table[hull_from(F) + 2u * e] = 0xffffffffu;
    table[hull_from(F) + 2u * e + 1u] = 0xffffffffu;
    atomicAdd(&places, 1u);
}
