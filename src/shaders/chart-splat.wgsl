//! uses field forest chart
// WHY: draws splats onto the charts. Like splat.wgsl, but nothing gets smaller with distance, and only the height
// is kept: the highest wins.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> pages : array<Page>;
@group(0) @binding(2) var<storage, read> nodes : array<Node>;
@group(0) @binding(3) var<storage, read> batches : array<vec2u>;
@group(0) @binding(4) var<storage, read> work : ChartWork;
@group(0) @binding(5) var<storage, read> place : array<u32>;          // and the parent's look, from elder_from(F)
@group(0) @binding(6) var<storage, read> look : array<vec2u>;
@group(0) @binding(7) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(8) var<storage, read_write> heights : array<atomic<u32>>;
struct ChartWork { x : u32, y : u32, z : u32, batches : u32 }

const WIDEST = 48.0;        // texels: ground still coarser than this gets its shadow when it is finer

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) i: u32) {
    let batch = group.y * 256u + group.x;
    if (batch >= min(work.batches, arrayLength(&batches))) { return; }
    let entry = batches[batch];
    if (i > (entry.y >> 24u)) { return; }
    let index = entry.x & 0xfffffu;
    let which = entry.x >> 20u;
    let chart = charts[which];
    let size = select(TOP_SIZE, SUN_SIZE, which < SUN_CHARTS);
    let page = pages[index];
    let id = (entry.y & 0xffffffu) * CHUNK + i;
    let word = place[id];
    var normal = unpack_normal(look[id].x);
    let slide = nodes[index].slide;
    var rel = from_eye(F, page.origin) + page.size * unpack_place(word);
    if (slide < 1.0) {
        let way = elder_normal(place[elder_from(F) + id], normal);
        rel += way * (unpack_slide(word) * page.spacing * (1.0 - slide));
        normal = normalize(mix(way, normal, slide));
    }
    let facing = dot(normal, chart.towards);
    if (facing < 0.02) { return; }
    let p = on_chart(chart, rel);
    let at = p.xy * f32(size);
    let footprint = F.radius * max(page.spacing, chart.texel);
    let r = min(footprint / chart.texel, WIDEST);
    let lo = max(vec2i(ceil(at - r - 0.5)), vec2i(0));
    let hi = min(vec2i(floor(at + r - 0.5)), vec2i(i32(size) - 1));
    // Along the plane of the disc: how much higher for a step to the right, and up.
    let lean = -vec2f(dot(normal, chart.right), dot(normal, chart.up)) / facing;
    for (var y = lo.y; y <= hi.y; y++) {
        for (var x = lo.x; x <= hi.x; x++) {
            let off = vec2f(vec2i(x, y)) + 0.5 - at;
            let rise = dot(off, lean);
            if (dot(off, off) + rise * rise > r * r) { continue; }
            atomicMax(&heights[chart.room + u32(y) * size + u32(x)], pack_height(p.z + rise / f32(size)));
        }
    }
}
