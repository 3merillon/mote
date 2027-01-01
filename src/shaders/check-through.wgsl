//! uses field edits curve forest stones
// WHY: for `npm run check` only. Where two bricks do not agree on what is left of a rock, the rock stands open, and one looks into it and on to whatever lies behind. No picture says that this is wrong, and the exact one
// (check-exact.wgsl) knows nothing of what was dug. The bricks do: a ray that goes through a place which its brick calls solid, cells deep, has gone through a hole. Whether the brick is right is not asked here.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read> field : array<u32>;
@group(0) @binding(3) var picture : texture_2d<f32>;
@group(0) @binding(4) var<storage, read_write> tally : Tally;
@group(0) @binding(5) var<storage, read> stock : array<Stock>;
@group(0) @binding(6) var<uniform> Q : vec4f;            // the light's fourth number is this for a splat one metre off; for `rocks`, how far off, and of what radius at least

const PLACES = 8192u;
struct Tally { asked : atomic<u32>, holes : atomic<u32>, worst : atomic<u32>, sky : atomic<u32>, marks : array<vec4f, PLACES> }     // `worst` in millimetres

const SURE = 1.8;           // cells of the brick whose field is asked: the finer ones move the ground, and by less than that
const STEPS = 700u;

struct Told { value : f32, cell : f32 }     // cells, below zero in the ground, and how large they are. No cell: nobody knows
fn told_at(rel: vec3f) -> Told {
    let spot = F.eye_at + vec3i(round((rel + F.eye_rest) / F.unit));
    let r = (spot >> vec3u(ROOT_BITS)) - ROOT_LOW;
    var best = NONE;
    if (any(r < vec3i(0)) || any(r >= ROOTS)) { return Told(0.0, 0.0); }
    var e = u32(r.x + ROOTS.x * (r.y + ROOTS.y * r.z));
    for (var level = 0u; level < DEEPEST; level++) {
        if ((nodes[e].state & BUILT) == 0u) { break; }
        // Where a shape begins at a brick that has no field nobody says what is there: the field above it knows nothing of that one.
        if (nodes[e].field != NONE) { best = e; } else if ((nodes[e].state & BEGUN) != 0u) { best = NONE; }
        if (nodes[e].kids == NONE) { break; }
        let o = (spot >> vec3u(ROOT_BITS - 1u - level)) & vec3i(1);
        e = nodes[e].kids * 8u + u32(o.x | (o.y << 1u) | (o.z << 2u));
    }
    if (best == NONE) { return Told(0.0, 0.0); }
    let n = nodes[best];
    let h = cell_size(n.level);
    return Told(surface_off(curve_at(n.field * STRIDE, clamp((rel - from_eye(F, corner_of(n.at, n.level))) / h, vec3f(0.0), vec3f(15.999)))), h);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let p = id.xy;          // every pixel: a crack is one wide
    if (any(vec2f(p) >= vec2f(F.width, F.height))) { return; }
    let at = (vec2f(p) + 0.5 - axis_of(F)) / F.focal;     // as the frame was drawn, a part of a pixel aside
    let ray = F.ahead + F.right * at.x - F.up * at.y;
    let long = length(ray);
    let near = textureLoad(picture, p, 0).w;
    let met = select(1e9, Q.x / near, near > 0.0);
    let last = min(met * 0.98 - 0.01, Q.y);
    var t = 0.02;
    var known = false;
    for (var k = 0u; k < STEPS && t < last; k++) {
        let told = told_at(ray * t);
        if (told.cell == 0.0) { t += 0.02 * t + 0.01; continue; }
        known = true;
        let off = (told.value + SURE) * told.cell;
        if (off < 0.0) {
            if (k == 0u) { return; }        // the eye itself is in the ground
            let i = atomicAdd(&tally.holes, 1u);
            atomicMax(&tally.worst, u32(1000.0 * min(met - t, 1e6)));
            if (near <= 0.0) { atomicAdd(&tally.sky, 1u); }
            if (i < PLACES) { tally.marks[i] = vec4f(vec2f(p), t, met); }
            break;
        }
        t += max(0.5 * off, 0.35 * told.cell) / long;
    }
    if (known) { atomicAdd(&tally.asked, 1u); }
}

// The stones that stand round the eye, for whoever wants to dig at one: where each lies from the eye, and its radius, in `marks`.
@compute @workgroup_size(64)
fn rocks(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x;
    if (e >= arrayLength(&nodes)) { return; }
    let n = nodes[e];
    if ((n.state & BUILT) == 0u || n.kids == NONE) { return; }
    let size = n.level + 1u;
    let h = cell_size(size);
    if (h * MOST_R < Q.y || length(from_eye(F, corner_of(n.at, n.level))) > Q.x + 32.0 * h) { return; }
    let there = stock[n.kids].there;
    var k = 0u;
    for (var i = 0u; i < 64u && k < ON_IT; i++) {
        if ((there[i >> 5u] & (1u << (i & 31u))) == 0u) { continue; }
        let s = stock[n.kids].stands[k];
        k++;
        let c = n.at * 4 + vec3i(vec3u(i & 3u, (i >> 2u) & 3u, i >> 4u));
        let at = from_eye(F, c << vec3u(ROOT_BITS - 1u - size)) + s.at * h;
        if (s.r * h < Q.y || length(at) > Q.x) { continue; }
        let j = atomicAdd(&tally.holes, 1u);
        if (j < PLACES) { tally.marks[j] = vec4f(at, s.r * h); }
    }
}
