//! uses field forest chart sand
// WHY: draws splats onto the charts. Like splat.wgsl, but nothing gets smaller with distance, and only the height
// is kept: the highest wins.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> pages : array<Page>;
@group(0) @binding(2) var<storage, read> nodes : array<Node>;
@group(0) @binding(3) var<storage, read> batches : array<vec2u>;
@group(0) @binding(4) var<storage, read> work : ChartWork;
@group(0) @binding(5) var<storage, read> place : array<Splat>;
@group(0) @binding(6) var<storage, read> look : array<u32>;
@group(0) @binding(7) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(8) var<storage, read_write> heights : array<atomic<u32>>;
@group(0) @binding(9) var<storage, read> table : array<u32>;     // the chunks of each page, from chunks_from(F)
struct ChartWork { x : u32, y : u32, z : u32, batches : u32 }

const WIDEST = 48.0;        // texels: ground still coarser than this gets its shadow when it is finer

// Most of a page falls in this square. Combine overlapping splats here first, so only the
// highest in each texel has to compete with the other pages. Nothing is clipped to the square.
const PATCH = 24u;
var<workgroup> patch_height : array<atomic<u32>, PATCH * PATCH>;

@compute @workgroup_size(CHUNK)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) i: u32) {
    let batch = group.y * 256u + group.x;
    if (batch >= min(work.batches, arrayLength(&batches))) { return; }
    let entry = batches[batch];
    let index = entry.x & 0xfffffu;
    let which = entry.x >> 20u;
    let chart = charts[which];
    let size = select(TOP_SIZE, SUN_SIZE, which < SUN_CHARTS);
    let page = pages[index];
    let middle = on_chart(chart, from_eye(F, page.origin) + page.centre).xy * f32(size);
    let corner = vec2i(floor(middle)) - vec2i(i32(PATCH / 2u));
    for (var k = i; k < entry.y; k += CHUNK) {
        let chunk = table[chunks_from(F) + index * 8u + k / CHUNK];
        draw(chunk * CHUNK + i, page, nodes[index].slide, chart, size, corner);
    }
    workgroupBarrier();
    for (var j = i; j < PATCH * PATCH; j += CHUNK) {
        let h = atomicLoad(&patch_height[j]);
        if (h == 0u) { continue; }
        let pixel = vec2u(corner + vec2i(i32(j % PATCH), i32(j / PATCH)));
        atomicMax(&heights[chart.room + pixel.y * size + pixel.x], h);
    }
}

fn draw(id: u32, page: Page, slide: f32, chart: Chart, size: u32, corner: vec2i) {
    let disc = place[id];
    let word = disc.at;
    var normal = unpack_normal(disc.facing);
    var rel = from_eye(F, page.origin) + page.size * unpack_place(word);
    if (slide < 1.0) {
        let way = elder_normal(look[elder_from(F) + id], normal);
        rel += way * (unpack_slide(word) * page.spacing * (1.0 - slide));
        normal = normalize(mix(way, normal, slide));
    }
    var extra = 1.0;
    if (F.breaks>0u) {
        let chip = quarry(rel,normal,look[id]);
        rel += chip.shift;
        normal = chip.n;
        extra += 0.53*chip.fresh;
    }
    var sand = vec4f(0);
    if (F.edits.z>F.edits.x) { sand = loose_at(rel,look[id]); }
    if (sand.w>0.0 || any(sand.yz!=vec2f(0))) {
        rel += F.tread_up*sand.x;
        normal = sand_normal(normal,sand);
    }
    let facing = dot(normal, chart.towards);
    if (facing < 0.02) { return; }
    let p = on_chart(chart, rel);
    let at = p.xy * f32(size);
    let footprint = F.radius * max(page.spacing, chart.texel) * stretch_sand(sand)*extra;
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
            let h = pack_height(p.z + rise / f32(size));
            let q = vec2u(vec2i(x, y) - corner);
            if (all(q < vec2u(PATCH))) {
                atomicMax(&patch_height[q.y * PATCH + q.x], h);
            } else {
                atomicMax(&heights[chart.room + u32(y) * size + u32(x)], h);
            }
        }
    }
}
