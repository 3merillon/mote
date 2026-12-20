// WHY: the cloud settings, world-locked noise phases, nested light-cache anchors and last frame's view,
// read by every cloud pass and by shade.wgsl. Its layout is read straight from this text (src/gpu/layout.ts).

const CLOUD_NOISE_SIZE  = 96u;      // periodic 3D value and Worley noise
const CLOUD_DETAIL_SIZE = 48u;      // periodic 3D high-frequency Worley erosion tile
const CLOUD_CACHE_X     = 64u;      // horizontal texels of each nested 3D light cache
const CLOUD_CACHE_Y     = 24u;      // vertical slices through the cloud deck
const CLOUD_INNER_HALF  = 12.0;     // km: half-width of the near cascade (375 m texels)
const CLOUD_OUTER_HALF  = 56.0;     // km: half-width of the far cascade (1.75 km texels)

const CLOUD_MACRO_A_KM  = 4200.0;   // synoptic weather fronts and clear continental belts, never tiles from orbit
const CLOUD_MACRO_B_KM  = 240.0;    // regional cumulus decks and broken cloud streets (incommensurate with A)
const CLOUD_SHAPE_KM    = 17.0;     // individual billowing cumulus towers
const CLOUD_DETAIL_KM   = 2.6;      // fine cauliflower edge erosion
const CLOUD_CIRRUS_KM   = 58.0;     // high ice streaks

const CLOUD_FLAG_RESET     = 2u;    // discard previous cloud temporal history
const CLOUD_FLAG_CACHED    = 4u;    // local 3D light caches hold valid data for this altitude

struct CloudFrame {
    eye_up        : vec3f,          // straight up at the eye, unit length (worked out in 64-bit on the host)
    cover         : f32,            // 0 to 1: how much of the sky is covered (0 switches clouds off)
    c_right       : vec3f,          // world-locked tangent east axis of the nested light caches
    base          : f32,            // cloud base above the sea, km
    c_fwd         : vec3f,          // world-locked tangent north axis of the nested light caches
    thick         : f32,            // thickness of the main cloud layer, km
    c_up          : vec3f,          // world-locked up axis of the nested light caches
    density       : f32,            // extinction multiplier
    inner_off     : vec3f,          // from the inner cache's centre to the eye, km
    inner_half    : f32,            // half-width of the inner cache, km
    outer_off     : vec3f,          // from the outer cache's centre to the eye, km
    outer_half    : f32,            // half-width of the outer cache, km
    phase_macro_a : vec3f,          // eye / CLOUD_MACRO_A_KM mod 1 (64-bit on host, zero Earth-scale jitter)
    shafts        : f32,            // sun shafts through cloud openings, 0 to 2
    phase_macro_b : vec3f,          // eye / CLOUD_MACRO_B_KM mod 1
    cirrus        : f32,            // high ice-veil strength, 0 to 1
    phase_shape   : vec3f,          // (eye - drift) / CLOUD_SHAPE_KM mod 1
    wind_time     : f32,            // integrated wind phase for internal billowing
    phase_detail  : vec3f,          // (eye - drift * 1.15) / CLOUD_DETAIL_KM mod 1
    flags         : u32,
    phase_cirrus  : vec3f,          // (eye - drift * 1.4) / CLOUD_CIRRUS_KM mod 1
    erosion       : f32,            // edge breakup strength
    wind_dir      : vec3f,          // prevailing wind, in world axes
    half_width    : f32,            // half-res cloud buffer width, pixels
    moved_km      : vec3f,          // (eye - was_eye) - wind_step, km: exact 3D cloud reprojection step
    half_height   : f32,            // half-res cloud buffer height, pixels
    was_right     : vec3f,          // last frame's view basis, for half-res cloud temporal reprojection
    was_focal     : f32,
    was_up        : vec3f,
    was_width     : f32,
    was_ahead     : vec3f,
    was_height    : f32,
}

// The ground samples a different part of each pixel every frame. Keep the coarser cloud grid still,
// then look up the clouds at the ground's shifted position when putting the two together.
fn cloud_pixel(f: Frame, p: vec2u) -> vec2f { return (vec2f(p) + 0.5) * 2.0 + f.shift; }
