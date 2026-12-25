// WHY: the shadow that trees throw on the ground, on each other and on the pictures of trees farther out, read from one set of
// maps. Whoever uses this file declares `shadows` and `compare_`.
fn detail(q: vec3f, range: f32) -> f32 {
    return 1.0 - smoothstep(0.68, 0.99, max(max(abs(q.x), abs(q.y)), range / 76.0));
}
fn occlusion(q: vec3f, layer: u32) -> f32 {
    let uv = q.xy * vec2f(0.5, -0.5) + 0.5;
    let z = q.z - 0.00045;
    let r = vec2f(0.55 / 2048.0);
    let light = textureSampleCompareLevel(shadows, compare_, uv + r, layer, z)
        + textureSampleCompareLevel(shadows, compare_, uv - r, layer, z)
        + textureSampleCompareLevel(shadows, compare_, uv + vec2f(-r.x, r.y), layer, z)
        + textureSampleCompareLevel(shadows, compare_, uv + vec2f(r.x, -r.y), layer, z);
    return 1.0 - light * 0.25;
}

fn dark(p: vec3f) -> f32 {
    if ((F.flags & NO_SHADOWS) != 0u || wood.shade <= 0.0 || cloud_shut(F) >= 1.0) { return 0.0; }
    var range = length(p);
    if (range >= 1204.0) { return 0.0; }
    let lxy = light_xy(p);
    let lsun = dot(p, F.sun);
    var shadow = 0.0;
    var left = 1.0;
    for (var i = 0u; i < 3u; i++) {
        let shift = select(select(wood.snap0, wood.snap1, i == 1u), wood.snap2, i == 2u);
        let scale = f32(1u << (2u * i));
        let q = vec3f((lxy + shift) / (SPAN * scale), 0.5 - lsun / (256.0 * scale));
        let weight = detail(q, range);
        if (weight > 0.0) { shadow += left * weight * occlusion(q, i); }
        left *= 1.0 - weight;
        if (left <= 0.0) { break; }
        range *= 0.25;
    }
    return min(1.0, shadow * wood.shade) * (1.0 - cloud_shut(F));     // no sun, no shadow of it
}
