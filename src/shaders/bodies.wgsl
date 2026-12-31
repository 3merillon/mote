// WHY: what a piece that has come loose does to the light of all else beside its shadow, which the sun's view of the world has (sun-map.wgsl): how much of the sky it stands before. And how it has moved, for the upscaler.
//
// The programs that ask have this file and the lines between `piece-begin` and `piece-end` only while there is a piece (src/gpu/programs.ts). A world that lies still pays nothing for it.

const BODIES = 3u;
struct Body {
    ball   : vec3f,         // where it is, seen from the eye
    radius : f32,           // of a ball that weighs as much, metres. 0: there is no such piece
    // Where one of its places was a frame ago, seen from where the eye was then: three rows for the place as seen now.
    was_x  : vec4f,
    was_y  : vec4f,
    was_z  : vec4f,
}
@group(0) @binding(30) var<uniform> bodies : array<Body, BODIES>;

// How much of the sky over a place the pieces leave, each taken for a ball. `own`: the piece the place is on, from 1, which does not stand before itself.
fn sky_left(rel: vec3f, n: vec3f, own: u32) -> f32 {
    var left = 1.0;
    for (var k = 0u; k < BODIES; k++) {
        if (bodies[k].radius <= 0.0 || k + 1u == own) { continue; }
        let to = bodies[k].ball - rel;
        let away2 = max(dot(to, to), 1e-6);
        let r2 = bodies[k].radius * bodies[k].radius;
        left *= 1.0 - 0.85 * max(dot(n, to) / sqrt(away2), 0.0) * r2 / max(away2, r2);
    }
    return left;
}
