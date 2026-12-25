//! uses cloud
// WHY: the shadows clouds throw on the land and sea, across three nested cascades (48, 168 and 560 km wide) packed into one
// sheet (.rg, .b and .a) of the table of sunlight (sky.wgsl), which every pass that asks for the sun already holds.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> C : Clouds;
@group(0) @binding(2) var noise_ : texture_3d<f32>;
@group(0) @binding(3) var again : sampler;
@group(0) @binding(4) var out : texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var floors : texture_2d<f32>;
@group(0) @binding(6) var level_ : sampler;

const SEA = 6371.0;

fn land_under(p: vec3f) -> f32 { return textureSampleLevel(floors, level_, floor_uv(p), 0.0).x * C.floor_share; }

fn cast_at(at: vec2f, half: f32, off: vec2f, steps: u32) -> vec2f {
    let gx = at.x * half + off.x;
    let gz = at.y * half + off.y;
    let ground = C.map_x * gx + C.map_z * gz - C.map_up * F.high;
    // Follow the curve of the sea across the wider cascades so a shadow 200 km off lies straight under its cloud.
    let drop = (gx * gx + gz * gz) / (2.0 * SEA);
    let local_up = normalize(C.map_up * SEA + C.map_x * gx + C.map_z * gz);
    let mu = max(dot(F.sun, C.map_up), 0.07);
    let local_mu = max(dot(F.sun, local_up), 0.07);
    let ray = F.sun / mu;
    let tall = C.high - C.low;
    let cell = 2.0 * half / CLOUD_MAP.x;
    let patch_cell = min(cell, 0.75);
    let step = tall / f32(steps);
    let low = C.low + land_under(ground + ray * (C.low + land_under(ground) - drop));
    var depth = 0.0;
    for (var i = 0u; i < steps; i++) {
        let h = (f32(i) + 0.5) / f32(steps);
        let p = ground + ray * (low + h * tall - drop);
        depth += loss_at(cast_body(p, h, patch_at(p, patch_cell), cell)) * step / local_mu;
    }
    // Light that has been thrown about inside comes out below as well: under a cloud it is grey, not night.
    let left = max(exp(-depth), 0.42 / (1.0 + 0.035 * depth));
    return vec2f(left, low);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let at = (vec2f(id.xy) + 0.5) / CLOUD_MAP * 2.0 - 1.0;
    let near_ = cast_at(at, CLOUD_HALF_0, C.map_off, 9u);
    let mid = cast_at(at, CLOUD_HALF_1, C.map_off1, 6u);
    let far = cast_at(at, CLOUD_HALF_2, C.map_off2, 5u);
    textureStore(out, id.xy + vec2u(0u, u32(CLOUD_ROW)), vec4f(near_.x, near_.y, mid.x, far.x));
}
