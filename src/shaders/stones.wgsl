// WHY: stones of every size, from boulders to grit, by one rule. Stones come in classes, one for each level
// of bricks, and a class is scattered on a grid of its own: a place, a size, a lean and a tint for each grid
// cell, worked out from the cell's numbers alone. So every brick that meets a stone finds the same stone.
//
// A class first shows at its own level, where its stones are about two cells in radius, half sunk. For three
// levels it is a true shape beside the ground. Then the ground swallows it (refine.wgsl), and from there on it
// gets finer detail like any other ground. Classes too small to show are still seen as a tint: see `skin`.

const BIGGEST  = 17u;           // radius up to 5 m
const SMALLEST = 28u;           // radius from 1.3 mm
const SWALLOWED = 3u;           // levels after its own at which the ground takes a class in
const APART    = 8;             // grid, in cells of the class's own level: four places along a brick of the level before
const LEAST_R  = 1.4;           // radius, in the same cells
const MOST_R   = 3.0;
const STAND    = 1.9;           // cells a new stone may stand out of the ground at most
const HIGHEST  = 8.0 * STAND;   // and one just before the ground swallows it, three levels later
const ROOM_    = 80u;           // stones in a list
const ROOM_FAR = 36u;           // of these, for large ones
const PERCHED  = 0.15;          // of the stones that would lie on a larger one, this share does
const COVERS   = 0.16;          // of the ground, if every place of one class is taken

const SHARD    = -4.4;          // a power below this: a broken stone with sharp edges

struct Stone {                  // lengths in cells of the brick, measured from its corner
    at    : vec3f,
    bound : f32,                // no part is further from `at`
    x     : vec3f,              // three rows that turn the stone into a ball of radius 1
    power : f32,                // 2: round. 4: a block with rounded edges
    y     : vec3f,
    tint  : f32,
    z     : vec3f,
    size  : u32,                // its class
}
struct List {                   // of one brick being made: the job that makes it, and the stones that touch it
    job   : Job,
    near  : u32,                // from the front: stones that still have a shape of their own
    far   : u32,                // from the back: larger ones, long part of the ground, kept for their colour
    lost  : u32,
    swallow : u32,              // first near stone becoming ground, or near if none
    corners : array<vec2f, 8>,  // relief and rockiness
    kinds : array<vec4f, 8>,    // rock kind and long folds
    patches : array<f32, 8>,    // `patch_at`, from PATCH_SMOOTH on
    stones : array<Stone, ROOM_>,
}

// Distance to a stone in cells, and the way out.
fn stone_at(s: Stone, p: vec3f) -> vec4f {
    let d = p - s.at;
    let q = vec3f(dot(s.x, d), dot(s.y, d), dot(s.z, d));
    let a = max(abs(q), vec3f(1e-3));
    let w = pow(a, vec3f(abs(s.power) - 1.0));
    let sum = dot(w, a);
    let k = pow(sum, 1.0 / abs(s.power));
    let g = w * select(vec3f(-1.0), vec3f(1.0), q >= vec3f(0.0)) * (k / sum);
    let out = s.x * g.x + s.y * g.y + s.z * g.z;
    let l = length(out);
    var r = vec4f(out / l, (k - 1.0) / l);
    if (s.power < 0.0) {
        // Intersect two skew planes with the rounded core. Blend the
        // gradients over a narrow bevel, in the same units as the field.
        let seed = fract(s.tint*19.37);
        // Fresh rubble is cut deeper, at every size, and keeps its edges.
        let shard = s.power < SHARD;
        let cut = select(OUTCROPS*(1.0-smoothstep(20.0,24.0,f32(s.size))), 1.35, shard);
        let bevel = s.bound*select(0.074, 0.030, shard);
        for (var i=0u; i<2u; i++) {
            // Chosen, not looked up: an array that a loop walks through lies in slow memory.
            let v = select(vec3f(-0.33,0.73,0.62),vec3f(0.81,0.39-seed,0.59),i==0u);
            let normal = v.x*s.x+v.y*s.y+v.z*s.z;
            let lip = mix(1.65,0.68+0.24*fract(seed+0.57*f32(i)),cut);
            let face = vec4f(normal,dot(q,v)-lip)/length(normal);
            let t = clamp(0.5+0.5*(face.w-r.w)/bevel,0.0,1.0);
            r = mix(r,face,t);
            r.w += bevel*t*(1.0-t);
        }
    }
    return r;
}

// How sharply a stone bends at a point of its surface, 1 / radius in cells: the sharper of its two ways.
fn stone_bend_n(s: Stone, p: vec3f, n: vec3f) -> f32 {
    let side = beside(n);
    let step = 0.12 * s.bound;
    let a = dot(stone_at(s, p + side[0] * step).xyz - n, side[0]);
    let b = dot(stone_at(s, p + side[1] * step).xyz - n, side[1]);
    return clamp(max(a, b) / step, 0.0, 1.0);
}
fn stone_bend(s: Stone, p: vec3f) -> f32 { return stone_bend_n(s, p, stone_at(s, p).xyz); }

// How many of the places of a class are taken, by the kind of ground. Moss hides small ones, snow all but the largest.
// `loose`: how much of the ground is broken shingle, and how much is clay, which has few.
fn stone_share(size: u32, rock: f32, sand: f32, snow: f32, beach: f32, loose: vec2f) -> f32 {
    let i = f32(size);
    let common_ = smoothstep(14.5, 24.0, i);
    let white = smoothstep(0.80, 1.05, snow);
    let green = mix(0.30 * (1.0 - smoothstep(24.5, 27.5, i)), 0.75, rock);
    let ordinary = mix(mix(green, 0.22, sand), 0.35 * (1.0 - smoothstep(19.5, 22.5, i)), white);
    // Leave the headlands. A few scattered grains and small pebbles break up the sand.
    let grit = 0.004 + 0.09*smoothstep(24.0,28.0,i);
    let plain = common_ * mix(ordinary, grit, beach*smoothstep(18.0,20.0,i));
    return mix(plain, 0.92, loose.x * smoothstep(19.5, 22.5, i)) * (1.0 - 0.93 * loose.y);
}
// Stones lie in patches.
const PATCH_BITS = ROOT_BITS + 2u;
fn stone_patch(s: Spot, size: u32) -> f32 {        // in waves of 64 of its cells
    return clamp(1.0 + 1.6 * noise_in(s, PATCH_BITS - size, 400u + size), 0.0, 2.0);
}
