// WHY: where sun.wgsl finds what a chart is looked up with. Nearly all read it from a small picture, which is fastest. The sea has as many
// pictures as a pass may have and reads it from a buffer instead: a file with a `sun_row` of its own does not get this one (programs.ts).
// `k`: a chart of the sun, or with SUN_CHARTS added the one before it.
fn sun_row(k: u32) -> SunRow {
    let last = textureLoad(sun_rows, vec2u(2u, k), 0);
    return SunRow(bitcast<vec4f>(textureLoad(sun_rows, vec2u(0u, k), 0)), bitcast<vec4f>(textureLoad(sun_rows, vec2u(1u, k), 0)),
        last.x, last.y, bitcast<f32>(last.z), last.w);
}
