//! uses chart
// WHY: makes a finished sun chart ready to be looked up: as a depth picture, which the card can compare and blend
// four texels at a time, and as tiles that know their highest and lowest place. Most pixels learn from one look
// at a tile that nothing is in the way, or that everything is.

@group(0) @binding(0) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(1) var<storage, read> heights : array<u32>;
@group(0) @binding(2) var<storage, read_write> rough : array<u32>;          // highest and lowest of a tile alone
@group(0) @binding(3) var tiles : texture_storage_2d_array<rgba16unorm, write>;
@group(0) @binding(4) var<storage, read> due : array<u32, 8>;               // which charts

const TILES = SUN_SIZE / TILE;

@vertex
fn corner(@builtin(vertex_index) v: u32, @builtin(instance_index) which: u32) -> Corner {
    return Corner(vec4f(f32((v << 1u) & 2u) * 2.0 - 1.0, 1.0 - f32(v & 2u) * 2.0, 0.0, 1.0), which);
}
struct Corner { @builtin(position) at : vec4f, @location(0) @interpolate(flat) which : u32 }
@fragment
fn depth(in: Corner) -> @builtin(frag_depth) f32 {
    let p = vec2u(in.at.xy);
    return f32(heights[charts[in.which].room + p.y * SUN_SIZE + p.x]) / 4294967040.0;
}

@compute @workgroup_size(8, 8)
fn each(@builtin(global_invocation_id) id: vec3u) {
    let room = charts[due[id.z]].room;
    var high = 0u;
    var low = 0xffffffffu;
    for (var k = 0u; k < TILE * TILE; k++) {
        let h = heights[room + (id.y * TILE + k / TILE) * SUN_SIZE + id.x * TILE + k % TILE];
        high = max(high, h);
        low = min(low, h);
    }
    rough[(id.z * TILES + id.y) * TILES + id.x] = (min(0xffffu, (high >> 16u) + u32(high > 0u)) << 16u) | (low >> 16u);
}

@compute @workgroup_size(8, 8)
fn spread(@builtin(global_invocation_id) id: vec3u) {
    var high = 0u;
    var low = 0xffffu;
    for (var k = 0; k < 9; k++) {
        let q = vec2i(id.xy) + vec2i(k % 3, k / 3) - 1;
        if (any(q < vec2i(0)) || any(q >= vec2i(i32(TILES)))) { low = 0u; continue; }
        let w = rough[(id.z * TILES + u32(q.y)) * TILES + u32(q.x)];
        high = max(high, w >> 16u);
        low = min(low, w & 0xffffu);
    }
    let own = rough[(id.z * TILES + id.y) * TILES + id.x];
    // Exact 16-bit unorm bounds matching depth16unorm 1:1 (zero padding, zero precision loss).
    textureStore(tiles, id.xy, due[id.z], vec4f(f32(high), f32(low), f32(own >> 16u), f32(own & 0xffffu)) / 65535.0);
}
