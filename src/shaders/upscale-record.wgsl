// WHY: what the upscaler (upscale.wgsl) and the pass that shows its result (sharpen.wgsl) share: last frame's view,
// and the squeeze that keeps one bright splat from owning the running mean. The host reads the record's layout from
// this text (src/gpu/upscaler.ts), so no offset is counted by hand.

struct Upscale {
    was_right  : vec3f,     // last frame's view, as it was before its shift
    was_focal  : f32,
    was_up     : vec3f,
    was_width  : f32,       // the picture drawn then, pixels
    was_ahead  : vec3f,
    was_height : f32,
    moved      : vec3f,     // the eye's step since then, metres: here minus there
    shown_width : f32,      // the picture shown, pixels
    shown_height : f32,
    most       : f32,       // frames the history holds at most
    sharpness  : f32,       // 0 to 1: how far the shown picture is sharpened
    young      : f32,       // 0 to 1: how far a pixel with little history is softened instead
    exposure_was : f32,     // the exposure the history was squeezed with
    flags      : u32,
}

const UPSCALE_ROUND    = 4u;
const UPSCALE_RESET    = 1u;    // no history: the first frame, a new size, a new world
const UPSCALE_SHOW_AGE = 2u;    // red where the history is young, green where it is full

// Light squeezed under 1 and back, so that one bright splat cannot own the running mean (FidelityFX's
// invertible tonemap). Both use the largest channel, so a hue survives the round trip.
fn squeeze(c: vec3f) -> vec3f { return c / (1.0 + max(max(c.r, c.g), max(c.b, 0.0))); }
fn unsqueeze(c: vec3f) -> vec3f { return c / (1.0 - min(max(max(c.r, c.g), max(c.b, 0.0)), 0.999)); }

// Unsigned order rejects negative light and both signs of NaN and infinity.
// A floating-point self comparison may be folded away under fast maths.
fn scrub(c: vec3f) -> vec3f {
    return min(select(vec3f(0.0), c, bitcast<vec3u>(c) < vec3u(0x7f800000u)), vec3f(65504.0));
}

// Only on truncating stores. Round to an exactly representable half, including
// ties to even and the constant spacing below the smallest normal half.
fn history_half(c: vec4f) -> vec4f {
    let exponent = bitcast<vec4u>(max(abs(c), vec4f(0.00006103515625))) & vec4u(0x7f800000u);
    let step = bitcast<vec4f>(exponent) / 1024.0;
    return round(c / step) * step;
}
