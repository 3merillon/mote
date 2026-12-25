// WHY: grass, trees and the far forest all ask the charts drawn from above how high the ground is, and the picture whether a
// hill hides a place. Said once, so that a tree and the grass at its foot stand on the same ground.
fn ground_height(p: vec3f, distance_: f32) -> f32 {
    let min_level = max(4u, F.charts_from);
    let max_level = min(22u, F.charts_from + TOP_CHARTS - 1u);
    let want = clamp(log2(3.4 * max(1.0, distance_)), f32(min_level), f32(max_level));
    var weight = 0.0;
    var sum = 0.0;
    let first = u32(want);
    for (var level = first; level <= max_level; level++) {
        let slot = level % TOP_CHARTS;
        let c = charts[SUN_CHARTS + slot];
        if (c.half_ == 0.0 || level_of(c) != level) { continue; }
        let q = on_chart(c, p);
        if (any(abs(q.xy - 0.5) > vec2f(0.48))) { continue; }
        let hit = textureSampleLevel(tops, level_, q.xy, layer_of(c), 0.0).xy;
        if (hit.y < 0.65) { continue; }
        var rise = (hit.x / hit.y + 0.5 - q.z) * 2.0 * c.half_;
        // Follow the same transition as the light as new charts arrive.
        if (c.shown < 1.0) {
            let old = charts[ALL_CHARTS + SUN_CHARTS + slot];
            if (old.half_ > 0.0 && level_of(old) == level) {
                let prev = on_chart(old, p);
                if (all(abs(prev.xy - 0.5) <= vec2f(0.48))) {
                    let was = textureSampleLevel(tops, level_, prev.xy, layer_of(old), 0.0).xy;
                    if (was.y >= 0.65) {
                        rise = mix((was.x / was.y + 0.5 - prev.z) * 2.0 * old.half_, rise, c.shown);
                    }
                }
            }
        }
        let w = select(1.0 - weight, 1.0 - fract(want), level == first);
        sum += rise * w;
        weight += w;
        if (weight >= 0.999) { break; }
    }
    return select(-1e6, sum / max(weight, 0.001), weight > 0.001);
}

// Conservative screen-depth test: a point is occluded only when the rendered
// terrain pixel strictly closer than the front of this cell lies on screen.
fn point_hidden(ground_: texture_2d<f32>, p: vec3f, front_near: f32) -> bool {
    let z = dot(p, F.ahead);
    if (z <= F.near) { return false; }
    let screen = axis_of(F) + vec2f(dot(p, F.right), -dot(p, F.up)) * (F.focal / z);
    let px = vec2i(screen);
    if (px.x < 0 || px.y < 0 || px.x >= i32(F.width) || px.y >= i32(F.height)) { return false; }
    return textureLoad(ground_, px, 0).w > front_near;
}

