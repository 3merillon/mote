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

const NOTHING = 1e6;
const LOOKS = 14u;
const WISP_MEAN = 0.51;         // what the three readings of the small noise in `wisps` come to on average

fn land_under(p: vec3f) -> f32 { return textureSampleLevel(floors, level_, floor_uv(p), 0.0).x * C.floor_share; }

// Where a ray meets the sphere `to` km above the sea: nearer and further, or y < x.
fn meets(high: f32, mu: f32, to: f32) -> vec2f {
    let b = (SEA + high) * mu;
    let c = (high - to) * (2.0 * SEA + high + to);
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

fn march(view: vec3f, up: vec3f, mu: f32, stop: f32, start: f32) -> Drawn {
    var r = Drawn(vec3f(0.0), 1.0, NOTHING, NOTHING);
    let lowest = C.low + C.land_least;
    let highest = C.high + C.land_most;
    let tall = C.high - C.low;
    let ceiling = meets(F.high, mu, highest);
    if (ceiling.y < ceiling.x || ceiling.y <= 0.0) { return r; }
    let floor_ = meets(F.high, mu, lowest);
    let hits = floor_.y >= floor_.x;
    var a = max(ceiling.x, 0.0);
    var b = ceiling.y;
    if (F.high < lowest) { a = max(floor_.y, 0.0); }                 // from below: in through the floor
    else if (hits && floor_.x > 0.0) { b = floor_.x; }              // from within or above: out through it
    b = min(min(b, a + 90.0), stop);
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
            let h = (height_after(F.high, mu, t) - C.low - land_under(view * t)) / tall - 0.5;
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
    // Seen from space there is only a thin mean, without a shape inside to be found by many steps.
    let whole_ = whole_at(pixel * a) >= 1.0;
    let steps = select(u32(clamp(26.0 * sqrt((b - a) / tall), 22.0, 72.0)), 8u, whole_);
    let inside = a <= 0.0;
    var weight = 0.0;
    var far = 0.0;
    var last = a;
    for (var i = 0u; i < steps; i++) {
        let s0 = f32(i) / f32(steps);
        let s1 = f32(i + 1u) / f32(steps);
        // Close to the eye the steps are short.
        let t0 = a + (b - a) * select(s0, s0 * s0, inside);
        let t1 = a + (b - a) * select(s1, s1 * s1, inside);
        let t = mix(t0, t1, start);
        let p = view * t;
        let high = height_after(F.high, mu, t);
        let h = (high - C.low - land_under(p)) / tall;
        if (h <= 0.0 || h >= 1.0) { continue; }
        let cell = max(pixel * t, 0.25 * (t1 - t0) * 0.1);
        let full = patch_at(p, cell);
        var d = body_at(p, h, full, cell, false);
        if (d <= 0.0) { continue; }
        d = curled(d, p, h, cell);
        let loss = loss_at(d);
        if (loss <= 0.0) { continue; }
        // Towards the sun, further apart each time.
        var depth = 0.0;
        var from_ = 0.0;
        var reach = select(0.05, 0.6, whole_);
        for (var k = 0u; k < select(5u, 1u, whole_); k++) {
            let q = p + F.sun * (from_ + 0.5 * reach);
            let rise = h + (from_ + 0.5 * reach) * sun_mu / tall;
            depth += loss_at(body_at(q, rise, full, max(cell, 0.3 * reach), k > 1u)) * reach;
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
        // Folds that hang low are darker, and where it is thin one sees further up into it.
        r.light += r.left * gone * mix(sun * 2.0 + sky_ * 1.35, grey * mix(0.80, 1.25, smoothstep(0.0, 0.6, h)), shut);
        far += r.left * gone * t;
        weight += r.left * gone;
        r.left *= 1.0 - gone;
        if (r.left < 0.015) { r.left = 0.0; break; }
    }
    if (weight > 0.0) { r.far = far / weight; }
    return r;
}

// Ice, far above everything else: too thin for a shadow, drawn out along the wind.
fn wisps(view: vec3f, up: vec3f, mu: f32, stop: f32) -> Drawn {
    var r = Drawn(vec3f(0.0), 1.0, NOTHING, NOTHING);
    if (C.wisps <= 0.0) { return r; }
    let hit = meets(F.high, mu, C.wisp_height);
    let t = select(hit.x, hit.y, hit.x <= 0.0);
    if (hit.y < hit.x || t <= 0.0 || t > stop) { return r; }
    if (F.high > C.wisp_height) { r.near_ = t; }
    let p = view * t;
    let along = dot(p, C.drift);
    let q = C.high_at + (p - C.drift * along * 0.86) / 17.0;
    let cell = 2.0 * t / F.focal;
    var broad = textureSampleLevel(noise_, again, C.far_patch.zxy + p.zxy / 71.0, level_for(cell, 71.0)).a;
    let high = smoothstep(0.12, 0.8, cell);
    if (high > 0.0) { broad = mix(broad, 0.5 + 1.5 * (from_space(p, cell) - 0.5), high); }
    let n = textureSampleLevel(noise_, again, q, level_for(cell, 17.0));
    let hair = textureSampleLevel(noise_, again, q.yzx * 3.0, level_for(cell, 6.0));
    // Their own noise repeats every few pixels from space, a weave over the globe: there it comes down to its mean, and a larger one frays them.
    var fine = 0.44 * n.a + 0.30 * n.b + 0.30 * hair.b;
    let weave = smoothstep(0.35, 1.5, cell);
    if (weave > 0.0) {
        fine = mix(fine, WISP_MEAN - 0.44 * ragged(p, cell), weave);
    }
    let d = smoothstep(0.46, 1.05, fine + 0.75 * (broad - 0.5)) * C.wisps;
    let gone = (1.0 - exp(-0.55 * d / max(0.12, abs(mu)))) * smoothstep(0.0, 0.06, abs(mu));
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
fn behind_air(d: Drawn, view: vec3f, uv: vec2f, mu: f32) -> vec4f {
    if (d.left >= 1.0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
    var light = vec3f(0.0);
    var left = vec3f(1.0);
    if (F.high > 40.0) {
        let air = in_air(F.high, mu);
        let r = air_along(F.high, mu, dot(F.sun, normalize(-F.middle)), dot(view, F.sun), air.x, max(d.far, air.x), 8u, NO_GLOW, -1);
        light = light_of(r, dot(view, F.sun));
        left = r.left;
    } else {
        let s = sqrt(clamp((d.far - F.haze_near) / (F.haze_far - F.haze_near), 0.0, 1.0)) * 32.0;
        let w = vec3f(uv, (max(s, 1.0) - 0.5) / 32.0);
        let first = min(s, 1.0);
        left = mix(vec3f(1.0), textureSampleLevel(left_, level_, w, 0.0).rgb, first);
        light = textureSampleLevel(added, level_, w, 0.0).rgb * first;
    }
    return vec4f(d.light * left + light * (1.0 - d.left), d.left);
}

fn nearness(p: vec2i) -> f32 {
    let q = clamp(p, vec2i(0), vec2i(i32(F.width), i32(F.height)) - 1);
    return bitcast<f32>(seen[u32(q.y) * u32(F.width) + u32(q.x)].y);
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
    var stop = NOTHING;
    if (least > 0.0) {
        stop = length(ray_of(middle + F.shift)) / least * 0.001;
        // From under the clouds the land hides them all, but for a peak that stands among them.
        let up_there = height_after(F.high, dot(view, normalize(-F.middle)), stop);
        if (max(F.high, up_there) < C.low + C.land_least) {
            textureStore(out, id.xy, vec4f(0.0, 0.0, 0.0, 1.0));
            textureStore(out_far, id.xy, vec4f(NOTHING, 0.0, 0.0, 0.0));
            return;
        }
    }
    let up = normalize(-F.middle);
    let mu = dot(view, up);
    // Interleaved gradient noise (Jimenez 2014), moved on by the golden ratio each frame.
    let start = fract(52.9829189 * fract(dot(vec2f(id.xy), vec2f(0.06711056, 0.00583715))) + 0.61803399 * f32(C.turn & 1023u));
    var low = march(view, up, mu, stop, start);
    let ice = wisps(view, up, mu, stop);
    let uv = middle / vec2f(F.width, F.height);
    let a = behind_air(low, view, uv, mu);
    let b = behind_air(ice, view, uv, mu);
    // The nearer over the further.
    var now = select(vec4f(b.rgb + b.a * a.rgb, a.a * b.a), vec4f(a.rgb + a.a * b.rgb, a.a * b.a), low.far <= ice.far || F.high < C.high);
    let far = min(low.far, ice.far);

    // From above, clear air counts as far off as the layer it is a gap in, and past the rim of the world there is no layer. What the last
    // frame had there is no use: taken from a wrong distance, old clouds were smeared across space behind the moving globe.
    let above = F.high > C.high + C.land_most;
    let gap = min(low.near_, ice.near_);
    let empty = above && far >= NOTHING && gap >= NOTHING;
    var count = select(1.0, 0.0, empty);
    if (C.fresh == 0u && !empty) {
        // Where this piece of cloud stood in the last frame. Clear sky seen from below goes by its direction alone.
        let away = select(far, select(40.0, gap, above && gap < NOTHING), far >= NOTHING);
        let was = view * away + C.moved;
        let z = dot(was, C.was_ahead);
        let at = 0.5 * vec2f(C.was_width, C.was_height) + vec2f(dot(was, C.was_right), -dot(was, C.was_up)) * C.was_focal / max(z, 1e-6);
        let q = at * 0.5 - 0.5;
        let corner = vec2i(floor(q));
        if (z > 0.0 && all(q >= vec2f(0.0)) && all(q <= vec2f(size) - 1.0)) {
            var frames = 1e9;
            for (var i = 0; i < 4; i++) { frames = min(frames, textureLoad(past_far, min(corner + vec2i(i & 1, i >> 1), vec2i(size) - 1), 0).y); }
            if (frames > 0.0) {
                var kept = textureSampleLevel(past, level_, (q + 0.5) / vec2f(size), 0.0);
                count = min(frames + 1.0, C.most);
                now = mix(kept, now, 1.0 / count);
            }
        }
    }
    textureStore(out, id.xy, now);
    textureStore(out_far, id.xy, vec4f(far, count, 0.0, 0.0));
}
