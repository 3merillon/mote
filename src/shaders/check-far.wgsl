//! uses field light sun-map sun open-sky sky-grid sky-access
// WHY: a coarse splat must stand for what the finer ones under it show together. So for one round patch of ground the picture is summed up here: the colours its splats were
// made with, how rough they are, how they face, how much of it is white, how much of the sun and of the sky it gets, and the light. The same patch from twice as far off, or in cells
// twice as large, must give the same means (src/check/far.ts).

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> seen : array<vec2u>;
@group(0) @binding(2) var<storage, read> look : array<vec2u>;
@group(0) @binding(3) var<storage, read> pages : array<Page>;
@group(0) @binding(4) var<storage, read> place : array<u32>;
@group(0) @binding(5) var<storage, read> owners : array<u32>;
@group(0) @binding(6) var<storage, read> drawing : DrawingRead;
@group(0) @binding(7) var snowed : texture_2d<u32>;
@group(0) @binding(8) var picture : texture_2d<f32>;
@group(0) @binding(9) var<storage, read_write> sums : array<Sums>;
struct Patch { up : vec3f, radius : f32 }       // which way from the middle of the world, and how far round that, metres
@group(0) @binding(10) var<uniform> patch_ : Patch;
@group(0) @binding(12) var<uniform> levels : array<SunLevel, SUN_MAPS>;
@group(0) @binding(13) var sun_table : texture_2d_array<u32>;
@group(0) @binding(14) var sun_store : texture_2d_array<u32>;
@group(0) @binding(15) var sun_roofs : texture_2d_array<u32>;
@group(0) @binding(16) var texels_ : sampler;
@group(0) @binding(17) var level_ : sampler;

struct Sums {
    ground : vec3f, count : f32,        // colour without snow, linear
    all    : vec3f, white : f32,        // and with it
    light  : vec3f, free  : f32,        // as the eye gets it, before it goes through the air of the upscaler
    rough  : f32, faces : f32, sky : f32, direct : f32,       // direct: what falls on it straight from the sun, times how much of it is thrown back
    spacing : f32, high : f32, slope2 : f32, hidden : f32,      // slopes, squared: those that show, and those that the cells are too wide for (`unseen_in`)
}
var<workgroup> parts : array<Sums, 64>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    var r : Sums;
    let size = vec2u(u32(F.width), u32(F.height));
    if (all(id.xy < size)) {
        let hit = seen[id.y * size.x + id.x];
        if (hit.y != 0u && (hit.x & MARK) == 0u) { r = shown(id.xy, hit); }
    }
    parts[l] = r;
    workgroupBarrier();
    if (l != 0u) { return; }
    for (var k = 1u; k < 64u; k++) {
        let b = parts[k];
        r.ground += b.ground; r.count += b.count; r.all += b.all; r.white += b.white; r.light += b.light; r.free += b.free;
        r.rough += b.rough; r.faces += b.faces; r.sky += b.sky; r.direct += b.direct; r.spacing += b.spacing; r.high += b.high; r.slope2 += b.slope2; r.hidden += b.hidden;
    }
    sums[group.y * ((size.x + 7u) / 8u) + group.x] = r;
}

fn shown(p: vec2u, hit: vec2u) -> Sums {
    var r : Sums;
    let there = ray_of(vec2f(p) + 0.5) / bitcast<f32>(hit.y);
    let off = distance(normalize(there - F.middle), patch_.up) * RADIUS / patch_.radius;
    if (off >= 1.0) { return r; }
    let w = (1.0 - off * off) * (1.0 - off * off);      // with no hard edge, or what lies there counts in one picture and not in the next
    let splat = hit.x & NUMBER;
    let index = owners[splat / CHUNK];
    let slide = bitcast<f32>(drawing.list[index].y);
    var n = unpack_normal(look[splat].x);
    var rel = from_eye(F, pages[index].origin) + pages[index].size * unpack_place(place[splat]);
    var colour = unpack_colour(look[splat].y);
    if (slide < 1.0) {
        let elder = place[elder_from(F) + splat];
        let way = elder_normal(elder, n);
        n = normalize(mix(way, n, slide));
        rel += way * (unpack_slide(place[splat]) * pages[index].spacing * (1.0 - slide));
        colour = mix(elder_colour(elder, colour), colour, slide);
    }
    let up = normalize(rel - F.middle);
    let paint = unpack2x16unorm(textureLoad(snowed, p, 0).x);
    let snow = paint.x;
    var free = 0.0;
    if (dot(n, F.sun) > 0.0) { free = sun_free(rel, n); }
    let all_ = mix(colour, SNOW * (1.0 - select(0.0, paint.y, 1.4 * length(rel) / F.focal > 1.0)), snow);      // `is_far`, snow-far.wgsl
    r.count = w;
    r.ground = w * colour;
    r.all = w * all_;
    r.white = w * snow;
    r.light = w * textureLoad(picture, p, 0).rgb;
    r.free = w * free;
    r.rough = w * unpack_rough(look[splat].x, slide);
    r.faces = w * dot(n, up);
    r.slope2 = w * (1.0 - dot(n, up) * dot(n, up));
    let steps = floor((rel - F.middle) / STEP);
    let s = Spot(vec3i(steps), rel - F.middle - steps * STEP);
    let unseen = unseen_in(relief_at(s), altitude(s), pages[index].spacing, length(rel) / F.focal).slopes;
    r.hidden = w * unseen * unseen;
    r.sky = w * sky_on(rel, n, vec3f(1.0, 0.0, 0.0), OpenSky(vec3f(1.0), vec3f(0.0), vec3f(0.0), vec3f(0.0))).share;
    r.direct = w * free * max(dot(n, F.sun), 0.0) * dot(all_, vec3f(0.3, 0.6, 0.1));
    r.spacing = w * log2(pages[index].spacing);
    r.high = w * 0.001 * (length(rel - F.middle) - RADIUS);
    return r;
}
