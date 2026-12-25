// WHY: the measured maps of the real Earth, in front of biome.wgsl when `?world=earth`. They have a group of their own, so that no
// pass has to know of them: src/gpu/earth.ts hands it to whatever reads one. In every other world earth-none.wgsl stands here.
@group(1) @binding(0) var earth_land : texture_2d<f32>;        // root of the height, root of the roughness
@group(1) @binding(1) var earth_air : texture_2d<f32>;         // how dry, warmth of the year, of the warmest month
@group(1) @binding(2) var earth_between : sampler;

const EARTH_TEXEL = 11119.5;     // metres from one height to the next, along a meridian

fn earth_uv(up: vec3f) -> vec2f {
    return vec2f((EARTH_TURNED - atan2(up.z, up.x)) / 6.2831853 + 0.5, atan2(length(up.xz), up.y) / 3.14159265);
}
// Metres above the sea, no finer than cells of h can hold.
fn earth_height(up: vec3f, h: f32) -> f32 {
    let v = textureSampleLevel(earth_land, earth_between, earth_uv(up), max(0.0, log2(h / EARTH_TEXEL))).x;
    return v * abs(v);
}
// How far the land strays from that, metres.
fn earth_rough(up: vec3f) -> f32 {
    let v = textureSampleLevel(earth_land, earth_between, earth_uv(up), 0.0).y;
    return v * v;
}
// Dry from 0 to 1; degrees over the year and in the warmest month, both at the height of the sea.
fn earth_climate(up: vec3f) -> vec3f {
    let v = textureSampleLevel(earth_air, earth_between, earth_uv(up), 0.0).xyz;
    return vec3f(v.x, v.yz * 80.0 - 40.0);
}
