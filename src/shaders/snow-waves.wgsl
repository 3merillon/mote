// WHY: most of an eight by eight tile lies in one cell of each long snow wave.
// Each lane finds one corner slope. A pixel across the cell boundary still asks
// for its own eight, as do chart texels. The short wind waves cross too often.
var<workgroup> snow_cells : array<vec3i, 8>;
var<workgroup> snow_slopes : array<vec3f, 64>;
var<private> sharing_snow : bool;

fn keep_slopes(s: Spot, i: u32) {
    let j = i >> 3u;       // four waves of the snow line, then four of the hollows
    let bits = select(23u - 2u * j, 19u - j, j >= 4u);
    let seed = select(551u + j, 210u + j, j >= 4u);
    let offset = select(fract(f32(seed) * vec3f(0.618, 0.414, 0.732)), vec3f(0.0), j >= 4u);
    let f = (vec3f(s.at & vec3i((1 << bits) - 1)) * STEP + s.rest) / (f32(1u << bits) * STEP) + offset;
    let c = (s.at >> vec3u(bits)) + vec3i(floor(f));
    if ((i & 7u) == 0u) { snow_cells[j] = c; }
    let way = slope_of(c + vec3i(vec3u(i, i >> 1u, i >> 2u) & vec3u(1u)), seed);
    snow_slopes[i] = vec3f(along_slope(way, vec3f(1, 0, 0)), along_slope(way, vec3f(0, 1, 0)), along_slope(way, vec3f(0, 0, 1)));
}

// The same interpolation as noise in field.wgsl. Each slope adds or subtracts two coordinates.
fn snow_noise(c: vec3i, f: vec3f, seed: u32, j: u32) -> f32 {
    if (!sharing_snow || any(c != snow_cells[j])) { return noise(c, f, seed); }
    let w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    var v : array<f32, 4>;
    for (var k = 0u; k < 4u; k++) {
        let o = vec3f(0.0, f32(k & 1u), f32(k >> 1u));
        let index = 8u * j + 2u * k;
        v[k] = mix(dot(snow_slopes[index], f - o), dot(snow_slopes[index + 1u], f - o - vec3f(1, 0, 0)), w.x);
    }
    return mix(mix(v[0], v[1], w.y), mix(v[2], v[3], w.y), w.z);
}

fn shifted_snow(s: Spot, bits: u32, seed: u32, j: u32) -> f32 {
    let wave = f32(1u << bits) * STEP;
    let f = (vec3f(s.at & vec3i((1 << bits) - 1)) * STEP + s.rest) / wave + fract(f32(seed) * vec3f(0.618, 0.414, 0.732));
    let whole = floor(f);
    return snow_noise((s.at >> vec3u(bits)) + vec3i(whole), f - whole, seed, j);
}
