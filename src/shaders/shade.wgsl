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

// Most charts have nothing in the way of the sun for any of 64 neighbouring pixels: they lie high above all it holds there, or
// beside it. So the group asks each chart once, for a box round the places its pixels show, and a pixel then asks only the
// charts that could shade one of them. The answer is the same: `may_shade` says no only where `free_in` would say 1.
// The box is kept as its highest ends, each way and the other way, in whole numbers that sort as the fractions do.
var<workgroup> ends : array<atomic<u32>, 6>;
var<workgroup> coarsest : atomic<u32>;      // of the ground's cells in it
var<workgroup> asked_of : atomic<u32>;      // a bit for each sun chart
fn in_order(x: f32) -> u32 { let b = bitcast<u32>(x); return select(b | 0x80000000u, ~b, (b >> 31u) == 1u); }
fn from_order(u: u32) -> f32 { return bitcast<f32>(select(~u, u & 0x7fffffffu, (u >> 31u) == 1u)); }
fn into_the_box(rel: vec3f, cell: f32) {
    for (var k = 0u; k < 3u; k++) {
        atomicMax(&ends[k], in_order(rel[k]));
        atomicMax(&ends[k + 3u], in_order(-rel[k]));
    }
    atomicMax(&coarsest, in_order(cell));
}
// One look at one chart: those of now, then those going out. No pixel of the group faces the sun: the box is empty.
fn ask_for_all(l: u32) {
    let top = atomicLoad(&ends[0]);
    if (l >= 2u * SUN_CHARTS || top == 0u) { return; }
    let k = l % SUN_CHARTS;
    let old = l >= SUN_CHARTS;
    let c = charts[select(k, ALL_CHARTS + k, old)];
    let hi = vec3f(from_order(top), from_order(atomicLoad(&ends[1])), from_order(atomicLoad(&ends[2])));
    let lo = -vec3f(from_order(atomicLoad(&ends[3])), from_order(atomicLoad(&ends[4])), from_order(atomicLoad(&ends[5])));
    if (may_shade(c, select(k, c.room, old), 0.5 * (lo + hi), 0.5 * (hi - lo), from_order(atomicLoad(&coarsest)))) { atomicOr(&asked_of, 1u << k); }
}

const NIGHT = vec3f(0.0013, 0.0019, 0.0034);        // it is never quite dark

// Light on a place in the open air. `rel` is seen from the eye, metres.
fn in_the_open(rel: vec3f, colour: vec3f, n: vec3f, rough: f32, view: vec3f, cell: f32, ask: u32) -> vec3f {
    let from_middle = rel - F.middle;
    let up = normalize(from_middle);
    let high = max(0.0, length(from_middle) * 0.001 - SEA);
    let sun_mu = dot(F.sun, up);
    var sun = SUN_POWER * sun_through(high, sun_mu);
    let open = sun;
    if (dot(n, F.sun) > 0.0 && sun.x > 0.0 && (F.flags & NO_SHADOWS) == 0u) { sun *= sun_free_of(rel, n, cell, 12u, ask); }

    let at = inset(vec2f((sun_mu + 0.3) / 1.3, sqrt(clamp(high / AIR, 0.0, 1.0))), vec2f(128.0, 16.0));
    let base = textureSampleLevel(whole, level_, at, 0, 0.0).rgb + NIGHT;
    let rise = textureSampleLevel(whole, level_, at, 1, 0.0).rgb;
    let side = textureSampleLevel(whole, level_, at, 2, 0.0).rgb;
    let sunward = normalize(F.sun - up * sun_mu + up * 1e-5);
    let sky = sky_on(rel, n, sunward, base, rise, side);
    // What the ground around throws back, from where the sun falls on it and from under the sky. Its colour is not
    // known here: half as this place, half as ground is on the whole. Obstacles whose shaded backs face this place
    // have already been left out of `sky.bounce`, and shaded obstacles reflect the local sky dome rather than the
    // sunset horizon hidden behind the hill, so they never glow warmer than the sky they block. Of that light little comes
    // back (0.45 of it, and from ground no paler than 0.45), so that shade deepens towards the rock that casts it.
    let tint = mix(colour, vec3f(0.27, 0.24, 0.20), 0.5) * F.bounce;
    let local_sky = mix(max(base + rise * 0.6, NIGHT), sky.light / max(sky.share * PI, 1e-3), smoothstep(0.02, 0.18, sky.share));
    let ground = tint * open * sky.bounce + min(tint, vec3f(0.45)) * local_sky * (PI * 0.45 * sky.ambient);
    let around = (sky.light + ground) / PI;

    let m = reflect(view, n);
    let mirrored = max(base + rise * max(dot(m, up), 0.0) + side * dot(m, sunward), vec3f(0.0)) * sky.share;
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
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) l: u32) {
    let inside = id.x < u32(F.width) && id.y < u32(F.height);
    let at = vec2f(id.xy) + 0.5;
    let view = normalize(ray_of(at));
    var hit = vec2u(0u);
    if (inside) { hit = settle(vec2i(id.xy)); }
    // What the pixel shows is worked out before anything is lit: the group must know where all its places are first.
    var index = 0u;
    var slide = 1.0;
    var words = vec2u(0u);
    var n = vec3f(0.0);
    var colour = vec3f(0.0);
    var rel = vec3f(0.0);       // the splat's true middle, as seen from the eye
    var lit_at = vec3f(0.0);
    var cell = 0.0;
    if (hit.y != 0u) {
        words = look[hit.x];
        index = owners[hit.x / CHUNK];
        slide = bitcast<f32>(drawing.list[index].y);
        let old = place[elder_from(F) + hit.x];
        let own = unpack_normal(words.x);
        let way = elder_normal(old, own);
        n = own;
        colour = unpack_colour(words.y);
        if (slide < 1.0) {
            n = normalize(mix(way, own, slide));
            colour = mix(elder_colour(old, colour), colour, slide);
        }
        rel = from_eye(F, pages[index].origin) + pages[index].size * unpack_place(place[hit.x])
            + way * (unpack_slide(place[hit.x]) * pages[index].spacing * (1.0 - slide));
        // The light is that of the splat's own place, where the filter takes it to be. Coarse ground close by has
        // splats tens of pixels wide: those ask per pixel, or a shadow's edge steps in whole splats until the fine comes.
        let wide = pages[index].spacing * F.focal * bitcast<f32>(hit.y) > 2.5;
        lit_at = select(rel, ray_of(at) / bitcast<f32>(hit.y), wide);
        cell = pages[index].spacing * (2.0 - slide);
        if ((F.flags & (PLAIN_LIGHT | NO_SHADOWS)) == 0u && dot(n, F.sun) > 0.0) { into_the_box(lit_at, cell); }
    }
    workgroupBarrier();
    ask_for_all(l);
    workgroupBarrier();
    if (!inside) { return; }
    if (hit.y == 0u) {
        var light = vec3f(0.0);
        if ((F.flags & PLAIN_LIGHT) != 0u) { light = sky(view); } else { light = open_sky(view); }
        textureStore(picture, id.xy, vec4f(light, 0.0));
        textureStore(offsets, id.xy, vec4u(0u));
        return;
    }
    // One pixel in sixteen says what it shows. A brick is some twenty pixels wide.
    if (((id.x + 4u * id.y) & 15u) == (F.turn & 15u)) { atomicStore(&sight[index], F.clock); }
    if ((F.flags & SHOW_PAGES) != 0u) {
        let h = hash(index);
        colour = vec3f(unit(h), unit(hash(h)), unit(hash(h + 7u))) * 0.8 + 0.1;
    }
    let rough = unpack_rough(words.x, slide);
    var light = vec3f(0.0);
    if ((F.flags & PLAIN_LIGHT) != 0u) {
        light = lit(colour, n, rough, view, normalize(rel - F.middle));
    } else {
        light = in_the_open(lit_at, colour, n, rough, view, cell, atomicLoad(&asked_of));
    }
    textureStore(picture, id.xy, vec4f(light, min(bitcast<f32>(hit.y) * F.deep, 60000.0)));
    // The splat's true middle, as seen from this pixel's middle, in pixels: 12 bits an axis over +-8.
    let scale = F.focal / max(dot(rel, F.ahead), F.near);
    let middle = axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * scale;
    let off = vec2u(round(clamp((middle - at) / 16.0 + 0.5, vec2f(0.0), vec2f(1.0)) * 4095.0));
    let size = u32(clamp(pages[index].spacing * scale * 16.0, 0.0, 255.0));
    textureStore(offsets, id.xy, vec4u(off.x | (off.y << 12u) | (size << 24u), pack4x8snorm(vec4f(n, 0.0)), 0u, 0u));
}
