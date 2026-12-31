//! uses field edits
// WHY: for `npm run check` only. Which bricks a shape reaches, which lie wholly in it and which shapes another holds is asked thousands of times a frame, so edits.wgsl answers it with one look or two instead of many. An
// answer that is wrong the one way costs a little time. The other way round a brick is never told of a hole, and one looks through its wall into the sky; or a shape is forgotten of which some still shows. Here the
// same is asked the long way, all along the stroke and all over the box, for strokes that grow wider or narrower on their way as well.

struct Tally { asked : atomic<u32>, near : atomic<u32>, missed : atomic<u32>, vain : atomic<u32>, inside : atomic<u32>, out : atomic<u32>, held : atomic<u32>, sticks : atomic<u32> }
@group(0) @binding(0) var<storage, read> strokes : array<Edit>;
@group(0) @binding(1) var<storage, read_write> tally : Tally;

const BOXES = 48u;              // round each stroke
const ALONG = 256u;             // places on its axis
const PLACES = 96u;             // in a box, or in a shape
const LOOSE = 2e-3;             // of a shape's radius, and two steps: whoever goes the long way does not hit the very point either

var<private> seed_ : u32;
fn throw_() -> f32 { seed_ = hash(seed_); return unit(seed_); }
fn any_way() -> vec3f {
    let up = 2.0 * throw_() - 1.0;
    let turn = 6.2831853 * throw_();
    return vec3f(sqrt(max(0.0, 1.0 - up * up)) * vec2f(cos(turn), sin(turn)), up);
}
// How far out of it a place lies, by the axis, with its radius so many times as large.
fn out_of(s: Edit, off: vec3f, times: f32) -> f32 { let p = axis_from(s, off); return length(p.xyz) - times * p.w; }
fn wide(s: Edit) -> f32 { return max(s.radius, s.end); }
fn loose(s: Edit) -> f32 { return LOOSE * wide(s) + 2.0 * STEP; }

@compute @workgroup_size(16)
fn main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= arrayLength(&strokes)) { return; }
    let s = strokes[id.x];
    seed_ = hash(id.x * 977u + 13u);
    let more = 1.0 + rough_of(s) + LENDS;
    for (var k = 0u; k < BOXES; k++) {
        // A brick somewhere about its face, or within it: large ones, and small ones that lie wholly in it.
        let level = min(first_of(s) + (k % 7u), 22u);
        let h = cell_size(level);
        let t = throw_();
        let off = t * s.to + any_way() * mix(s.radius, s.end, t) * (1.4 * throw_()) + select(vec3f(0.0), any_way() * 60.0 * h * throw_(), k % 3u == 0u);
        let at = (s.at + vec3i(off / STEP)) >> vec3u(ROOT_BITS - level);
        let middle = from_end(s, corner_of(at, level) + (1 << (ROOT_BITS - 1u - level)));
        let than = select(0.0, SPARE_CELLS * h, (k & 1u) != 0u);
        var least = 1e30;
        for (var i = 0u; i <= ALONG; i++) {
            let u = f32(i) / f32(ALONG);
            least = min(least, length(max(abs(middle - u * s.to) - FIELD_HALF * h, vec3f(0.0))) - more * mix(s.radius, s.end, u));
        }
        let says = box_near(s, at, level, FIELD_HALF, than);
        atomicAdd(&tally.asked, 1u);
        if (says) { atomicAdd(&tally.near, 1u); }
        if (!says && least < than - loose(s)) { atomicAdd(&tally.missed, 1u); }
        // Between two places on the axis it can come nearer than at both.
        if (says && least > than + loose(s) + (length(s.to) + abs(s.end - s.radius)) / f32(ALONG)) { atomicAdd(&tally.vain, 1u); }
        let under = select(0.0, 0.5 * h, (k & 2u) != 0u);
        if (box_inside(s, at, level, FIELD_HALF, under)) {
            atomicAdd(&tally.inside, 1u);
            var sticks = false;
            for (var i = 0u; i < PLACES; i++) {
                // On its edges mostly: there it comes out first.
                var q = 2.0 * vec3f(throw_(), throw_(), throw_()) - 1.0;
                q[i % 3u] = sign(q[i % 3u]);
                if (i % 4u != 0u) { q[(i + 1u) % 3u] = sign(q[(i + 1u) % 3u]); }
                sticks = sticks || out_of(s, middle + FIELD_HALF * h * q, 1.0 - rough_of(s) - hold_of(s)) > -under + loose(s);
            }
            if (sticks) { atomicAdd(&tally.out, 1u); }
        }
        // And a smaller one somewhere in it, that grows wider on its way too.
        var a = s;
        let v = throw_();
        let from_ = v * s.to + any_way() * 0.7 * throw_() * mix(s.radius, s.end, v);
        a.at = s.at + vec3i(from_ / STEP);
        a.radius = wide(s) * (0.05 + 0.6 * throw_());
        a.end = a.radius * (0.4 + 1.2 * throw_());
        a.to = (0.9 * throw_() * (select(0.0, 1.0, throw_() < 0.5) - v)) * s.to + any_way() * 0.4 * throw_() * wide(s);
        if (shape_inside(a, s)) {
            atomicAdd(&tally.held, 1u);
            var sticks = false;
            for (var i = 0u; i < PLACES; i++) {
                let u = clamp(1.4 * throw_() - 0.2, 0.0, 1.0);
                sticks = sticks || out_of(s, from_end(s, a.at) + u * a.to + any_way() * (1.0 + rough_of(a)) * mix(a.radius, a.end, u) , 1.0 - rough_of(s)) > loose(s);
            }
            if (sticks) { atomicAdd(&tally.sticks, 1u); }
        }
    }
}
