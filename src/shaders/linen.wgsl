// WHY: every cloth point lives in metres from a fixed patch of the bay.
// Only the origin moves relative to the eye, even during a long flight.
struct Loom {
    origin: vec3f, radius: f32,
    across: vec3f, wind: f32,
    vertical: vec3f, bend: f32,
    along: vec3f, clock: f32,
    start: vec2f, pointer: vec2f,
    press: u32, reach: f32,
    mass: f32, flex: f32, shear: f32, grip: f32,
    stretch: vec2f, damping: f32, capacity: f32,
    soak: f32, drag: f32, drain: f32, bathing: u32,
    dt: f32, wakes: f32, splash: f32, drips: f32,
    fabric: u32, moving: u32, weave: f32, shine: f32,
}
struct Knot {
    p: vec3f, next: u32,
    speed: vec3f, wet: f32, trial: vec3f, uptake: f32,
    predicted: vec3f, depth: f32, plane: vec4f, flow: vec3f,
}

const BALL = vec3f(0.0, 0.33, 0.0);
const PITCH = 0.034;
const PATCHES = 126u;
struct Swatch { p: vec3f, wet: f32, n: vec3f, shade: vec2f }
fn local(v: vec3f) -> vec3f {
    return vec3f(dot(v, L.across), dot(v, L.vertical), dot(v, L.along));
}
fn world(v: vec3f) -> vec3f { return L.across*v.x + L.vertical*v.y + L.along*v.z; }
fn ray_at(uv: vec2f) -> vec3f {
    let d = (uv - 0.5) * vec2f(F.width, F.height) / F.focal;
    return local(F.ahead + d.x * F.right - d.y * F.up);
}
fn ball_hit(eye: vec3f, ray: vec3f) -> f32 {
    let offset = BALL - eye;
    let t = dot(offset, ray);
    let disc = L.radius*L.radius - dot(offset, offset) + t*t;
    if (L.radius <= 0.0 || disc <= 0.0 || t <= 0.0) { return 1e6; }
    return t - sqrt(disc);
}

struct Bead {
    p: vec3f, radius: f32, speed: vec3f, age: f32, drip: u32,
}
struct Tap { rate: atomic<i32>, air: atomic<i32> }
