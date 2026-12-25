// WHY: the active parcel range, texture and queries must share one bank
// frame. Texture axes are across, along and up. Distances are metres.
const SOLID_STEP = 0.125;
const SOLID_BASE = -1.5;
const MAX_SPEED = 4.5;
const MAX_PUSH = 0.035;
fn solid_origin(f: Frame) -> vec3f { return vec3f(f.deposit.xy,SOLID_BASE); }
fn solid_grid(f: Frame,p: vec3f) -> vec3f { return (p.xzy-solid_origin(f))/SOLID_STEP; }

struct Parcel {
    at: vec3f, age: f32,
    velocity: vec3f, density: f32,
}
struct ViewStream { header:vec4u, parcels:array<Parcel> }
