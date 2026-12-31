//! uses sun-map
// WHY: takes the tiles that were drawn into the store, where the shading reads four texels at a time. Beside each it lays a picture of an eighth of its width: how far towards the sun anything reaches there, and how far
// everything does. Most places have nothing over them, or are covered from edge to edge, and one look at that says so.
//
// Splats leave a gap here and there on a level where they are a texel apart. One texel of light in the crust of a world is a faint disc of it in the cave below. So a texel whose four neighbours all lie much nearer to
// the sun is taken for as near as the lowest of them.

@group(0) @binding(0) var<storage, read_write> depth : array<u32>;
@group(0) @binding(1) var<storage, read_write> jobs : array<SunJob>;
@group(0) @binding(2) var store : texture_storage_2d_array<r16uint, write>;
@group(0) @binding(3) var roofs : texture_storage_2d_array<r32uint, write>;       // the highest there, and in the upper half the lowest

@compute @workgroup_size(256)
fn wipe(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
    if (jobs[group.y].level != NO_JOB) { depth[(group.y * 64u + group.x) * 256u + lane] = 0u; }
}

const GAP  = 64u;       // eighths of a texel
const BED  = 18;        // texels along an edge of what a group looks at
const BEYOND = 0xffffffffu;
var<workgroup> bed : array<u32, BED * BED>;
var<workgroup> top : atomic<u32>;
var<workgroup> deep : atomic<u32>;      // how far below the largest number there is the lowest lies

fn closed(i: u32) -> u32 {
    let round_ = min(min(bed[i - 1u], bed[i + 1u]), min(bed[i - u32(BED)], bed[i + u32(BED)]));
    return select(bed[i], round_, round_ != BEYOND && bed[i] != BEYOND && round_ > bed[i] + GAP);
}

// A group has eight by eight texels, and looks at the sixteen by sixteen round them for the highest and the lowest: whoever asks there looks no further than SUN_RIM. One more all round tells it what is a gap.
@compute @workgroup_size(8, 8)
fn lay(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_id) lane: vec3u, @builtin(local_invocation_index) number: u32) {
    let job = group.y;
    let real = jobs[job].level != NO_JOB;
    let block = vec2u(group.x & 15u, group.x >> 4u);
    let slot = jobs[job].slot;
    let corner = vec2u(slot % SUN_ACROSS, (slot / SUN_ACROSS) % SUN_ACROSS);
    let layer = slot / (SUN_ACROSS * SUN_ACROSS);
    for (var i = number; i < u32(BED * BED); i += 64u) {
        let q = vec2i(block * 8u) - 5 + vec2i(vec2u(i % u32(BED), i / u32(BED)));
        var high = BEYOND;
        if (all(q >= vec2i(0)) && all(q < vec2i(SUN_ROOM))) { high = depth[job * u32(SUN_ROOM * SUN_ROOM) + u32(q.y * SUN_ROOM + q.x)] & (SUN_WITHIN - 1u); }
        bed[i] = high;
    }
    workgroupBarrier();
    if (real) { textureStore(store, corner * u32(SUN_ROOM) + block * 8u + lane.xy, layer, vec4u(closed((lane.y + 5u) * u32(BED) + lane.x + 5u), 0u, 0u, 0u)); }
    var most = 0u;
    var least = 65535u;
    for (var k = 0u; k < 4u; k++) {
        let high = closed((lane.y + 1u + 8u * (k >> 1u)) * u32(BED) + lane.x + 1u + 8u * (k & 1u));
        if (high == BEYOND) { continue; }
        most = max(most, high);
        least = min(least, high);
    }
    atomicMax(&top, most);
    atomicMax(&deep, 65535u - least);
    workgroupBarrier();
    if (real && number == 0u) {
        let high = atomicLoad(&top);
        textureStore(roofs, corner * 16u + block, layer, vec4u(high | ((65535u - atomicLoad(&deep)) << 16u), 0u, 0u, 0u));
        atomicMax(&jobs[job].top, high);
    }
}
