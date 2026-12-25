// WHY: grass, trees and the far forest all ask the charts drawn from above how high the ground is, and the picture whether a
// hill hides a place. Said once, so that a tree and the grass at its foot stand on the same ground.
fn chart_rise(c: Chart, p: vec3f) -> vec2f {
    if (c.half_ == 0.0) { return vec2f(0.0); }
    let q = on_chart(c, p);
    let edge = max(abs(q.x - 0.5), abs(q.y - 0.5));
    if (edge >= 0.48) { return vec2f(0.0); }
    let hit = textureSampleLevel(tops, level_, q.xy, layer_of(c), 0.0).xy;
    if (hit.y < 0.35) { return vec2f(0.0); }
    let avail = (1.0 - smoothstep(0.38, 0.48, edge)) * smoothstep(0.35, 0.70, hit.y);
    return vec2f((hit.x / hit.y + 0.5 - q.z) * 2.0 * c.half_, avail);
}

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
        let now = chart_rise(c, p);
        if (now.y <= 0.0) { continue; }
        var rise = now.x;
        // Follow the same transition as the light as new charts arrive.
        if (c.shown < 1.0) {
            let old = charts[ALL_CHARTS + SUN_CHARTS + slot];
            if (old.half_ > 0.0 && level_of(old) == level) {
                let was = chart_rise(old, p);
                if (was.y > 0.0) {
                    rise = mix(was.x, rise, mix(1.0, c.shown, was.y));
                }
            }
        }
        let goal = select(1.0, 1.0 - fract(want), level == first);
        let w = min(1.0 - weight, goal * now.y);
        sum += rise * w;
        weight += w;
        if (weight >= 0.999) { break; }
    }
    return select(-1e6, sum / max(weight, 0.001), weight > 0.001);
}

// Conservative screen-depth test: a point is occluded only when all four corners of a
// neighbourhood around its projection lie behind nearer rendered pixels, keeping ridge
// crests and thin foreground blades free of subpixel shift flicker.
fn point_hidden(ground_: texture_2d<f32>, p: vec3f, front_near: f32) -> bool {
    let z = dot(p, F.ahead);
    if (z <= F.near) { return false; }
    let screen = axis_of(F) + vec2f(dot(p, F.right), -dot(p, F.up)) * (F.focal / z);
    let px = vec2i(screen);
    let lim = vec2i(i32(F.width), i32(F.height));
    if (px.x < 2 || px.y < 2 || px.x >= lim.x - 2 || px.y >= lim.y - 2) { return false; }
    return abs(textureLoad(ground_, px + vec2i(-2, -2), 0).w) > front_near
        && abs(textureLoad(ground_, px + vec2i(2, -2), 0).w) > front_near
        && abs(textureLoad(ground_, px + vec2i(-2, 2), 0).w) > front_near
        && abs(textureLoad(ground_, px + vec2i(2, 2), 0).w) > front_near;
}

