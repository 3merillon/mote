//! uses field forest chart top-hit
// WHY: draws splats onto the charts. Like splat.wgsl, but nothing gets smaller with distance, and only the height
// is kept: the highest wins. On the charts from above it brings its colour with it, for the light that ground throws back (chart-top.wgsl).

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> pages : array<Page>;
@group(0) @binding(2) var<storage, read> nodes : array<Node>;
@group(0) @binding(3) var<storage, read> batches : array<vec2u>;
@group(0) @binding(4) var<storage, read> work : ChartWork;
@group(0) @binding(5) var<storage, read> place : array<u32>;          // and the parent's look, from elder_from(F)
@group(0) @binding(6) var<storage, read> look : array<vec2u>;
@group(0) @binding(7) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(8) var<storage, read_write> heights : array<atomic<u32>>;
struct ChartWork { x : u32, y : u32, z : u32, used : u32, full : u32, brief : u32 }

const BENT = 0.7;           // of how much a disc rises to its rim

// A coarse disc covers many columns. Keep four adjacent lanes on it so
// writes along a row are neighbours. Fine discs get one lane each.
@compute @workgroup_size(CHART_LANES)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) i: u32) {
    let batch = group.y * 256u + group.x;
    var at = batch;
    var lane = i;
    if (batch >= work.full) {
        let small = (batch - work.full) * (CHART_LANES / SHORT_BATCH) + i / SHORT_BATCH;
        if (small >= work.brief) { return; }
        at = arrayLength(&batches) - 1u - small;
        lane = i % SHORT_BATCH;
    }
    let entry = batches[at];
    let index = entry.x & BATCH_PAGE;
    let which = entry.x >> 26u;
    let chart = charts[select(which, SUN_CHARTS + CAVE_LEVEL, which == CAVE_ONLY)];
    let page = pages[index];
    let together = which < SUN_CHARTS && page.spacing > chart.texel && batch < work.full;
    let stride = select(1, 4, together);
    let column = select(0, i32(i & 3u), together);
    if (together) { lane = i >> 2u; }
    if (lane > (entry.y >> 24u)) { return; }
    let id = (entry.y & 0xffffffu) * CHUNK + lane;
    let word = place[id];
    let words = look[id];
    var normal = unpack_normal(words.x);
    let slide = nodes[index].slide;
    var colour = 0u;
    if (which >= SUN_CHARTS) {
        colour = words.y & 0xffffffu;
        if (slide < 1.0) {
            let own = unpack_colour(words.y);
            colour = pack_colour(mix(elder_colour(place[elder_from(F) + id], own), own, slide));
        }
    }
    let eye_to = from_eye(F, page.origin);
    var place_ = page.size * unpack_place(word);
    if (slide < 1.0) {
        let way = elder_normal(place[elder_from(F) + id], normal);
        let slid = unpack_slide(word) * page.spacing;
        place_ += way * (slid * (1.0 - slide));
        normal = normalize(mix(way, normal, slide));
    }
    let p = on_chart(chart, eye_to + place_);
    let n = vec3f(dot(normal, chart.right), dot(normal, chart.up), dot(normal, chart.towards));
    // Keep each projection separate. The inner loop for the land writes just a height,
    // and the view along the light uses the same splat without fetching or unpacking it again.
    if (which >= SUN_CHARTS) {
        draw(which, chart, TOP_SIZE, page.spacing, p, n, colour, true, false, 0, 1);
        return;
    }
    draw(which, chart, SUN_SIZE, page.spacing, p, n, 0u, false, false, column, stride);
    if (level_of(chart) <= BEAM_LAST) {
        var q = beam_of(p - 0.5, chart.eye_on.z) + 0.5;
        q.x += f32(chart.top) / (256.0 * f32(LAND_HALF));
        draw(which, chart, LAND_HALF, page.spacing, q, beam_of(n, chart.eye_on.z), 0u, false, true, column, stride);
    }
}

fn draw(which: u32, chart: Chart, grid: u32, spacing: f32, p: vec3f, n: vec3f, colour: u32, of_sky: bool, beam: bool, column: i32, stride: i32) {
    let start = select(first_of(chart.room), beam_start(chart.room), beam);
    let planetary = !of_sky && chart.half_ >= 250000.0;
    let up_surf = n.z > select(0.02, -0.35, planetary);
    if (!up_surf && !(of_sky && n.z < -0.18)) { return; }
    let cell = select(chart.texel, 2.0 * chart.texel, beam);
    let f_signed = select(min(n.z, -0.18), max(n.z, select(0.025, 0.18, planetary)), up_surf);
    let f_abs = abs(f_signed);
    let at = p.xy * f32(grid);
    let r = min(F.radius * max(spacing, cell) / cell, WIDEST);
    // Along the plane of the disc: how much higher for a step to the right, and up.
    let lean = -n.xy / f_signed;
    let lim = r * sqrt(max(0.0, 1.0 - f_abs * f_abs));
    // The texels it can reach: a disc that leans covers a thin ellipse, not the square round it.
    let reach = r * sqrt(max(vec2f(0.0), 1.0 - lean * lean / (1.0 + dot(lean, lean)))) * 1.001 + 0.002;
    let lo = max(vec2i(ceil(at - reach - 0.5)), vec2i(0)) + vec2i(column, 0);
    let hi = min(vec2i(floor(at + reach - 0.5)), vec2i(i32(grid) - 1));
    let span = max(hi - lo + 1, vec2i(0));
    let columns = select(span.x, (span.x + 3) >> 2u, stride == 4);
    // The disc of a slope goes on past the crest it leads up to, and stands over it: at sunset a metre too much throws twenty of
    // shadow, on a coarse chart from above thinned discs poked flat rims out of smooth snow as dark spots, and an unrefined coarse
    // splat many texels wide on a land chart must bend its rim all the way back so it never casts a huge circular umbrella shadow.
    // Seen along the light there is no long projection at sunset. Keep the rim of a thin ledge.
    // When an entire mountain fits into a handful of texels, bending every
    // rim down erases the ridge. Keep the broad planetary horizon smooth.
    let ridge = smoothstep(65536.0, 262144.0, chart.half_) * (1.0 - smoothstep(524288.0, 2097152.0, chart.half_));
    let sun_bend = mix(mix(BENT, 0.32, ridge), 1.0, smoothstep(4.5, 14.0, r));
    let bend = select(select(sun_bend, 0.25, beam), 0.55 * smoothstep(1.2, 2.4, r), of_sky);
    let bend_height = bend * lim;
    var next = lo;
    // One loop, not two: a batch of threads then waits for the one with most texels, not for the most rows and the widest row.
    for (var left = columns * span.y; left > 0; left--) {
        let texel = next;
        next = select(next + vec2i(stride, 0), vec2i(lo.x, next.y + 1), next.x + stride > hi.x);
        let off = vec2f(texel) + 0.5 - at;
        let o2 = dot(off, off);
        let rise = dot(off, lean);
        let along_disc = o2 + rise * rise;
        if (along_disc > r * r) { continue; }
        var dz = clamp(rise, -lim, min(lim, sqrt(max(0.0, r * r - o2))));
        dz -= bend_height * along_disc / (r * r);
        let z = p.z + dz / f32(grid);
        let idx = start + u32(texel.y) * grid + u32(texel.x);
        if (of_sky) {
            if (up_surf) {
                let hit = pack_height(z, chart.room);
                if (which != CAVE_ONLY) { write_top_hit(idx, colour, hit); }
                write_top_hit(TOP_PLANE + idx, colour, hit ^ 0xffffffu);
            } else {
                // Keep each downward surface, even when another room is above or below.
                // Four 32-bit words per column, in four quadrants of a chart.
                if (level_of(chart) == CAVE_LEVEL) {
                    let band = i32(floor((z - 0.5) * f32(CAVE_SIDE))) + 64;
                    if (band >= 0 && band < 128) {
                        let tile = vec2u((u32(band) >> 5u) & 1u, u32(band) >> 6u);
                        let q = vec2u(texel) / 2u + tile * CAVE_SIDE;
                        atomicOr(&heights[CAVE_FROM + q.y * TOP_SIZE + q.x], 1u << (u32(band) & 31u));
                    }
                }
                // Highest downward-facing ceiling wins, so a high arch or flying mote is never pulled down
                // to a small pebble's underside on the floor below it.
                write_top_hit(2u * TOP_PLANE + idx, 0u, pack_height(z, chart.room));
            }
        } else {
            let depth = select(z, 0.5 + 0.5 * (z - 0.5), beam);
            atomicMax(&heights[idx], pack_height(depth, chart.room));
        }
    }
}
