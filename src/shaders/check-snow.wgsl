//! uses field snow-waves snow snow-far
// WHY: sample the colour of the same alpine ground over a range of heights. Each row is 100 m higher.
// Compare the fine and distant views on level ground, and check an upright face alongside them.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read_write> answers : array<f32>;
@group(0) @binding(2) var<uniform> mountain : vec4f;

const SPOTS = 1024u;
const ROWS = 48u;

@compute @workgroup_size(64)
fn shares(@builtin(global_invocation_id) id: vec3u) {
    let up = normalize(mountain.xyz);
    let e = beside(up);
    let at = up * RADIUS + e[0] * (12000.0 * unit(hash(2u * id.x))) + e[1] * (12000.0 * unit(hash(2u * id.x + 1u)));
    let s = Spot(vec3i(floor(at / STEP)), vec3f(0.0));
    let high = 400.0 + 100.0 * f32(id.y);
    if (id.z == 3u) {
        // A hard seasonal threshold can be invisible in the mean cover of a whole mountain.
        let a = snow_over(s, up, up, 0.4, high, 512.0, 512.0, up).white;
        let b = snow_over(s, up, up, 0.4, high + 2.0, 512.0, 512.0, up).white;
        answers[(id.z * ROWS + id.y) * SPOTS + id.x] = abs(a - b);
        return;
    }
    let width = select(0.05, 60.0, id.z == 1u);
    let n = select(up, e[0], id.z == 2u);
    answers[(id.z * ROWS + id.y) * SPOTS + id.x] = snow_over(s, up, n, 0.4, high, width, width, n).white;
}
