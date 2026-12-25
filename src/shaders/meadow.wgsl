// WHY: compact visible tufts drawn from nested world-anchored rings out to the
// visible horizon. Each outer ring doubles cell spacing and radius so distant
// hillsides keep real grass volume, while only the inner ring remembers footsteps.
// Light that has come through a leaf or a blade has lost most of its blue.
const THROUGH = vec3f(1.13, 1.03, 0.42);
struct Meadow {
    up: vec3f, altitude: f32,
    side: vec3f, seed: u32,
    forward: vec3f, lake: f32,
    dx: vec3f, reed: f32,
    dz: vec3f, cold: f32,
    cell: vec2u, rest: vec2f,
    time: f32, wind: f32, density: f32, height: f32,
    foot: f32, moving: u32, reach: f32, season: f32,
    flowers: f32, brush: f32,           // how many plants, and how far out there are bushes, metres
}
struct Tuft {
    base: vec3f, height: f32,
    light: vec3f, count: f32,
    haze: vec3f, identity: u32,
    bend: u32, slope: u32, traits: u32, extra: u32,
}
struct TuftDraw { vertices: u32, instances: atomic<u32>, start: u32, first: u32 }
const PLOT = 512u;
const RING = 256u;
const TRAIL = 256u;
const MAX_TUFTS = 262144u;
const CAP0 = 16384u;
const CAP1 = 49152u;
const CAP2 = 131072u;
const CAP3 = 131072u;
const CAP4 = 65536u;
const LIST_OFF = array(0u, CAP0, CAP0 + CAP1, CAP0 + CAP1 + CAP2, CAP0 + CAP1 + CAP2 + CAP3);
const LIST_CAP = array(CAP0, CAP1, CAP2, CAP3, CAP4);
const LIST_TOTAL = CAP0 + CAP1 + CAP2 + CAP3 + CAP4;
const LEAVES = array(48u, 12u, 4u, 3u);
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
