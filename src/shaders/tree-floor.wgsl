//! uses field
// The same planetary height estimate used by the far terrain. Sample the
// supporting ground before any wood is present. Only runs at creation.
@group(0) @binding(0) var<storage,read_write> sites: array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= arrayLength(&sites)) { return; }
    let p = sites[id.x].xy;
    let at = TREE_UP*RADIUS + 1000.0*(p.x*TREE_NORTH+p.y*TREE_EAST);
    let up = normalize(at);
    let relief = relief_at(Spot(vec3i(up*(RADIUS/STEP)),vec3f(0.0)));
    sites[id.x].z = 0.001*land_height(up,relief,64.0) - dot(p,p)/(0.002*RADIUS);
}
