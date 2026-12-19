//! uses field
// WHY: for `npm run check` only. At the Earth's radius a 32-bit fraction is good to half a metre. Here the card
// works out where things are, and how high, and the host compares that with the same sums in 64 bits.

struct Case { eye_at : vec3i, eye_x : f32, at : vec3i, eye_y : f32, rest : vec3f, eye_z : f32 }
@group(0) @binding(0) var<storage, read> cases : array<Case>;
@group(0) @binding(1) var<storage, read_write> answers : array<vec4f>;      // from the eye, and altitude

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= arrayLength(&cases)) { return; }
    let c = cases[id.x];
    var f : Frame;
    f.eye_at = c.eye_at;
    f.eye_rest = vec3f(c.eye_x, c.eye_y, c.eye_z);
    f.unit = STEP;
    answers[id.x] = vec4f(from_eye(f, c.at) + c.rest, altitude(Spot(c.at, c.rest)));
}
