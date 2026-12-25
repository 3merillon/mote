//! uses open
// WHY: the open sea laid out by place, so that whoever draws it needs one look and no search. The waves are worked out for parcels of
// water, which are carried to the side; ask for each place which parcel is there now. Beside the slopes go their squares: averaged
// over a far pixel, the squares less the square of the mean say how rough the water in it is, which is all one sees of small waves.

@group(0) @binding(0) var<uniform> open : Open;
@group(0) @binding(1) var moved : texture_2d_array<f32>;
@group(0) @binding(2) var parcels : texture_2d_array<f32>;
@group(0) @binding(3) var around : sampler;
@group(0) @binding(4) var laid : texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(5) var larger : texture_2d_array<f32>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let i = id.z;
    let here = (vec2f(id.xy) + 0.5) / f32(OPEN_SIDE);
    var from_ = here;
    for (var n = 0; n < 4; n++) {
        from_ = here - textureSampleLevel(moved, around, from_, i, 0.0).xy / open.size[i];
    }
    let high = textureSampleLevel(moved, around, from_, i, 0.0).z;
    let p = textureSampleLevel(parcels, around, from_, i, 0.0);
    textureStore(laid, id.xy, i, vec4f(p.xy, high, p.w));
    textureStore(laid, id.xy, i + OPEN_SQUARES, vec4f(p.x * p.x, p.y * p.y, p.x * p.y, p.z));
}

@compute @workgroup_size(8, 8)
fn halve(@builtin(global_invocation_id) id: vec3u) {
    let p = id.xy * 2u;
    let sum = textureLoad(larger, p, id.z, 0) + textureLoad(larger, p + vec2u(1, 0), id.z, 0)
            + textureLoad(larger, p + vec2u(0, 1), id.z, 0) + textureLoad(larger, p + vec2u(1, 1), id.z, 0);
    textureStore(laid, id.xy, id.z, 0.25 * sum);
}
