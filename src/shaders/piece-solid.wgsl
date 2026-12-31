//! uses field curve forest march
// WHY: a piece that has come loose falls, rolls and comes to rest on the processor (src/world/tumble.ts), but the ground is known only here. So this tells the host how far the nearest rock is, at the points
// of a cube: of the land round the piece while that moves, and once of the piece itself, for what it weighs, where its middle is and what it touches the ground with.

struct Cube {
    low  : vec3f,           // its lowest corner, seen from the eye
    step : f32,             // metres from one point to the next
}
@group(0) @binding(3) var<uniform> C : Cube;
@group(0) @binding(4) var<storage, read_write> answers : array<f32>;
const CUBE = 48u;

const TRUSTS = false;
const TALLEST = 0.0;
const PATIENCE = 1u;
fn exact(leaf: Leaf, p: vec3f) -> vec4f { return coarse(leaf, p); }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let i = id.x + 64u * 64u * id.y;
    if (i >= CUBE * CUBE * CUBE) { return; }
    let p = C.low + C.step * vec3f(vec3u(i % CUBE, (i / CUBE) % CUBE, i / (CUBE * CUBE)));
    let leaf = leaf_at(p);
    if (leaf.edge == 0.0) { answers[i] = 1e9; return; }
    let v = coarse(leaf, p);
    answers[i] = v.w * leaf.edge / 16.0 / max(length(v.xyz), 0.4);
}
