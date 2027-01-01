// WHY: for `npm run check` only. Where a brick in the wall of a hole was never made there is no sky behind, if only it says that it is rock: then its cubes stand there (hull.wgsl), bare. And the picture hides that. Where nothing
// is drawn on the hull it takes the colour and the depth of whatever lies within a hundred pixels of it in front (`settle`, shade.wgsl). That is meant for gaps between splats. But a cube in the far wall of a crater, seen just
// over the crest of a hill, looked like a slab of that hill standing in the air, and as the eye moved the slab moved with it. No depth in the picture tells, for it is borrowed too. So here the splats themselves are asked: a
// pixel is bare if the hull shows there and no splat lies before it, not within three pixels either.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> seen : array<vec2u>;
@group(0) @binding(2) var hull : texture_depth_2d;
@group(0) @binding(3) var<storage, read_write> tally : Tally;

struct Tally { asked : atomic<u32>, bare : atomic<u32>, last : atomic<u32>, far : atomic<u32> }     // `last`: such a pixel, x below y. `far`: how far off the hull is at the nearest of them, 1 / metres as a float
const CLOSED = 3;       // pixels: what lies nearer than that closes a gap, and looks as it should

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let p = vec2i(id.xy);
    let size = vec2i(i32(F.width), i32(F.height));
    if (any(p >= size)) { return; }
    let solid = textureLoad(hull, p, 0) / F.near;
    if (solid <= 0.0) { return; }
    atomicAdd(&tally.asked, 1u);
    for (var y = -CLOSED; y <= CLOSED; y++) {
        for (var x = -CLOSED; x <= CLOSED; x++) {
            let q = clamp(p + vec2i(x, y), vec2i(0), size - 1);
            if (bitcast<f32>(seen[u32(q.y) * u32(size.x) + u32(q.x)].y) >= solid) { return; }
        }
    }
    atomicAdd(&tally.bare, 1u);
    atomicStore(&tally.last, id.x | (id.y << 16u));
    atomicMax(&tally.far, bitcast<u32>(solid));
}
