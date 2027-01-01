//! uses field edits forest stones layers ruins wood firm fossil
// WHY: each level works out anew where the wood of the World Tree is, and a finer one is asked only where the level above it has the face near enough (`WOOD_MOVES`, wood.wgsl). Where it moves further than that a limb is cut off
// straight at the edge of a brick. So here places close to the limbs are asked at all levels one after the other: how far from its own face does a level have a place where some finer one has the face on its other side?

@group(0) @binding(1) var<storage, read_write> tally : array<Seen, 14>;      // for each level
@group(0) @binding(2) var<uniform> LAND : vec4f;                            // x, y: how far land is given bricks, in and out (`BAND`, `STANDS`, emit.wgsl)
@group(0) @binding(3) var<storage, read> lists : array<List>;               // forest.wgsl and edits.wgsl name these two. Not asked for here
@group(0) @binding(5) var<uniform> F : Frame;
struct Seen { asked : atomic<u32>, crossed : atomic<u32>, beyond : atomic<u32>, in_ : atomic<u32>, out : atomic<u32> }

const GROUP = 64u;              // threads (fossil.wgsl)
const LOW_LEVEL = 5u;
const AROUND = 9.0;             // cells of the level it is thrown for: as thick is the layer round a limb's face that places are thrown into
const TURNS = 4u;
var<private> dice_ : u32;
fn throw_() -> f32 { dice_ = hash(dice_); return unit(dice_); }

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
    // All limbs, and not only those close to one brick.
    for (var i = lane; i < 512u; i += 64u) {
        if (fossil.limbs[i].a.w < 0.0) { atomicOr(&limbs_here[i >> 5u], 1u << (i & 31u)); atomicOr(&limbs_here[16], 1u << (i >> 5u)); }
    }
    workgroupBarrier();
    dice_ = hash((group.x * 64u + lane) * 7919u + 77u);
    for (var turn = 0u; turn < TURNS; turn++) {
        let limb = fossil.limbs[u32(throw_() * 511.99)];
        if (limb.a.w <= 0.0) { continue; }
        let t = throw_();
        let way = normalize(vec3f(throw_(), throw_(), throw_()) - 0.5 + 1e-5);
        let size = cell_size(LOW_LEVEL + u32(throw_() * (f32(WOOD_TO - LOW_LEVEL) + 0.99))) * 0.001;
        let middle = mix(limb.a.xyz, limb.b.xyz, t) + way * max(0.0, mix(limb.a.w, limb.b.w, t) + (throw_() - 0.5) * AROUND * size);
        let point = middle - vec3f(0.86, 0.39, 0.85) * sin(0.24 * middle.yzx + 0.17 * middle.zxy);        // as the wood winds (fossil.wgsl)
        if (point.y < 0.5) { continue; }
        let at = TREE_ORIGIN + vec3i(round(vec3f(point.y, point.x, point.z) * 1000.0 / STEP));
        var air = -1e9;         // the most air and the most rock that any finer level has here
        var rock = 1e9;
        for (var level = WOOD_TO; level >= LOW_LEVEL; level--) {
            let v = fallen_limb(at, level, old_tree(at, level, clamp(altitude(Spot(at, vec3f(0.0))) / cell_size(level), -4.0, 4.0)));
            let allowed = max(LAND.xy, WOOD_MOVES[level]);
            atomicAdd(&tally[level].asked, 1u);
            if (v < 0.0 && air > 0.0) {
                atomicAdd(&tally[level].crossed, 1u);
                atomicMax(&tally[level].in_, u32(-1000.0 * v));
                if (-v > allowed.x) { atomicAdd(&tally[level].beyond, 1u); }
            }
            if (v >= 0.0 && rock < 0.0) {
                atomicAdd(&tally[level].crossed, 1u);
                atomicMax(&tally[level].out, u32(1000.0 * v));
                if (v > allowed.y) { atomicAdd(&tally[level].beyond, 1u); }
            }
            air = max(air, v);
            rock = min(rock, v);
        }
    }
}
