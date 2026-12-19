//! uses field forest stones march
// WHY: the ground exists only on the card, so this tells the host where it is: under the eye, and around the
// way it is going. The host lays out the same points: see src/world/walker.ts.

@group(0) @binding(3) var<storage, read_write> answers : array<vec4f>;

const UNDER = 25u;      // 5 x 5 rays down, a quarter of a metre apart
const ALONG = 39u;      // points along the way, closer together near the eye
const SECONDS = 0.8;    // as far as the eye gets in this time

// The parent's field is near enough for a foot: what it lacks is a few pixels high.
const TALLEST = 0.0;
const PATIENCE = 700u;
fn exact(leaf: Leaf, p: vec3f) -> vec4f { return coarse(leaf, p); }

// How far the nearest rock is, below zero inside it, and the way out. The field grows about as fast as the
// distance does; where it grows slower or faster its slope says so.
fn rock_at(p: vec3f) -> vec4f {
    let leaf = leaf_at(p);
    let world = p - F.middle;
    if (leaf.edge == 0.0) { return vec4f(normalize(world), base_height(world)); }
    let v = exact(leaf, p);
    let steep = max(length(v.xyz), 1e-3);
    return vec4f(v.xyz / steep, v.w * leaf.edge / 16.0 / max(steep, 0.4));
}

@compute @workgroup_size(64)
fn main(@builtin(local_invocation_index) i: u32) {
    let down = F.down;
    if (i < UNDER) {
        let side = normalize(cross(down, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(down.x) > 0.8)));
        let other = cross(down, side);
        let at = F.feet + (side * (f32(i % 5u) - 2.0) + other * (f32(i / 5u) - 2.0)) * 0.25;
        // The answer is the height of the ground above the ray's start, so it is below zero over open ground. A
        // ray that starts in rock knows nothing: what is above may be an arch, and no place to stand.
        var height = 1e9;
        if (rock_at(at).w > 0.0) {
            let hit = march(at, down, 0.0, 1e8, 1.0);
            height = select(1e9, -hit.t, hit.t >= 0.0);
        }
        answers[i] = vec4f(height, 0.0, 0.0, 0.0);
        return;
    }
    // Round the world, as seen from the eye. Written so that no large number is taken from another.
    let seconds = SECONDS * pow(f32(i - UNDER) / f32(ALONG - 1u), 1.5);
    let angle = F.arc * seconds;
    let rise = F.rise * seconds;
    let away = length(F.middle);
    let half_ = sin(0.5 * angle);
    answers[i] = rock_at(-down * (rise * cos(angle) - 2.0 * away * half_ * half_) + F.course * ((away + rise) * sin(angle)));
}
