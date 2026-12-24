//! uses hull-mask
// WHY: something solid underneath. Blocks of cells that lie wholly inside the ground are drawn as plain
// cubes, depth only. Splats can leave a gap; cubes cannot. Where the hull is nearer than the splat, there
// is a gap, and it is known for certain instead of guessed.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> pages : array<Page>;
@group(0) @binding(2) var<storage, read> blocks : array<u32>;

// Only the three faces that look at the eye: one strip for each cube.
// The high bits of vertex_index pick the depth bucket (firstVertex = bucket * 16).
@vertex
fn corner(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> @builtin(position) vec4f {
    let bucket = v >> 4u;
    let cv = v & 15u;
    let stride = arrayLength(&blocks) >> 2u;
    let entry = blocks[bucket * stride + i];
    let page = pages[entry & 0x3fffffu];
    let whole = (entry >> 22u) == (WHOLE_BRICK >> 22u);
    let b = select((entry >> 23u) & 63u, 0u, whole);
    let unit = page.size * 0.25;
    let edge = unit * select(1.0, select(2.0, 4.0, whole), (entry & JOINED) != 0u);
    let low = from_eye(F, page.origin) + unit * vec3f(vec3u(b & 3u, (b >> 2u) & 3u, b >> 4u));
    let corner_bits = hull_corner(entry, cv);
    let across = (vec3u(corner_bits) & vec3u(1u, 2u, 4u)) != vec3u(0u);
    let high = low + 0.5 * edge < vec3f(0.0);
    let p = select(vec3f(0.0), vec3f(1.0), high != across);
    let rel = low + edge * p;
    let z = dot(rel, F.ahead);
    // Moved by the frame's shift as the splats are: in clip space that is the shift times the depth.
    return vec4f((dot(rel, F.right) * F.focal + F.shift.x * z) * 2.0 / F.width, (dot(rel, F.up) * F.focal - F.shift.y * z) * 2.0 / F.height, F.near, z);
}
