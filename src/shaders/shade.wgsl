//! uses light chart sun open-sky sky-grid sky-access air sky snow-look wet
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
@group(0) @binding(13) var shades : texture_2d_array<f32>;
@group(0) @binding(14) var lands : texture_2d_array<f32>;
@group(0) @binding(17) var level_ : sampler;
@group(0) @binding(19) var through : texture_2d<f32>;
@group(0) @binding(20) var many : texture_2d<f32>;
@group(0) @binding(21) var whole : texture_2d_array<f32>;       // the light of the whole sky: air-tables.wgsl
@group(0) @binding(22) var added : texture_3d<f32>;             // haze.wgsl
@group(0) @binding(23) var left_ : texture_3d<f32>;
@group(0) @binding(24) var sun_rows : texture_2d<u32>;          // SunRow of each chart of the land, then of those before them
@group(0) @binding(25) var skies : texture_2d_array<f32>;       // the open sky from here: haze.wgsl
@group(0) @binding(26) var snowed : texture_2d<u32>;            // cover and freshness from snow-find.wgsl

// A gap shows the furthest of the nearby splats in front of it. Take the snow colour from that pixel too.
var<private> hit_at : vec2i;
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
    // Rare: a crack beside ground that is still coarse. Look further, in sixteen directions.
    let ways = array<vec2i, 16>(
        vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1),
        vec2i(1, 1), vec2i(-1, 1), vec2i(1, -1), vec2i(-1, -1),
        vec2i(2, 1), vec2i(-2, 1), vec2i(2, -1), vec2i(-2, -1),
        vec2i(1, 2), vec2i(-1, 2), vec2i(1, -2), vec2i(-1, -2)
    );
    for (var step_ = 0u; step_ < 6u; step_++) {
        let reach = array<i32, 6>(4, 8, 16, 32, 64, 112)[step_];
        var nearness = 1e9;
        for (var k = 0u; k < 16u; k++) {
            let step_v = ways[k];
            let scale = select(reach, max(reach / 2, 1), abs(step_v.x) > 1 || abs(step_v.y) > 1);
            let q = p + step_v * scale;
            if (any(q < vec2i(0)) || any(q >= size)) { continue; }
            let other = seen[u32(q.y) * row + u32(q.x)];
            let n = bitcast<f32>(other.y);
            if (n > 0.0) {
                if (n > floor_ && n < nearness) { nearness = n; best = other; hit_at = q; }
                else if (n > fb_near) { fb_near = n; fb_hit = other; fb_at = q; }
            }
        }
        if (nearness < 1e9) { return best; }
    }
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

fn sun_is_up(rel: vec3f) -> bool {
    let away = rel - F.middle;
    return risen(max(0.0, length(away) * 0.001 - SEA), dot(F.sun, normalize(away))) > 0.0;
}

// Shade the visible surface, then integrate the air between it and the eye.
fn in_the_open(rel: vec3f, n: vec3f, splat: u32, slide: f32, snow: f32, fresh: f32, at: vec2f) -> vec3f {
    var free = 1.0;
    if (dot(n, F.sun) > 0.0 && sun_is_up(rel) && (F.flags & NO_SHADOWS) == 0u) { free = sun_free(rel, n, 4u); }

    let from_middle = rel - F.middle;
    let up = normalize(from_middle);
    let high = max(0.0, length(from_middle) * 0.001 - SEA);
    let sun_mu = dot(F.sun, up);
    var it = made_of(splat, slide);
    let dry = mix(it.rgb, SNOW, snow);
    let view = normalize(ray_of(at));
    let open = SUN_POWER * sun_through(high, sun_mu);
    let from_ = inset(vec2f((sun_mu + 0.3) / 1.3, sqrt(clamp(high / AIR, 0.0, 1.0))), vec2f(128.0, 16.0));
    var open_sky = told_sky(textureSampleLevel(whole, level_, from_, 0, 0.0), textureSampleLevel(whole, level_, from_, 1, 0.0), textureSampleLevel(whole, level_, from_, 2, 0.0));
    open_sky.top += NIGHT;
    let sunward = normalize(F.sun - up * sun_mu + up * 1e-5);
    let sky = sky_on(rel, n, sunward, open_sky);
    let wet = rained_on(n, up, sky.share) * (1.0 - snow);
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
    var around = (sky.light + ground) / PI;
    if (snow > 0.0) {
        around = around + snow * sky.share * over_white_land(open, sun_mu) + snow * max(sky_about(open_sky, 0.5), NIGHT) * (0.08 * (1.0 - sky.share));
    }
    var light = lit_by(colour, n, it.a, view, open * free, around, mirrored);
    if (snow > 0.5 && fresh * free > 0.0 && F.snow_glints > 0.0) { light += open * free * (SNOW / PI) * max(dot(n, F.sun), 0.0) * smoothstep(0.5, 0.9, snow) * fresh * glints(splat, n, normalize(rel), 1.4 * length(rel) / F.focal); }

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
        let mu = dot(view, up_here);
        let air = in_air(F.high, mu);
        let nu = dot(view, F.sun);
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
        let splat = hit.x & NUMBER;
        let index = owners[splat / CHUNK];
        let slide = bitcast<f32>(drawing.list[index].y);
        var n = unpack_normal(look[splat].x);
        let spacing = pages[index].spacing;
        let where_ = place[splat];
        var rel = from_eye(F, pages[index].origin) + pages[index].size * unpack_place(where_);
        if (slide < 1.0) {
            let way = elder_normal(place[elder_from(F) + splat], n);
            n = normalize(mix(way, n, slide));
            rel += way * (unpack_slide(where_) * spacing * (1.0 - slide));
        }
        // From this pixel's middle to the splat's, in pixels, 12 bits an axis over +-8.
        let scale = F.focal / max(dot(rel, F.ahead), F.near);
        let middle = axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * scale;
        let off = vec2u(round(clamp((middle - at) / 16.0 + 0.5, vec2f(0.0), vec2f(1.0)) * 4095.0));
        let size = u32(clamp(spacing * scale * 16.0, 0.0, 255.0));
        textureStore(offsets, id.xy, vec4u(off.x | (off.y << 12u) | (size << 24u), pack4x8snorm(vec4f(n, 0.0)), 0u, 0u));
        // One pixel in sixteen says what it shows. A brick is some twenty pixels wide.
        if (((id.x + 4u * id.y) & 15u) == (F.turn & 15u)) { atomicStore(&sight[index], F.clock); }
        // The filter expects the light at the splat's middle. Only coarse ground close by needs a sample per pixel.
        let per_px = spacing * F.focal / max(length(rel), 1e-3);
        if (per_px > 1.5) { rel = mix(rel, ray_of(at) / bitcast<f32>(hit.y), smoothstep(1.5, 3.2, per_px)); }
        if ((F.flags & PLAIN_LIGHT) != 0u) {
            light = plainly(splat, n, slide, at, rel);
        } else {
            let paint = unpack2x16unorm(textureLoad(snowed, hit_at, 0).x);
            light = in_the_open(rel, n, splat, slide, paint.x, paint.y, at);
        }
    }
    textureStore(picture, id.xy, vec4f(light, min(bitcast<f32>(hit.y) * F.deep, 60000.0)));
}
