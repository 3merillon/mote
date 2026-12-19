// WHY: prices light before it is built (step 6). Rays from a ground of hills and balls towards the sun,
// through a distance volume: one kind stops at whatever it meets, the other adds up leaves on the way.

@group(0) @binding(0) var filled : texture_storage_3d<r16float, write>;
@group(0) @binding(1) var volume : texture_3d<f32>;
@group(0) @binding(2) var smooth_ : sampler;
@group(0) @binding(3) var<storage, read_write> answers : array<u32>;

override CANOPY : u32 = 0u;
const EDGE = 128.0;     // metres across the volume

fn ground(p: vec2f) -> f32 {
    return 20.0 + 6.0 * sin(p.x * 0.11) * cos(p.y * 0.09) + 2.0 * sin(p.x * 0.37 + p.y * 0.29);
}

@compute @workgroup_size(4, 4, 4)
fn fill(@builtin(global_invocation_id) id: vec3u) {
    let p = (vec3f(id) + 0.5) * EDGE / 256.0;
    let above = p.y - ground(p.xz);
    let q = fract(p.xz / 16.0) * 16.0 - 8.0;
    textureStore(filled, id, vec4f(min(above * 0.8, length(vec3f(q.x, above - 3.0, q.y)) - 3.0), 0.0, 0.0, 0.0));
}

@compute @workgroup_size(64)
fn march(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) i: u32) {
    let page = group.y * 256u + group.x;
    let h = hash(page);
    // 64 neighbours start together, as the splats of a page would.
    let at = vec2f(f32(h & 1023u), f32((h >> 10u) & 1023u)) * 0.117 + 4.0 + vec2f(f32(i % 8u), f32(i / 8u)) * 0.06;
    let start = vec3f(at.x, ground(at) + 0.3, at.y);
    let towards = normalize(vec3f(0.6, 0.45, 0.35));
    var t = 0.3;
    var light = 1.0;
    var steps = 0u;
    if (CANOPY == 0u) {
        for (; steps < 48u; steps++) {
            let uv = (start + towards * t) / EDGE;
            if (any(uv > vec3f(1.0)) || any(uv < vec3f(0.0))) { break; }
            let d = textureSampleLevel(volume, smooth_, uv, 0.0).x;
            light = min(light, 8.0 * d / t);
            if (light < 0.005) { break; }
            t += clamp(d * 0.95, 0.25, 8.0);
        }
    } else {
        var leaves = 0.0;
        for (; steps < 32u; steps++) {
            leaves += max(0.0, 1.0 - textureSampleLevel(volume, smooth_, (start + towards * t) / EDGE, 0.0).x);
            t += 0.6 + 0.05 * f32(steps);
        }
        light = exp(-leaves * 0.1);
    }
    answers[page * 64u + i] = u32(clamp(light, 0.0, 1.0) * 255.0) | (steps << 8u);
}
