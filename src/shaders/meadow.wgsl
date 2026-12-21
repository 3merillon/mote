// WHY: one permanent address per tuft. Only its place in the draw list changes
// with the camera. The low numbered leaves cover the whole tuft at any distance.
struct Meadow {
    up: vec3f, altitude: f32,
    side: vec3f, seed: u32,
    forward: vec3f, lake: f32,
    dx: vec3f, reed: f32,
    dz: vec3f, cold: f32,
    cell: vec2u, rest: vec2f,
    time: f32, wind: f32, density: f32, height: f32,
    foot: f32, moving: u32, reach: f32, season: f32,
}
struct Tuft {
    base: vec3f, height: f32,
    bend: vec2f, count: f32, straw: f32,
    light: vec3f, pressed: f32,
    slope: vec2f, sun: f32, identity: u32,
}
struct TuftDraw { vertices: u32, instances: atomic<u32>, start: u32, first: u32 }
const PLOT = 512u;
const BAND = 208u;
const CELLS_PER_PLOT = PLOT * PLOT + 2u * BAND * BAND;
const LEAVES = array(48u, 12u, 3u);
@group(0) @binding(3) var<uniform> grass: Meadow;

fn grass_vector(p: vec3f) -> vec3f {
    return p.x*grass.side + p.y*grass.up + p.z*grass.forward;
}
fn grass_local(p: vec3f) -> vec3f {
    return vec3f(dot(p,grass.side),dot(p,grass.up),dot(p,grass.forward));
}
fn identity_of(cell: vec2u) -> u32 {
    return hash2(cell.x,cell.y^grass.seed);
}

// On a lake shore only the first few metres of bank stay wet enough
// for reeds. The stem and the seed head share the same root height.
fn reed_cover(high: f32) -> f32 {
    return grass.reed*(1.0-smoothstep(0.74,2.15,high));
}
