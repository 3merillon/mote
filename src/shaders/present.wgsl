//! uses tone
// WHY: puts the finished picture on the page, stretched to the window, when smoothing over time is off (`mote.upscale`).
// Otherwise sharpen.wgsl shows the upscaler's result.

@group(0) @binding(0) var picture : texture_2d<f32>;
@group(0) @binding(1) var smooth_ : sampler;
@group(0) @binding(2) var<uniform> F : Frame;

struct Corner { @builtin(position) at : vec4f, @location(0) uv : vec2f }

@vertex
fn corner(@builtin(vertex_index) i: u32) -> Corner {
    let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return Corner(vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0), uv);
}

@fragment
fn show(in: Corner) -> @location(0) vec4f {
    // A hair of noise hides the steps of an 8-bit screen in the dark sky.
    let grain = (unit(hash2(u32(in.at.x), u32(in.at.y))) - 0.5) / 255.0;
    return vec4f(shown(textureSampleLevel(picture, smooth_, in.uv, 0.0).rgb) + grain, 1.0);
}
