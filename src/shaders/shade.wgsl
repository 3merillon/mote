//! uses light chart sun asked dome air sky sand fracture shard field stand hills
// WHY: closes gaps, then turns the winning splat of each pixel into light. One look-up a pixel: the
// material was worked out when the splat was made, so this costs the same whatever the world is made of.

struct Meter { gaps : atomic<u32>, open : atomic<u32> }

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> seen : array<vec2u>;
@group(0) @binding(2) var<storage, read> look : array<u32>;
@group(0) @binding(3) var picture : texture_storage_2d<rgba16float, write>;      // light, and nearness
@group(0) @binding(4) var offsets : texture_storage_2d<rg32uint, write>;         // where the splat's middle is, and which way it faces
@group(0) @binding(5) var<storage, read> pages : array<Page>;
@group(0) @binding(6) var<storage, read> place : array<Splat>;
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
@group(0) @binding(28) var sun_rows : texture_2d<u32>;          // SunRow of each chart of the sun, then of those before them
@group(0) @binding(29) var skies : texture_2d_array<f32>;       // the open sky from here: haze.wgsl
@group(0) @binding(30) var tints : texture_2d_array<f32>;       // 256x256 sqrt ground albedo charts for coloured bounce

@group(0) @binding(26) var<uniform> pieces : array<Shard,96>;
@group(0) @binding(27) var clouds_ : texture_2d<f32>;           // cloud-draw.wgsl

// Soft contact in the sand and a short shadow along the sun ray.
// The charts already contain the opening in the parent boulder.
fn chip_shadow(rel: vec3f) -> f32 {
    let q=bank_point(F,rel);
    var blocked=0.0;
    for (var i=0u;i<F.breaks+F.destroyed;i++) {
        var origin=vec3f(0);
        var first=0u;
        var count=6u;
        if (i<F.breaks) { origin=cut_at(F,i).xyz; first=6u*i; }
        else { origin=boulder(F,i-F.breaks).xyz; first=48u+12u*(i-F.breaks); count=12u; }
        if (distance(origin,q)>select(4.0,10.0,count==12u)) { continue; }
        for (var j=0u;j<count;j++) {
            let s=pieces[first+j];
            let d=bank_vector(s.centre-q);
            let z=dot(F.sun,d);
            let width=s.radius*1.22;
            let ray=length(d-z*F.sun);
            if (ray>width*3.0 || z < -width*3.0) { continue; }
            let planes=chip_planes(s);
            var gap=-width;
            var enter=0.0;
            var leave=1e4;
            for (var k=0u;k<8u;k++) {
                let plane=planes[k];
                let cosine=dot(plane.xyz,F.sun);
                let to_face=plane.w+dot(plane.xyz,d);
                gap=max(gap,-to_face);
                let along=to_face/select(cosine,1e-8,abs(cosine)<1e-8);
                if (cosine<0.0) { enter=max(enter,along); }
                else { leave=min(leave,along); }
            }
            let sun=smoothstep(-0.002,0.006+0.025*max(z,0.0),leave-enter);
            // Darkest immediately along the supporting edge, including
            // the side facing the sun. Round the falloff beyond the corners.
            let contact=1.0-smoothstep(0.0,width*0.74,max(gap,length(d)-1.42*width));
            blocked=max(blocked,0.72*sun+(0.78-0.6*sun)*contact*contact);
        }
    }
    return 1.0-blocked;
}

// Local mineral grains turn with the fragment. Blend coarse variation
// over the facets before adding the fine freshly exposed grain.
fn mineral(p:vec3f) -> f32 {
    let c=bitcast<vec3u>(vec3i(floor(p)));
    let t=smoothstep(vec3f(0),vec3f(1),fract(p));
    var strip:array<f32,4>;
    for (var j=0u;j<4u;j++) {
        let seed=hash2(c.y+(j&1u),c.z+(j>>1u));
        strip[j]=mix(unit(hash2(c.x,seed)),unit(hash2(c.x+1u,seed)),t.x);
    }
    return mix(mix(strip[0],strip[1],t.y),mix(strip[2],strip[3],t.y),t.z)-0.5;
}

fn near_at(p: vec2i) -> f32 { return bitcast<f32>(seen[u32(p.y) * u32(F.width) + u32(p.x)].y); }

// A grazing view can miss a whole short run in one row above the hull.
// Only close empty pixels if the rows on both sides and both ends of the
// run agree on depth. A skyline or a gap between two slopes stays open.
fn enclosed_run(p: vec2i, width: i32) -> bool {
    let above = near_at(p - vec2i(0, 1));
    if (above <= 1.1e-5 || p.x < 3 || p.x >= width - 3) { return false; }
    let tolerance = above * 0.02;
    if (abs(near_at(p + vec2i(0, 1)) - above) > tolerance) { return false; }
    for (var side = -1; side <= 1; side += 2) {
        let q = p + vec2i(side, 0);
        if (abs(near_at(q - vec2i(0, 1)) - above) > tolerance ||
            abs(near_at(q + vec2i(0, 1)) - above) > tolerance) { return false; }
        var end = near_at(p + vec2i(2 * side, 0));
        if (end == 0.0) { end = near_at(p + vec2i(3 * side, 0)); }
        if (abs(end - above) > tolerance) { return false; }
    }
    return true;
}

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
        // Seven of eight neighbours must be nearer, except inside a short enclosed run.
        let threshold = mine * 1.02 + 1e-5;
        var before = u32(near_at(p + vec2i(-1, 0)) > threshold) + u32(near_at(p + vec2i(1, 0)) > threshold);
        if (before == 0u) {
            if (mine != 0.0 || !enclosed_run(p, size.x)) { return hit; }
        } else {
            for (var i = -1; i <= 1; i++) {
                before += u32(near_at(p + vec2i(i, -1)) > threshold) + u32(near_at(p + vec2i(i, 1)) > threshold);
            }
            if (before < 7u) { return hit; }
        }
        gap = true;
        floor_ = threshold;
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
fn in_the_open(rel: vec3f, n: vec3f, cell: f32, ask: u32, splat: u32, slide: f32, at: vec2f, near_to: f32) -> vec3f {
    var free = 1.0;
    if (dot(n, F.sun) > 0.0 && sun_is_up(rel) && (F.flags & NO_SHADOWS) == 0u) { free = sun_free_of(rel, n, cell, 12u, ask); }
    let h = horizon_of(rel, n);

    let from_middle = rel - F.middle;
    let up = normalize(from_middle);
    let high = max(0.0, length(from_middle) * 0.001 - SEA);
    let sun_mu = dot(F.sun, up);
    let it = made_of(splat, slide, rel, n, at, near_to);
    let colour = it.rgb;
    let view = normalize(ray_of(at));
    var open = SUN_POWER * sun_through(high, sun_mu);
    if (open.x > 0.0) { open *= cloud_free(rel); }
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

    // The air between. From far out all of it lies in a thin layer before the ground, too thin for the solid picture:
    // its steps showed as rings.
    let away = length(rel) * 0.001;
    let high_air = smoothstep(30.0, 45.0, F.high);
    var near_haze = vec3f(0.0);
    if (high_air < 1.0) {
        let s = sqrt(clamp((away - F.haze_near) / (F.haze_far - F.haze_near), 0.0, 1.0)) * 32.0;
        let z = dot(rel, F.ahead);
        let uv = (axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * F.focal / max(z, F.near)) / vec2f(F.width, F.height);
        let w = vec3f(uv, (max(s, 1.0) - 0.5) / 32.0);
        let first = min(s, 1.0);
        near_haze = light * mix(vec3f(1.0), textureSampleLevel(left_, level_, w, 0.0).rgb, first) + textureSampleLevel(added, level_, w, 0.0).rgb * first;
    }
    if (high_air <= 0.0) { return near_haze; }
    let up_here = normalize(-F.middle);
    let mu = dot(view, up_here);
    let perp = ray_perp(F.high, view, up_here);
    let air = in_air_perp(F.high, mu, perp);
    let nu = dot(view, F.sun);
    let sun_mu_here = dot(F.sun, up_here);
    let r = air_along_at(F.high, mu, perp, sun_mu_here, nu, air.x, max(away, air.x), 12u, NO_GLOW, -1);
    let far_haze = light * r.left + light_under(r, nu, grey_low(whole, level_, sun_mu_here)) + NIGHT * (1.0 - r.left);
    return mix(near_haze, far_haze, high_air);
}

// What the clouds put before a pixel, and what they leave of the light behind. Drawn at half the size, on a grid that does
// not take part in the picture's shift.
fn cloud_before(at: vec2f) -> vec4f {
    // From up there they stand before trees and water too: cloud-over.wgsl.
    if (F.clouds.y <= 0.0 || F.high > F.clouds.y) { return vec4f(0.0, 0.0, 0.0, 1.0); }
    return textureSampleLevel(clouds_, level_, (at - F.shift) / vec2f(F.width, F.height), 0.0);
}
// The sun's rays through gaps in the clouds, all the way along: haze.wgsl.
fn rays_before(at: vec2f) -> vec3f {
    if (F.clouds.x <= 0.0 || F.beams <= 0.0 || F.high > F.clouds.z) { return vec3f(0.0); }
    let much = textureSampleLevel(added, level_, vec3f(at / vec2f(F.width, F.height), 1.0), 0.0).a;
    return much * SUN_POWER * sun_through(0.7, dot(F.sun, normalize(-F.middle)));
}
fn open_sky(view: vec3f) -> vec3f {
    if ((F.flags & MAGENTA_SKY) != 0u) { return vec3f(2.0, 0.0, 2.0); }
    let up = normalize(-F.middle);
    let mu = dot(view, up);
    let nu = dot(view, F.sun);
    let at = sky_place_ray(F.high, view, up, dot(F.sun, up), nu);
    let gas = textureSampleLevel(skies, level_, at, 0, 0.0);
    let dust = textureSampleLevel(skies, level_, at, 1, 0.0);
    let many_ = textureSampleLevel(skies, level_, at, 2, 0.0);
    let left = vec3f(gas.a, dust.a, many_.a);
    var light = light_under(Glow(gas.rgb, dust.rgb, many_.rgb, left), nu, grey_low(whole, level_, dot(F.sun, up))) + NIGHT;
    // The sun's disc, a little darker towards its edge.
    let off = length(view - F.sun) / SUN_WIDTH;
    if (to_sea_perp(F.high, mu, ray_perp(F.high, view, up)) < 0.0 && under_shut(F) < 1.0) {
        if (off < 1.0) { light += left * SUN_POWER * 14.0 * (0.4 + 0.6 * sqrt(1.0 - off * off)); }
        // And the glare it makes in any eye.
        light += left * SUN_POWER * (0.5 * exp(-0.45 * max(off - 1.0, 0.0)) + 0.03 * exp(-0.06 * off));
    }
    // Starlight and the glow of the high air come from all sides. Dimmed like a star's own ray, the horizon went brown, and the
    // sea, which mirrors them whole, stood brighter than the sky above it.
    return light;
}

// A fresh fragment of rock (shard-splat.wgsl): `FRAGMENT`, its number from bit 3 on, and which of its eight faces is seen.
struct Fragment { colour : vec3f, n : vec3f }
fn fragment_at(word: u32, rel: vec3f) -> Fragment {
    let index = (word>>3u)&127u;
    var material=vec3f(0);
    if (index<48u) { material=unpack_colour(u32(cut_axis(F,index/6u).w)); }
    else { material=unpack_colour(u32(minor(F,(index-48u)/12u).w)); }
    let s=pieces[index];
    let d=bank_vector(bank_point(F,rel)-s.centre);
    let local=vec3f(dot(d,s.a),dot(d,s.b),dot(d,s.c))/s.radius;
    let grit=vec3i(floor(local*230.0));
    let grain=unit(hash2(bitcast<u32>(grit.x),hash2(bitcast<u32>(grit.y),bitcast<u32>(grit.z))));
    let tint=0.83+0.28*unit(hash(index));
    let colour=(material+vec3f(0.027,0.023,0.020))*tint*(0.82+0.38*grain);
    let mottling=mineral(local*6.0)+0.52*mineral(local*18.0)+0.3*mineral(local*49.0);
    let seam=1.0-smoothstep(0.015,0.073,abs(local.y*1.4+0.21*mottling+0.19-tint*0.17));
    // Abrasion rolls the normal into the adjacent facet near a ridge.
    // Using distance to the actual planes keeps it attached as it tumbles.
    let planes=chip_planes(s);
    let n=planes[word&7u].xyz;
    var rolled=vec3f(0);
    let wear=s.radius*(0.106+0.073*mottling);
    for (var j=0u;j<8u;j++) {
        let face=planes[j];
        rolled+=face.xyz*(1.0-smoothstep(0.0,wear,face.w-dot(face.xyz,d)));
    }
    let fine=mineral(local*104.0);
    let rock=0.25*n+rolled+0.24*d/s.radius;
    let normal=normalize(rock+((0.27*mottling+0.26*fine)*s.a+0.21*(grain-0.5)*s.b)/s.radius);
    return Fragment(colour*(0.84+0.65*mottling+0.31*seam+0.29*fine),normal);
}

// Where a splat lies as seen from the eye and which way it faces, with what the shovel, feet and blows have done to it.
struct Placed { rel : vec3f, n : vec3f, own : vec3f, fresh : f32, sand : vec4f }
fn any_edits() -> bool { return F.breaks > 0u || F.edits.z > F.edits.x; }
fn placed(splat: u32, slide: f32, index: u32) -> Placed {
    let disc = place[splat];
    var p : Placed;
    p.own = unpack_normal(disc.facing);
    p.n = p.own;
    p.rel = from_eye(F, pages[index].origin) + pages[index].size * unpack_place(disc.at);
    if (slide < 1.0) {
        let way = elder_normal(look[elder_from(F) + splat], p.own);
        p.n = normalize(mix(way, p.own, slide));
        p.rel += way * (unpack_slide(disc.at) * pages[index].spacing * (1.0 - slide));
    }
    if (!any_edits()) { return p; }
    let material = look[splat];
    let cut = quarry(p.rel, p.n, material);
    p.n = cut.n;
    p.rel += cut.shift;
    p.fresh = cut.fresh;
    p.sand = loose_at(p.rel, material);
    if (is_sand(p.sand)) {
        p.rel += F.tread_up*p.sand.x;
        p.n = sand_normal(p.n,p.sand);
        // Dampen the undisturbed ripple normal through the cut.
        p.n = normalize(mix(p.n,sand_normal(F.tread_up,p.sand),0.72*dug(p)));
    }
    return p;
}
fn is_sand(sand: vec4f) -> bool { return sand.w>0.0 || any(sand.yz!=vec2f(0)); }
fn dug(p: Placed) -> f32 { return smoothstep(0.002,0.08,abs(p.sand.x))*smoothstep(0.65,0.95,dot(p.own,F.tread_up)); }
// The cracks round a blow: how they turn the way the ground faces, and how dark they are.
fn blow_cracks(splat: u32, n: vec3f, at: vec2f, near_to: f32) -> vec4f {
    if (F.scar0.w <= 0.0 || (look[splat] & STONE_BIT) == 0u) { return vec4f(0.0, 0.0, 0.0, 1.0); }
    return fracture(bank_point(F, ray_of(at) / near_to), n, 1.0 / (F.focal * near_to));
}

// What a pixel is made of: its colour, and how rough it is. `rel` is where it is lit, `n` which way it faces there.
fn made_of(splat: u32, slide: f32, rel: vec3f, n: vec3f, at: vec2f, near_to: f32) -> vec4f {
    if ((splat & FRAGMENT) != 0u) { return vec4f(fragment_at(splat, ray_of(at) / near_to).colour, 0.83); }
    let material = look[splat];
    let index = owners[splat / CHUNK];
    let spacing = pages[index].spacing;
    var colour = unpack_colour(material);
    if (slide < 1.0) { colour = mix(elder_colour(look[elder_from(F) + splat], colour), colour, slide); }
    if ((F.flags & SHOW_PAGES) != 0u) {
        let k = hash(index);
        colour = vec3f(unit(k), unit(hash(k)), unit(hash(k + 7u))) * 0.8 + 0.1;
    }
    var rough = unpack_rough(material, slide);
    let code = material>>24u;
    let pasture = (code<32u || (code&15u)<2u) && F.pasture.w>0.0;
    if (pasture) { rough = 14.0/15.0; }
    if (pasture && (F.flags & (PLAIN_LIGHT|SHOW_PAGES))==0u && F.pasture.x>0.0) {
        // Carry the mean blade colour and occlusion out to the horizon.
        // Use world distance so the transition stays put as the gaze turns.
        let tag = select(code,32u+((code-32u)>>4u)*2u+(code&1u),code>=32u);
        let pair = tag%15u+1u;
        let mass = mix(f32(pair/4u),f32(pair&3u),slide)/3.0;
        let distance = length(rel);
        let straw = clamp(F.pasture.y+0.32*f32(tag/15u)+ripe_from(rel,distance,spacing),0.0,1.0);
        let density = min(1.0,F.pasture.x*sqrt(F.pasture.z));
        let shade = mix(vec3f(0.061,0.096,0.019),vec3f(0.262,0.170,0.058),straw*straw);
        // Little of the soil is seen between them: by its colour alone, pale ground stood twice as bright as the grass on it.
        // Blades stand up: a low sun still finds them, and against it they glow (sow.wgsl). Flat ground does neither.
        let sun_up = max(0.0,dot(F.sun,normalize(rel-F.middle)));
        let against = pow(clamp(dot(rel,F.sun)/max(distance,0.01),0.0,1.0),4.0);
        let stands = min(vec3f(3.0),(0.10+0.34*sun_up+0.24*against*vec3f(1.13,1.03,0.42))/(0.44*max(sun_up,0.12)));
        let canopy = shade*(0.66+0.38*colour.g)*mix(vec3f(1.0),stands,0.85*smoothstep(0.0,0.06,sun_up));
        let blend = smoothstep(9.0,48.0,distance);
        colour = mix(colour,canopy,blend*density*min(1.0,1.45*sqrt(mass)));
    }
    if (F.woods.z>0.0 && (F.flags & (PLAIN_LIGHT|SHOW_PAGES))==0u) {
        colour = wooded(colour,rel,n,spacing);
        // Neither boughs nor blades shine as bare ground does.
        rough = max(rough,smoothstep(300.0,900.0,length(rel))*0.9);
    }
    if (any_edits() || F.scar0.w > 0.0) {
        let p = placed(splat, slide, index);
        if (is_sand(p.sand)) {
            let pressed = smoothstep(0.0,0.014,-p.sand.x);
            colour *= 1.0 - F.tread_dark*pressed - 0.05*p.sand.w + 0.14*pressed*dug(p);
            rough = mix(rough,F.tread_rough,pressed);
        }
        if (p.fresh>0.0) {
            let point=bank_point(F,p.rel);
            let cell=bitcast<vec3u>(vec3i(floor(point*280.0)));
            let dust=unit(hash2(cell.x,hash2(cell.y,cell.z)));
            colour = mix(colour,colour*(1.0+dust*0.78)+vec3f(0.062,0.054,0.043),p.fresh);
            rough = mix(rough,0.89,p.fresh);
        }
        // The old surface fissures end where the chip broke away.
        colour *= mix(blow_cracks(splat, p.n, at, near_to).w, 1.0, p.fresh);
    }
    return vec4f(colour, rough);
}
// The light of the first steps, for the marbles and for checks of shape and colour: light.wgsl.
fn plainly(splat: u32, n: vec3f, slide: f32, at: vec2f, rel: vec3f, near_to: f32) -> vec3f {
    let it = made_of(splat, slide, rel, n, at, near_to);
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
    let fragment = hit.y != 0u && (hit.x & FRAGMENT) != 0u;
    if (fragment) {
        lit_at = ray_of(at) / bitcast<f32>(hit.y);
        n = fragment_at(hit.x, lit_at).n;
        cell = 0.003;
        textureStore(offsets, id.xy, vec4u(0x10800800u, pack4x8snorm(vec4f(unpack_normal(hit.x), 0.0)), 0u, 0u));
    } else if (hit.y != 0u) {
        let index = owners[hit.x / CHUNK];
        slide = bitcast<f32>(drawing.list[index].y);
        // The splat's true middle, as seen from the eye.
        let spacing = pages[index].spacing;
        let it = placed(hit.x, slide, index);
        let rel = it.rel;
        let nearness = bitcast<f32>(hit.y);
        let crack = blow_cracks(hit.x, it.n, at, nearness);
        n = normalize(it.n + crack.xyz * (1.0 - it.fresh));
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
        lit_at = select(rel, ray_of(at) / nearness, spacing * F.focal * nearness > 2.5);
        cell = spacing * (2.0 - slide);
    }
    if (hit.y != 0u && (F.flags & (PLAIN_LIGHT | NO_SHADOWS)) == 0u && dot(n, F.sun) > 0.0) { into_the_box(lit_at); }
    workgroupBarrier();
    ask_for_all(l);
    workgroupBarrier();
    if (!inside) { return; }
    var light = vec3f(0.0);
    let near_to = bitcast<f32>(hit.y);
    if (hit.y == 0u) {
        let view = normalize(ray_of(at));
        if ((F.flags & PLAIN_LIGHT) != 0u) { light = sky(view); } else {
            let cloud = cloud_before(at);
            light = cloud.rgb;
            if (cloud.a > 0.0) { light += max(open_sky(view) + rays_before(at), vec3f(0.0)) * cloud.a; }
        }
        textureStore(picture, id.xy, vec4f(light, 0.0));
        textureStore(offsets, id.xy, vec4u(0u));
        return;
    }
    if ((F.flags & PLAIN_LIGHT) != 0u) {
        light = plainly(hit.x, n, slide, at, lit_at, near_to);
    } else {
        light = in_the_open(lit_at, n, cell, atomicLoad(&asked_of), hit.x, slide, at, near_to);
    }
    if (F.breaks + F.destroyed > 0u && !fragment) { light *= chip_shadow(ray_of(at) / near_to); }
    textureStore(picture, id.xy, vec4f(light, min(near_to * F.deep, 60000.0)));
}
