//! uses light chart sun dome air sky
// WHY: closes gaps, then turns the winning splat of each pixel into light. One look-up a pixel: the
// material was worked out when the splat was made, so this costs the same whatever the world is made of.

struct Meter { gaps : atomic<u32>, open : atomic<u32> }

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> seen : array<vec2u>;
@group(0) @binding(2) var<storage, read> look : array<vec2u>;
@group(0) @binding(3) var picture : texture_storage_2d<rgba16float, write>;      // light, and nearness
@group(0) @binding(4) var offsets : texture_storage_2d<rg32uint, write>;         // where the splat's middle is, and which way it faces
@group(0) @binding(5) var<storage, read> pages : array<Page>;
@group(0) @binding(6) var<storage, read> place : array<u32>;          // and the parent's look, from elder_from(F)
@group(0) @binding(7) var hull : texture_depth_2d;
@group(0) @binding(8) var<storage, read_write> meter : Meter;
@group(0) @binding(9) var<storage, read> drawing : DrawingRead;
@group(0) @binding(10) var<storage, read> owners : array<u32>;        // the page of each chunk, from 0
@group(0) @binding(11) var<storage, read_write> sight : array<atomic<u32>>;     // for choose.wgsl
@group(0) @binding(12) var<uniform> charts : array<Chart, ON_HAND>;          // from here on: what sun.wgsl, dome.wgsl and sky.wgsl read
@group(0) @binding(13) var depths : texture_depth_2d_array;
@group(0) @binding(14) var tiles : texture_2d_array<f32>;
@group(0) @binding(15) var tops : texture_2d_array<f32>;
@group(0) @binding(16) var skylines : texture_2d_array<f32>;
@group(0) @binding(17) var level_ : sampler;
@group(0) @binding(18) var nearer : sampler_comparison;
@group(0) @binding(19) var through : texture_2d<f32>;
@group(0) @binding(20) var many : texture_2d<f32>;
@group(0) @binding(21) var whole : texture_2d_array<f32>;       // the light of the whole sky: air-tables.wgsl
@group(0) @binding(22) var added : texture_3d<f32>;             // haze.wgsl
@group(0) @binding(23) var left_ : texture_3d<f32>;
@group(0) @binding(24) var tints : texture_2d_array<f32>;             // ground albedo charts for real colored bounce

fn near_at(p: vec2i) -> f32 { return bitcast<f32>(seen[u32(p.y) * u32(F.width) + u32(p.x)].y); }

// What a pixel shows. A pixel is a gap when the hull is nearer than its splat, or when its splat lies well
// behind nearly all its neighbours. It then takes a neighbour's splat: the furthest of those that lie in
// front, which is the surface the gap belongs to and not something passing before it.
fn settle(p: vec2i) -> vec2u {
    let row = u32(F.width);
    let hit = seen[u32(p.y) * row + u32(p.x)];
    if ((F.flags & NO_CLOSING) != 0u) { return hit; }
    let mine = bitcast<f32>(hit.y);
    let solid = textureLoad(hull, p, 0) / F.near;
    var gap = mine < solid;
    let size = vec2i(i32(F.width), i32(F.height));
    var best = hit;
    var floor_ = solid;
    if (!gap) {
        if (p.x < 1 || p.y < 1 || p.x >= size.x - 1 || p.y >= size.y - 1) { return hit; }
        var before = 0u;
        for (var k = 0; k < 9; k++) {
            if (near_at(p + vec2i(k % 3, k / 3) - 1) > mine * 1.02 + 1e-5) { before++; }
        }
        if (before < 7u) { return hit; }
        gap = true;
        floor_ = mine * 1.02 + 1e-5;
    }
    atomicAdd(&meter.gaps, 1u);
    for (var reach = 1; reach <= 3; reach++) {
        var nearness = 1e9;
        for (var y = -reach; y <= reach; y++) {
            for (var x = -reach; x <= reach; x++) {
                let q = p + vec2i(x, y);
                if (any(q < vec2i(0)) || any(q >= size)) { continue; }
                let other = seen[u32(q.y) * row + u32(q.x)];
                let n = bitcast<f32>(other.y);
                if (n > floor_ && n < nearness) { nearness = n; best = other; }
            }
        }
        if (nearness < 1e9) { return best; }
    }
    // Rare: a crack beside ground that is still coarse. Look further, in eight directions.
    for (var reach = 5; reach <= 80; reach *= 2) {
        var nearness = 1e9;
        for (var k = 0; k < 9; k++) {
            let q = p + (vec2i(k % 3, k / 3) - 1) * reach;
            if (any(q < vec2i(0)) || any(q >= size)) { continue; }
            let other = seen[u32(q.y) * row + u32(q.x)];
            let n = bitcast<f32>(other.y);
            if (n > floor_ && n < nearness) { nearness = n; best = other; }
        }
        if (nearness < 1e9) { return best; }
    }
    atomicAdd(&meter.open, 1u);
    return hit;
}

const NIGHT = vec3f(0.0013, 0.0019, 0.0034);        // it is never quite dark

// Mean albedo of the ground around `rel` from the top tint charts (falls back to neutral earth when unavailable).
fn tint_around(rel: vec3f) -> vec3f {
    let fallback = vec3f(0.27, 0.24, 0.20);
    if (F.sky_charts == 0u) { return fallback; }
    let size = log2(max(max(length(rel) * 1.3, F.deep * 1.5) / FIRST_HALF, 1.0));
    var l = u32(max(floor(size) + 3.0, f32(F.charts_from)));
    let end = min(F.charts_from + TOP_CHARTS, 27u);
    while (l < end && out_of_top(l, rel)) { l++; }
    if (l >= end) { return fallback; }
    let c0 = chart_from_above(l, 0u);
    let p0 = on_chart(c0, rel);
    var tc = textureSampleLevel(tints, level_, p0.xy, layer_from_above(l, 0u), 0.0);
    if (c0.shown < 1.0 && looks_of(l) == 2u) {
        let c1 = chart_from_above(l, 1u);
        let p1 = on_chart(c1, rel);
        if (all(p1.xy >= vec2f(0.02)) && all(p1.xy <= vec2f(0.98))) {
            let was = textureSampleLevel(tints, level_, p1.xy, layer_from_above(l, 1u), 0.0);
            tc = mix(was, tc, c0.shown);
        }
    }
    return select(fallback, tc.rgb / tc.a, tc.a > 0.05);
}

// Light on a place in the open air. `rel` is seen from the eye, metres.
fn in_the_open(rel: vec3f, colour: vec3f, n: vec3f, rough: f32, view: vec3f, cell: f32) -> vec3f {
    let from_middle = rel - F.middle;
    let up = normalize(from_middle);
    let high = max(0.0, length(from_middle) * 0.001 - SEA);
    let sun_mu = dot(F.sun, up);
    var sun = SUN_POWER * sun_through(high, sun_mu);
    let open = sun;
    if (dot(n, F.sun) > 0.0 && sun.x > 0.0 && (F.flags & NO_SHADOWS) == 0u) { sun *= sun_free(rel, n, cell, 12u); }

    let at = inset(vec2f((sun_mu + 0.3) / 1.3, sqrt(clamp(high / AIR, 0.0, 1.0))), vec2f(128.0, 16.0));
    let base = textureSampleLevel(whole, level_, at, 0, 0.0).rgb + NIGHT;
    let rise = textureSampleLevel(whole, level_, at, 1, 0.0).rgb;
    let side = textureSampleLevel(whole, level_, at, 2, 0.0).rgb;
    let sunward = normalize(F.sun - up * sun_mu + up * 1e-5);
    let sky = sky_on(rel, n, sunward, base, rise, side);
    // Real colored bounce from surrounding terrain albedo + local_sky (prevents sunset glow behind rocks)
    // + Jimenez multi-bounce AO (prevents wet/plastic snow in shade).
    let tint = mix(colour, tint_around(rel), 0.65) * F.bounce;
    let local_sky = mix(max(base + rise * 0.6, NIGHT), sky.light / max(sky.share * PI, 1e-3), smoothstep(0.02, 0.18, sky.share));
    let ground = tint * open * sky.bounce + min(tint, vec3f(0.45)) * local_sky * (PI * 0.45 * sky.ambient);
    let v = clamp(sky.share, 0.0, 1.0);
    let mb = max(vec3f(1.0), (v * (2.0404 * colour - 0.3324) + (-4.7951 * colour + 0.6417)) * v + (2.7552 * colour + 0.6903));
    let around = (sky.light * mb + ground) / PI;

    let m = reflect(view, n);
    let mirrored = max(base + rise * max(dot(m, up), 0.0) + side * dot(m, sunward), vec3f(0.0)) * sky.share
                 + ground * ((1.0 - sky.share) / PI);
    let light = lit_by(colour, n, rough, view, sun, around, mirrored);

    // The air between. From far out all of it lies in a thin layer before the ground, too thin for the solid picture:
    // its steps showed as rings.
    let away = length(rel) * 0.001;
    if (F.high > 40.0) {
        let up_here = normalize(-F.middle);
        let mu = dot(view, up_here);
        let air = in_air(F.high, mu);
        let r = air_along(F.high, mu, dot(F.sun, up_here), dot(view, F.sun), air.x, max(away, air.x), 12u, NO_GLOW, -1);
        return light * r.left + r.light;
    }
    let s = sqrt(clamp((away - F.haze_near) / (F.haze_far - F.haze_near), 0.0, 1.0)) * 32.0;
    let z = dot(rel, F.ahead);
    let uv = (axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * F.focal / max(z, F.near)) / vec2f(F.width, F.height);
    let w = vec3f(uv, (max(s, 1.0) - 0.5) / 32.0);
    let first = min(s, 1.0);
    return light * mix(vec3f(1.0), textureSampleLevel(left_, level_, w, 0.0).rgb, first) + textureSampleLevel(added, level_, w, 0.0).rgb * first;
}

fn open_sky(view: vec3f) -> vec3f {
    if ((F.flags & MAGENTA_SKY) != 0u) { return vec3f(2.0, 0.0, 2.0); }
    let up = normalize(-F.middle);
    let mu = dot(view, up);
    let nu = dot(view, F.sun);
    let air = in_air(F.high, mu);
    var r = NO_GLOW;
    if (air.y > air.x) { r = air_along(F.high, mu, dot(F.sun, up), nu, air.x, air.y, 20u, r, select(0, 1, air.x == 0.0)); }
    // The sun's disc, a little darker towards its edge.
    let off = length(view - F.sun) / SUN_WIDTH;
    if (to_sea(F.high, mu) < 0.0) {
        if (off < 1.0) { r.light += r.left * SUN_POWER * 14.0 * (0.4 + 0.6 * sqrt(1.0 - off * off)); }
        // And the glare it makes in any eye.
        r.light += r.left * SUN_POWER * (0.5 * exp(-0.45 * max(off - 1.0, 0.0)) + 0.03 * exp(-0.06 * off));
    }
    return r.light + NIGHT * r.left;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= u32(F.width) || id.y >= u32(F.height)) { return; }
    let at = vec2f(id.xy) + 0.5;
    let view = normalize(ray_of(at));
    let hit = settle(vec2i(id.xy));
    if (hit.y == 0u) {
        var light = vec3f(0.0);
        if ((F.flags & PLAIN_LIGHT) != 0u) { light = sky(view); } else { light = open_sky(view); }
        textureStore(picture, id.xy, vec4f(light, 0.0));
        textureStore(offsets, id.xy, vec4u(0u));
        return;
    }
    let words = look[hit.x];
    let index = owners[hit.x / CHUNK];
    let slide = bitcast<f32>(drawing.list[index].y);
    // One pixel in sixteen says what it shows. A brick is some twenty pixels wide.
    if (((id.x + 4u * id.y) & 15u) == (F.turn & 15u)) { atomicStore(&sight[index], F.clock); }
    var colour = unpack_colour(words.y);
    let own = unpack_normal(words.x);
    var n = own;
    if (slide < 1.0) {
        let old = place[elder_from(F) + hit.x];
        n = normalize(mix(elder_normal(old, own), own, slide));
        colour = mix(elder_colour(old, colour), colour, slide);
    }
    if ((F.flags & SHOW_PAGES) != 0u) {
        let h = hash(index);
        colour = vec3f(unit(h), unit(hash(h)), unit(hash(h + 7u))) * 0.8 + 0.1;
    }
    // The splat's true middle, as seen from this pixel's middle, in pixels: 12 bits an axis over +-8.
    let rel = from_eye(F, pages[index].origin) + pages[index].size * unpack_place(place[hit.x])
            + elder_normal(place[elder_from(F) + hit.x], own) * (unpack_slide(place[hit.x]) * pages[index].spacing * (1.0 - slide));
    let rough = unpack_rough(words.x, slide);
    var light = vec3f(0.0);
    if ((F.flags & PLAIN_LIGHT) != 0u) {
        light = lit(colour, n, rough, view, normalize(rel - F.middle));
    } else {
        // The light is that of the splat's own place, where the filter takes it to be. Coarse ground close by has
        // splats tens of pixels wide: those ask per pixel, or a shadow's edge steps in whole splats until the fine comes.
        let wide = pages[index].spacing * F.focal * bitcast<f32>(hit.y) > 2.5;
        light = in_the_open(select(rel, ray_of(at) / bitcast<f32>(hit.y), wide), colour, n, rough, view, pages[index].spacing * (2.0 - slide));
    }
    textureStore(picture, id.xy, vec4f(light, min(bitcast<f32>(hit.y) * F.deep, 60000.0)));
    let scale = F.focal / max(dot(rel, F.ahead), F.near);
    let middle = axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * scale;
    let off = vec2u(round(clamp((middle - at) / 16.0 + 0.5, vec2f(0.0), vec2f(1.0)) * 4095.0));
    let size = u32(clamp(pages[index].spacing * scale * 16.0, 0.0, 255.0));
    textureStore(offsets, id.xy, vec4u(off.x | (off.y << 12u) | (size << 24u), pack4x8snorm(vec4f(n, 0.0)), 0u, 0u));
}
