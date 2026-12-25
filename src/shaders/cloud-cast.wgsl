//! uses cloud
// WHY: the shadows clouds throw on the land. For each place on a map 48 km wide this follows the sun's ray up through the
// layer once a frame. The answer goes into the lower part of the table of sunlight (sky.wgsl), which every pass that asks
// for the sun already holds, so none of them needs one more texture.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> C : Clouds;
@group(0) @binding(2) var noise_ : texture_3d<f32>;
@group(0) @binding(3) var again : sampler;
@group(0) @binding(4) var out : texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var floors : texture_2d<f32>;
@group(0) @binding(6) var level_ : sampler;

const STEPS = 9u;

fn land_under(p: vec3f) -> f32 { return textureSampleLevel(floors, level_, floor_uv(p), 0.0).x * C.floor_share; }

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let at = (vec2f(id.xy) + 0.5) / CLOUD_MAP * 2.0 - 1.0;
    // The place at the height of the sea, from the eye. The map is level: at its rim the world has dropped 45 m.
    let ground = C.map_x * (at.x * C.map_half + C.map_off.x) + C.map_z * (at.y * C.map_half + C.map_off.y) - C.map_up * F.high;
    let mu = max(dot(F.sun, C.map_up), 0.07);
    let ray = F.sun / mu;                   // a kilometre up
    let tall = C.high - C.low;
    let cell = 2.0 * C.map_half / CLOUD_MAP.x;
    var depth = 0.0;
    let step = tall / f32(STEPS);
    let low = C.low + land_under(ground + ray * (C.low + land_under(ground)));
    for (var i = 0u; i < STEPS; i++) {
        let h = (f32(i) + 0.5) / f32(STEPS);
        let p = ground + ray * (low + h * tall);
        // Its rim is eaten here too: a wisp nobody sees must not darken the land.
        depth += loss_at(curled(body_at(p, h, patch_at(p, cell), cell, false), p, h, cell)) * step / mu;
    }
    // Light that has been thrown about inside comes out below as well: under a cloud it is grey, not night.
    let left = max(exp(-depth), 0.42 / (1.0 + 0.035 * depth));
    textureStore(out, id.xy + vec2u(0u, u32(CLOUD_ROW)), vec4f(left, low, 0.0, 1.0));
}
