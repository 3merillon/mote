//! uses upscale-record
// WHY: smoothing over time and the upscaler, in one pass at the size shown. Each frame is drawn shifted by under a
// pixel, a different shift every frame (src/gpu/upscaler.ts), so its samples land between last frame's. Kept in a
// history at the size shown, they add up to many samples a pixel: edges lose their stairs, and a picture drawn at
// 1440 lines shows detail at 2160 that no single frame of it holds.
//
// The terrain is still, so where its surface was last frame is known from its
// depth, which is the winning splat's (plan, note 7), the eye's step and last frame's view. Never from a velocity
// target, and never from a random splat, or the history would flicker.
//
// What last frame saw there is kept only if it was the same surface: if something nearer stood in front of it then,
// the history is let go (the depth test of FidelityFX Super Resolution 2, one-sided as there: a tap behind is
// no witness). What survives is held inside the colours this frame finds round the pixel (a variance clip in YCoCg),
// so ground that changes its look, as when finer detail slides in, cannot leave a trail.
//
// Derived from @pmndrs/upscaler, Copyright (c) 2026 Dennis Smolek, and from AMD FidelityFX Super Resolution 2,
// Copyright (c) 2021-2023 Advanced Micro Devices, Inc. All rights reserved. Both under the MIT licence:
// src/gpu/LICENSE-pmndrs-upscaler.txt. By way of the author's port for the game Pinionfall, with the water, the mesh
// classes, the locks, the reactive mask and the exposure histogram taken out.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> U : Upscale;
@group(0) @binding(2) var picture : texture_2d<f32>;                // this frame, filtered: light, and nearness times F.deep
@group(0) @binding(3) var history : texture_2d<f32>;                // last frame's result, squeezed; its age in the fourth
@group(0) @binding(4) var smooth_ : sampler;
@group(0) @binding(5) var<storage, read> was_far : array<f32>;     // how far each shown pixel's surface was, metres; sky below 0
@group(0) @binding(6) var result : texture_storage_2d<rgba16float, write>;
@group(0) @binding(7) var<storage, read_write> far : array<f32>;
@group(0) @binding(10) var cloud_pic : texture_2d<f32>;
@group(0) @binding(11) var cloud_far : texture_2d<f32>;

override DIRECT: bool = false;
const PI = 3.14159265;
const SKY = -1.0;
const ENDLESS = 1e30;
// How far a tap must stand in front of where the surface was expected before it counts as something else, as a
// share of the distance. FidelityFX's tolerance, 1.37e-5 of half the picture's diagonal, is 2 % at 1440 lines.
const APART = 0.02;
// A slope's own change of depth across a pixel is not a separation: up to this share of the distance.
const RELIEF_MOST = 0.15;
const TAP_LEAST = 6.1e-4;
// How many standard deviations of this frame's neighbourhood the history may stray.
const CLIP_GAMMA = 1.0;
// A still picture: the box comes from one shift's 3x3, and fine ground converged on all shifts lies outside some
// of them. Re-clipped every frame, a still picture would never settle. So the box widens while the eye is still.
const STILL_RELAX = 2.5;
const STILL_LO = 0.05;      // pixels of motion where that begins to fade
const STILL_HI = 0.75;
// A pixel with little history is this frame's samples almost alone, a whole pixel from last frame's: with the
// sharp kernel, a different picture every frame, which crawls in flight. So the kernel widens as history thins.
const YOUNG_KERNEL = 0.5;
const YOUNG_AGE = 0.25;

fn lanczos2(x: f32) -> f32 {
    let a = abs(x);
    if (a < 1e-4) { return 1.0; }
    if (a >= 2.0) { return 0.0; }
    let p = PI * a;
    return 2.0 * sin(p) * sin(p * 0.5) / (p * p);
}

fn ycocg(c: vec3f) -> vec3f { return vec3f(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * c.r - 0.5 * c.b, -0.25 * c.r + 0.5 * c.g - 0.25 * c.b); }
fn rgb(c: vec3f) -> vec3f { return vec3f(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }

// Catmull-Rom in five bilinear taps (Jimenez 2016): bicubic keeps the history crisp where bilinear would blur it a
// little more every frame. Held inside its five taps, so its overshoot cannot become a bright speck.
fn from_history(uv: vec2f, shown: vec2f) -> vec4f {
    let at = uv * shown;
    let one = floor(at - 0.5) + 0.5;
    let f = at - one;
    let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
    let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
    let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
    let w3 = f * f * (-0.5 + 0.5 * f);
    let w12 = w1 + w2;
    let t0 = (one - 1.0) / shown;
    let t3 = (one + 2.0) / shown;
    let t12 = (one + w2 / w12) / shown;
    let s0 = textureSampleLevel(history, smooth_, vec2f(t0.x, t12.y), 0.0);
    let s1 = textureSampleLevel(history, smooth_, vec2f(t12.x, t0.y), 0.0);
    let s2 = textureSampleLevel(history, smooth_, t12, 0.0);
    let s3 = textureSampleLevel(history, smooth_, vec2f(t3.x, t12.y), 0.0);
    let s4 = textureSampleLevel(history, smooth_, vec2f(t12.x, t3.y), 0.0);
    let k = vec4f(w0.x * w12.y, w12.x * w0.y, w12.x * w12.y, w3.x * w12.y);
    let k4 = w12.x * w3.y;
    let mean = (s0 * k.x + s1 * k.y + s2 * k.z + s3 * k.w + s4 * k4) / (k.x + k.y + k.z + k.w + k4);
    let c = clamp(mean, min(min(min(s0, s1), min(s2, s3)), s4), max(max(max(s0, s1), max(s2, s3)), s4));
    return clean_history(c);
}

fn clean_history(c: vec4f) -> vec4f {
    let age = select(0.0, c.a, bitcast<u32>(c.a) < 0x7f800000u);
    return vec4f(min(scrub(c.rgb), vec3f(0.999)), clamp(age, 0.0, 1.0));
}

// Towards the middle of the box until it is inside (Playdead's clip): no change of hue at the corners, as a clamp
// would make. An axis that has no extent and no offset does not constrain.
fn into_box(middle: vec3f, half_: vec3f, c: vec3f) -> vec3f {
    let d = c - middle;
    let s = (half_ + 1e-6) / max(abs(d), vec3f(1e-6));
    return middle + d * min(1.0, min(s.x, min(s.y, s.z)));
}

fn keep_history(pixel: vec2u, value: vec4f) {
    var kept = value;
    if ((U.flags & UPSCALE_ROUND) != 0u) { kept = history_half(kept); }
    textureStore(result, pixel, kept);
}

// The pixels of this frame that a group of 8 x 8 shown ones looks at, fetched once: each looks at nine. The picture drawn is never
// larger than the one shown, so eight of them and one on each side are enough, and one more for rounding. Light squeezed, as
// YCoCg, and nearness: below zero where the water pass wrote it.
const EDGE = 11;
var<workgroup> near_by : array<vec4f, 121>;
fn ray_of(at: vec2f) -> vec3f {
    let axis = axis_of(F);
    return F.ahead + (F.right * (at.x - axis.x) + F.up * (axis.y - at.y)) / F.focal;
}

// Where the sample of a shown pixel would lie among the pixel numbers of this frame: pixel i's own lies at i + 0.5 - shift.
fn among(id: vec2u) -> vec2f { return (vec2f(id) + 0.5) / vec2f(U.shown_width, U.shown_height) * vec2f(F.width, F.height) - 0.5 + F.shift; }

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let last = vec2i(vec2f(F.width, F.height)) - 1;
    let first = vec2i(round(among(group.xy * 8u))) - 1;
    let cloud_last = vec2i(textureDimensions(cloud_far)) - 1;
    for (var k = i32(l); k < EDGE * EDGE; k += 64) {
        let p = clamp(first + vec2i(k % EDGE, k / EDGE), vec2i(0), last);
        let c = textureLoad(picture, p, 0);
        var w = c.w;
        if (F.clouds.z > 0.0) {
            let unshifted = vec2f(p) + 0.5 - F.shift;
            let c_pic = textureSampleLevel(cloud_pic, smooth_, unshifted / vec2f(F.width, F.height), 0.0);
            let cq = unshifted * 0.5 - 0.5;
            let cb = vec2i(floor(cq));
            let cf = cq - vec2f(cb);
            var km_sum = 0.0;
            var km_w = 0.0;
            for (var m = 0; m < 4; m++) {
                let co = vec2i(m & 1, m >> 1);
                let tap_km = textureLoad(cloud_far, clamp(cb + co, vec2i(0), cloud_last), 0).x;
                if (tap_km < 1e5) {
                    let bw = select(1.0 - cf.x, cf.x, co.x == 1) * select(1.0 - cf.y, cf.y, co.y == 1);
                    km_sum += tap_km * bw;
                    km_w += bw;
                }
            }
            if (km_w > 1e-4) {
                let c_km = km_sum / km_w;
                let rp = ray_of(vec2f(p) + 0.5);
                let zc = max(c_km * 1000.0 * dot(normalize(rp), F.ahead), F.near);
                let wc = min(F.deep / zc, 60000.0);
                if (F.high > F.clouds.y) {
                    if ((w == 0.0 && c_pic.a < 0.985) || (wc > abs(w) && c_pic.a < 0.55)) { w = wc; }
                } else if (w == 0.0 && c_pic.a < 0.985) {
                    w = wc;
                }
            }
        }
        near_by[k] = vec4f(ycocg(squeeze(scrub(c.rgb) * F.exposure)), w);
    }
    workgroupBarrier();
    let shown = vec2f(U.shown_width, U.shown_height);
    let size = vec2f(F.width, F.height);
    if (f32(id.x) >= shown.x || f32(id.y) >= shown.y) { return; }
    let slot = u32(id.y) * u32(shown.x) + u32(id.x);
    let uv = (vec2f(id.xy) + 0.5) / shown;
    let at = uv * size;                     // in the picture drawn, as if it had not been shifted
    let src = among(id.xy);
    let base = vec2i(round(src));
    let row = (base.y - first.y) * EDGE + base.x - first.x;         // of the middle one of the nine

    // This frame's 3x3, and the nearest surface in it: a thin stone before the hills carries its own motion.
    var nearest = 0.0;
    var farthest = ENDLESS;
    for (var k = 0; k < 9; k++) {
        // Only the water pass writes a signed distance. The sign on the middle one is asked again for the blend.
        let w = abs(near_by[row + (k / 3 - 1) * EDGE + k % 3 - 1].w);
        nearest = max(nearest, w);
        if (w > 0.0) { farthest = min(farthest, w); }
    }
    let ground = nearest > 0.0;
    let ray = F.ahead + (F.right * (at.x - 0.5 * size.x) + F.up * (0.5 * size.y - at.y)) / F.focal;
    let z = F.deep / max(nearest, 1e-30);
    // A point of ground seen from the eye, or a direction of sky, which the eye's step does not move.
    let rel = select(normalize(ray), ray * z, ground);
    let was_rel = select(rel, rel + U.moved, ground);
    let was_z = dot(was_rel, U.was_ahead);
    let was_uv = (0.5 * vec2f(U.was_width, U.was_height) + vec2f(dot(was_rel, U.was_right), -dot(was_rel, U.was_up)) * U.was_focal / max(was_z, 1e-9))
        / vec2f(U.was_width, U.was_height);
    let behind = was_z <= select(1e-6, F.near, ground);
    let off = behind || any(was_uv < vec2f(0.0)) || any(was_uv > vec2f(1.0));
    let fresh = (U.flags & UPSCALE_RESET) != 0u || off;

    // Was it the same surface? Each tap at its place last frame votes; one that recognises it is enough.
    // The history is on the unshifted output grid. Even when upscaling,
    // exactly one depth and colour tap contributes at a stationary eye.
    var uncovered = 0.0;
    if (!fresh) {
        let expected = select(ENDLESS, length(was_rel), ground);
        let relief = select(0.0, min(F.deep / farthest - z, RELIEF_MOST * z) * length(ray), ground && farthest < ENDLESS);
        let tolerance = APART * expected + max(relief, 0.0);
        if (DIRECT) {
            let tap = was_far[slot];
            let nearer = expected - select(tap, ENDLESS, tap < 0.0);
            if (nearer > 0.0) { uncovered = 1.0 - clamp(tolerance / nearer, 0.0, 1.0); }
        } else {
            let pos = was_uv * shown - 0.5;
            let b = vec2i(floor(pos));
            let f = fract(pos);
            var sure = 0.0;
            var voted = false;
            for (var k = 0; k < 4; k++) {
                let o = vec2i(k & 1, k >> 1);
                let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
                if (w <= TAP_LEAST) { continue; }
                let q = clamp(b + o, vec2i(0), vec2i(shown) - 1);
                var tap = was_far[u32(q.y) * u32(shown.x) + u32(q.x)];
                if (tap < 0.0) { tap = ENDLESS; }
                let nearer = expected - tap;
                sure = max(sure, select(1.0, clamp(tolerance / nearer, 0.0, 1.0), nearer > 0.0));
                voted = true;
            }
            uncovered = select(0.0, 1.0 - sure, voted);
        }
    }

    var past = vec4f(0.0);
    if (!fresh) {
        if (DIRECT) {
            past = clean_history(textureLoad(history, id.xy, 0));
        } else {
            past = from_history(was_uv, shown);
        }
        let ratio = F.exposure / max(U.exposure_was, 1e-6);
        if (abs(ratio - 1.0) > 1e-4) { past = vec4f(squeeze(unsqueeze(past.rgb) * ratio), past.a); }
    }
    let kept = past.a * (1.0 - uncovered);
    let soft = U.young * (1.0 - smoothstep(0.0, YOUNG_AGE, kept));
    let kernel = mix(1.0, YOUNG_KERNEL, soft);

    // This frame at this pixel: a Lanczos window over the 3x3, at the distances to where the samples truly lie.
    var sum = vec3f(0.0);
    var weights = 0.0;
    var m1 = vec3f(0.0);
    var m2 = vec3f(0.0);
    var low = vec3f(1e5);
    var high = vec3f(-1e5);
    // The three columns share their horizontal weights across all three rows.
    // Keep the same clamp for repeated edge pixels and the same order of sums.
    var wx: vec3f;
    var wy: vec3f;
    for (var j = 0; j < 3; j++) {
        let q = clamp(base + vec2i(j - 1), vec2i(0), last);
        let d = (src - vec2f(q)) * kernel;
        wx[j] = lanczos2(d.x);
        wy[j] = lanczos2(d.y);
    }
    for (var k = 0; k < 9; k++) {
        let w = wx[k % 3] * wy[k / 3];
        let y = near_by[row + (k / 3 - 1) * EDGE + k % 3 - 1].xyz;
        sum += y * w;
        weights += w;
        m1 += y;
        m2 += y * y;
        low = min(low, y);
        high = max(high, y);
    }
    // The window's lobes go below zero: what it gives is held inside the 3x3, or edges would ring.
    let now = rgb(clamp(sum / max(weights, 1e-4), low, high));
    // Surer where one of this frame's samples fell on the pixel than where it lies between them.
    let confidence = clamp(1.0 - length(src - vec2f(base)), 0.25, 1.0);

    // Kept for the next frame's test: the distance of this pixel's own surface, never the nearest round it. The 3x3 moves
    // with each frame's shift, so the nearest round it was a stone in one frame and the ground behind in the next, and
    // the ground just beyond every outline was taken for ground just uncovered: its history was let go at rest.
    let own = abs(near_by[row].w);
    far[slot] = select(SKY, length(ray) * F.deep / max(own, 1e-30), own > 0.0);
    if (fresh) {
        keep_history(id.xy, vec4f(now, 1.0 / U.most));
        return;
    }

    var count = past.a * U.most;
    let mean = m1 / 9.0;
    let spread = sqrt(max(m2 / 9.0 - mean * mean, vec3f(0.0)));
    let y_past = ycocg(past.rgb);
    let contrast = high.x - low.x;
    let outside = max(max(low.x - y_past.x, y_past.x - high.x), 0.0);
    let matches = 1.0 - smoothstep(max(contrast * 0.5, 0.025), max(contrast * 1.25, 0.075), outside);
    let moved_px = length((was_uv - uv) * size);
    let still = (1.0 - smoothstep(STILL_LO, STILL_HI, moved_px)) * clamp(count / U.most, 0.0, 1.0) * (1.0 - uncovered) * matches * select(0.0, 1.0, ground);
    let reach = spread * CLIP_GAMMA * (1.0 + STILL_RELAX * still);
    let pad = vec3f(0.004) * still * 0.5;
    let lo = max(mean - reach, low - pad);
    let hi = min(mean + reach, high + pad);
    let clipped = into_box(0.5 * (lo + hi), max(0.5 * (hi - lo), vec3f(1e-5)), y_past);
    let strayed = length(y_past - clipped);

    count *= 1.0 - uncovered;
    let counted = min(count + 1.0, U.most);
    var alpha = clamp(confidence / counted, 1.0 / U.most, 1.0);
    alpha = max(alpha, uncovered);
    if (near_by[row].w < 0.0) { alpha = max(alpha, 0.42); }
    // History that had to be pulled far into the box is let go a little faster, so a missed trail fades quickly.
    alpha = max(alpha, smoothstep(0.03, 0.25, strayed) * 0.45);
    keep_history(id.xy, vec4f(scrub(mix(rgb(clipped), now, alpha)), counted / U.most));
}
