// WHY: fade the moving pressure solve into the travelling ocean, including
// at the bottom of the simulated region and above it on a deep dive.
@group(0) @binding(23) var ocean : texture_3d<f32>;
@group(0) @binding(27) var ocean_air : texture_3d<f32>;

override FAST_AIR: bool = true;
const OCEAN_SIZE = vec3f(64.0, 64.0, 28.0);

fn current_uv(p: vec3f, up: vec3f) -> vec3f {
    if (!FAST_AIR) {
        let size = vec3f(textureDimensions(ocean));
        let along = vec2f(dot(p, sea.across), dot(p, sea.along));
        let h = 2.0 * sea.cell;
        return vec3f(0.5 + (along / h + sea.volume.xy) / size.xy,
            1.0 + ((sea.height + dot(p, up)) / h - sea.volume.z) / size.z);
    }
    let inv_h = 0.5 / sea.cell;
    let along = vec2f(dot(p, sea.across), dot(p, sea.along));
    return vec3f(0.5 + (along * inv_h + sea.volume.xy) * (1.0 / OCEAN_SIZE.xy),
        1.0 + ((sea.height + dot(p, up)) * inv_h - sea.volume.z) * (1.0 / OCEAN_SIZE.z));
}

fn current_uv_step(dir: vec3f, up: vec3f) -> vec3f {
    let inv_h = 0.5 / sea.cell;
    return vec3f(dot(dir, sea.across), dot(dir, sea.along), dot(dir, up)) * (inv_h / OCEAN_SIZE);
}

fn current_weight(uv: vec3f) -> f32 {
    let lateral = max(abs(uv.x - 0.5), abs(uv.y - 0.5));
    let top = select(1.0 - smoothstep(0.76, 1.0, uv.z), 1.0, sea.volume.z >= 0.0);
    return sea.volume.w * (1.0 - smoothstep(0.30, 0.47, lateral)) * smoothstep(0.0, 0.22, uv.z) * top;
}

fn current_at(p: vec3f, up: vec3f, incident: vec3f) -> vec3f {
    if (sea.volume.w == 0.0) { return incident; }
    let uv = current_uv(p, up);
    let weight = current_weight(uv);
    if (weight <= 0.0) { return incident; }
    let v = textureSampleLevel(ocean, level_, uv, 0.0).xyz;
    return mix(incident, sea.across * v.x + sea.along * v.y + up * v.z, weight);
}

fn air_in_water_uv(uv: vec3f) -> f32 {
    let weight = current_weight(uv);
    if (weight <= 0.0) { return 0.0; }
    if (!FAST_AIR) {
        return weight * textureSampleLevel(ocean, level_, uv, 0.0).w;
    }
    return weight * textureSampleLevel(ocean_air, level_, uv, 0.0).x;
}

fn air_in_water(p: vec3f, up: vec3f) -> f32 {
    if (sea.volume.w == 0.0) { return 0.0; }
    return air_in_water_uv(current_uv(p, up));
}
