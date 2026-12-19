//! uses tone
// WHY: counts what a change of detail does to the picture. Both pictures are of one camera: one with last
// frame's bricks, one with this frame's. So every difference is a change of detail and nothing else.
//
// It counts twice. Single pixels flip along every hard outline as soon as that moves by a hair: it judges the
// picture before it is smoothed over time (upscale.wgsl), which settles them on the screen. The mean of 4 x 4
// pixels hardly feels that, but it feels a stone that appears, or takes another colour.

@group(0) @binding(0) var before : texture_2d<f32>;
@group(0) @binding(1) var after_ : texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> steps : array<atomic<u32>, 512>;      // pixels, then patches
@group(0) @binding(3) var<uniform> F : Frame;

var<workgroup> sums : array<atomic<i32>, 12>;       // 4 patches, 3 colours

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_id) at: vec3u, @builtin(local_invocation_index) l: u32) {
    let size = textureDimensions(before);
    if (all(id.xy < size)) {
        let d = (shown(textureLoad(after_, id.xy, 0).rgb) - shown(textureLoad(before, id.xy, 0).rgb)) * 255.0;
        let most = abs(d);
        atomicAdd(&steps[min(255u, u32(round(max(most.x, max(most.y, most.z)))))], 1u);
        let patch_ = at.x / 4u + 2u * (at.y / 4u);
        for (var k = 0u; k < 3u; k++) { atomicAdd(&sums[patch_ * 3u + k], i32(round(d[k] * 64.0))); }
    }
    workgroupBarrier();
    if (l < 4u) {
        var most = 0;
        for (var k = 0u; k < 3u; k++) { most = max(most, abs(atomicLoad(&sums[l * 3u + k]))); }
        atomicAdd(&steps[256u + min(255u, u32(round(f32(most) / 1024.0)))], 1u);
    }
}
