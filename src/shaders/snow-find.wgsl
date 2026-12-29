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

// Relief changes over 32 km and more. Use the last ground pixel of the tile as a common sample for points nearby.
const TOGETHER = 400.0;
var<workgroup> asker : atomic<u32>;
var<workgroup> origins : array<vec3f, 64>;
var<workgroup> relief_parts : array<f32, 3>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) l: u32) {
    let inside = id.x < u32(F.width) && id.y < u32(F.height);
    if (F.snow_deep <= 0.0 && F.snow_more <= 0.0) {
        if (inside) { textureStore(snowed, id.xy, vec4u(0u)); }
        return;
    }
    var hit = vec2u(0u);
    if (inside) { hit = seen[id.y * u32(F.width) + id.x]; }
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
    if (!inside) { return; }
    if (hit.y == 0u) {
        textureStore(snowed, id.xy, vec4u(0u));
        return;
    }
    let up = normalize(rel - F.middle);
    let pixel = 1.4 * length(rel) / F.focal;
    let s = spot_at(rel);
    var relief = relief_of(vec3f(relief_parts[0], relief_parts[1], relief_parts[2]));
    if (distance(origins[leader - 1u], rel) > TOGETHER) { relief = relief_at(s); }
    let high = high_at(s, up, relief, pixel);
    if (pixel < 1.0 && clear_for_any_front(up, high)) {
        textureStore(snowed, id.xy, vec4u(0u));
        return;
    }
    let splat = hit.x & NUMBER;
    let index = owners[splat / CHUNK];
    let slide = bitcast<f32>(drawing.list[index].y);
    var n = unpack_normal(look[splat].x);
    // A splat sliding out of a coarser cell still has some of its parent's slope and scale.
    var cells = pages[index].spacing;
    if (slide < 1.0) {
        n = normalize(mix(elder_normal(place[elder_from(F) + splat], n), n, slide));
        cells *= exp2(1.0 - slide);
    }
    let paint = snow_over(s, up, n, relief, high, cells, pixel, -normalize(rel));
    textureStore(snowed, id.xy, vec4u(pack2x16unorm(vec2f(paint.white, paint.fresh)), 0u, 0u, 0u));
}
