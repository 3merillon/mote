// WHY: something solid underneath. Blocks of cells that lie wholly inside the ground are drawn as plain
// cubes, depth only. Splats can leave a gap; cubes cannot. Where the hull is nearer than the splat, there
// is a gap, and it is known for certain instead of guessed.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> pages : array<Page>;
@group(0) @binding(2) var<storage, read> blocks : array<u32>;

fn unpack_span(i: u32) -> vec2f {
    let s = u32(i >= 4u) + u32(i >= 7u) + u32(i >= 9u);
    let len = i - ((s * (9u - s)) >> 1u) + 1u;
    return vec2f(f32(s), f32(len));
}

// Only the 7 unique corners of the three faces meeting at the nearest corner; hardware cullMode:'back' drops any
// face whose axis straddles the eye (`low < 0 < hi`). Swapping bits 0 and 1 on odd flip parity keeps CCW outward winding.
@vertex
fn corner(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> @builtin(position) vec4f {
    let entry = blocks[i];
    let page = pages[entry & 0x3fffffu];
    let code = entry >> 22u;
    let iz = (code * 41u) >> 12u;
    let rem = code - iz * 100u;
    let iy = (rem * 205u) >> 11u;
    let ix = rem - iy * 10u;
    let sx = unpack_span(ix);
    let sy = unpack_span(iy);
    let sz = unpack_span(iz);
    let unit = page.size * 0.25;
    let low = from_eye(F, page.origin) + unit * vec3f(sx.x, sy.x, sz.x);
    let extent = unit * vec3f(sx.y, sy.y, sz.y);
    let hi = low + extent;
    let fx = u32(hi.x <= 0.0);
    let fy = u32(hi.y <= 0.0);
    let fz = u32(hi.z <= 0.0);
    let b = select(v, (v & 4u) | ((v & 1u) << 1u) | ((v >> 1u) & 1u), ((fx ^ fy ^ fz) & 1u) != 0u);
    let flip = vec3f(f32(fx), f32(fy), f32(fz));
    let bit = vec3f(f32(b & 1u), f32((b >> 1u) & 1u), f32((b >> 2u) & 1u));
    let rel = low + extent * abs(flip - bit);
    let z = dot(rel, F.ahead);
    // Moved by the frame's shift as the splats are: in clip space that is the shift times the depth.
    return vec4f((dot(rel, F.right) * F.focal + F.shift.x * z) * 2.0 / F.width, (dot(rel, F.up) * F.focal - F.shift.y * z) * 2.0 / F.height, F.near, z);
}
