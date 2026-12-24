//! uses light chart sun asked dome air sky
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
@group(0) @binding(24) var sun_rows : texture_2d<u32>;          // SunRow of each chart of the sun, then of those before them
@group(0) @binding(25) var skies : texture_2d_array<f32>;       // the open sky from here: haze.wgsl
@group(0) @binding(26) var tints : texture_2d_array<f32>;       // 256x256 sqrt ground albedo charts for coloured bounce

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

fn sun_is_up(rel: vec3f) -> bool {
    let away = rel - F.middle;
    return risen(max(0.0, length(away) * 0.001 - SEA), dot(F.sun, normalize(away))) > 0.0;
}

// Samples a single 256x256 tint chart using 874911a's shared top axes; returns premultiplied linear albedo + coverage.
fn tint_sample(k: u32, at: vec3f) -> vec4f {
    let row = top_row(k);
    if (level_in(row) == NO_TOP) { return vec4f(0.0); }
    let p = on_top(row, at).xy;
    if (any(p < vec2f(0.02)) || any(p > vec2f(0.98))) { return vec4f(0.0); }
    let s = textureSampleLevel(tints, level_, p, layer_in(row), 0.0);
    if (s.a <= 0.05) { return vec4f(0.0); }
    let c = s.rgb / s.a;
    return vec4f(c * c * s.a, s.a);
}

fn tint_up(level: u32, rel: vec3f, n: vec3f) -> vec4f {
    let end = above_all();
    var lv = level;
    let at_base = from_above(rel);
    let facing = from_above(n);
    while (lv < end && out_of_top(lv, at_base)) { lv++; }
    if (lv >= end) { return vec4f(0.0); }
    let k = top_of(lv);
    let at = at_base + facing * (half_of(lv) * (4.0 / f32(TOP_SIZE)));
    let now = tint_sample(k, at);
    let shown = shown_of(k);
    if (shown < 1.0) {
        let prev = tint_sample(ALL_CHARTS + k, at);
        if (prev.a > 0.0) { return mix(prev, now, shown); }
    }
    return now;
}

// Smoothly blends surrounding ground albedo between adjacent tint levels (Porter-Duff over).
fn tint_between(want: f32, rel: vec3f, n: vec3f, fallback: vec3f) -> vec3f {
    if (F.sky_charts == 0u || want >= 26.5) { return fallback; }
    let a = tint_up(u32(want), rel, n);
    let t = fract(want);
    var res = a;
    if (t > 0.0) {
        let b = tint_up(u32(want) + 1u, rel, n);
        let ca = a.a * (1.0 - t);
        let cb = b.a * (1.0 - ca);
        res = vec4f(a.rgb * (1.0 - t) + b.rgb * (1.0 - ca), ca + cb);
    }
    if (res.a <= 0.01) { return fallback; }
    return mix(fallback, res.rgb / res.a, smoothstep(0.05, 0.35, res.a));
}

// Light on a place in the open air. `rel` is seen from the eye, metres. In this order: what the charts hold of the sun and of
// what stands around; then the colour and the light of the sky; then the sunlit ground around, on which the rest waits as two
// colours; then the air between. The card gives every thread room for the most that any of them holds at once, whichever way
// it goes, and the less that is the more threads run side by side while others wait for the charts.
fn in_the_open(rel: vec3f, n: vec3f, cell: f32, ask: u32, splat: u32, slide: f32, at: vec2f) -> vec3f {
    var free = 1.0;
    if (dot(n, F.sun) > 0.0 && sun_is_up(rel) && (F.flags & NO_SHADOWS) == 0u) { free = sun_free_of(rel, n, cell, 12u, ask); }
    let h = horizon_of(rel, n);

    let from_middle = rel - F.middle;
    let up = normalize(from_middle);
    let high = max(0.0, length(from_middle) * 0.001 - SEA);
    let sun_mu = dot(F.sun, up);
    let it = made_of(splat, slide);
    let colour = it.rgb;
    let view = normalize(ray_of(at));
    let open = SUN_POWER * sun_through(high, sun_mu);
    let from_ = inset(vec2f((sun_mu + 0.3) / 1.3, sqrt(clamp(high / AIR, 0.0, 1.0))), vec2f(128.0, 16.0));
    let base = textureSampleLevel(whole, level_, from_, 0, 0.0).rgb + NIGHT;
    let rise = textureSampleLevel(whole, level_, from_, 1, 0.0).rgb;
    let side = textureSampleLevel(whole, level_, from_, 2, 0.0).rgb;
    let sunward = normalize(F.sun - up * sun_mu + up * 1e-5);
    let sky = sky_light(h, rel, n, sunward, base, rise, side);
    // What the ground around throws back, from where the sun falls on it and from under the sky. Its colour is not
    // known here: half as this place, half as ground is on the whole. Obstacles whose shaded backs face this place
    // have already been left out of `sky.bounce`, and shaded obstacles reflect the local sky dome rather than the
    // sunset horizon hidden behind the hill, so they never glow warmer than the sky they block. Of that light little comes
    // back (0.45 of it, and from ground no paler than 0.45), so that shade deepens towards the rock that casts it.
    let local_sky = mix(max(base + rise * 0.6, NIGHT), sky.light / max(sky.share * PI, 1e-3), smoothstep(0.02, 0.18, sky.share));
    var tint = mix(colour, vec3f(0.27, 0.24, 0.20), 0.5) * F.bounce;
    var around = vec3f(0.0);
    var mirrored = max(base + rise * max(dot(reflect(view, n), up), 0.0) + side * dot(reflect(view, n), sunward), vec3f(0.0)) * sky.share;
    if ((F.flags & COLOURED_BOUNCE) != 0u && (sky.bounce + sky.ambient + sky.lit) > 1e-5) {
        let env_col = mix(tint_between(sky.tint_level, rel, n, vec3f(0.27, 0.24, 0.20)), colour, far_away(rel));
        tint = mix(colour, env_col, 0.75) * F.bounce;
        // Two-surface radiosity multi-bounce on the ambient bounce term only (no double-counting with direct sky.light):
        // snow-to-snow softens in shade while rock-to-snow contact shadows stay dark.
        let mb = 1.0 / max(1.0 - colour * env_col * (sky.ambient * 0.45), vec3f(0.35));
        let ground = tint * open * sky.bounce + min(tint, vec3f(0.45)) * local_sky * (PI * 0.45 * sky.ambient) * mb;
        around = (sky.light + ground) / PI;
        mirrored += ground * ((1.0 - sky.share) / PI);
    } else {
        around = (sky.light + tint * open * sky.bounce + min(tint, vec3f(0.45)) * local_sky * (PI * 0.45 * sky.ambient)) / PI;
    }
    var light = lit_by(colour, n, it.a, view, open * free, around, mirrored);
    if (sky.lit > 0.0) { light += colour * tint * open * (sky.lit / PI) * glow_around(h.wide, h.close, rel, n); }

    // The air between. It is kept as a solid picture (haze.wgsl) and read along a straight line from one step to the next. But
    // high over the land nearly all of it lies in a thin layer just before the ground, inside a single step: from orbit the steps
    // showed as rings, and from some kilometres up as bands across the shade of mountains, which stood still on the screen while
    // the eye rose (3 of 255 in red at half past three from 23 km, 9 in the evening). So up there each pixel works out its own
    // air, in steps that are short at the far end; between 5 and 7 km the one goes over into the other.
    let away = length(rel) * 0.001;
    let by_itself = smoothstep(5.0, 7.0, F.high);
    var through_air = vec3f(0.0);
    if (by_itself > 0.0) {
        let up_here = normalize(-F.middle);
        let way = normalize(ray_of(at));
        let mu = dot(way, up_here);
        let air = in_air(F.high, mu);
        let nu = dot(way, F.sun);
        let r = air_along(F.high, mu, dot(F.sun, up_here), nu, air.x, max(away, air.x), 12u, NO_GLOW, -1);
        through_air = light * r.left + light_of(r, nu);
        if (by_itself >= 1.0) { return through_air; }
    }
    let s = sqrt(clamp((away - F.haze_near) / (F.haze_far - F.haze_near), 0.0, 1.0)) * HAZE_DEEP;
    let z = dot(rel, F.ahead);
    let uv = (axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * F.focal / max(z, F.near)) / vec2f(F.width, F.height);
    let w = vec3f(uv, (max(s, 1.0) - 0.5) / HAZE_DEEP);
    let first = min(s, 1.0);
    let kept = light * mix(vec3f(1.0), textureSampleLevel(left_, level_, w, 0.0).rgb, first) + textureSampleLevel(added, level_, w, 0.0).rgb * first;
    return mix(kept, through_air, by_itself);
}

fn open_sky(view: vec3f) -> vec3f {
    if ((F.flags & MAGENTA_SKY) != 0u) { return vec3f(2.0, 0.0, 2.0); }
    let up = normalize(-F.middle);
    let mu = dot(view, up);
    let nu = dot(view, F.sun);
    let at = sky_place(F.high, mu, dot(F.sun, up), nu);
    let gas = textureSampleLevel(skies, level_, at, 0, 0.0);
    let dust = textureSampleLevel(skies, level_, at, 1, 0.0);
    let many_ = textureSampleLevel(skies, level_, at, 2, 0.0);
    let left = vec3f(gas.a, dust.a, many_.a);
    var light = light_of(Glow(gas.rgb, dust.rgb, many_.rgb, left), nu) + NIGHT * left;
    // The sun's disc, a little darker towards its edge.
    let off = length(view - F.sun) / SUN_WIDTH;
    if (to_sea(F.high, mu) < 0.0) {
        if (off < 1.0) { light += left * SUN_POWER * 14.0 * (0.4 + 0.6 * sqrt(1.0 - off * off)); }
        // And the glare it makes in any eye.
        light += left * SUN_POWER * (0.5 * exp(-0.45 * max(off - 1.0, 0.0)) + 0.03 * exp(-0.06 * off));
    }
    return light;
}

// What a splat is made of: its colour, and how rough it is.
fn made_of(splat: u32, slide: f32) -> vec4f {
    let words = look[splat];
    var colour = unpack_colour(words.y);
    if (slide < 1.0) { colour = mix(elder_colour(place[elder_from(F) + splat], colour), colour, slide); }
    if ((F.flags & SHOW_PAGES) != 0u) {
        let k = hash(owners[splat / CHUNK]);
        colour = vec3f(unit(k), unit(hash(k)), unit(hash(k + 7u))) * 0.8 + 0.1;
    }
    return vec4f(colour, unpack_rough(words.x, slide));
}
// The light of the first steps, for the marbles and for checks of shape and colour: light.wgsl.
fn plainly(splat: u32, n: vec3f, slide: f32, at: vec2f, rel: vec3f) -> vec3f {
    let it = made_of(splat, slide);
    return lit(it.rgb, n, it.a, normalize(ray_of(at)), normalize(rel - F.middle));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) l: u32) {
    let inside = id.x < u32(F.width) && id.y < u32(F.height);
    let at = vec2f(id.xy) + 0.5;
    var hit = vec2u(0u);
    if (inside) { hit = settle(vec2i(id.xy)) & vec2u(NUMBER, 0xffffffffu); }
    // What the pixel shows is worked out before anything is lit: the group must know where all its places are first.
    var slide = 1.0;
    var n = vec3f(0.0);
    var lit_at = vec3f(0.0);
    var cell = 0.0;
    if (hit.y != 0u) {
        let index = owners[hit.x / CHUNK];
        slide = bitcast<f32>(drawing.list[index].y);
        let own = unpack_normal(look[hit.x].x);
        let way = elder_normal(place[elder_from(F) + hit.x], own);
        n = own;
        if (slide < 1.0) { n = normalize(mix(way, own, slide)); }
        // The splat's true middle, as seen from the eye.
        let spacing = pages[index].spacing;
        let where_ = place[hit.x];
        let rel = from_eye(F, pages[index].origin) + pages[index].size * unpack_place(where_) + way * (unpack_slide(where_) * spacing * (1.0 - slide));
        // And from this pixel's middle, in pixels: 12 bits an axis over +-8.
        let scale = F.focal / max(dot(rel, F.ahead), F.near);
        let middle = axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * scale;
        let off = vec2u(round(clamp((middle - at) / 16.0 + 0.5, vec2f(0.0), vec2f(1.0)) * 4095.0));
        let size = u32(clamp(spacing * scale * 16.0, 0.0, 255.0));
        textureStore(offsets, id.xy, vec4u(off.x | (off.y << 12u) | (size << 24u), pack4x8snorm(vec4f(n, 0.0)), 0u, 0u));
        // One pixel in sixteen says what it shows. A brick is some twenty pixels wide.
        if (((id.x + 4u * id.y) & 15u) == (F.turn & 15u)) { atomicStore(&sight[index], F.clock); }
        // The light is that of the splat's own place, where the filter takes it to be. Coarse ground close by has
        // splats tens of pixels wide: those ask per pixel, or a shadow's edge steps in whole splats until the fine comes.
        let nearness = bitcast<f32>(hit.y);
        lit_at = select(rel, ray_of(at) / nearness, spacing * F.focal * nearness > 2.5);
        cell = spacing * (2.0 - slide);
        if ((F.flags & (PLAIN_LIGHT | NO_SHADOWS)) == 0u && dot(n, F.sun) > 0.0) { into_the_box(lit_at); }
    }
    workgroupBarrier();
    ask_for_all(l);
    workgroupBarrier();
    if (!inside) { return; }
    var light = vec3f(0.0);
    if (hit.y == 0u) {
        let view = normalize(ray_of(at));
        if ((F.flags & PLAIN_LIGHT) != 0u) { light = sky(view); } else { light = open_sky(view); }
        textureStore(offsets, id.xy, vec4u(0u));
    } else if ((F.flags & PLAIN_LIGHT) != 0u) {
        light = plainly(hit.x, n, slide, at, lit_at);
    } else {
        light = in_the_open(lit_at, n, cell, atomicLoad(&asked_of), hit.x, slide, at);
    }
    textureStore(picture, id.xy, vec4f(light, min(bitcast<f32>(hit.y) * F.deep, 60000.0)));
}
