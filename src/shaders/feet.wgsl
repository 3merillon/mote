//! uses field curve forest march
// WHY: the ground exists only on the card, so this tells the host where it is: under the eye, and around the
// way it is going, and how high the land is there. The host lays out the same points: see src/world/walker.ts.

// Four numbers for each: a ray down leaves its height, a point its way out and how far. The points' heights lie in the second and third of the rays, and the fourth of the first says how
// far it is straight up from the eye to a roof.
@group(0) @binding(3) var<storage, read_write> answers : array<f32>;

const UNDER = 25u;      // 5 x 5 rays down, a quarter of a metre apart
const ALONG = 39u;      // points along the way, closer together near the eye
const SECONDS = 0.8;    // as far as the eye gets in this time
const BLOCKED = 2000000000.0;  // ray starts in rock that is also solid at eye height, shared with footing.ts
const THROUGH = 3000000000.0;  // a ray down that has met nothing on its way out on the far side of the world: there is a hole right through, shared with footing.ts
const OVER = 8.0;       // metres: a point in rock is told where the open air begins above it, up to here
const ROOF = 600.0;     // metres: no roof is looked for further up
const LEANS = 0.35;     // and a face that leans out by less than this is a wall and no roof: WALL in src/world/approach.ts

// The parent's field is near enough for a foot: what it lacks is a few pixels high.
const TRUSTS = true;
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
    let ray = i < UNDER;
    var at = vec3f(0.0);
    var way = down;
    if (ray) {
        let side = normalize(cross(down, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(down.x) > 0.8)));
        let other = cross(down, side);
        at = F.feet + (side * (f32(i % 5u) - 2.0) + other * (f32(i / 5u) - 2.0)) * 0.25;
    } else {
        // Round the world, as seen from the eye. Written so that no large number is taken from another.
        let nth = f32(i - UNDER);
        let seconds = SECONDS * pow((nth + select(F.phase, 0.0, nth == 0.0)) / f32(ALONG - 1u), 1.5);
        let angle = F.arc * seconds;
        let rise = F.rise * seconds;
        let away = length(F.middle);
        let half_ = sin(0.5 * angle);
        at = -down * (rise * cos(angle) - 2.0 * away * half_ * half_) + F.course * ((away + rise) * sin(angle) + F.straight * seconds);
        way = normalize(F.middle - at);
    }
    // A probe in rock looks down from above it, so a flight can clear
    // a ledge. Keep the signed distance at the original point.
    var lift = 0.0;
    var rock = vec4f(0.0);
    if (!ray) {
        rock = rock_at(at);
        if (rock.w <= 0.0) {
            lift = OVER;
            at -= way * lift;
        }
    }
    // The first grid ray also looks up from the eye. Keep one call site
    // for the marcher, shared by all 64 lanes.
    var high = 1e9;
    for (var turn = 0u; turn < select(1u, 2u, i == 0u); turn++) {
        let up = turn == 1u;
        if (!up && (ray || lift > 0.0) && rock_at(at).w <= 0.0) {
            // A raised grid can touch the roof of a passage. Only report a
            // side obstruction if it reaches eye height. A miss stays 1e9.
            if (ray && rock_at(at - down * dot(at, down)).w <= 0.0) { high = BLOCKED; }
            continue;
        }
        let hit = march(select(at, vec3f(0.0), up), select(way, -down, up), 0.0, select(1e8, ROOF, up), 1.0);
        if (up) { answers[3] = select(hit.t, 1e9, hit.t < 0.0 || dot(hit.n, down) < LEANS); }
        else if (hit.t >= 0.0) { high = -hit.t; }
        else if (hit.t == SKY.t) { high = THROUGH; }
    }
    if (ray) { answers[i * 4u] = high; return; }
    answers[i * 4u] = rock.x;
    answers[i * 4u + 1u] = rock.y;
    answers[i * 4u + 2u] = rock.z;
    answers[i * 4u + 3u] = rock.w;
    let k = i - UNDER;
    answers[(k % UNDER) * 4u + 1u + k / UNDER] = select(high + lift, 1e9, high > 1e8);
}
