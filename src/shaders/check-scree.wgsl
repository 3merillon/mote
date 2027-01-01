//! uses field curve forest rock-levels blocks bands rocks scree
// WHY: for `npm run check` only (src/check/scree.ts). Fans of rubble are found from two levels of the ground, without ever looking uphill. This looks: from places all over
// the mountains round the eye it walks up the slope, and says how steep the ground is there and how steep above.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read> field : array<u32>;
@group(0) @binding(3) var<uniform> R : Rocks;
@group(0) @binding(4) var<storage, read_write> told : array<vec4f>;     // four for each place

const AROUND_ = 6000.0;         // metres
fn dice_(i: u32) -> f32 { return unit(hash(i * 7919u + 13u)); }
// Straight down onto the ground as cells of 32 m have it. `off`: how far off it still is.
struct Down { s : Spot, off : f32, n : vec3f }
fn down_on(from_: Spot, up: vec3f) -> Down {
    var d = Down(from_, 1e9, up);
    for (var k = 0u; k < 12u; k++) {
        let e = elders_of(d.s);
        if (e.fine == NONE) { d.off = 1e9; return d; }
        let g = elder_ground(e.fine, d.s);
        d.off = g.w; d.n = g.xyz;
        if (abs(g.w) < 0.05) { break; }
        d.s.rest -= up * (g.w / max(dot(g.xyz, up), 0.4));
        let whole = floor(d.s.rest / STEP);
        d.s = Spot(d.s.at + vec3i(whole), d.s.rest - whole * STEP);
    }
    return d;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let o = 4u * id.x;
    if (o + 3u >= arrayLength(&told)) { return; }
    for (var k = 0u; k < 4u; k++) { told[o + k] = vec4f(0.0); }
    let up0 = normalize(vec3f(F.eye_at));
    let e = beside(up0);
    let off = (vec2f(dice_(2u * id.x), dice_(2u * id.x + 1u)) * 2.0 - 1.0) * AROUND_;
    let from_ = Spot(F.eye_at, e[0] * off.x + e[1] * off.y - up0 * 1500.0);
    let up = normalize(metres(from_));
    let d = down_on(from_, up);
    if (abs(d.off) > 1.0) { return; }
    let arid = arid_at(d.s);
    let snow = snow_on(up, altitude(d.s));
    let lie = hollow_in(elders_of(d.s), d.s);
    told[o] = vec4f(1.0, relief_at(d.s), fans_of(lie, d.s, up, arid, snow), dot(d.n, up));
    told[o + 1u] = vec4f(fresh_fans(arid, snow), lie.x, fans_on_the_whole(relief_at(d.s), arid, snow), atan2(dot(up - d.n, e[0]), dot(up - d.n, e[1])));
    told[o + 3u] = vec4f(off, altitude(d.s), snow);
    // Up the slope, and along it.
    let climb = normalize(up * dot(d.n, up) - d.n + vec3f(1e-5, 0.0, 0.0));
    let ways = array<vec3f, 3>(climb, cross(d.n, climb), cross(climb, d.n));
    for (var k = 0u; k < 3u; k++) {
        let flat_ = normalize(ways[k] - up * dot(ways[k], up)) * 110.0;
        let there = down_on(Spot(d.s.at, d.s.rest + flat_ + up * 60.0), up);
        if (abs(there.off) > 1.0) { continue; }
        told[o + 2u][k] = dot(vec3f(there.s.at - d.s.at) * STEP + there.s.rest - d.s.rest, up) / 110.0 + 100.0;       // how steep on the whole on the way there; 100 is added where it is known
    }
}
