//! uses sun-map sun-first
// WHY: rock throws its shade into the gas too. Where little is left of a world each piece has a dark shaft behind it, and a hole is dark where its rim stands before the sun. To know that at any place
// in the gas the sun's own view of the world (sun-first.wgsl) is made into a solid of cells, each with how much of the sun comes there. They lie the way the sun shines, so one column of them is one line
// of light. When they are made again: gas-shade.ts.
// Each cell keeps what was there before as well: when a continent goes, its shade must not go out like a lamp.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> levels : array<SunLevel, SUN_MAPS>;
@group(0) @binding(2) var sun_table : texture_2d_array<u32>;
@group(0) @binding(3) var sun_store : texture_2d_array<u32>;
@group(0) @binding(4) var before : texture_3d<f32>;                            // the cells of last time
@group(0) @binding(5) var sunlit : texture_storage_3d<rgba8unorm, write>;      // how much of the sun, then the same for a wide piece all round: what light that goes to and fro has of it. Then both as they were shown till now

const CELLS = 160;
const NEAR = 10;                    // places along each edge of two cells where the first rock is looked for. The nearer to the middle, the more each counts: with one cell and all alike, a low sun drew lumps
const PER_CELL = 8;                 // and of a wide piece,
const WIDE_CELLS = 9.0;             // so many cells across
const EDGE = 0.9985;                // of the world's radius
const WORLD = 6371000.0;            // that radius, metres

// How far towards the sun the first rock on a line stands, in cells, and below 0 where there is none. The only place that asks the sun's view.
// Lines that pass by the world are taken to its rim: whoever asks beyond that has the sun past the edge anyway (air-inside.wgsl), and without this the rim of a whole world let a little of it in.
fn first_rock(at: vec2f) -> f32 {
    let right = F.gas_sides[0].xyz;
    let up = F.gas_sides[1].xyz;
    let off = at - 0.5;
    let in_ = off * min(1.0, EDGE * WORLD * length(right) / max(length(off), 1e-6));
    let place = (in_.x * right + in_.y * up) / dot(right, right);       // in the plane through the middle of the world
    return (first_to_sun(F.middle + place) * length(F.gas_sides[2].xyz) + 0.5) * f32(CELLS);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    // Each line lights the cells before its rock whole, and the one with the rock in part.
    var near : array<f32, CELLS>;
    var wide : array<f32, CELLS>;
    let middle = vec2f(id.xy) + 0.5;
    for (var i = 0; i < NEAR * NEAR; i++) {
        let place = 2.0 * (vec2f(vec2i(i % NEAR, i / NEAR)) + 0.5) / f32(NEAR) - 1.0;
        let counts = (1.0 - abs(place.x)) * (1.0 - abs(place.y)) * 4.0 / f32(NEAR * NEAR);
        let a = clamp(first_rock((middle + place) / f32(CELLS)), 0.0, f32(CELLS) - 1.001);
        near[i32(a)] += counts * (1.0 - fract(a));
        near[i32(a) + 1] += counts * fract(a);
    }
    for (var i = 0; i < PER_CELL * PER_CELL; i++) {
        let place = (vec2f(vec2i(i % PER_CELL, i / PER_CELL)) + 0.5) / f32(PER_CELL) - 0.5;
        let b = clamp(first_rock((middle + place * WIDE_CELLS) / f32(CELLS)), 0.0, f32(CELLS) - 1.001);
        wide[i32(b)] += 1.0 - fract(b);
        wide[i32(b) + 1] += fract(b);
    }
    // The wide one goes over by and by along the line too.
    var sum = vec2f(0.0);
    var soft = array<f32, 7>();
    for (var k = 0; k < CELLS + 3; k++) {
        if (k < CELLS) { sum += vec2f(near[k], wide[k] / f32(PER_CELL * PER_CELL)); }
        for (var j = 0; j < 6; j++) { soft[j] = soft[j + 1]; }
        soft[6] = sum.y;
        if (k < CELLS) { near[k] = sum.x; }
        if (k >= 3) { wide[k - 3] = (soft[0] + 2.0 * soft[1] + 3.0 * soft[2] + 4.0 * soft[3] + 3.0 * soft[4] + 2.0 * soft[5] + soft[6]) / 16.0; }
    }
    for (var k = 0; k < CELLS; k++) {
        let at = vec3i(vec2i(id.xy), k);
        let now = vec2f(0.25 * near[max(k - 1, 0)] + 0.5 * near[k] + 0.25 * near[min(k + 1, CELLS - 1)], wide[k]);
        let last = textureLoad(before, at, 0);
        textureStore(sunlit, at, vec4f(now, select(mix(last.zw, last.xy, F.air_was), now, F.air_was < 0.0)));
    }
}
