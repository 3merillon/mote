//! uses field light snow-waves snow snow-far
// WHY: find the painted cover and its sparkle at the point shown by each ground pixel. This pass runs before
// shade.wgsl so that a pixel closing a gap can take the colour of its neighbour along with the splat.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> seen : array<vec2u>;
@group(0) @binding(2) var<storage, read> look : array<vec2u>;
@group(0) @binding(3) var<storage, read> pages : array<Page>;
@group(0) @binding(4) var<storage, read> place : array<u32>;
@group(0) @binding(5) var<storage, read> owners : array<u32>;
@group(0) @binding(6) var<storage, read> drawing : DrawingRead;
@group(0) @binding(7) var snowed : texture_storage_2d<r32uint, write>;      // 16 bits each for cover and freshness

// From far off a splat is no wider than its pixel, and what the pixel shows is the splat: at the edge of the world the line of sight, taken as far as the splat lies, ends many kilometres over the ground beside it. So the
// place asked is the splat's middle, as it is for the light (shade.wgsl). Close by nobody could tell the two apart.
const OWN_PLACE = vec2f(8.0, 30.0);     // metres a pixel is wide
const PER_PIXEL = vec2f(1.5, 3.2);      // and pixels a splat is, from which on each pixel has a place of its own again

// Round a very large hole the land sinks by kilometres and still counts as what it was, but its wall does not. The two differ by how steep they are: by depth alone snow lay on the uppermost 12 km of the wall.
const A_WALL = vec2f(0.5, 0.8);

// Relief changes over 32 km and more. Use the last ground pixel of the tile as a common sample for points nearby.
const TOGETHER = 400.0;
var<workgroup> asker : atomic<u32>;
var<workgroup> origins : array<vec3f, 64>;
var<workgroup> relief_parts : array<f32, 3>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) l: u32) {
    let inside = id.x < u32(F.width) && id.y < u32(F.height);
    if (F.snow_deep <= 0.0 && F.snow_more <= 0.0) {
        if (inside && F.mark == 0u) { textureStore(snowed, id.xy, vec4u(0u)); }
        return;
    }
    var hit = vec2u(0u);
    if (inside) { hit = seen[id.y * u32(F.width) + id.x]; }
    // The land and each piece that has come loose go through the picture one after the other, and each leaves the others' pixels alone.
    let others = hit.y != 0u && (hit.x & MARK) != F.mark;
    if (others) { hit.y = 0u; }
    var rel = vec3f(0.0);
    if (hit.y != 0u) {
        rel = ray_of(vec2f(id.xy) + 0.5) / bitcast<f32>(hit.y);
        origins[l] = rel;
        atomicMax(&asker, l + 1u);
    }
    workgroupBarrier();
    // All lanes can read the chosen pixel straight away. Share out the
    // three waves of relief_at as well as the corners of the snow waves.
    let leader = atomicLoad(&asker);
    if (leader != 0u) {
        let origin = spot_at(origins[leader - 1u]);
        if (l < 3u) { relief_parts[l] = noise_in(origin, 27u - 2u * l, select(11u + l, 15u, l == 2u)); }
        keep_slopes(origin, l);
        sharing_snow = true;
    }
    workgroupBarrier();
    if (!inside || others || (hit.y == 0u && F.mark != 0u)) { return; }
    if (hit.y == 0u) {
        textureStore(snowed, id.xy, vec4u(0u));
        return;
    }
    let pixel = 1.4 * length(rel) / F.focal;
    let splat = hit.x & NUMBER;
    let index = owners[splat / CHUNK];
    if (pixel > OWN_PLACE.x) {
        let page = pages[index];
        let middle = from_eye(F, page.origin) + page.size * unpack_place(place[splat]);
        rel = mix(rel, middle, smoothstep(OWN_PLACE.x, OWN_PLACE.y, pixel) * (1.0 - smoothstep(PER_PIXEL.x, PER_PIXEL.y, page.spacing * F.focal / length(rel))));
    }
    let up = normalize(rel - F.middle);
    let s = spot_at(rel);
    var relief = relief_of(vec3f(relief_parts[0], relief_parts[1], relief_parts[2]));
    if (distance(origins[leader - 1u], rel) > TOGETHER) { relief = relief_at(s); }
    var n = unpack_normal(look[splat].x);
    var sags = remade_of(pages[index].owner);
    if (sags > 1.0) { sags = mix(sags, 1.0, smoothstep(A_WALL.x, A_WALL.y, length(n - up * dot(n, up)))); }
    let high = high_at(s, up, relief, pixel, pages[index].spacing, sags);
    if (pixel < 1.0 && clear_for_any_front(up, high)) {
        textureStore(snowed, id.xy, vec4u(0u));
        return;
    }
    let slide = bitcast<f32>(drawing.list[index].y);
    // A splat sliding out of a coarser cell still has some of its parent's slope and scale.
    var cells = pages[index].spacing;
    if (slide < 1.0) {
        n = normalize(mix(elder_normal(place[elder_from(F) + splat], n), n, slide));
        cells *= exp2(1.0 - slide);
    }
    let paint = snow_over(s, up, n, relief, high, cells, pixel, -normalize(rel));
    textureStore(snowed, id.xy, vec4u(pack2x16unorm(falls_at(high) * vec2f(paint.white, paint.fresh)), 0u, 0u, 0u));
}
