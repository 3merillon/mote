// WHY: where there is cloud, and how thick. The picture of the sky and the shadows on the ground both ask here, so a shadow
// always lies under the cloud that throws it. Lengths are kilometres from the eye. Whoever uses this file declares `C`,
// `noise_` and `again` (a sampler that repeats).

struct Clouds {
    // Where the eye stands in each size of the noise, already without its whole periods: worked out by the host, which
    // counts in 64 bits (src/gpu/clouds.ts). Taken from the world's middle here, clouds would creep in steps of half a metre.
    body : vec3f, amount : f32,     // share of the sky, 0 to 1
    curl : vec3f, thick : f32,      // sunlight lost for each kilometre of dense cloud
    near_patch : vec3f, low : f32,  // the layer's floor and ceiling above the sea
    far_patch : vec3f, high : f32,
    high_at : vec3f, wisps : f32,   // the thin ice clouds far above
    drift : vec3f, wisp_height : f32,
    was_right : vec3f, was_focal : f32,
    was_up : vec3f, was_width : f32,
    was_ahead : vec3f, was_height : f32,
    moved : vec3f, fresh : u32,     // the eye's step since the last frame, km. fresh: nothing to go on from
    map_x : vec3f, map_half : f32,  // the map of shadows: its axes on the ground, and half its width
    map_z : vec3f, turn : u32,
    map_up : vec3f, most : f32,     // frames gathered
    land_patch : vec3f,
    map_off : vec2f,                // from the eye to the map's middle, km: it moves by whole texels
    // How high the land under the clouds lies (cloud-floor.wgsl): the map's middle seen from the eye, on the same axes, and as it was.
    floor_off : vec2f,
    floor_was_x : vec3f, floor_share : f32,     // 1: the layer follows the land. From space it does not
    floor_was_z : vec3f, land_least : f32,      // the least and the most of it on the map, km
    floor_was_off : vec2f, land_most : f32,
    wind_moved : vec3f,
    map_off1 : vec2f,
    map_off2 : vec2f,
}
const FLOOR_SIDE = 48.0;    // texels of that map
const FLOOR_HALF = 120.0;   // and km from its middle to its rim

const BODY_WIDE = 11.0;     // kilometres after which each reading of the noise repeats
const CURL_WIDE = 1.7;
const NEAR_WIDE = 47.0;
const FAR_WIDE = 390.0;
const LAND_WIDE = 4300.0;
const NOISE_SIZE = 128.0;

// Where on the map of the land under the clouds a place lies.
fn floor_uv(p: vec3f) -> vec2f {
    let at = (vec2f(dot(p, C.map_x), dot(p, C.map_z)) - C.floor_off) / FLOOR_HALF;
    return clamp(at * 0.5 + 0.5, vec2f(0.5 / FLOOR_SIDE), vec2f(1.0 - 0.5 / FLOOR_SIDE));
}

fn level_for(cell: f32, wide: f32) -> f32 { return clamp(log2(max(cell * NOISE_SIZE / wide, 1e-6)), 0.0, 6.0); }

// Turned readings of the noise: along the world's own axes the repeats of all sizes line up, and the clouds stand in columns over the globe.
// Rows of whole numbers at right angles to each other, 3 and 7 long: a whole period stays whole, so what the host counts holds.
fn turned3(q: vec3f) -> vec3f { return vec3f(dot(q, vec3f(2.0, -2.0, 1.0)), dot(q, vec3f(1.0, 2.0, 2.0)), dot(q, vec3f(-2.0, -1.0, 2.0))); }
fn turned7(q: vec3f) -> vec3f { return vec3f(dot(q, vec3f(2.0, 3.0, 6.0)), dot(q, vec3f(3.0, -6.0, 2.0)), dot(q, vec3f(6.0, 2.0, -3.0))); }

// Where dozens of repeats of a small pattern are in view at once, it draws a grid over the globe. Four larger ones take its place, each
// turned its own way.
fn from_space(p: vec3f, cell: f32) -> f32 {
    let land = C.land_patch + p / LAND_WIDE;
    let third = turned3(land);
    let seventh = turned7(land);
    return 0.27 * textureSampleLevel(noise_, again, turned3(seventh.yzx), level_for(cell, LAND_WIDE / 21.0)).a
        + 0.16 * textureSampleLevel(noise_, again, turned3(third.zxy), level_for(cell, LAND_WIDE / 9.0)).a
        + 0.33 * textureSampleLevel(noise_, again, seventh, level_for(cell, LAND_WIDE / 7.0)).a
        + 0.24 * textureSampleLevel(noise_, again, third, level_for(cell, LAND_WIDE / 3.0)).a;
}
// What breaks up the edges of clouds too small to see one by one.
fn ragged(p: vec3f, cell: f32) -> f32 { return textureSampleLevel(noise_, again, turned3(C.far_patch + p / FAR_WIDE), level_for(min(cell, 140.0), FAR_WIDE / 3.0)).a - 0.5; }

// How much of the sky is taken around here, 0 to 1. `cell`: what a pixel covers.
fn patch_at(p: vec3f, cell: f32) -> f32 {
    // Keep 47 km (`NEAR_WIDE`) and 390 km (`FAR_WIDE`) weather systems in place until they truly shrink to a few pixels
    // in orbit, instead of swapping noise fields at 190 km distance where cloud banks are still hundreds of pixels wide.
    let mc = min(cell, 140.0);
    let land = textureSampleLevel(noise_, again, C.land_patch + p / LAND_WIDE, level_for(mc, LAND_WIDE)).a;
    let fade_near = smoothstep(0.85, 3.2, mc);
    let fade_far = smoothstep(3.0, 12.0, mc);
    var space = 0.5;
    if (fade_near > 0.0) { space = from_space(p, mc); }
    var near_ = space;
    if (fade_near < 1.0) {
        let n_raw = textureSampleLevel(noise_, again, C.near_patch + p / NEAR_WIDE, level_for(mc, NEAR_WIDE)).a;
        near_ = mix(n_raw, space, fade_near);
    }
    var far = space;
    if (fade_far < 1.0) {
        let f_raw = textureSampleLevel(noise_, again, C.far_patch + p / FAR_WIDE, level_for(mc, FAR_WIDE)).a;
        far = mix(f_raw, space, fade_far);
    }
    let w = 0.50 * near_ + 0.26 * far + 0.24 * land;
    let clear = 1.0 - min(C.amount, 1.0);
    let broken = smoothstep(clear - 0.17, clear + 0.21, w) * min(1.0, C.amount * 12.0);
    let shut = closed();
    if (shut <= 0.0) { return broken; }
    // Under a closing overcast deck, layer rotated multi-scale rolls so stratocumulus has thick dark bellies and softer breaks.
    let roll = textureSampleLevel(noise_, again, turned3(C.near_patch + p / (NEAR_WIDE * 0.42)), level_for(mc, NEAR_WIDE * 0.42)).g;
    let overcast_deck = clamp(0.64 + 0.34 * (0.55 * w + 0.45 * roll), 0.52, 0.98) * shut;
    return max(broken, overcast_deck);
}
// Past an amount of 1 the gaps between the clouds shut as well; at 2 it is overcast.
fn closed() -> f32 { return clamp(C.amount - 1.0, 0.0, 1.0); }
// Flat below, where the damp air turns to drops, and domed above. The fuller the patch, the taller its clouds.
fn dome_at(h: f32, full: f32, bulge: f32) -> f32 {
    let top = mix(0.30, 1.0, full);
    let floor_ = (0.13 + 0.38 * closed()) * bulge;     // a closed layer hangs down in soft rolls
    return smoothstep(floor_, floor_ + 0.095, h) * (1.0 - smoothstep(0.35 * top, top, h));
}
// From space a pixel holds whole clouds, and they are given by what they come to on the whole: how far that has come in.
fn whole_at(cell: f32) -> f32 { return smoothstep(0.18, 0.85, cell); }
// `h`: height within the layer, 0 to 1.
fn body_at(p: vec3f, h: f32, full: f32, cell: f32, plain: bool) -> f32 {
    // Above the top of its dome there is nothing: said before the noise is read.
    if (full <= 0.002 || h <= 0.0 || h >= mix(0.30, 1.0, full)) { return 0.0; }
    // The small noise repeats every few pixels there and would show as a weave, so what breaks them up comes from a larger one.
    let whole_ = whole_at(cell);
    var whole_cloud = 0.0;
    if (whole_ > 0.0) {
        let far_thin = mix(1.0, 0.58, smoothstep(160.0, 520.0, cell));
        whole_cloud = 0.016 * far_thin * smoothstep(0.18, 0.98, full + 0.45 * ragged(p, cell)) * dome_at(h, full, 0.0);
    }
    if (whole_ >= 1.0) { return whole_cloud; }
    let n = textureSampleLevel(noise_, again, C.body + p / BODY_WIDE, level_for(cell, BODY_WIDE));
    var bulge = n.b;
    var grain = select(n.r, n.g, plain);
    if (closed() > 0.0) {
        let cross_n = textureSampleLevel(noise_, again, turned3(C.body + p / (BODY_WIDE * 1.7)), level_for(cell, BODY_WIDE * 1.7));
        bulge = mix(bulge, 0.55 * bulge + 0.45 * cross_n.b, closed());
        grain = mix(grain, 0.58 * grain + 0.42 * cross_n.r, closed());
    }
    let least = 1.0 - 0.80 * full;
    let d = clamp((mix(grain, 0.42 + 0.58 * grain, closed()) * dome_at(h, full, bulge) - 0.34 * least) / (1.0 - 0.34 * least) - 0.30 * least, 0.0, 1.0);
    if (whole_ <= 0.0) { return d; }
    // Cap near-field saturation at 0.22 inside the orbital crossfade so `loss_at`'s `smoothstep(0, 0.22, d)` glides
    // smoothly across the transition band instead of staying pinned at 1.0 and dropping off a cliff.
    let soft_d = mix(d, min(d, 0.22), smoothstep(0.0, 0.25, whole_));
    return mix(soft_d, whole_cloud, whole_);
}
// Far off the noise comes down to its mean, so a cloud loses as much of its rim there as close by.
fn curled(d: f32, p: vec3f, h: f32, cell: f32) -> f32 {
    if (d <= 0.0 || whole_at(cell) >= 1.0) { return d; }
    var c = textureSampleLevel(noise_, again, C.curl + p / CURL_WIDE, level_for(cell, CURL_WIDE)).b;
    // Close by, the heads carry smaller heads.
    let close = 1.0 - smoothstep(0.004, 0.018, cell);
    if (close > 0.0) {
        let small = textureSampleLevel(noise_, again, (C.curl + p / CURL_WIDE).yzx * 5.0, level_for(cell, CURL_WIDE / 5.0)).b;
        c = mix(c, 0.74 * c + 0.26 * small, close);
    }
    // Wisps below, where the cloud frays, and round heads above.
    // The two are opposites: blended over a wide band, as at first, they came to nothing just where small clouds lie.
    let bite = clamp(mix(c, 1.0 - c, smoothstep(0.03, 0.10, h)) * 2.2 - 0.62, 0.0, 1.0) * 0.40;
    // What stands for whole clouds has lost its rims already: bitten once more, nothing was left of it above 300 km.
    return mix(clamp((d - bite * (1.0 - 0.8 * d)) / (1.0 - 0.7 * bite), 0.0, 1.0), d, whole_at(cell));
}
// For the three shadow cascades: mip-filtered to each cascade's texel size so far cascades stay steady, without the
// horizontal-ray `whole_at` dilution that would make distant cloud shadows pale.
fn cast_body(p: vec3f, h: f32, full: f32, cell: f32) -> f32 {
    if (full <= 0.002 || h <= 0.0 || h >= mix(0.30, 1.0, full)) { return 0.0; }
    let n = textureSampleLevel(noise_, again, C.body + p / BODY_WIDE, level_for(cell, BODY_WIDE));
    var bulge = n.b;
    var grain = n.r;
    if (closed() > 0.0) {
        let cross_n = textureSampleLevel(noise_, again, turned3(C.body + p / (BODY_WIDE * 1.7)), level_for(cell, BODY_WIDE * 1.7));
        bulge = mix(bulge, 0.55 * bulge + 0.45 * cross_n.b, closed());
        grain = mix(grain, 0.58 * grain + 0.42 * cross_n.r, closed());
    }
    let least = 1.0 - 0.80 * full;
    let d = clamp((mix(grain, 0.42 + 0.58 * grain, closed()) * dome_at(h, full, bulge) - 0.34 * least) / (1.0 - 0.34 * least) - 0.30 * least, 0.0, 1.0);
    if (d <= 0.0) { return 0.0; }
    var c = textureSampleLevel(noise_, again, C.curl + p / CURL_WIDE, level_for(cell, CURL_WIDE)).b;
    let close = 1.0 - smoothstep(0.004, 0.018, cell);
    if (close > 0.0) {
        let small = textureSampleLevel(noise_, again, (C.curl + p / CURL_WIDE).yzx * 5.0, level_for(cell, CURL_WIDE / 5.0)).b;
        c = mix(c, 0.74 * c + 0.26 * small, close);
    }
    let bite = clamp(mix(c, 1.0 - c, smoothstep(0.03, 0.10, h)) * 2.2 - 0.62, 0.0, 1.0) * 0.40;
    return clamp((d - bite * (1.0 - 0.8 * d)) / (1.0 - 0.7 * bite), 0.0, 1.0);
}
// From how full of drops it is to how fast light is lost: an edge a few tens of metres deep, not a fog.
fn loss_at(d: f32) -> f32 { return C.thick * smoothstep(0.0, 0.22, d); }
