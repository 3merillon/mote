//! uses light
// WHY: seen from among the clouds or above them, they stand before the land, the trees and the sea alike; seen from below,
// they stand before peaks that rise into the layer while shade.wgsl has already drawn the open sky. Half-resolution taps
// whose cloud lies behind solid foreground rock are left out so background clouds never bleed onto mountain faces.

const SEA = 6371.0;

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var clouds_ : texture_2d<f32>;
@group(0) @binding(2) var level_ : sampler;
@group(0) @binding(3) var cloud_far : texture_2d<f32>;
@group(0) @binding(4) var<storage, read> seen : array<vec2u>;

fn raw_nearness(p: vec2i) -> f32 {
    let q = clamp(p, vec2i(0), vec2i(i32(F.width), i32(F.height)) - 1);
    return bitcast<f32>(seen[u32(q.y) * u32(F.width) + u32(q.x)].y);
}

fn closed_nearness(p: vec2i) -> f32 {
    let size = vec2i(i32(F.width), i32(F.height));
    let q = clamp(p, vec2i(0), size - 1);
    let mine = raw_nearness(q);
    if ((F.flags & NO_CLOSING) != 0u || q.x < 1 || q.y < 1 || q.x >= size.x - 1 || q.y >= size.y - 1) { return mine; }
    let threshold = mine * 1.02 + 1e-5;
    let h = u32(raw_nearness(q + vec2i(-1, 0)) > threshold) + u32(raw_nearness(q + vec2i(1, 0)) > threshold);
    if (h == 0u && (mine > 0.0 || raw_nearness(q + vec2i(0, -1)) <= threshold || raw_nearness(q + vec2i(0, 1)) <= threshold)) {
        return mine;
    }
    var before = h;
    for (var dx = -1; dx <= 1; dx++) {
        before += u32(raw_nearness(q + vec2i(dx, -1)) > threshold) + u32(raw_nearness(q + vec2i(dx, 1)) > threshold);
    }
    if (before < select(7u, 5u, mine == 0.0)) { return mine; }
    var best = 1e9;
    for (var dy = -2; dy <= 2; dy++) {
        for (var dx = -2; dx <= 2; dx++) {
            let n = raw_nearness(q + vec2i(dx, dy));
            if (n > threshold && n < best) { best = n; }
        }
    }
    return select(mine, best, best < 1e9);
}

fn bilateral_cloud(at: vec2f, stop_km: f32) -> vec4f {
    let limit = stop_km + max(0.25, 0.05 * stop_km);
    let size = vec2i(textureDimensions(clouds_));
    let q = (at - F.shift) * 0.5 - 0.5;
    let corner_ = vec2i(floor(q));
    let f = q - vec2f(corner_);
    var sum = vec4f(0.0);
    var w_sum = 0.0;
    for (var i = 0; i < 4; i++) {
        let o = vec2i(i & 1, i >> 1);
        let bw = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
        let tc = clamp(corner_ + o, vec2i(0), size - 1);
        let far_km = textureLoad(cloud_far, tc, 0).x;
        if (far_km < 1e7 && far_km > limit) { continue; }
        sum += textureLoad(clouds_, tc, 0) * bw;
        w_sum += bw;
    }
    if (w_sum <= 1e-4) { return vec4f(0.0, 0.0, 0.0, 1.0); }
    return sum / w_sum;
}

@vertex
fn corner(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    if (F.clouds.y <= 0.0) { return vec4f(2.0, 2.0, 2.0, 1.0); }
    return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}

// Blended: the light is added to what the fourth number leaves of the picture, excluding half-res sky taps behind solid peaks.
@fragment
fn over(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let n = closed_nearness(vec2i(at.xy));
    if (F.high <= F.clouds.y) {
        if (n <= 0.0) { discard; }
        let rel = ray_of(at.xy) / n;
        if (length(rel - F.middle) * 0.001 - SEA <= F.cloud_least) { discard; }
        return bilateral_cloud(at.xy, length(rel) * 0.001);
    }
    if (n <= 0.0) {
        return textureSampleLevel(clouds_, level_, (at.xy - F.shift) / vec2f(F.width, F.height), 0.0);
    }
    return bilateral_cloud(at.xy, length(ray_of(at.xy)) / n * 0.001);
}
