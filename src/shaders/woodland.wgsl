// WHY: the same tree and the same moving branches must draw both the crown
// and its shadow. Keep one list for each level of detail in each view.
struct Woodland {
    up: vec3f, altitude: f32,
    side: vec3f, seed: u32,
    forward: vec3f, density: f32,
    dx: vec3f, time: f32,
    dz: vec3f, wind: f32,
    cell: vec2u, rest: vec2f,
    counts: vec3u, reach: f32,
    autumn: f32, moving: u32, dt: f32, body: f32,
    sunRight: vec3f, sunUp: vec3f,
    snap0: vec2f, snap1: vec2f, snap2: vec2f,
    response: f32, grain: f32, frame: u32, shade: f32,
    far: f32,           // how far out there are trees, metres
    crowns: f32,        // where the last crown gives way to its picture: far.wgsl
    glow: f32, sheen: f32,      // of leaves: light come through them, light off their wax
    woodCounts: vec3u, _padW: u32,
    leafCounts: vec3u, _padL: u32,
}
struct Tree {
    root: vec3f, size: f32,
    turn: vec2f, sway: f32, model: u32,
    sky: vec3f, tint: f32,
    sun: vec3f, fades: u32,        // how much of it stands: for its shadow, and of its crown before the picture of it takes over
}
struct TreeDraw { vertices: u32, instances: atomic<u32>, start: u32, first: u32 }
const GROVE = 384u;
const SPAN = 56.0;
fn light_xy(p: vec3f) -> vec2f {
    return vec2f(dot(p,wood.sunRight),dot(p,wood.sunUp));
}
// Where a place lies in one of the three maps of shadows.
fn light_space(p: vec3f, layer: u32) -> vec3f {
    let shift = select(select(wood.snap0, wood.snap1, layer == 1u), wood.snap2, layer == 2u);
    let scale = f32(1u << (2u * layer));
    return vec3f((light_xy(p) + shift) / (SPAN * scale), 0.5 - dot(p, F.sun) / (256.0 * scale));
}
const DRIFT = vec3f(-0.36,0.83,0.41);

fn crown_lod(d: f32) -> f32 {
    return smoothstep(22.0,34.0,d)+smoothstep(84.0,128.0,d);
}
@group(0) @binding(3) var<uniform> wood: Woodland;

struct Lever { a: vec4f, b: vec4f }
struct Spring { shift: vec3f, seed: u32, velocity: vec3f, frame: u32, pivot: vec3f, reach: f32 }
const RING = 8u;
const HINGES = 75u;
fn slot_for(key: u32) -> u32 {
    let cell = (wood.cell+vec2u(key%GROVE,key/GROVE)-GROVE/2u)%vec2u(RING);
    return (cell.x+RING*cell.y)*HINGES;
}
// Trees go one by one, each at a distance of its own.
fn left_at(d: f32, reach: f32, dice: f32) -> f32 {
    let limit = reach*(0.67+0.33*dice);
    return 1.0-smoothstep(0.87*limit,limit,d);
}
fn breeze() -> vec3f {
    let wind = DRIFT-wood.up*dot(DRIFT,wood.up);
    return wind/max(length(wind),0.001);
}

fn bend(tree: Tree, p: vec3f) -> vec3f {
    let xz = mat2x2f(tree.turn,vec2f(-tree.turn.y,tree.turn.x))*p.xz;
    let wind = tree.sway*max(0.0,p.y)*max(0.0,p.y)*0.009;
    return tree.root+tree.size*(wood.side*xz.x+wood.forward*xz.y+wood.up*p.y+breeze()*wind);
}

