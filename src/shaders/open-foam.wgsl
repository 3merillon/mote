//! uses open
// WHY: whitecaps where water really breaks. The sideways motion squeezes the surface together at a crest; where it is squeezed too far
// it would fold over, and there air is beaten in. That whitens the parcel of water it happens to, which then goes on, spreads and
// fades over some seconds, long after its wave has run on. The way of telling a fold, and of keeping, spreading and fading what it leaves,
// follows NVIDIA's WaveWorks (MIT, src/gpu/LICENSE-nvidia-waveworks.txt); its code is not used. Kept by parcel, not by place.

@group(0) @binding(0) var<uniform> open : Open;
@group(0) @binding(1) var moved : texture_2d_array<f32>;
@group(0) @binding(2) var before : texture_2d_array<f32>;
@group(0) @binding(3) var parcels : texture_storage_2d_array<rgba16float, write>;    // slope along and across the wind, squeeze, foam

fn at(p: vec2i, i: u32) -> vec3f { return textureLoad(moved, p & vec2i(i32(OPEN_SIDE) - 1), i, 0).xyz; }
fn left(p: vec2i, i: u32) -> f32 { return textureLoad(before, p & vec2i(i32(OPEN_SIDE) - 1), i, 0).w; }
fn squeezed(p: vec2i, i: u32) -> f32 { return textureLoad(before, p & vec2i(i32(OPEN_SIDE) - 1), i, 0).z; }

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let p = vec2i(id.xy);
    let i = id.z;
    let u = vec2i(1, 0);
    let v = vec2i(0, 1);
    // Four neighbours each way. With two, the shortest waves would lose a third of their slope.
    let per = f32(OPEN_SIDE) / (12.0 * open.size[i]);
    let dx = per * (8.0 * (at(p + u, i) - at(p - u, i)) - at(p + 2 * u, i) + at(p - 2 * u, i));
    let dy = per * (8.0 * (at(p + v, i) - at(p - v, i)) - at(p + 2 * v, i) + at(p - 2 * v, i));
    let squeeze = (1.0 + dx.x) * (1.0 + dy.y) - dx.y * dy.x;
    // The slope of the surface where it now is, not where its water came from.
    let slope = vec2f((1.0 + dy.y) * dx.z - dx.y * dy.z, (1.0 + dx.x) * dy.z - dy.x * dx.z) / max(squeeze, 0.22);

    let own = left(p, i);
    let texel = open.size[i] / f32(OPEN_SIDE);
    let around = 0.25 * (left(p + u, i) + left(p - u, i) + left(p + v, i) + left(p - v, i));
    let spread = min(0.8, 0.10 * open.dt / (texel * texel));
    // Dense foam is gone in a second, a thin film lasts.
    var foam = mix(own, around, spread) * exp(-open.dt / open.last);
    foam /= 1.0 + 3.0 * open.dt * foam;
    // A crest that breaks takes its neighbours along the crest with it: a line of white, not a spot. As they stood a frame ago.
    var hard = squeeze;
    for (var n = 1; n <= 4; n++) {
        hard = min(hard, min(squeezed(p + 2 * n * v, i), squeezed(p - 2 * n * v, i)) + 0.10 * f32(n) * open.folds[i]);
    }
    foam += max(0.0, 1.0 - open.folds[i] - hard) * open.whiten[i] * open.dt;
    textureStore(parcels, id.xy, i, vec4f(slope * min(1.0, 1.4 / max(1e-4, length(slope))), squeeze, min(foam, 1.0)));
}
