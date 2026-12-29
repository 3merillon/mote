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
//! tree-begin
        // The sun-facing silhouette uses the tree's finer terrain pages,
        // never a solid column inferred from the highest branch.
        if (level==i32(CROWN_LAST) && has_beam(c) && select(last>=19,last==19,open)
            && page.spacing<=4096.0 && all(abs(tree_local(rel-F.middle-HEART))<vec3f(75000.0,121000.0,77000.0)+reach)) {
            var local = c;
            local.texel = CROWN_EDGE/f32(LAND_HALF);
            put(index,page,CROWN_ONLY,local);
        }
//! tree-end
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
}

@compute @workgroup_size(1)
fn finish() {
    work.x = 256u;
    let small = (atomicLoad(&work.brief) * SHORT_BATCH + CHART_LANES - 1u) / CHART_LANES;
    work.y = (atomicLoad(&work.full) + small + 255u) / 256u;
    work.z = 1u;
}
