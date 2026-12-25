//! uses field
// WHY: sample the production snow and both colours over a uniform height ramp.
// Matching pairs of slopes have the same altitude, surface area and grain.
@group(0) @binding(0) var<storage, read_write> samples : array<vec4f>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let lat = array<f32, 4>(0.6, -0.6, 0.0, 1.0)[id.z >> 2u];
    let side = sqrt(1.0 - lat * lat);
    var s : Place;
    s.up = vec3f(side, lat, 0.0);
    let north = vec3f(-lat, side, 0.0);
    let normal = array<vec3f, 4>(0.8 * s.up + 0.6 * north, 0.8 * s.up - 0.6 * north, north, -s.up)[id.z & 3u];
    let h = exp2(f32(id.y) - 3.0);
    s.peaks = 9.5 * sqrt(vec2f(h, 2.0 * h)) / 3200.0;
    s.snow = snow_on(s.up, 2160.0 + (f32(id.x) + 0.5) * 12.5);
    for (var k = 0u; k < 2u; k++) {
        let cover = snow_cover(s, normal, k, dot(s.up, normal));
        samples[((id.z * 6u + id.y) * 128u + id.x) * 2u + k] = vec4f(ground_colour(s, normal, k), cover);
    }
}
