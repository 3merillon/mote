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
struct ChartWork { x : u32, y : u32, z : u32, used : atomic<u32>, full : atomic<u32>, brief : atomic<u32> }

// Measured from the chart's middle, which stays on its grid while the eye moves. Measured from the eye, bricks at a
// chart's edge went in and out with every step, and the light trembled.
fn holds(c: Chart, rel: vec3f, reach: f32, share: f32) -> bool {
    return c.half_ > 0.0 && length(rel + c.offset) + reach <= share * c.half_;
}

// A chart of the land takes all of the ground that may reach into it: what lies beside it is cut off splat by splat. But only what is no higher
// or lower than half its edge, for further its heights do not go. What it leaves out the next larger one knows.
fn covers(c: Chart, rel: vec3f, reach: f32) -> bool {
    let at = rel + c.offset;
    return c.half_ > 0.0 && max(abs(dot(at, c.right)), abs(dot(at, c.up))) - reach < c.half_ && abs(dot(at, c.towards)) + reach <= c.half_;
}

fn put(index: u32, page: Page, which: u32, chart: Chart) {
    let texels = page.spacing / chart.texel;
    let count = clamp(u32(ceil(min(texels * texels, 1.0) * f32(page.count))), 1u, page.count);
    let groups = (count + CHUNK - 1u) / CHUNK;
    let used = atomicAdd(&work.used, groups);
    // charts.ts makes the list long enough for a whole store. A brick left out here would have no shadow until its chart
    // is drawn again, and which bricks are left out changes from frame to frame: shadows flash.
    if (used + groups > arrayLength(&batches)) { return; }
    // On a coarse chart, especially the cave survey, some pages send only one splat.
    // Count these batches back from the other end so they can share a group of threads.
    if (count <= SHORT_BATCH) {
        let at = arrayLength(&batches) - 1u - atomicAdd(&work.brief, 1u);
        batches[at] = vec2u(index | (which << 26u), table[chunks_from(F) + index * 8u] | ((count - 1u) << 24u));
        return;
    }
    let first = atomicAdd(&work.full, groups);
    for (var j = 0u; j < groups; j++) {
        batches[first + j] = vec2u(index | (which << 26u), table[chunks_from(F) + index * 8u + j] | ((min(CHUNK, count - j * CHUNK) - 1u) << 24u));
    }
}

// Every chart of the land is drawn from bricks of the one size that suits its texels, whatever the eye sees of the place: where a brick has split
// it is drawn all the same, and the finer ones are not. So what a chart holds hangs on where it lies and on nothing else. Before, its middle came
// from the next finer chart, whose heights are a little other than its own, and as the eye went on, the border between the two went through the shadows.
const GRAIN = 1.0;          // texels: no closer together are its splats
fn land(index: u32, page: Page, rel: vec3f, reach: f32, open: bool) {
    // Each split brick has its own chart. The root also stands in for the levels above it.
    let last = i32(floor(log2(max(page.spacing * f32(SUN_SIZE) / (2.0 * FIRST_HALF * GRAIN), 1.0))));
    let is_root = nodes[index].parent == NONE;
    for (var bits = F.suns_due; bits != 0u; bits &= bits - 1u) {
        let which = firstTrailingBit(bits);
        let c = charts[which];
        let level = i32(level_of(c));
        if (c.room == NOT_DUE) { continue; }
        let own_level = select(level <= last, level == last, open) || (level > last && is_root);
        if (!own_level) { continue; }
        // Ground still far too coarse for it comes from the first chart whose texels are wide enough for its splats to meet. Here it would be a sieve.
        if (F.radius * page.spacing > WIDEST * c.texel || !covers(c, rel, reach)) { continue; }
        put(index, page, which, c);
    }
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let index = id.x;
    if (index >= F.pages) { return; }
    let state = nodes[index].state;
    if ((state & BUILT) == 0u) { return; }
    let parent = nodes[index].parent;
    if (parent != NONE && (nodes[parent].state & OPEN) == 0u) { return; }
    let page = pages[index];
    if (page.count == 0u) { return; }
    let rel = from_eye(F, page.origin) + page.centre;
    let reach = page.reach;
    let open = (state & OPEN) != 0u;
    if (F.suns_due != 0u) { land(index, page, rel, reach, open); }
    if (open || F.tops_due == 0u) { return; }
    let guess = i32(ceil(log2(max(length(rel) + reach, 1e-6) / FIRST_HALF)));
    // Onto the charts of the sky a brick goes into the smallest that holds it, and into the next one too while it is near that one's edge.
    let fit = i32(ceil(log2(max(F.radius * page.spacing * f32(TOP_SIZE) / (2.0 * WIDEST * FIRST_HALF), 1.0))));
    // The smallest takes all there is, however near. While an eye that comes down fast is ahead of the charts, what lay closest to it was too small for every one of them: each fills
    // its middle from the one before, and so all had a hole there that stayed for many seconds. In it boulders got no light from the ground.
    let most = F.charts_from + TOP_CHARTS;
    var surveyed = false;
    for (var level = max(guess - 1, i32(F.charts_from)); level <= max(guess + 2, i32(F.charts_from)) && u32(level) < most; level++) {
        let l = u32(level);
        // Two or three of all charts are drawn in a frame: for most bricks none of theirs. A bit says so for less than a record.
        if (((F.tops_due >> (l % TOP_CHARTS)) & 1u) == 0u) { continue; }
        let which = SUN_CHARTS + l % TOP_CHARTS;
        let c = charts[which];
        if (c.room == NOT_DUE || level_of(c) != l || !holds(c, rel, reach, 1.0)) { continue; }
        if ((u32(c.hole) & 1u) != 0u) {
            let f = charts[SUN_CHARTS + (l - 1u) % TOP_CHARTS];
            if (level_of(f) == l - 1u && holds(f, rel, reach, OVERLAP) && holds(c, rel, reach, 0.5 * OVERLAP)) { continue; }
        }
        put(index, page, which, c);
        surveyed = surveyed || l == CAVE_LEVEL;
    }
    // Survey both sides of the gap even when a finer chart takes one of
    // them. Leave the filtered top to that chart as before.
    let fitted = fit > max(guess + 2, i32(F.charts_from) - 1) && u32(fit) < most;
    if (!surveyed && !(fitted && fit == i32(CAVE_LEVEL)) && F.charts_from <= CAVE_LEVEL && ((F.tops_due >> CAVE_LEVEL) & 1u) != 0u) {
        let c = charts[SUN_CHARTS + CAVE_LEVEL];
        if (c.room != NOT_DUE && level_of(c) == CAVE_LEVEL && holds(c, rel, reach, 1.0)) { put(index, page, CAVE_ONLY, c); }
    }
    // Ground still too coarse for a small chart goes into the first one whose texels are wide enough for its splats to meet, or that would be a sieve.
    if (fitted) {
        let which = SUN_CHARTS + u32(fit) % TOP_CHARTS;
        if (((F.tops_due >> (which - SUN_CHARTS)) & 1u) == 0u) { return; }
        let c = charts[which];
        if (c.room != NOT_DUE && level_of(c) == u32(fit) && holds(c, rel, reach, 1.0)) { put(index, page, which, c); }
    }
}

@compute @workgroup_size(1)
fn finish() {
    work.x = 256u;
    let small = (atomicLoad(&work.brief) * SHORT_BATCH + CHART_LANES - 1u) / CHART_LANES;
    work.y = (atomicLoad(&work.full) + small + 255u) / 256u;
    work.z = 1u;
}
