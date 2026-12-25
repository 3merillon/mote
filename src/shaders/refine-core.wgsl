// WHY: shared stateless math for cubic B-spline refinement (`refine.wgsl` and `refine-plain.wgsl`),
// keeping both specialized kernels strictly bit-for-bit identical with zero duplicated formulas.

const ROWS  = 361u;             // of weights in a brick: SIDE * SIDE
const GROUP = 192u;             // threads: 181 make rows, two each
const HALF  = 182u;             // rows per half when HALVES == true (even: zero cross-workgroup seam)
const NEAR  = 4.0;              // cells of the parent: further from the surface no detail will ever matter

const SMOOTH = 18u;
const RUNS = array<vec2u, 7>(vec2u(0u), vec2u(12u, 91u), vec2u(11u, 92u), vec2u(17u, 61u), vec2u(14u, 62u), vec2u(12u, 63u), vec2u(10u, 33u));

struct RefineQueue { x : atomic<u32>, y : u32, z : u32, pad : u32, list : array<u32> }
struct RefineQueueRead { x : u32, y : u32, z : u32, pad : u32, list : array<u32> }

fn middle_of(job: Job) -> vec3i { return corner_of(job.at, job.level) + (1 << (ROOT_BITS - 1u - job.level)); }
fn slipped(y: f32, z: f32) -> f32 { return select(0.0, SLIPS.x, y > 0.06) + select(0.0, SLIPS.y, z > -0.05); }

// A wave along a row of weights. Within a cell of its lattice only x changes, so what the slopes round the row come to is
// worked out once for the cell, at its end before and its end behind: how the wave rises along x there, and the rest. The same
// as `noise` (field.wgsl), summed in another order.
struct Run { before : vec2f, behind : vec2f }
fn fade(t: f32) -> f32 { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }
fn between(run: Run, t: f32) -> f32 {
    return mix(run.before.x * t + run.before.y, run.behind.x * (t - 1.0) + run.behind.y, fade(t));
}
// The four slopes round a row at one end of a cell, weighed by how near each is. `f`: where the row runs between them.
fn across(ways: vec4u, f: vec2f) -> vec2f {
    let n = ways & vec4u(15u);
    let a = select(vec4f(1.0), vec4f(-1.0), (ways & vec4u(16u)) != vec4u(0u));
    let b = select(vec4f(1.0), vec4f(-1.0), (ways & vec4u(32u)) != vec4u(0u));
    let y = vec4f(f.x, f.x - 1.0, f.x, f.x - 1.0);
    let z = vec4f(f.y, f.y, f.y - 1.0, f.y - 1.0);
    let along = select(vec4f(0.0), a, n < vec4u(8u));
    let rest = select(a * y + b * z, b * select(z, y, n < vec4u(4u)), n < vec4u(8u));
    let w = vec2f(fade(f.x), fade(f.y));
    let share = vec4f((1.0 - w.x) * (1.0 - w.y), w.x * (1.0 - w.y), (1.0 - w.x) * w.y, w.x * w.y);
    return vec2f(dot(along, share), dot(rest, share));
}
// Where a place of whole steps lies in the lattice of a wave, as `noise_in` has it.
struct Cell { at : vec3i, t : vec3f }
fn cell_in(at: vec3i, bits: u32, seed: u32) -> Cell {
    let f = vec3f(at & vec3i((1 << bits) - 1)) / f32(1u << bits) + fract(f32(seed) * vec3f(0.618, 0.414, 0.732));
    let whole = floor(f);
    return Cell((at >> vec3u(bits)) + vec3i(whole), f - whole);
}
// Any wave, in a coarse brick: its slopes are asked for on the way. Takes it on to the weight at `at` and gives how far along its
// cell that lies.
struct Walk { run : Run, cell : i32 }
const NOWHERE = -2147483647;
fn run_on(walk: ptr<function, Walk>, at: vec3i, bits: u32, seed: u32) -> f32 {
    let here = cell_in(at, bits, seed);
    if (here.at.x != (*walk).cell) {
        if (here.at.x == (*walk).cell + 1) { (*walk).run.before = (*walk).run.behind; } else { (*walk).run.before = across(ways_at(here.at, seed), here.t.yz); }
        (*walk).run.behind = across(ways_at(here.at + vec3i(1, 0, 0), seed), here.t.yz);
        (*walk).cell = here.at.x;
    }
    return here.t.x;
}
fn ways_at(c: vec3i, seed: u32) -> vec4u {
    return vec4u(slope_of(c, seed), slope_of(c + vec3i(0, 1, 0), seed), slope_of(c + vec3i(0, 0, 1), seed), slope_of(c + vec3i(0, 1, 1), seed));
}

// ---- The special grounds (grounds.wgsl) -----------------------------------------------------------------------------
// Those that may lie in a brick, a bit each. Regions are kilometres wide: its middle says enough.
const MAY_SAND = 1u;            // of the bay
const MAY_LAVA = 2u;
const MAY_CLAY = 4u;
const MAY_CRACK = 8u;
const MAY_RIDGE = 16u;
fn specials_of(job: Job) -> u32 {
    if (!EARTHLIKE || job.level < FIRST_RELIEF) { return 0u; }
    var some = 0u;
    let h = cell_size(job.level);
    let middle = Spot(corner_of(job.at, job.level), vec3f(8.0 * h));
    if (job.level >= 20u && BEACH > 0.0 && all(abs(bay_local(middle)) < vec3f(55.0, 6.0, 55.0) + 16.0 * h)) { some |= MAY_SAND; }
    if (job.level > LAST_RELIEF) { return some; }
    let up = normalize(metres(middle));
    if (region(up, SITE_BASALT) > 0.0) { return some | select(0u, MAY_LAVA, WITH_COLUMNS); }
    if (basin(up) > 0.0) { return some | select(0u, MAY_CLAY, WITH_CLAY && job.level >= 21u); }
    if (WITH_BLOCKS) { some |= MAY_CRACK; }
    if (WITH_WIND && (region(up, SITE_DUNES) > 0.0 || polar(up) > 0.0)) { some |= MAY_RIDGE; }
    return some;
}
// Which of them are left, from the least and the most of `patch_at` and of how rocky it is at the brick's corners.
fn left_of(job: Job, special: u32, least: vec2f, most_: vec2f) -> u32 {
    let most = most_ + 0.25 * (most_ - least);          // a weight lies up to a cell outside the corners
    var left = special;
    if (most.x < -0.10 || most.y < 0.60) { left &= ~MAY_CRACK; }                                                                  // `bedrock_at`
    if (outcrop_at(most.x) <= select(-COLUMN_STEP, 0.05, job.level > 25u)) { left &= ~MAY_LAVA; }
    return left;
}
