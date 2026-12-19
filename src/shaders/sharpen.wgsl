//! uses tone upscale-record
// WHY: puts the upscaler's result on the page. It is sharpened a little first, with AMD's robust contrast-adaptive
// sharpening (RCAS, from FidelityFX Super Resolution 1) and its limiter: a lobe no stronger than the contrast round
// the pixel allows, so an edge cannot ring. The history is sharpened as it is kept, squeezed under 1, the range the
// limiter's sums assume; the squeeze is undone once, on the result, and held under what the same lobe gives in plain
// light, or a bright edge would turn into a speck. A pixel with little history is left soft (upscale.wgsl).
//
// Derived from AMD FidelityFX Super Resolution 1 (ffx_fsr1.h), Copyright (c) 2021-2023 Advanced Micro Devices, Inc.
// All rights reserved, by way of @pmndrs/upscaler, Copyright (c) 2026 Dennis Smolek, and the author's port for Pinionfall.
// MIT licence: src/gpu/LICENSE-pmndrs-upscaler.txt.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> U : Upscale;
@group(0) @binding(2) var result : texture_2d<f32>;

struct Corner { @builtin(position) at : vec4f }

@vertex
fn corner(@builtin(vertex_index) i: u32) -> Corner {
    let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return Corner(vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0));
}

const LOBE_MOST = 0.25 - 1.0 / 16.0;

fn tap(p: vec2i) -> vec3f {
    return textureLoad(result, clamp(p, vec2i(0), vec2i(i32(U.shown_width), i32(U.shown_height)) - 1), 0).rgb;
}
// FSR's cheap luma, twice over; the two cancels in the ratio.
fn luma2(c: vec3f) -> f32 { return 0.5 * c.r + c.g + 0.5 * c.b; }

@fragment
fn show(in: Corner) -> @location(0) vec4f {
    let p = vec2i(in.at.xy);
    let middle = textureLoad(result, p, 0);
    if ((U.flags & UPSCALE_SHOW_AGE) != 0u) { return vec4f(1.0 - middle.a, middle.a, 0.0, 1.0); }
    //   b
    // d e f
    //   h
    let e = middle.rgb;
    let b = tap(p + vec2i(0, -1));
    let d = tap(p + vec2i(-1, 0));
    let f = tap(p + vec2i(1, 0));
    let h = tap(p + vec2i(0, 1));
    let least = min(min(b, d), min(f, h));
    let most = max(max(b, d), max(f, h));
    // The three divisions are guarded: a black ring is 0 / 0, and a NaN here is a NaN on screen.
    let lower = clamp(luma2(e) / max(min(min(luma2(b), luma2(d)), min(luma2(f), luma2(h))), 1e-6), 0.0, 1.0);
    let to_least = least / (4.0 * max(most, vec3f(1e-6))) * lower;
    let to_most = (vec3f(1.0) - most) / min(4.0 * least - 4.0, vec3f(-1e-4));
    let lobes = max(-to_least, to_most);
    let peak = select(exp2(-2.0 * (1.0 - U.sharpness)), 0.0, U.sharpness <= 0.0);
    let settled = mix(1.0, smoothstep(0.0, 0.5, middle.a), U.young);
    let lobe = max(-LOBE_MOST, min(max(lobes.r, max(lobes.g, lobes.b)), 0.0)) * peak * settled;
    let share = 1.0 / (4.0 * lobe + 1.0);
    let sharp = (lobe * (b + d + f + h) + e) * share;
    let plain = unsqueeze(e);
    let ceiling = plain - 4.0 * lobe * share * max(plain - unsqueeze(max(least, vec3f(0.0))), vec3f(0.0));
    let light = scrub(min(unsqueeze(max(sharp, vec3f(0.0))), ceiling) / max(F.exposure, 1e-6));
    // A hair of noise hides the steps of an 8-bit screen in the dark sky, as in present.wgsl.
    let grain = (unit(hash2(u32(in.at.x), u32(in.at.y))) - 0.5) / 255.0;
    return vec4f(shown(light) + grain, 1.0);
}
