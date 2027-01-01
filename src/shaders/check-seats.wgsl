//! uses field edits forest stones rock-levels blocks bands rocks stone-form
// WHY: for `npm run check` only (src/check/seats.ts). A stone is set on the ground as it is one level before its own, and seven levels later the ground there is finished: broken, cut along its beds, strewn
// with pieces. Whether the stone still sits on it is asked of the finished ground and not of the rule that set it down: here every stone near the eye says where its lower side is, and the check
// asks the bricks as drawn how far those places are from anything solid.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read> stock : array<Stock>;
@group(0) @binding(3) var<uniform> R : Rocks;
@group(0) @binding(4) var<uniform> asked : vec4f;      // how far from the eye, metres; how far each stone is lifted, in its own radius; its smallest radius, metres; 1 for its upper side instead of its lower one
@group(0) @binding(5) var<storage, read_write> told : Told;
struct Told { count : atomic<u32>, a : u32, b : u32, c : u32, seats : array<Seat> }
struct Seat { middle : vec4f, foot : vec4f, places : array<vec4f, PLACES> }     // as seen from the eye, metres; its radius; its class. Then the way down from its foot
const PLACES = 13u;             // just outside its lower side: one below it, and two rings of six
const JUST_OUT = 0.10;          // of its radius

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let f = id.x;
    if (8u * f >= arrayLength(&nodes)) { return; }
    let above = nodes[8u * f].parent;
    if (above == NONE || nodes[above].kids != f) { return; }
    let size = nodes[8u * f].level;
    let unit_ = cell_size(size);
    if (size < BIGGEST || size > SMALLEST || LEAST_R * unit_ < asked.z) { return; }
    let base = from_eye(F, corner_of(nodes[8u * f].at, size));
    if (any(base > vec3f(asked.x)) || any(base + 32.0 * unit_ < vec3f(-asked.x))) { return; }
    var k = 0u;
    for (var i = 0u; i < 64u && k < ON_IT; i++) {
        if ((stock[f].there[i >> 5u] & (1u << (i & 31u))) == 0u) { continue; }
        let on = stock[f].stands[k];
        k++;
        if (on.r == 0.0) { continue; }
        let c = nodes[above].at * 4 + vec3i(vec3u(i, i >> 2u, i >> 4u) & vec3u(3u));
        let s = stone_of(on, c, size, 1.0);
        let r = s.bound * unit_;
        let up = normalize(vec3f(corner_of(nodes[above].at, size - 1u)));
        let middle = base + (vec3f(vec3u(i, i >> 2u, i >> 4u) & vec3u(3u)) * f32(APART) + s.at) * unit_ + up * (asked.y * r);
        if (length(middle) > asked.x) { continue; }
        let slot = atomicAdd(&told.count, 1u);
        if (slot >= arrayLength(&told.seats)) { return; }
        told.seats[slot].middle = vec4f(middle, r);
        let side = beside(up);
        for (var j = 0u; j < PLACES; j++) {
            let turn = f32(j) * 1.0471976;
            let lean = select(select(1.35, 0.75, j < 7u), 0.0, j == 0u);        // from straight down
            let way = up * select(-1.0, 1.0, asked.w > 0.0) * cos(lean) + (side[0] * cos(turn) + side[1] * sin(turn)) * sin(lean);
            var lo = 0.0;
            var hi = 1.1 * s.bound;
            for (var b = 0u; b < 14u; b++) { let m = 0.5 * (lo + hi); if (stone_at(s, s.at + way * m).w < 0.0) { lo = m; } else { hi = m; } }
            told.seats[slot].places[j] = vec4f(middle + way * (hi * unit_ + select(JUST_OUT * r, 0.0, asked.w > 0.0)), 0.0);
        }
        told.seats[slot].foot = vec4f(up, f32(size));
    }
}
