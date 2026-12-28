//! uses field forest
// WHY: for `npm run check` only. Two bricks side by side of one level hold three layers of weights in common, each made by itself.
// Where they are not the same the ground has a step along the line between the two, which nothing covers: one sees through it into
// the hill, however long one waits. Rays through one brick cannot tell, nor can making a field again: both have the same mistake.

struct Pair { a : u32, b : u32, along : u32, node : u32 }       // two fields, and along which way the second follows the first
struct Told { most : f32, first : u32 }                         // the widest step between them in cells, where the ground is near, and at which weight
@group(0) @binding(0) var<storage, read> pairs : array<Pair>;
@group(0) @binding(1) var<storage, read> field : array<u32>;       // halves, two to a word
@group(0) @binding(2) var<storage, read_write> told : array<Told>;
@group(0) @binding(8) var<uniform> F : Frame;       // forest.wgsl asks for it

const NEAR_BY = 3.0;       // cells: only where one of the two has the ground so near does anybody see it

fn weight_of(source: u32, at: vec3u) -> f32 {
    let o = source * STRIDE + at.x + SIDE * (at.y + SIDE * at.z);
    return half_at(field[o >> 1u], o);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= arrayLength(&pairs)) { return; }
    let p = pairs[id.x];
    var r = Told(0.0, 0u);
    for (var i = 0u; i < 361u; i++) {
        let u = i % SIDE;
        let v = i / SIDE;
        for (var k = 0u; k < 3u; k++) {
            var a = vec3u(16u + k, u, v);
            var b = vec3u(k, u, v);
            if (p.along == 1u) { a = a.yxz; b = b.yxz; }
            if (p.along == 2u) { a = a.yzx; b = b.yzx; }
            let one = weight_of(p.a, a);
            let other = weight_of(p.b, b);
            if (min(abs(one), abs(other)) > NEAR_BY) { continue; }
            if (abs(one - other) > r.most) { r = Told(abs(one - other), a.x + SIDE * (a.y + SIDE * a.z)); }
        }
    }
    told[id.x] = r;
}
