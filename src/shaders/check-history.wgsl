//! uses upscale-record
// WHY: exercise the real half store and a simulated truncating store even
// on cards that round. Around 0.02 one half step is exactly 1/65536.
@group(0) @binding(0) var<uniform> samples: vec4f;
@group(0) @binding(1) var output: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(1)
fn main() {
    textureStore(output, vec2u(0, 0), vec4f(scrub(samples.xyz), samples.w));
    var dark = vec4f(0.018);
    var low = dark;
    for (var i = 0; i < 64; i++) {
        let goal = vec4f(0.02);
        low = floor(mix(low, goal, 0.0625) * 65536.0) / 65536.0;
        dark = history_half(mix(dark, goal, 0.0625));
    }
    textureStore(output, vec2u(1, 0), vec4f(low.x, dark.x, scrub(vec3f(0.5, -1, 1)).xy));
}
