//! uses field forest chart sand top-hit
// WHY: draws splats onto the charts. Like splat.wgsl, but nothing gets smaller with distance, and only the height
// is kept: the highest wins.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> pages : array<Page>;
@group(0) @binding(2) var<storage, read> table : array<u32>;     // the chunks of each page, from chunks_from(F)
@group(0) @binding(3) var<storage, read> batches : array<vec2u>;   // page (26 bits) and chart, number of splats (16 bits) and slide
@group(0) @binding(4) var<storage, read> work : ChartWork;
@group(0) @binding(5) var<storage, read> place : array<Splat>;
@group(0) @binding(6) var<storage, read> look : array<u32>;
@group(0) @binding(7) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(8) var<storage, read_write> heights : array<atomic<u32>>;
struct ChartWork { x : u32, y : u32, z : u32, batches : u32 }

const WIDEST = 48.0;        // texels: ground still coarser than this gets its shadow when it is finer

// Most of a page falls in this square. Combine overlapping splats here first, so only the
// highest in each texel has to compete with the other pages. Nothing is clipped to the square. Only for the sun's charts:
// those from above keep the colour of what is highest too, in one write with its height (top-hit64.wgsl).
const PATCH = 24u;
var<workgroup> patch_height : array<atomic<u32>, PATCH * PATCH>;

@compute @workgroup_size(CHUNK)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) i: u32) {
    let batch = group.y * 256u + group.x;
    if (batch >= min(work.batches, arrayLength(&batches))) { return; }
    let entry = batches[batch];
    let index = entry.x & 0x3ffffffu;
    let which = entry.x >> 26u;
    let chart = charts[which];
    let size = select(TOP_SIZE, SUN_SIZE, which < SUN_CHARTS);
    let page = pages[index];
    let middle = on_chart(chart, from_eye(F, page.origin) + page.centre).xy * f32(size);
    let corner = vec2i(floor(middle)) - vec2i(i32(PATCH / 2u));
    let count = entry.y & 0xffffu;
    let slide = f32(entry.y >> 16u) / 65535.0;
    let is_sun = which < SUN_CHARTS;
    for (var k = i; k < count; k += CHUNK) {
        let chunk = table[chunks_from(F) + index * 8u + k / CHUNK];
        draw(chunk * CHUNK + i, page, slide, chart, is_sun, size, corner);
    }
    workgroupBarrier();
    if (!is_sun) { return; }
    for (var j = i; j < PATCH * PATCH; j += CHUNK) {
        let h = atomicLoad(&patch_height[j]);
        if (h == 0u) { continue; }
        let pixel = vec2u(corner + vec2i(i32(j % PATCH), i32(j / PATCH)));
        atomicMax(&heights[first_of(chart.room) + pixel.y * size + pixel.x], h);
    }
}

fn draw(id: u32, page: Page, slide: f32, chart: Chart, is_sun: bool, size: u32, corner: vec2i) {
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
    let near_sun = select(0.0, 1.0 - smoothstep(512.0, 1024.0, chart.half_), is_sun);
    let facing = dot(normal, chart.towards);
    if (facing < mix(0.02, -0.06, near_sun)) { return; }
    let f_pos = max(facing, 0.025);
    let p = on_chart(chart, rel);
    let at = p.xy * f32(size);
    let thinned = near_sun * smoothstep(1.0, 0.45, page.spacing / chart.texel);
    let wider = F.radius * stretch_sand(sand) * extra / chart.texel;
    let r0 = min(wider * max(page.spacing, chart.texel), WIDEST);
    let r = min(max(r0, wider * max(page.spacing, chart.texel * mix(1.0, 1.25, thinned))), WIDEST);
    // Along the plane of the disc: how much higher for a step to the right, and up. On a steep stone or thinned cliff
    // bed a disc projects narrower than a texel and slips between texel centres, leaving pinholes that leak sun specks
    // inside a shadow. Reaching inward by a texel closes them, on charts of less than a kilometre: ridges would grow wider.
    let n_xy = vec2f(dot(normal, chart.right), dot(normal, chart.up));
    let lean = -n_xy / f_pos;
    let lim = r0 * sqrt(max(0.0, 1.0 - f_pos * f_pos));
    let min_minor = mix(0.92, 1.18, thinned) * near_sun;
    let inward = select(1.0, f_pos / max(f_pos, min(min_minor / max(r, 1.0), 1.0)), is_sun);
    // The texels it can reach: a disc that leans covers a thin ellipse, not the square round it.
    let l = lean * inward;
    let reach = r * sqrt(max(vec2f(0.0), 1.0 - l * l / (1.0 + dot(l, l)))) * 1.001 + 0.002;
    let lo = max(vec2i(ceil(at - reach - 0.5)), vec2i(0));
    let hi = min(vec2i(floor(at + reach - 0.5)), vec2i(i32(size) - 1));
    let wide = max(hi - lo + 1, vec2i(0));
    let start = first_of(chart.room);
    var colour = 0u;
    if (!is_sun) {
        colour = look[id] & 0xffffffu;
        if (slide < 1.0) {
            let own = unpack_colour(look[id]);
            colour = pack_colour(mix(elder_colour(look[elder_from(F) + id], own), own, slide));
        }
    }
    var next = lo;
    // One loop, not two: a batch of threads then waits for the one with most texels, not for the most rows and the widest row.
    for (var left = wide.x * wide.y; left > 0; left--) {
        let texel = next;
        next.x++;
        if (next.x > hi.x) { next = vec2i(lo.x, next.y + 1); }
        let off = vec2f(texel) + 0.5 - at;
        let o2 = dot(off, off);
        let rise = dot(off, lean);
        let slope = select(rise, rise * inward, rise > 0.0);
        if (o2 + slope * slope > r * r) { continue; }
        let dz = clamp(rise, -lim, min(lim, sqrt(max(0.0, r0 * r0 - min(o2, r0 * r0)))));
        let h = pack_height(p.z + dz / f32(size), chart.room);
        let idx = start + u32(texel.y) * size + u32(texel.x);
        if (!is_sun) { write_top_hit(idx, colour, h); continue; }
        let q = vec2u(texel - corner);
        if (all(q < vec2u(PATCH))) {
            atomicMax(&patch_height[q.y * PATCH + q.x], h);
        } else {
            atomicMax(&heights[idx], h);
        }
    }
}
