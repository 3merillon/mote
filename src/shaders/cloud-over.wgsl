// WHY: seen from among the clouds or above them, they stand before the land, the trees and the sea alike. So they are laid
// over the finished picture, and shade.wgsl leaves them out. From below only the sky has any, and this is not run.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var clouds_ : texture_2d<f32>;
@group(0) @binding(2) var level_ : sampler;

@vertex
fn corner(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    // The land may lift the layer over an eye that stands high: then shade.wgsl has drawn them already.
    if (F.high <= F.clouds.y) { return vec4f(2.0, 2.0, 2.0, 1.0); }
    return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}
// Blended: the light is added to what the fourth number leaves of the picture.
@fragment
fn over(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return textureSampleLevel(clouds_, level_, (at.xy - F.shift) / vec2f(F.width, F.height), 0.0);
}
