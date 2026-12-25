//! uses air sky cloud light
// WHY: the clouds as seen from the eye, at half the picture's width and height. Each ray walks through the layer and adds up
// what the drops throw towards the eye. A few dozen steps would show as bands, so each frame starts them at another place and
// they are gathered over time, at the distance of the cloud itself: that holds while the eye flies past.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> C : Clouds;
@group(0) @binding(2) var noise_ : texture_3d<f32>;
@group(0) @binding(3) var again : sampler;
@group(0) @binding(4) var level_ : sampler;
@group(0) @binding(5) var<storage, read> seen : array<vec2u>;
@group(0) @binding(6) var through : texture_2d<f32>;
@group(0) @binding(7) var many : texture_2d<f32>;
@group(0) @binding(8) var whole : texture_2d_array<f32>;
@group(0) @binding(9) var added : texture_3d<f32>;
@group(0) @binding(10) var left_ : texture_3d<f32>;
@group(0) @binding(11) var past : texture_2d<f32>;              // light, and what is left of the light behind
@group(0) @binding(12) var past_far : texture_2d<f32>;          // how far the cloud is, km, and how many frames are in it
@group(0) @binding(13) var out : texture_storage_2d<rgba16float, write>;
@group(0) @binding(14) var out_far : texture_storage_2d<rg32float, write>;
@group(0) @binding(15) var floors : texture_2d<f32>;
@group(0) @binding(16) var hull : texture_depth_2d;

const NOTHING = 1e8;
const LOOKS = 14u;
const WISP_MEAN = 0.51;         // what the three readings of the small noise in `wisps` come to on average

fn land_under(p: vec3f) -> f32 { return textureSampleLevel(floors, level_, floor_uv(p), 0.0).x * C.floor_share; }

// Where a ray meets the sphere `to` km above the sea: nearer and further, or y < x.
fn meets(high: f32, mu: f32, perp: f32, to: f32) -> vec2f {
    let b = (SEA + high) * mu;
    let c = (high - to) * (2.0 * SEA + high + to);
    if (high > SEA && perp >= 0.0) {
        let rt = SEA + to;
        let d_far = (rt - perp) * (rt + perp);
        if (b >= 0.0 || d_far < 0.0) { return vec2f(1.0, 0.0); }
        let far_t = -b + sqrt(d_far);
        return vec2f(c / far_t, far_t);
    }
    let d = b * b - c;
    if (d < 0.0) { return vec2f(1.0, 0.0); }
    let root = sqrt(d);
    // Of two nearly equal numbers the difference is lost: take the product of the roots instead.
    let q = -(b + select(-root, root, b >= 0.0));
    let r = vec2f(q, c / select(q, 1e-9, abs(q) < 1e-9));
    return vec2f(min(r.x, r.y), max(r.x, r.y));
}

fn lobe(nu: f32, g: f32) -> f32 {
    let g2 = g * g;
    return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * nu, 1e-4), 1.5));
}

// near_: where the ray enters what holds the cloud, for the clear sky between them.
struct Drawn { light: vec3f, left: f32, far: f32, near_: f32 }

fn march(view: vec3f, up: vec3f, mu: f32, perp: f32, stop: f32, start: f32) -> Drawn {
    var r = Drawn(vec3f(0.0), 1.0, NOTHING, NOTHING);
    let lowest = C.low + C.land_least;
    let highest = C.high + C.land_most;
    let tall = C.high - C.low;
    let ceiling = meets(F.high, mu, perp, highest);
    if (ceiling.y < ceiling.x || ceiling.y <= 0.0) { return r; }
    let floor_ = meets(F.high, mu, perp, lowest);
    let hits = floor_.y >= floor_.x;
    var a = max(ceiling.x, 0.0);
    var b = ceiling.y;
    if (F.high < lowest) { a = max(floor_.y, 0.0); }                 // from below: in through the floor
    else if (hits && floor_.x > 0.0) { b = floor_.x; }              // from within or above: out through it
    let chord_cap = 220.0;
    b = min(min(b, a + chord_cap), stop);
    if (F.high > highest) { r.near_ = a; }
    if (b <= a) { return r; }
    if (C.land_most - C.land_least > 0.05) {
        // Over hilly country the layer bends: look for it along the ray first, or most steps would be spent above or below it.
        var first = NOTHING;
        var last_ = -1.0;
        var before = 0.0;
        var t0 = a;
        for (var i = 0u; i <= LOOKS; i++) {
            let s = f32(i) / f32(LOOKS);
            let t = a + (b - a) * select(s, s * s, a <= 0.0);
            let h = (height_after_perp(F.high, mu, perp, t) - C.low - land_under(view * t)) / tall - 0.5;
            if (abs(h) < 0.5 || (i > 0u && h * before < 0.0)) { first = min(first, t0); last_ = f32(i); }
            before = h;
            t0 = t;
        }
        if (last_ < 0.0) { return r; }
        let s = min(1.0, (last_ + 1.0) / f32(LOOKS));
        b = a + (b - a) * select(s, s * s, a <= 0.0);
        a = first;
    }

    // From below a closed layer is the grey sky that lights the land, and so as bright as `whole_sky` says: worked out from the sun, it had a sunny side.
    let shut = under_shut(F);
    var grey = vec3f(0.0);
    let sun_mu = dot(F.sun, up);
    if (shut > 0.0) {
        let at = inset(vec2f((sun_mu + 0.3) / 1.3, sqrt(clamp(F.high / AIR, 0.0, 1.0))), vec2f(128.0, 16.0));
        grey = textureSampleLevel(whole, level_, at, 0, 0.0).rgb + textureSampleLevel(whole, level_, at, 1, 0.0).rgb * max(mu, 0.0) + NIGHT;
    }
    let nu = dot(view, F.sun);
    let w0 = mix(lobe(nu, 0.80), lobe(nu, -0.28), 0.34);
    let w1 = 0.62 * mix(lobe(nu, 0.80 * 0.45), lobe(nu, -0.28 * 0.45), 0.34);
    let w2 = 0.62 * 0.62 * mix(lobe(nu, 0.80 * 0.45 * 0.45), lobe(nu, -0.28 * 0.45 * 0.45), 0.34);
    let pixel = 2.0 / F.focal;
    // Ease step count and self-shadowing continuously from resolved clouds to orbital cloud cover with no boolean snap.
    let whole_f = whole_at(pixel * a);
    let inside = a <= 0.0;
    let rush = clamp(length(C.moved) * 140.0, 0.0, 1.0);
    let base_steps = mix(select(26.0, 38.0, inside), select(54.0, 72.0, inside), rush);
    let min_steps = mix(select(22.0, 36.0, inside), select(46.0, 64.0, inside), rush);
    let max_steps = mix(select(72.0, 96.0, inside), select(112.0, 136.0, inside), rush);
    let full_steps = clamp(base_steps * sqrt((b - a) / tall), min_steps, max_steps);
    let steps = u32(round(mix(full_steps, 14.0, whole_f)));
    var weight = 0.0;
    var far = 0.0;
    var last = a;
    for (var i = 0u; i < steps; i++) {
        let s0 = f32(i) / f32(steps);
        let s1 = f32(i + 1u) / f32(steps);
        // Close to the eye the steps are short.
        let t0 = a + (b - a) * select(s0, s0 * (0.14 + 0.86 * s0), inside);
        let t1 = a + (b - a) * select(s1, s1 * (0.14 + 0.86 * s1), inside);
        let t = mix(t0, t1, start);
        let p = view * t;
        let high = height_after_perp(F.high, mu, perp, t);
        let h = (high - C.low - land_under(p)) / tall;
        if (h <= 0.0 || h >= 1.0) { continue; }
        let cell = max(pixel * t, 0.25 * (t1 - t0) * 0.1);
        let full = patch_at(p, cell);
        var d = body_at(p, h, full, cell, false);
        if (d <= 0.0) { continue; }
        d = curled(d, p, h, cell);
        let horizon_fade = select(1.0, 1.0 - smoothstep(155.0, chord_cap, t - a), F.high <= highest + 4.0);
        let loss = loss_at(d) * horizon_fade;
        if (loss <= 0.0) { continue; }
        // Towards the sun, further apart each time, fading the finest two steps out before dropping them in orbit.
        var depth = 0.0;
        var from_ = 0.0;
        var reach = mix(0.05, 0.22, whole_f);
        let sun_steps = select(5u, 3u, whole_f > 0.86);
        for (var k = 0u; k < sun_steps; k++) {
            let kw = select(1.0, 1.0 - smoothstep(0.25, 0.85, whole_f), k >= 3u);
            let q = p + F.sun * (from_ + 0.5 * reach);
            let rise = h + (from_ + 0.5 * reach) * sun_mu / tall;
            depth += kw * loss_at(body_at(q, rise, full, max(cell, 0.3 * reach), k > 1u)) * reach;
            from_ += reach;
            reach *= 2.0;
        }
        let here = ((SEA + F.high) * sun_mu + t * nu) / (SEA + high);
        let sun_base = SUN_POWER * sun_through(high, here);
        // Light thrown once keeps its way; three rounds stand for all multiple scattering orders.
        let sun = sun_base * (exp(-depth) * w0 + exp(-depth * 0.27) * w1 + exp(-depth * 0.0729) * w2);
        let at = inset(vec2f((here + 0.3) / 1.3, sqrt(high / AIR)), vec2f(128.0, 16.0));
        let base = textureSampleLevel(whole, level_, at, 0, 0.0).rgb;
        let rise = textureSampleLevel(whole, level_, at, 1, 0.0).rgb;
        // The sky from above, and from below what the land throws back.
        let open = exp(-0.55 * loss * (1.0 - h) * 0.22);
        let sky_ = (base + 0.55 * rise) * mix(0.34, 1.0, h) * mix(0.55, 1.0, open)
                 + vec3f(0.085, 0.085, 0.075) * sun_base * max(here, 0.0) * (1.0 - h) * 0.6 + vec3f(0.0005, 0.0007, 0.0012);
        let gone = 1.0 - exp(-loss * (t1 - t0));
        // Under an overcast sky, zenith optical depth gives darker cloud bellies and brighter translucent breaks without any sunny side.
        var overcast_shade = mix(0.80, 1.25, smoothstep(0.0, 0.6, h));
        if (shut > 0.0) {
            let up_step = 0.28 * tall;
            let up_loss = loss_at(body_at(p + up * up_step, h + 0.28, full, max(cell, 0.15), true)) * up_step
                        + loss_at(body_at(p + up * (2.2 * up_step), h + 0.62, full, max(cell, 0.30), true)) * (1.2 * up_step);
            let trans = exp(-0.22 * up_loss);
            overcast_shade = mix(0.62, 1.34, clamp(0.45 * smoothstep(0.0, 0.65, h) + 0.55 * trans, 0.0, 1.0));
        }
        r.light += r.left * gone * mix(sun * 2.0 + sky_ * 1.35, grey * overcast_shade, shut);
        far += r.left * gone * t;
        weight += r.left * gone;
        r.left *= 1.0 - gone;
        if (r.left < 0.015) { r.left = 0.0; break; }
    }
    if (weight > 0.0) { r.far = far / weight; }
    return r;
}

// Ice, far above everything else: delicate curled cirrus patches rather than a flat striped stratus sheet.
fn wisps(view: vec3f, up: vec3f, mu: f32, perp: f32, stop: f32) -> Drawn {
    var r = Drawn(vec3f(0.0), 1.0, NOTHING, NOTHING);
    if (C.wisps <= 0.0) { return r; }
    let plane_fade = smoothstep(0.25, 1.35, abs(F.high - C.wisp_height));
    if (plane_fade <= 0.0) { return r; }
    let hit = meets(F.high, mu, perp, C.wisp_height);
    let t = select(hit.x, hit.y, hit.x <= 0.0);
    if (hit.y < hit.x || t <= 0.0 || t > stop) { return r; }
    if (F.high > C.wisp_height) { r.near_ = t; }
    let p = view * t;
    let cell = 2.0 * t / F.focal;
    let far_fade = (1.0 - smoothstep(140.0, 360.0, cell)) * plane_fade;
    if (far_fade <= 0.0) { return r; }
    let mc = min(cell, 140.0);
    // Gently bend the high wind field (amplitude << wavelength so it never folds into rings) before a soft 2x shear.
    let flow = (textureSampleLevel(noise_, again, C.far_patch + p / 115.0, level_for(mc, 115.0)).rgb - 0.5) * 7.5;
    let pw = p + flow;
    let along = dot(pw, C.drift);
    let q = C.high_at + (pw - C.drift * along * 0.48) / 25.0;
    var broad = textureSampleLevel(noise_, again, C.far_patch.zxy + pw.zxy / 115.0, level_for(mc, 115.0)).a;
    let high = smoothstep(1.8, 7.5, mc);
    if (high > 0.0) { broad = mix(broad, 0.5 + 1.4 * (from_space(p, mc) - 0.5), high); }
    let n = textureSampleLevel(noise_, again, q, level_for(mc, 23.0));
    let tuft = textureSampleLevel(noise_, again, turned3(q * 0.42), level_for(mc, 18.0));
    let hair = textureSampleLevel(noise_, again, turned3(q.yzx * 0.85), level_for(mc, 9.0));
    var fine = 0.40 * n.a + 0.34 * tuft.g + 0.26 * hair.b;
    let weave = smoothstep(0.65, 2.4, mc);
    if (weave > 0.0) {
        fine = mix(fine, WISP_MEAN - 0.42 * ragged(p, mc), weave);
    }
    let patch_mask = smoothstep(0.49, 0.78, broad);
    let d = smoothstep(0.56, 1.04, fine + 0.55 * (broad - 0.5)) * patch_mask * C.wisps * far_fade;
    let gone = (1.0 - exp(-0.42 * d / max(0.32, abs(mu)))) * smoothstep(0.05, 0.22, abs(mu));
    if (gone <= 0.0) { return r; }
    let sun_mu = dot(F.sun, up);
    let nu = dot(view, F.sun);
    let here = ((SEA + F.high) * sun_mu + t * nu) / (SEA + C.wisp_height);
    let sun = SUN_POWER * sun_through(C.wisp_height, here);
    r.light = gone * sun * (0.16 + 0.7 * lobe(nu, 0.72));
    r.left = 1.0 - gone;
    r.far = t;
    return r;
}

// The air before a cloud, from the same solid picture as the haze before the hills.
fn behind_air(d: Drawn, view: vec3f, uv: vec2f, mu: f32, perp: f32) -> vec4f {
    if (d.left >= 1.0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
    let high_air = smoothstep(30.0, 45.0, F.high);
    var light = vec3f(0.0);
    var left = vec3f(1.0);
    if (high_air < 1.0) {
        let s = sqrt(clamp((d.far - F.haze_near) / (F.haze_far - F.haze_near), 0.0, 1.0)) * 32.0;
        let w = vec3f(uv, (max(s, 1.0) - 0.5) / 32.0);
        let first = min(s, 1.0);
        left = mix(vec3f(1.0), textureSampleLevel(left_, level_, w, 0.0).rgb, first);
        light = textureSampleLevel(added, level_, w, 0.0).rgb * first;
    }
    if (high_air > 0.0) {
        let up_here = normalize(-F.middle);
        let sun_mu = dot(F.sun, up_here);
        let nu = dot(view, F.sun);
        let air = in_air_perp(F.high, mu, perp);
        let r = air_along_at(F.high, mu, perp, sun_mu, nu, air.x, max(d.far, air.x), 8u, NO_GLOW, -1);
        let hi_light = light_under(r, nu, grey_low(whole, level_, sun_mu)) + NIGHT * (1.0 - r.left);
        light = mix(light, hi_light, high_air);
        left = mix(left, r.left, high_air);
    }
    return vec4f(d.light * left + light * (1.0 - d.left), d.left);
}

fn raw_nearness(p: vec2i) -> f32 {
    let q = clamp(p, vec2i(0), vec2i(i32(F.width), i32(F.height)) - 1);
    return bitcast<f32>(seen[u32(q.y) * u32(F.width) + u32(q.x)].y);
}

fn enclosed_gap(q: vec2i, size: vec2i) -> bool {
    if (q.x < 3 || q.y < 1 || q.x >= size.x - 3 || q.y >= size.y - 1) { return false; }
    let above = raw_nearness(q - vec2i(0, 1));
    if (above <= 1.1e-5) { return false; }
    let tol = above * 0.02;
    if (abs(raw_nearness(q + vec2i(0, 1)) - above) > tol) { return false; }
    for (var side = -1; side <= 1; side += 2) {
        let r = q + vec2i(side, 0);
        if (abs(raw_nearness(r - vec2i(0, 1)) - above) > tol ||
            abs(raw_nearness(r + vec2i(0, 1)) - above) > tol) { return false; }
        var end = raw_nearness(q + vec2i(2 * side, 0));
        if (end == 0.0) { end = raw_nearness(q + vec2i(3 * side, 0)); }
        if (abs(end - above) > tol) { return false; }
    }
    return true;
}

// Closes splat micro-gaps against the brick hull and surrounding splats just as shade.wgsl does,
// so a 1-pixel gap on a steep peak never looks like open sky behind the mountain.
fn nearness(p: vec2i) -> f32 {
    let size = vec2i(i32(F.width), i32(F.height));
    let q = clamp(p, vec2i(0), size - 1);
    let mine = bitcast<f32>(seen[u32(q.y) * u32(F.width) + u32(q.x)].y);
    if ((F.flags & NO_CLOSING) != 0u) { return mine; }
    let solid = textureLoad(hull, q, 0) / F.near;
    var gap = mine < solid;
    var floor_ = solid;
    if (!gap) {
        if (q.x < 1 || q.y < 1 || q.x >= size.x - 1 || q.y >= size.y - 1) { return mine; }
        let threshold = mine * 1.02 + 1e-5;
        var before = u32(raw_nearness(q + vec2i(-1, 0)) > threshold) + u32(raw_nearness(q + vec2i(1, 0)) > threshold);
        if (before == 0u) {
            if (mine != 0.0 || !enclosed_gap(q, size)) { return mine; }
        } else {
            for (var i = -1; i <= 1; i++) {
                before += u32(raw_nearness(q + vec2i(i, -1)) > threshold) + u32(raw_nearness(q + vec2i(i, 1)) > threshold);
            }
            if (before < 7u) { return mine; }
        }
        gap = true;
        floor_ = threshold;
    }
    for (var reach = 1; reach <= 3; reach++) {
        var best = 1e9;
        for (var y = -reach; y <= reach; y++) {
            for (var x = -reach; x <= reach; x++) {
                let n = raw_nearness(q + vec2i(x, y));
                if (n > floor_ && n < best) { best = n; }
            }
        }
        if (best < 1e9) { return best; }
    }
    return max(mine, solid);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let size = textureDimensions(out);
    if (any(id.xy >= size)) { return; }
    // The grid stands still while the picture is shifted under it for the upscaler.
    let middle = (vec2f(id.xy) + 0.5) * 2.0;
    let view = normalize(ray_of(middle + F.shift));
    // Any sky within reach of the pixels that will read this texel: then it is drawn as sky.
    let c = vec2i(middle + F.shift);
    var least = nearness(c);
    if (least > 0.0) {
        for (var i = 0; i < 9; i++) {
            if (i == 4) { continue; }
            least = min(least, nearness(c + (vec2i(i % 3, i / 3) - 1) * 2));
            if (least <= 0.0) { break; }
        }
    }
    let up = normalize(-F.middle);
    let mu = dot(view, up);
    let perp = ray_perp(F.high, view, up);
    var stop = NOTHING;
    if (least > 0.0) {
        stop = length(ray_of(middle + F.shift)) / least * 0.001;
        // From under the clouds the land hides them all, but for a peak that stands among them.
        let up_there = height_after_perp(F.high, mu, perp, stop);
        if (max(F.high, up_there) < C.low + C.land_least) {
            textureStore(out, id.xy, vec4f(0.0, 0.0, 0.0, 1.0));
            textureStore(out_far, id.xy, vec4f(NOTHING, 0.0, 0.0, 0.0));
            return;
        }
    }
    // Interleaved gradient noise (Jimenez 2014), moved on by the golden ratio each frame.
    let start = fract(52.9829189 * fract(dot(vec2f(id.xy), vec2f(0.06711056, 0.00583715))) + 0.61803399 * f32(C.turn & 1023u));
    var low = march(view, up, mu, perp, stop, start);
    let ice = wisps(view, up, mu, perp, stop);
    let uv = middle / vec2f(F.width, F.height);
    let a = behind_air(low, view, uv, mu, perp);
    let b = behind_air(ice, view, uv, mu, perp);
    // The nearer over the further.
    var now = select(vec4f(b.rgb + b.a * a.rgb, a.a * b.a), vec4f(a.rgb + a.a * b.rgb, a.a * b.a), low.far <= ice.far || F.high < C.high);
    let far = min(low.far, ice.far);

    // From above, clear air counts as far off as the layer it is a gap in, and past the rim of the world there is no layer. What the last
    // frame had there is no use: taken from a wrong distance, old clouds were smeared across space behind the moving globe.
    let above = F.high > C.high + C.land_most;
    let gap = min(low.near_, ice.near_);
    let empty = above && far >= NOTHING && gap >= NOTHING;
    var count = select(1.0, 0.0, empty);
    var stored_far = far;
    if (C.fresh == 0u && !empty) {
        // Where this piece of cloud stood in the last frame. Clear sky seen from below goes by its direction alone,
        // bounded by any solid peak so background clouds behind the mountain are never reprojected across its face.
        let clear_away = select(min(40.0, stop), min(gap, stop), above && gap < NOTHING);
        let away = select(far, clear_away, far >= NOTHING);
        let stop_limit = stop + max(0.25, 0.05 * stop);
        let step_vec = C.moved - select(vec3f(0.0), C.wind_moved, far < NOTHING && low.far <= ice.far);
        let step_km = length(step_vec);
        let was = view * away + step_vec;
        let expected = length(was);
        let z = dot(was, C.was_ahead);
        let at = 0.5 * vec2f(C.was_width, C.was_height) + vec2f(dot(was, C.was_right), -dot(was, C.was_up)) * C.was_focal / max(z, 1e-6);
        let q = at * 0.5 - 0.5;
        let corner = vec2i(floor(q));
        if (z > 0.0 && all(q >= vec2f(0.0)) && all(q <= vec2f(size) - 1.0)) {
            let f = q - vec2f(corner);
            var frames_min = 1e9;
            var frames_avg = 0.0;
            var occluded = false;
            var far_sum = 0.0;
            var far_w = 0.0;
            for (var i = 0; i < 4; i++) {
                let o = vec2i(i & 1, i >> 1);
                let bw = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
                let tap = textureLoad(past_far, min(corner + o, vec2i(size) - 1), 0);
                var tap_frames = tap.y;
                if (bw > 0.05 && tap.y <= 0.0) { occluded = true; }
                if (stop < NOTHING * 0.5 && tap.x < NOTHING * 0.5 && tap.x > stop_limit) {
                    tap_frames = 0.0;
                    if (bw > 0.05) { occluded = true; }
                }
                if (step_km > 1e-6) {
                    if (far >= NOTHING) {
                        if (tap.x < NOTHING * 0.5) {
                            let shift_px = step_km * abs(1.0 / max(tap.x, 0.05) - 1.0 / max(away, 0.5)) * 0.5 * C.was_focal;
                            tap_frames *= 1.0 - smoothstep(0.15, 0.65, shift_px);
                        }
                    } else if (tap.x < NOTHING * 0.5) {
                        let gap_km = max(0.0, abs(tap.x - expected) - (0.65 + 0.45 * expected));
                        let err_px = step_km * gap_km / max(tap.x * expected, 0.08) * 0.5 * C.was_focal;
                        tap_frames *= 1.0 - smoothstep(0.8, 2.5, err_px);
                    }
                }
                frames_min = min(frames_min, tap_frames);
                frames_avg += tap_frames * bw;
                if (tap.x < NOTHING * 0.5 && !(stop < NOTHING * 0.5 && tap.x > stop_limit)) {
                    far_sum += tap.x * bw;
                    far_w += bw;
                }
            }
            if (occluded) { frames_avg = 0.0; }
            let frames = select(frames_avg, frames_min, far >= NOTHING || step_km <= 1e-6);
            if (frames > 0.0) {
                let kept = textureSampleLevel(past, level_, (q + 0.5) / vec2f(size), 0.0);
                let rush = clamp(length(C.moved) * 140.0, 0.0, 1.0);
                let within_px = step_km * 0.35 / max(expected * expected, 0.04) * 0.5 * C.was_focal;
                let most_here = select(C.most, max(4.5, C.most / (1.0 + 0.35 * within_px + 1.4 * rush)), step_km > 1e-6 && far < NOTHING);
                count = min(frames + 1.0, most_here);
                let diff_a = abs(kept.a - now.a) * rush;
                count = mix(count, min(count, 2.5), smoothstep(0.22, 0.60, diff_a));
                now = mix(kept, now, 1.0 / count);
                let kept_far = select(NOTHING, far_sum / far_w, far_w > 1e-4);
                stored_far = select(far,
                    select(kept_far, mix(kept_far, far, 1.0 / count), far < NOTHING),
                    kept_far < NOTHING * 0.5 && count > 1.0 && (far < NOTHING || now.a < 0.9995));
            }
        }
    }
    textureStore(out, id.xy, now);
    textureStore(out_far, id.xy, vec4f(stored_far, count, 0.0, 0.0));
}
