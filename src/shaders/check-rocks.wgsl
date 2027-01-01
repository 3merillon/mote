//! uses field rock-levels blocks bands rocks lichen pans gravel cover turf
// WHY: for `npm run check` only (src/check/rocks.ts). Each kind of rock is worked out in cells of every size from waves that fade in one
// by one, and what is too small to show is averaged in. If an average is off, the ground changes its tint where cells become small enough,
// and rectangles as large as bricks stand on the plain. And stones ask for their rock in a shorter way than the ground does.

@group(0) @binding(0) var<uniform> R : Rocks;
@group(0) @binding(1) var<storage, read_write> answers : array<vec4f>;
@group(0) @binding(2) var<storage, read> places : array<vec4f>;        // which way from the middle of the world, and how high

const SPOTS = 4096u;            // of each case
fn at_random(i: u32) -> f32 { return unit(hash(i * 7919u + 11u)); }

// The colour of the ground round a place, over some kilometres of hills, in cells of 0.25 m times 2^(case % 12).
const FAR = 9000.0;             // metres. In 3 km there are so few of the waves of 1 km that their mean is not their mean
@compute @workgroup_size(64)
fn colours(@builtin(global_invocation_id) id: vec3u) {
    let place = places[id.y / 12u];
    let h = 0.25 * exp2(f32(id.y % 12u));
    let up = normalize(place.xyz);
    let e = beside(up);
    let x = 2.0 * at_random(2u * id.x) - 1.0; let y = 2.0 * at_random(2u * id.x + 1u) - 1.0;
    // High and low, so that many beds are met: in the few of one hillside there is more lime, or less, than on the whole.
    let hill = 1200.0 * at_random(id.x + 70001u);
    let s = Spot(vec3i(floor((up * (RADIUS + place.w) + (e[0] * x + e[1] * y) * FAR) / STEP)), vec3f(0.0));
    let n = normalize(up + (0.1 + 0.4 * at_random(id.x + 90001u)) * e[0]);
    let p = place_at(s, h, place.w + hill, n);
    answers[id.y * SPOTS + id.x] = vec4f(ground_colour(p, stuff_of(lies_in(p, 0u)), n, dot(n, p.up), 0u), p.snow.x);
}

// How green against red the ground is at a spot of a level plain round a place, in cells of 6 cm; half a metre from there; and 16 m from there.
// And how far rock comes through at the spot.
fn green_at(place: vec4f, at: vec3f) -> vec2f {
    let s = Spot(vec3i(floor(at / STEP)), vec3f(0.0));
    let n = normalize(place.xyz);
    let p = place_at(s, 0.06, place.w, n);
    let c = ground_colour(p, stuff_of(lies_in(p, 0u)), n, dot(n, p.up), 0u);
    return vec2f(c.y / c.x, p.rock.x);
}
@compute @workgroup_size(64)
fn edges(@builtin(global_invocation_id) id: vec3u) {
    let place = places[id.y];
    let up = normalize(place.xyz);
    let e = beside(up);
    let at = up * (RADIUS + place.w) + (e[0] * (2.0 * at_random(3u * id.x) - 1.0) + e[1] * (2.0 * at_random(3u * id.x + 1u) - 1.0)) * 400.0;
    let turn = 6.2831853 * at_random(3u * id.x + 2u);
    let way = cos(turn) * e[0] + sin(turn) * e[1];
    let here = green_at(place, at);
    answers[id.y * SPOTS + id.x] = vec4f(here.x, green_at(place, at + 0.5 * way).x, green_at(place, at + 16.0 * way).x, here.y);
}

// Lichen on a grey stone, in cells of half a millimetre times 2^(case % 8): map lichen, grey crusts and orange ones, each alone, then all of them.
@compute @workgroup_size(64)
fn lichen(@builtin(global_invocation_id) id: vec3u) {
    let place = places[0];
    let up = normalize(place.xyz);
    let e = beside(up);
    let at = up * (RADIUS + place.w) + (e[0] * at_random(2u * id.x) + e[1] * at_random(2u * id.x + 1u)) * 400.0;
    // So far from the middle a number of 32 bits only knows half metres: the steps within them are drawn by themselves.
    let within = vec3u(hash(id.x + 5000u), hash(id.x + 15000u), hash(id.x + 25000u));
    let p = place_at(Spot(vec3i(floor(at / STEP)) + vec3i(within & vec3u(255u)), STEP * vec3f(unit(within.y), unit(within.z), unit(within.x))), 0.0005 * exp2(f32(id.y % 8u)), place.w, up);
    let which = id.y / 8u;
    let bears = select(vec3f(select(0.0, 0.8, which == 0u), select(0.0, 0.8, which == 1u), select(0.0, 0.8, which == 2u)), vec3f(0.55, 0.80, 0.30), which == 3u);
    answers[id.y * SPOTS + id.x] = vec4f(with_crusts(vec3f(0.18), bears, 1.0, p.lichen[0]), 0.0);
}

// A 128 m square around each surveyed outcrop, at its measured altitude.
@compute @workgroup_size(64)
fn outcrop(@builtin(global_invocation_id) id: vec3u) {
    let place = places[id.y];
    let up = normalize(place.xyz);
    let e = beside(up);
    let patch_ = e[0] * (at_random(2u * id.x) - 0.5) + e[1] * (at_random(2u * id.x + 1u) - 0.5);
    let s = Spot(vec3i(floor((up * (RADIUS + place.w) + patch_ * 128.0) / STEP)), vec3f(0.0));
    let rock = dominant(lies_in(place_at(s, 1.0, place.w, up), 0u));
    answers[id.y * SPOTS + id.x] = vec4f(f32(rock.kind));
}

// Anywhere in the world: the rock there is most of, how far it is alone, and the rock a stone there would be of.
@compute @workgroup_size(64)
fn kinds(@builtin(global_invocation_id) id: vec3u) {
    let i = id.y * SPOTS + id.x;
    let z = 2.0 * at_random(3u * i) - 1.0; let turn = 6.2831853 * at_random(3u * i + 1u); let r = sqrt(1.0 - z * z);
    let s = Spot(vec3i(vec3f(r * cos(turn), z, r * sin(turn)) * RADIUS / STEP), vec3f(0.0));
    let up = normalize(metres(s));
    let relief = relief_at(s); let arid = arid_in(s);
    let high = range_lift(range_waves(up), relief);
    let p = place_at(s, 1.0, high, up);
    let most = dominant(lies_in(p, 0u));
    answers[i] = vec4f(f32(most.kind), most.alone, f32(rock_at(s, high, relief, arid, at_random(3u * i + 2u))), relief);
}

// Dried mud, as if the whole world were flat desert, in cells of 2 mm times 4^case: how much of it there is, and how bright it is.
@compute @workgroup_size(64)
fn clay(@builtin(global_invocation_id) id: vec3u) {
    let z = 2.0 * at_random(3u * id.x) - 1.0; let turn = 6.2831853 * at_random(3u * id.x + 1u); let r = sqrt(1.0 - z * z);
    let at = vec3f(r * cos(turn), z, r * sin(turn)) * RADIUS;
    let within = vec3u(hash(id.x + 5000u), hash(id.x + 15000u), hash(id.x + 25000u));
    let s = Spot(vec3i(floor(at / STEP)) + vec3i(within & vec3u(255u)), STEP * vec3f(unit(within.y), unit(within.z), unit(within.x)));
    let c = clay_at(s, 1.0, 0.002 * exp2(2.0 * f32(id.y)));
    answers[id.y * SPOTS + id.x] = vec4f(c.share.x, c.share.x * c.light.x, c.share.y, c.share.y * c.light.y);
}
