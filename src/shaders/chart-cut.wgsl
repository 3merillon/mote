//! uses field forest chart
// WHY: which bricks go into which chart. All that is drawn counts, also what the eye does not see: its shadow may
// fall where the eye looks.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> pages : array<Page>;
@group(0) @binding(2) var<storage, read> nodes : array<Node>;
@group(0) @binding(3) var<storage, read> table : array<u32>;            // the chunks of each page, from chunks_from(F)
@group(0) @binding(4) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(5) var<storage, read_write> batches : array<vec2u>;      // page (26 bits) and chart, chunk and count
@group(0) @binding(6) var<storage, read_write> work : ChartWork;
struct ChartWork { x : u32, y : u32, z : u32, batches : atomic<u32>, splats : atomic<u32>, bricks : atomic<u32> }

// Measured from the chart's middle, which stays on its grid while the eye moves. Measured from the eye, bricks at a
// chart's edge went in and out with every step, and the light trembled.
fn holds(c: Chart, rel: vec3f, reach: f32, share: f32) -> bool {
    return c.half_ > 0.0 && length(rel + c.offset) + reach <= share * c.half_;
}

// And a chart of the sun takes every brick of which a part lies where the look-up takes it to know all there is (`HELD`), for the next chart then says
// nothing of that. When it took only those that lie in it as a whole, a coarse brick near its rim was in neither, and the sun shone through the mountain.
fn takes(c: Chart, rel: vec3f, reach: f32) -> bool {
    let at = rel + c.offset;
    // Of a squeezed one only a strip shows.
    return c.half_ > 0.0 && length(at) - reach <= (HELD + 0.02) * c.half_ && abs(dot(at, c.up)) - reach / c.flat_ <= c.half_;
}

fn put(index: u32, page: Page, slide: f32, which: u32, chart: Chart) {
    // What faces away from the one who looks lies behind something that does not.
    if (slide >= 1.0 && dot(chart.towards, page.axis) < -page.spread) { return; }
    // Thinned to a texel. Craggy ground on the sun's charts of less than a kilometre keeps more, or its steep splats leave
    // pinholes that let the sun through.
    let near_sun = which < SUN_CHARTS && chart.half_ < 768.0;
    let texels = page.spacing / chart.texel;
    // Of ground that lies level under a low sun a squeezed texel shows as much as a square one from above; of a wall that faces it less.
    let faces = cos(max(0.0, acos(clamp(dot(chart.towards, page.axis), -1.0, 1.0)) - asin(clamp(page.spread, 0.0, 1.0))));
    let share = max(faces, chart.flat_) / chart.flat_;
    let dense = select(1.0, mix(1.0, 1.45, smoothstep(0.45, 0.75, page.spread)), near_sun);
    let count = clamp(u32(ceil(min(dense * share * texels * texels, 1.0) * f32(page.count))), 1u, page.count);
    let groups = (count + CHUNK - 1u) / CHUNK;
    let first = atomicAdd(&work.batches, groups);
    // charts.ts makes the list long enough for a whole store. A brick left out here would have no shadow until its chart
    // is drawn again, and which bricks are left out changes from frame to frame: shadows flash.
    if (first + groups > arrayLength(&batches)) { return; }
    for (var j = 0u; j < groups; j++) {
        batches[first + j] = vec2u(index | (which << 26u), table[chunks_from(F) + index * 8u + j] | ((min(CHUNK, count - j * CHUNK) - 1u) << 24u));
    }
    atomicAdd(&work.splats, count);
    atomicAdd(&work.bricks, 1u);
}

const FILL = 0.5;           // texels, the narrow way: no larger are the cells that fill the middle of a chart of the sun
// The chart of the sun whose middle cells this large fill, in place of all the finer ones they split into.
fn filled_by(spacing: f32, flat_: f32) -> i32 { return i32(ceil(log2(max(spacing * f32(SUN_SIZE) / (2.0 * FIRST_HALF * FILL * flat_), 1.0)))); }

fn chart_of(kind: u32, level: u32) -> u32 { return select(SUN_CHARTS + level % TOP_CHARTS, level % SUN_CHARTS, kind == 0u); }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let index = id.x;
    if (index >= F.pages) { return; }
    let state = nodes[index].state;
    if ((state & BUILT) == 0u) { return; }
    let open = (state & OPEN) != 0u;
    let parent = nodes[index].parent;
    if (parent != NONE && (nodes[parent].state & OPEN) == 0u) { return; }
    let page = pages[index];
    if (page.count == 0u) { return; }
    let rel = from_eye(F, page.origin) + page.centre;
    let guess = i32(ceil(log2(max(length(rel) + page.reach, 1e-6) / FIRST_HALF)));
    // A brick goes into the smallest chart that holds it, and into the next one too while it is near that one's edge. A brick that has split
    // is drawn no more, but its cells still fill the middle of one chart of the sun, in place of all the finer ones.
    for (var kind = 0u; kind < 2u; kind++) {
        // Two or three of all charts are drawn in a frame: for most bricks none of theirs. A bit says so for less than a record.
        let due = select(F.tops_due, F.suns_due, kind == 0u);
        let first = select(SUN_CHARTS, 0u, kind == 0u);
        let size = select(TOP_SIZE, SUN_SIZE, kind == 0u);
        let fit = i32(ceil(log2(max(F.radius * page.spacing * f32(size) / (96.0 * FIRST_HALF), 1.0))));
        let most = F.charts_from + select(TOP_CHARTS, SUN_CHARTS, kind == 0u);
        // Of the sun's the first chart its cells may fill the middle of, and the last: that hangs on how far each is squeezed.
        let from_ = filled_by(page.spacing, 1.0);
        let to = from_ + 2;
        if (open && kind == 1u) { break; }
        let last = select(guess + 2, max(guess + 2, to), kind == 0u);
        // By the charts that are due, not by the levels its distance from the eye would suggest: a squeezed chart lies on the ground, however high the eye.
        for (var bits = due; bits != 0u; bits &= bits - 1u) {
            let which = first + firstTrailingBit(bits);
            let round_ = select(TOP_CHARTS, SUN_CHARTS, kind == 0u);
            let l = F.charts_from + (which - first + round_ - F.charts_from % round_) % round_;
            let level = i32(l);
            if (l >= most || level > select(last, to, open) || (open && level < from_)) { continue; }
            if (!open && level > guess + 2 && level < fit) { continue; }
            // Too far off for certain: known without its record. A chart lies round the eye, or on the ground below it.
            if (length(rel) - page.reach > 1.25 * half_of(l) + F.deep) { continue; }
            let c = charts[which];
            if (c.room == NOT_DUE || level_of(c) != l) { continue; }
            if (kind == 0u) { if (!takes(c, rel, page.reach)) { continue; } } else if (!holds(c, rel, page.reach, 1.0)) { continue; }
            let fills = filled_by(page.spacing, c.flat_);
            if (open && level != fills) { continue; }
            if (c.hole > 0.5) {
                let f = charts[chart_of(kind, l - 1u)];
                let left_out = level_of(f) == l - 1u && holds(f, rel, page.reach, OVERLAP) && holds(c, rel, page.reach, 0.5 * OVERLAP);
                if (left_out && (kind == 1u || level >= fills + 1)) { continue; }
                if (open && length(rel + c.offset) - page.reach > 0.5 * OVERLAP * c.half_) { continue; }
            } else if (open) { continue; }
            put(index, page, nodes[index].slide, which, c);
        }
        // Ground still too coarse for a small chart (chart-splat.wgsl stops at 48 texels a splat) goes into the first one
        // whose texels are wide enough for its splats to meet, or its shadow would be a sieve.
        if (kind == 1u && fit > max(guess + 2, i32(F.charts_from) - 1) && u32(fit) < most) {
            let which = chart_of(kind, u32(fit));
            if (((due >> (which - first)) & 1u) == 0u) { continue; }
            let c = charts[which];
            if (c.room != NOT_DUE && level_of(c) == u32(fit) && holds(c, rel, page.reach, 1.0)) {
                put(index, page, nodes[index].slide, which, c);
            }
        }
    }
}

@compute @workgroup_size(1)
fn finish() {
    work.x = 256u;
    work.y = (min(atomicLoad(&work.batches), arrayLength(&batches)) + 255u) / 256u;
    work.z = 1u;
}
