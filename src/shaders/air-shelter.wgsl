//! uses sky-grid
// WHY: no sky, no blue. Air is blue because the day shines into it, and nothing told it when it does not: a hall deep in the World Tree or a cave behind a bend was filled with the haze of open country, brighter than its own
// walls. The probes round the eye (sky-cones.wgsl) know for each place how much of the sky is seen from there. The ground goes by them, and now the air in front of it does.
//
// Whoever uses this declares `openings` and `level_`, and `among_greats` for worlds with great holes: in those the gas has its own shade (gas-shade.wgsl).

const ENOUGH_SKY = 0.4;        // so much of it lights the air as well as all of it does: on open land, in valleys and in woods nothing changes
const SHELTER_FAR = 30000.0;    // metres. From there on the probes stand too far apart to tell a valley from a cave, and what lies nearer than that is most of what one sees of any hollow

fn open_there(rel: vec3f, level: u32) -> f32 {
    let wide = f32(SKY_PROBES);
    let p = clamp((rel + grid_shift(level)) / (2.0 * sky_step(level)) + 0.5 * (wide + 1.0), vec3f(0.5), vec3f(wide - 0.5));
    var all_ = vec4f(0.0);
    for (var ring = 0u; ring < 3u; ring++) { all_ += textureSampleLevel(openings, level_, (p + vec3f(f32(ring), 0.0, f32(level)) * wide) / (wide * vec3f(3.0, 1.0, f32(SKY_SCALES))), 0.0); }
    return dot(all_, vec4f(1.0 / 12.0));
}
// How much of the light of day comes to the air at a place, 0 to 1. `rel`: metres from the eye.
fn day_there(rel: vec3f) -> f32 {
    let away = length(rel);
    if ((F.flags & VOLUME_SKY) == 0u || away >= SHELTER_FAR) { return 1.0; }
    let level = clamp(log2(max(away, 0.25) * 2.75), 0.0, f32(sky_scales() - 2u));
    let k = u32(level);
    let day = smoothstep(0.0, ENOUGH_SKY, mix(open_there(rel, k), open_there(rel, k + 1u), fract(level)));
    if (day >= 1.0) { return 1.0; }
    let elsewhere = select(0.0, among_greats(0.001 * (rel - F.middle)), F.great_count > 0u);
    return mix(day, 1.0, max(elsewhere, smoothstep(0.6, 1.0, away / SHELTER_FAR)));
}
// The same for all of the air as far as `rel`, for whoever adds that up in one go.
fn day_on_the_way(rel: vec3f) -> f32 {
    let away = length(rel);
    let near = min(1.0, SHELTER_FAR / max(away, 1.0));
    var day = 0.0;
    for (var k = 0u; k < 4u; k++) { day += 0.25 * day_there(rel * (near * (f32(k) + 0.5) / 4.0)); }
    return mix(1.0, day, near);
}
