// WHY: flowers, ferns and bushes among the grass. What each kind is and where it may grow stands in src/world/flora.ts; here is what
// the planter (flora-sow.wgsl) hands to the drawer (flora-draw.wgsl).
struct Kind {
    warm: vec2f, rain: vec2f,
    shade: vec2f, wet: f32, share: f32,
    petal: vec3f, form: u32,
    heart: vec3f, high: f32,
    leaf: vec3f, wide: f32,
    stalks: f32, head: f32, petals: f32, blade: f32,
}
struct Herb {
    root: vec3f, high: f32,
    sun: vec3f, count: f32,             // how many of its parts are drawn: they grow and shrink, one after the other
    sky: vec3f, stands: f32,            // for how many of its kind it stands, one way: 1 close by
    haze: vec3f, identity: u32,
    bend: u32, kind: u32, spare: vec2u,
}
struct HerbDraw { vertices: u32, instances: atomic<u32>, start: u32, first: u32 }
const KINDS = 23u;
const SQUARE = 192u;                    // places along the edge of a ring
const WIDTH = 2u;                       // the smallest ring has one place in each 2 x 2 of the grass's cells: 0.6 m
const RINGS = 7u;                       // each twice as wide as the one before: 54 m, and 3,500 m the last
const MAX_HERBS = 49152u;
const PARTS = vec3u(28u, 12u, 4u);
const CASTS = vec2u(12u, 6u);           // cards of a bush in its shadow: close by, and farther out
const ROOM = vec4u(4096u, 16384u, 28672u, 8192u);      // places in each list: near, middle, far, and those that throw a shadow
const DISC = 0u; const CUP = 1u; const UMBEL = 2u; const SPIKE = 3u; const BALL = 4u; const FERN = 5u; const SHRUB = 6u;

fn list_of(lod: u32) -> u32 { return select(0u, ROOM.x, lod > 0u) + select(0u, ROOM.y, lod > 1u) + select(0u, ROOM.z, lod > 2u); }
