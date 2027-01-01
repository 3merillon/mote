//! uses light sun-map sun open-sky sky-grid sky-access air sky air-inside air-before snow-look wet deep air-shelter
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
@group(0) @binding(12) var<uniform> levels : array<SunLevel, SUN_MAPS>;
@group(0) @binding(13) var sun_table : texture_2d_array<u32>;         // the sun's own view: sun-map.wgsl
@group(0) @binding(14) var sun_store : texture_2d_array<u32>;
@group(0) @binding(15) var sun_roofs : texture_2d_array<u32>;
@group(0) @binding(16) var texels_ : sampler;
@group(0) @binding(17) var level_ : sampler;
@group(0) @binding(19) var airs : texture_2d<f32>;              // what air leaves of the sun, and the light scattered in it: air-tables.wgsl
@group(0) @binding(20) var let_in : texture_3d<f32>;            // how much of the light inside the world rock lets in: haze.wgsl
@group(0) @binding(21) var whole : texture_2d_array<f32>;       // the light of the whole sky: air-tables.wgsl
@group(0) @binding(22) var added : texture_3d<f32>;             // haze.wgsl
@group(0) @binding(23) var left_ : texture_3d<f32>;
@group(0) @binding(25) var skies : texture_2d_array<f32>;       // the open sky from here: haze.wgsl
@group(0) @binding(26) var snowed : texture_2d<u32>;            // cover, and freshness or how dark it is, from snow-find.wgsl
//! piece-begin
@group(0) @binding(29) var painted : texture_2d<u32>;           // what stands on the pixels of pieces that have come loose: piece-paint.wgsl
//! piece-end

// A gap shows the furthest of the nearby splats in front of it. Take the snow colour from that pixel too.
var<private> hit_at : vec2i;
const ALIKE = 1.5;      // so many times as far off, or as near
fn settle(p: vec2i) -> vec2u {
    let row = u32(F.width);
    let i = u32(p.y) * row + u32(p.x);
    let hit = seen[i];
    if ((F.flags & NO_CLOSING) != 0u) { return hit; }
    let mine = bitcast<f32>(hit.y);
    let solid = textureLoad(hull, p, 0) / F.near;
    let size = vec2i(i32(F.width), i32(F.height));
    var floor_ = solid;
    if (mine >= solid) {
        if (p.x < 1 || p.y < 1 || p.x >= size.x - 1 || p.y >= size.y - 1) { return hit; }
        // Seven of eight neighbours must be closer. Usually the first two rule that out.
        floor_ = mine * 1.02 + 1e-5;
        var before = u32(bitcast<f32>(seen[i - 1u].y) > floor_) + u32(bitcast<f32>(seen[i + 1u].y) > floor_);
        if (before == 0u) { return hit; }
        before += u32(bitcast<f32>(seen[i - row].y) > floor_) + u32(bitcast<f32>(seen[i + row].y) > floor_);
        if (before < 3u) { return hit; }
        before += u32(bitcast<f32>(seen[i - row - 1u].y) > floor_) + u32(bitcast<f32>(seen[i - row + 1u].y) > floor_);
        before += u32(bitcast<f32>(seen[i + row - 1u].y) > floor_) + u32(bitcast<f32>(seen[i + row + 1u].y) > floor_);
        if (before < 7u) { return hit; }
    }
    atomicAdd(&meter.gaps, 1u);
    var best = hit;
    var fb_near = 0.0;
    var fb_hit = hit;
    var fb_at = p;
    for (var reach = 1; reach <= 3; reach++) {
        var nearness = 1e9;
        for (var y = -reach; y <= reach; y++) {
            for (var x = -reach; x <= reach; x++) {
                if (max(abs(x), abs(y)) < reach) { continue; }
                let q = p + vec2i(x, y);
                if (any(q < vec2i(0)) || any(q >= size)) { continue; }
                let other = seen[u32(q.y) * row + u32(q.x)];
                let n = bitcast<f32>(other.y);
                if (n > 0.0) {
                    if (n > floor_ && n < nearness) { nearness = n; best = other; hit_at = q; }
                    else if (n > fb_near) { fb_near = n; fb_hit = other; fb_at = q; }
                }
            }
        }
        if (nearness < 1e9) { return best; }
    }
    // Rare: a crack beside ground that is still coarse. Look further, in sixteen directions. What lies about as far off as the hull goes before all that is nearer in the picture: a bare cube in the wall of a crater, seen just over
    // the crest of a hill, took the colour and the depth of that hill, and was a slab of it that stood in the air.
    let ways = array<vec2i, 16>(
        vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1),
        vec2i(1, 1), vec2i(-1, 1), vec2i(1, -1), vec2i(-1, -1),
        vec2i(2, 1), vec2i(-2, 1), vec2i(2, -1), vec2i(-2, -1),
        vec2i(1, 2), vec2i(-1, 2), vec2i(1, -2), vec2i(-1, -2)
    );
    var first = vec2u(0u);
    var first_at = p;
    for (var step_ = 0u; step_ < 6u; step_++) {
        let reach = array<i32, 6>(4, 8, 16, 32, 64, 112)[step_];
        var nearness = 1e9;
        var least = ALIKE;
        var alike = vec2u(0u);
        var alike_at = p;
        for (var k = 0u; k < 16u; k++) {
            let step_v = ways[k];
            let scale = select(reach, max(reach / 2, 1), abs(step_v.x) > 1 || abs(step_v.y) > 1);
            let q = p + step_v * scale;
            if (any(q < vec2i(0)) || any(q >= size)) { continue; }
            let other = seen[u32(q.y) * row + u32(q.x)];
            let n = bitcast<f32>(other.y);
            if (n > 0.0) {
                let apart = max(n / floor_, floor_ / n);
                if (apart < least) { least = apart; alike = other; alike_at = q; }
                if (n > floor_ && n < nearness) { nearness = n; best = other; hit_at = q; }
                else if (n > fb_near) { fb_near = n; fb_hit = other; fb_at = q; }
            }
        }
        if (least < ALIKE) { hit_at = alike_at; return vec2u(alike.x, bitcast<u32>(max(bitcast<f32>(alike.y), floor_))); }
        if (nearness < 1e9 && first.y == 0u) { first = best; first_at = hit_at; }
    }
    hit_at = first_at;
    if (first.y != 0u) { return first; }
    if (hit.y == 0u && solid > 0.0 && fb_near > 0.0) {
        hit_at = fb_at;
        return vec2u(fb_hit.x, bitcast<u32>(max(fb_near, solid)));
    }
    hit_at = p;
    atomicAdd(&meter.open, 1u);
    return hit;
}

const NIGHT = vec3f(0.0013, 0.0019, 0.0034);        // it is never quite dark
const GROUND_AROUND = vec3f(0.27, 0.24, 0.20);      // ground on the whole, where nothing says more

// The lamp of somebody who digs, if they switched it on. It shines where no sky does, and nowhere else: neither the day nor the night in the open looks any different for it. It hangs a little beside the
// eye, or every wall would look flat, and so close to it that nothing needs a shadow.
const LAMP_AFAR = 0.8;
const LAMP_FAR = 100.0;     // metres
fn lamplight(rel: vec3f, n: vec3f, share: f32) -> f32 {
    let dark = 1.0 - smoothstep(0.02, 0.45, share);
    if (F.lamp <= 0.0 || dark <= 0.0) { return 0.0; }
    let to = 0.22 * F.right + 0.10 * F.up - rel;
    let off2 = max(dot(to, to), 1e-4);
    let aim = smoothstep(0.35, 0.95, dot(normalize(rel), F.ahead));
    // In a wide hall that is a spark. So it shines further as well, though weaker, and only where it is truly dark: a crater in the open has its own light.
    let far2 = LAMP_FAR * LAMP_FAR;
    let far = LAMP_AFAR * (1.0 - smoothstep(0.0, 0.2, share)) * far2 / (off2 + far2 + 1.0);
    return F.lamp * (0.25 + 0.75 * aim) * max(dot(n, to) / sqrt(off2), 0.0) * max(dark * 17.0 / (off2 + 6.0), far) / F.exposure;
}

// Shade the visible surface, then integrate the air between it and the eye.
// `made`: its colour, and how rough it is. `splat`: its number, and which piece it is of.
fn in_the_open(rel: vec3f, n: vec3f, splat: u32, made: vec4f, snow: f32, fresh: f32, darker: f32, at: vec2f) -> vec3f {
    let from_middle = rel - F.middle;
    let up = normalize(from_middle);
    let above_sea = length(from_middle) * 0.001 - SEA;
    let high = max(0.0, above_sea);
    let sun_mu = dot(F.sun, up);
    // Where somebody has dug on the scale of worlds, and as deep as no land ever lay, light is another matter.
    var hollow = 0.0;
    var hole = smoothstep(HOLLOW, HOLLOWER, -above_sea);
    if (F.great_count > 0u) {
        hollow = among_greats(from_middle * 0.001);
        hole = max(hole, hollow);
    }
    var free = 1.0;
    if (dot(n, F.sun) > 0.0 && (F.flags & NO_SHADOWS) == 0u) {
        free = sun_free(rel, n);
    }

    var it = made;
    let dry = mix(it.rgb, SNOW * (1.0 - darker), snow);
    let view = normalize(ray_of(at));
    var open = SUN_POWER * sun_through(high, sun_mu);
    if (hole > 0.0) { open = mix(open, SUN_POWER * sun_anywhere(above_sea, sun_mu), hole); }
    // Towards the middle of the world there is no up any more, and light comes from all sides.
    let sky_mu = mix(sun_mu, mix(0.3, sun_mu, smoothstep(-6000.0, -3500.0, above_sea)), hole);
    let from_ = inset(vec2f((sky_mu + 0.3) / 1.3, sqrt(clamp(high / F.air_top, 0.0, 1.0))), vec2f(128.0, 16.0));
    var open_sky = told_sky(textureSampleLevel(whole, level_, from_, 0, 0.0), textureSampleLevel(whole, level_, from_, 1, 0.0), textureSampleLevel(whole, level_, from_, 2, 0.0));
    open_sky.top += NIGHT;
    in_hollow = hollow;
    if (hollow > 0.0) { open_beyond = sky_down_there(from_middle * 0.001); }
    let sunward = normalize(F.sun - up * sun_mu + up * 1e-5);
    var sky = sky_on(rel, n, sunward, open_sky);
//! piece-begin
    let left = sky_left(rel, n, (splat & MARK) >> 28u);
    sky.light *= left; sky.share *= left; sky.bounce *= left; sky.ambient *= left;
//! piece-end
    let wet = rained_on(n, up, sky.share) * (1.0 - snow) * (1.0 - hole);
    let colour = wet_colour(dry, wet);
    it.a = wet_rough(mix(it.a, 0.93, snow), wet);
    // Use the receiver colour to approximate light scattered by nearby ground.
    let local_sky = mix(max(sky_about(open_sky, 0.67), NIGHT), sky.light / max(sky.share * PI, 1e-3), smoothstep(0.02, 0.18, sky.share));
    let m = reflect(view, n);
    var mirrored = sky_that_way(open_sky, dot(m, up), dot(m, sunward)) * sky.share;
    var tint = mix(colour, GROUND_AROUND, 0.5) * F.bounce;
    let known = (F.flags & COLOURED_BOUNCE) != 0u && (sky.bounce + sky.ambient) > 1e-5;
    let far_blend = smoothstep(30000.0, 75000.0, max(length(rel), F.deep));
    if (known) { tint = mix(colour, GROUND_AROUND, 0.25) * F.bounce; }
    let far_lit = mix(1.0, clamp(free + 0.35 * smoothstep(0.0, 0.35, sun_mu), 0.0, 1.0), far_blend);
    let ground = tint * open * (sky.bounce * far_lit) + min(tint, vec3f(0.45)) * local_sky * (PI * 0.45 * sky.ambient);
    if (known) { mirrored += ground * ((1.0 - sky.share) / PI); }
    var around = (sky.light + ground) / PI + vec3f(1.0, 0.86, 0.68) * lamplight(rel, n, sky.share) / PI;
    if (snow > 0.0) {
        around = around + snow * sky.share * over_white_land(open, sun_mu) + snow * max(sky_about(open_sky, 0.5), NIGHT) * (0.08 * (1.0 - sky.share));
    }
    if (hole > 0.0) { around += hole * gas_round(rel, view, above_sea, sun_mu) + warmth(-above_sea) * (0.75 - 0.25 * dot(n, up)); }
    var light = lit_by(colour, n, it.a, view, open * free, around, mirrored);
    if (hole > 0.0) { light += glows(colour, -above_sea); }
    if (snow > 0.5 && fresh * free > 0.0 && F.snow_glints > 0.0) { light += open * free * (SNOW / PI) * max(dot(n, F.sun), 0.0) * smoothstep(0.5, 0.9, snow) * fresh * glints(splat, n, normalize(rel), 1.4 * length(rel) / F.focal); }

    return behind_air(light, rel, view);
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
fn plainly(it: vec4f, n: vec3f, at: vec2f, rel: vec3f) -> vec3f {
    return lit(it.rgb, n, it.a, normalize(ray_of(at)), normalize(rel - F.middle));
}

@compute @workgroup_size(16, 16)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) i: u32) {
    let id = vec3u(group.xy * vec2u(16u, 16u) + pixel_in_group(i), 0u);
    if (id.x >= u32(F.width) || id.y >= u32(F.height)) { return; }
    let at = vec2f(id.xy) + 0.5;
    hit_at = vec2i(id.xy);
    let hit = settle(hit_at);
    var light = vec3f(0.0);
    if (hit.y == 0u) {
        let view = normalize(ray_of(at));
        if ((F.flags & PLAIN_LIGHT) != 0u) { light = sky(view); } else { light = open_sky(view); }
        textureStore(offsets, id.xy, vec4u(0u));
    } else {
        let splat = hit.x & (NUMBER | MARK);
        var n : vec3f;
        var rel : vec3f;
        var spacing : f32;
        var it : vec4f;
        var of_land = true;
//! piece-begin
        of_land = (hit.x & MARK) == 0u;
//! piece-end
        if (of_land) {
            let index = owners[splat / CHUNK];
            let slide = bitcast<f32>(drawing.list[index].y);
            n = unpack_normal(look[splat].x);
            spacing = pages[index].spacing;
            let where_ = place[splat];
            rel = from_eye(F, pages[index].origin) + pages[index].size * unpack_place(where_);
            if (slide < 1.0) {
                let way = elder_normal(place[elder_from(F) + splat], n);
                n = normalize(mix(way, n, slide));
                rel += way * (unpack_slide(where_) * spacing * (1.0 - slide));
            }
            it = made_of(splat, slide);
            // One pixel in sixteen says what it shows. A brick is some twenty pixels wide.
            if (((id.x + 4u * id.y) & 15u) == (F.turn & 15u)) { atomicStore(&sight[index], F.clock); }
        }
//! piece-begin
        else {
            let paint = textureLoad(painted, hit_at, 0);
            let z = bitcast<f32>(paint.w);
            let off = (vec2f(f32(paint.x & 4095u), f32((paint.x >> 12u) & 4095u)) / 4095.0 - 0.5) * 16.0;
            let facing = unpack_normal(paint.y);
            n = facing.x * F.right + facing.y * F.up + facing.z * F.ahead;
            rel = ray_of(vec2f(hit_at) + 0.5 + off) * z;
            spacing = f32(paint.x >> 24u) / 16.0 * z / F.focal;
            it = vec4f(unpack_colour(paint.z), unpack_rough(paint.y, 1.0));
        }
//! piece-end
        // From this pixel's middle to the splat's, in pixels, 12 bits an axis over +-8.
        let scale = F.focal / max(dot(rel, F.ahead), F.near);
        let middle = axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * scale;
        let off = vec2u(round(clamp((middle - at) / 16.0 + 0.5, vec2f(0.0), vec2f(1.0)) * 4095.0));
        let size = u32(clamp(spacing * scale * 16.0, 0.0, 255.0));
        textureStore(offsets, id.xy, vec4u(off.x | (off.y << 12u) | (size << 24u), pack4x8snorm(vec4f(n, 0.0)) | ((splat & MARK) >> 4u), 0u, 0u));
        // The filter expects the light at the splat's middle. Only coarse ground close by needs a sample per pixel.
        let per_px = spacing * F.focal / max(length(rel), 1e-3);
        if (per_px > 1.5) { rel = mix(rel, ray_of(at) / bitcast<f32>(hit.y), smoothstep(1.5, 3.2, per_px)); }
        if ((F.flags & PLAIN_LIGHT) != 0u) {
            light = plainly(it, n, at, rel);
        } else {
            let paint = unpack2x16unorm(textureLoad(snowed, hit_at, 0).x);
            let far = 1.4 * length(rel) / F.focal > 1.0;       // `is_far`, snow-far.wgsl
            light = in_the_open(rel, n, splat, it, paint.x, select(paint.y, 0.0, far), select(0.0, paint.y, far), at);
        }
    }
    textureStore(picture, id.xy, vec4f(light, min(bitcast<f32>(hit.y) * F.deep, 60000.0)));
}
