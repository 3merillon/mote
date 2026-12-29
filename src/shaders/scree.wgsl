// WHY: fans of rubble. Frost breaks a cliff, and what falls gathers at its foot and in the gullies that lead down from it: as steep as loose rock will lie, of the cliff's own
// rock, coarser further down, for large blocks roll further, and with hardly anything growing on it.
//
// Where that is follows from the ground itself, as two of its levels have it. Where the finer one lies deep below the coarser one, and the land there is steep on the whole,
// there is a hollow in a mountainside: the foot of a wall, or a gully. If the ground in it is as steep as rubble lies, and no steeper, rubble lies there. Both levels are
// ancestors of every brick and stone that asks, so they are always in the store, and all find the same rubble to the bit. The ground is not moved for it, so
// nothing can break: it is what the ground is made of there that changes, and the stones on it. Who uses this file has `nodes`, `field` and `R`, and rocks.wgsl.

const FAN_WIDE = 11u;           // cells of 128 m
const FAN_FINE = 13u;           // and of 32 m: the last level that makes mountains (`steepness`)

struct Elders { wide : u32, fine : u32 }        // nodes, or NONE
fn elders_of(s: Spot) -> Elders {
    var e = Elders(NONE, NONE);
    let at = s.at + vec3i(floor(s.rest / STEP));
    let r = (at >> vec3u(ROOT_BITS)) - ROOT_LOW;
    if (any(r < vec3i(0)) || any(r >= ROOTS)) { return e; }
    var node = u32(r.x + ROOTS.x * (r.y + ROOTS.y * r.z));
    for (var level = 0u; level < FAN_FINE; level++) {
        if (level == FAN_WIDE && nodes[node].field != NONE) { e.wide = node; }
        let kids = nodes[node].kids;
        if (kids == NONE) { return e; }
        let o = (at >> vec3u(ROOT_BITS - 1u - level)) & vec3i(1);
        node = kids * 8u + u32(o.x | (o.y << 1u) | (o.z << 2u));
    }
    if (nodes[node].field != NONE) { e.fine = node; }
    return e;
}
// Which way is out of the ground as a level has it, and how far, metres.
fn elder_ground(node: u32, s: Spot) -> vec4f {
    let cell = cell_size(nodes[node].level);
    let p = clamp((vec3f(s.at - corner_of(nodes[node].at, nodes[node].level)) * STEP + s.rest) / cell, vec3f(0.0), vec3f(16.0));
    let base = nodes[node].field * STRIDE;
    let r = curve_at(base, p);
    let steep = max(length(r.xyz), 0.2);
    return vec4f(r.xyz / steep, r.w / steep * cell);
}
// How deep a place lies in a hollow of steep land, metres, and which way the ground faces there. Small bricks ask for it at their corners.
fn hollow_in(e: Elders, s: Spot) -> vec4f {
    let up = normalize(metres(s));
    if (e.fine == NONE || e.wide == NONE) { return vec4f(0.0, up); }
    var wide = vec4f(0.0);
    var fine = wide;
    var steep = 0.0;
    for (var k = 0u; k < 2u; k++) {      // the wide one, and the fine one only where the land is steep
        fine = elder_ground(select(e.wide, e.fine, k == 1u), s);
        if (k == 1u) { break; }
        wide = fine;
        steep = 1.0 - smoothstep(0.88, 0.97, dot(wide.xyz, up));
        if (steep <= 0.0) { return vec4f(0.0, up); }
    }
    // Below a wall the land is steeper on the whole than the ground at its foot. On the straight side of a mountain it is not, though that may lie in a hollow too.
    let foot = smoothstep(-0.03, 0.04, dot(fine.xyz, up) - dot(wide.xyz, up));
    return vec4f(steep * foot * (fine.w - wide.w), fine.xyz);
}
const FANS_FROM = 0.02;         // `relief`: where there are no mountains there are no fans
// How much of the ground is a fan there, and how level it lies. Most ground is none, so what costs waves of noise is asked for in hollows only.
// `arid`: `arid_at`.
fn fan_at(s: Spot, up: vec3f, relief: f32, arid: f32, snow: f32) -> vec3f {
    if (relief <= FANS_FROM) { return vec3f(0.0, 1.0, 0.0); }
    let lie = hollow_in(elders_of(s), s);
    if (lie.x <= FAN_DEEP.x) { return vec3f(0.0, 1.0, 0.0); }
    let level = dot(lie.yzw, up);
    let fan = fans_of(lie, s, up, arid, snow);
    return vec3f(fan,level,lie.x);
}
