//! uses field sea swell breaker
// WHY: the wet part of the dome bends the complete picture, including
// suspended splats. Preserve the centre depth for temporal reprojection.
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var picture : texture_2d<f32>;
@group(0) @binding(2) var out_ : texture_storage_2d<rgba16float, write>;
@group(0) @binding(4) var level_ : sampler;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let pixel = vec2f(id.xy) + 0.5;
    let size = vec2f(F.width, F.height);
    if (any(pixel >= size)) { return; }
    let centre = textureLoad(picture, id.xy, 0);
    let screen = (pixel - axis_of(F)) / F.focal;
    let up = normalize(-F.middle);
    var depth = -sea.height;
    if (depth < sea.peak + 0.8) {
        let point = normalize(F.ahead + screen.x * F.right - screen.y * F.up) * sea.port;
        depth += elevation(point, sea.swell) - dot(up, point);
    }
    // Leave the meniscus alone, even where the wave cuts across the lens.
    let wet = smoothstep(0.055, 0.65, depth) * sea.lens * sea.lagoon;
    if (wet <= 0.0) { textureStore(out_, id.xy, centre); return; }
    let t = sea.clock * min(1.0, sea.waves);
    let uv = pixel / size;
    let q = screen + 0.12 * sin(screen.yx * 4.9 - t * 0.7);
    let swirl = sin(7.1 * q.yx + t * vec2f(1.1, -0.8)) + 0.36 * sin(19.0 * q + t * 1.35);
    let energy = min(1.5, 0.75 * sea.swell + 0.22 * sea.waves + 0.42 * sea.agitation);
    let bend = swirl * (energy * 0.0019 * wet * F.focal / size);
    // Keep the optical centre clear. Separate red and blue by a fraction
    // of a pixel towards the rim, independently of the swell.
    let rim = (uv - 0.5) * 2.0;
    let spread = rim * min(1.0, dot(rim, rim)) * (0.48 * wet) / size;
    let mid = textureSampleLevel(picture, level_, uv + bend, 0.0);
    let red = textureSampleLevel(picture, level_, uv + bend + spread, 0.0).r;
    let blue = textureSampleLevel(picture, level_, uv + bend - spread, 0.0).b;
    let trust = 1.0 - smoothstep(0.04, 0.32, abs(abs(mid.w) - abs(centre.w)) / max(abs(centre.w), 0.0001));
    textureStore(out_, id.xy, vec4f(mix(centre.rgb, vec3f(red, mid.g, blue), trust), centre.w));
}
