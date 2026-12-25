//! uses field sea swell breaker
// WHY: a single height can imitate a steep face. Count separate water intervals in
// vertical columns with fixed 1 cm steps, independently of the camera ray search.
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var result : texture_storage_2d<rgba16float, write>;
@group(0) @binding(4) var level_ : sampler;

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let up = normalize(-F.middle);
    let uv = (vec2f(id.xy) - 0.5 * vec2f(textureDimensions(result))) * 0.075;
    let base = sea.across * uv.x + sea.along * uv.y - sea.height * up;
    let depth = scattered(base).z;
    var wet = false;
    var entries = 0u;
    // A lip must have water below it, and some clearance from the rock.
    if (depth > 0.18 && depth < 2.25 && length(uv) < 24.0) {
        for (var j = 115; j >= -15; j--) {
            let h = 0.01 * f32(j);
            let gap = h - elevation(base + h * up, sea.swell);
            if (!wet && gap < -0.004) { wet = true; entries++; }
            if (gap > 0.004) { wet = false; }
        }
    }
    textureStore(result, id.xy, vec4f(f32(entries), depth, 0, 1));
}
