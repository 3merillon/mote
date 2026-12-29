//! uses field chart
// WHY: makes a chart of the land ready to be looked up. It was drawn from straight above, with one axis pointing the level way to the
// sun. Here its gaps are filled, and then for each texel it is worked out how much of the sun's disc stands over the
// ground towards the sun. As one axis is the way of the light, that is a running maximum along each row, and takes less time than
// drawing the chart did.

@group(0) @binding(0) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(2) var<storage, read> heights : array<u32>;
@group(0) @binding(3) var<uniform> which : vec4u;                                  // the chart being made
@group(0) @binding(5) var coarser : texture_2d_array<f32>;                         // the land one level up, two layers
@group(0) @binding(6) var filled : texture_storage_2d<r32float, write>;            // metres over the plane through the chart's middle
@group(0) @binding(7) var whole : texture_2d<f32>;                                 // the same, when it is done
@group(0) @binding(8) var halved : texture_storage_2d_array<rgba16float, write>;   // `lands` (two layers): top & reach, then depth along the light
@group(0) @binding(9) var lands : texture_2d_array<f32>;                           // the land of all charts, for the larger ones
@group(0) @binding(10) var shade : texture_storage_2d<r16float, write>;            // `shades`
@group(0) @binding(11) var level_ : sampler;

const NO_LAND = -1.0e9;
const LAND_SIZE = SUN_SIZE / 2u;

// Where a place on a chart lies on another, both in metres from their middles.
fn across(from_: Chart, to: Chart, p: vec3f) -> vec3f {
    let q = from_.right * p.x + from_.up * p.y + from_.towards * p.z - from_.offset + to.offset;
    return vec3f(dot(q, to.right), dot(q, to.up), dot(q, to.towards));
}
// The land at a place on another chart (metres from its middle), blended from the four texels round it that hold any. Then how high the
// shade reaches over it, for the sun's upper and lower edge, and how much of the four hold any.
fn land_at(c: Chart, layer: i32, p: vec2f) -> vec4f {
    let at = (p / (2.0 * c.half_) + 0.5) * f32(LAND_SIZE) - 0.5;
    let base = floor(at);
    let f = at - base;
    var sum = vec4f(0.0);
    for (var k = 0; k < 4; k++) {
        let o = vec2i(k & 1, k >> 1);
        let q = vec2i(base) + o;
        if (any(q < vec2i(0)) || any(q >= vec2i(i32(LAND_SIZE)))) { continue; }
        let t = textureLoad(lands, q, layer, 0);
        if (t.x <= NONE_THERE) { continue; }
        let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
        sum += vec4f(t.x + t.y, t.z, t.w, 1.0) * w;
    }
    return vec4f(sum.xyz * (c.half_ / max(sum.w, 1e-6)), sum.w);
}

fn terrain(id: vec2u) {
    let k = which.x;
    let c = charts[k];
    let at = ((vec2f(id.xy) + 0.5) / f32(SUN_SIZE) - 0.5) * 2.0 * c.half_;
    let hit = height_in(heights[first_of(c.room) + id.y * SUN_SIZE + id.x], c.room);
    var h = select(NO_LAND, (f32(hit) / FULL_HEIGHT - 0.5) * 2.0 * c.half_, hit != 0u);
    // Beyond the bricks it drew, in pinholes between steep splats, and where coarse bricks skipped more than one level (`WIDEST`),
    // walk up the coarser charts until one holds the ground there.
    if (h <= NO_LAND) {
        for (var bits = u32(c.hole); bits != 0u; bits &= bits - 1u) {
            let g = charts[(k + firstTrailingBit(bits)) % SUN_CHARTS];
            let q = across(c, g, vec3f(at, 0.0));
            if (max(abs(q.x), abs(q.y)) >= g.half_) { continue; }
            let there = land_at(g, i32((g.lies >> 8u) * 2u), q.xy);
            if (there.w > 0.25) {
                h = across(g, c, vec3f(q.xy, there.x)).z;
                break;
            }
        }
    }
    textureStore(filled, id.xy, vec4f(h));
}

// What throws shade on a place, for the sun's upper edge, its middle and its lower edge: how high it stands there, brought down as the
// light falls on the way from it, and how far off it is, in texels.
struct Cause { high : vec3f, far : vec3f }
const NOTHING = Cause(vec3f(NO_LAND), vec3f(1.0));
fn higher(a: Cause, b: Cause) -> Cause {
    let more = b.high > a.high;
    return Cause(select(a.high, b.high, more), select(a.far, b.far, more));
}
fn brought(a: Cause, texels: f32, fall: vec3f) -> Cause { return Cause(a.high - texels * fall, a.far + texels); }

const THREADS = 256u;
const EACH = SUN_SIZE / THREADS;
// The last six rows of the height picture hold the three heights and distances at the sunward rim.
// Work them out beside the gap filling, while all larger charts are bound for reading. Then the
// sweep can write its own layer of the same texture without reading it.
var<workgroup> horizon : array<Cause, THREADS>;
@compute @workgroup_size(THREADS)
fn fill(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    if (group.x < EACH) {
        terrain(vec2u(group.x * THREADS + l, group.y));
        return;
    }
    let k = which.x;
    let c = charts[k];
    if (c.hole == 0.0) { return; }
    let steep = vec3f(c.eye_on.x, 0.5 * (c.eye_on.x + c.eye_on.y), c.eye_on.y);
    let fall = steep * c.texel;
    horizon[l] = beyond(k, c, group.y, l, steep, fall);
    workgroupBarrier();
    for (var by = THREADS / 2u; by > 0u; by /= 2u) {
        if (l < by) { horizon[l] = higher(horizon[l], horizon[l + by]); }
        workgroupBarrier();
    }
    if (l < 3u) {
        textureStore(filled, vec2u(group.y, SUN_SIZE + l), vec4f(horizon[0].high[l]));
        textureStore(filled, vec2u(group.y, SUN_SIZE + 3u + l), vec4f(horizon[0].far[l]));
    }
}

fn at_rim(row: u32) -> Cause {
    var rim = NOTHING;
    for (var i = 0u; i < 3u; i++) {
        rim.high[i] = textureLoad(whole, vec2u(row, SUN_SIZE + i), 0).x;
        rim.far[i] = textureLoad(whole, vec2u(row, SUN_SIZE + i + 3u), 0).x;
    }
    return rim;
}

// A full-size texel of sunlight, and its contribution to the half-size chart. Keep the
// same rounding of both reaches as when they passed through an rg16float picture.
fn sunlight(c: Chart, cause: Cause, at: vec2u, h: f32, wide: f32) -> vec4f {
    if (h <= 0.5 * NO_LAND) {
        textureStore(shade, at, vec4f(ALL_FREE));
        return vec4f(0.0);
    }
    let share = vec3f(0.0, 0.5, 1.0);
    // The noise of the heights counts next to a place only: taken off everywhere, it let light in at the foot of every shadow.
    let noise = NOISE * c.texel * (1.0 - smoothstep(vec3f(2.0), vec3f(8.0), cause.far));
    let free = share - (cause.high - h - noise) / (cause.far * wide);
    textureStore(shade, at, vec4f(clamp(min(free.x, min(free.y, free.z)), NONE_FREE, ALL_FREE)));
    let reach = clamp((cause.high.xz - h) / c.half_, vec2f(-4.0), vec2f(4000.0));
    return vec4f(h, nearest_half(reach.x), nearest_half(reach.y), 1.0);
}

fn mean_height(id: vec2u, c: Chart, sum: vec4f) {
    if (sum.w == 0.0) {
        textureStore(halved, id, 0, vec4f(2.0 * NONE_THERE, 0.0, 0.0, 0.0));
        return;
    }
    let top_m = sum.x / sum.w;
    // A height in two halves: what the first leaves over is in the second. Both blend as one number would.
    let h = top_m / c.half_;
    let most = unpack2x16float(pack2x16float(vec2f(h, 0.0))).x;
    textureStore(halved, id, 0, vec4f(most, h - most, sum.yz / sum.w));
}

// Keep the eight heights in the thread that reads them. Use their former space for the
// other half of the scan, so each step needs only one rendezvous with the other threads.
var<workgroup> tops : array<Cause, 2u * THREADS>;
@compute @workgroup_size(THREADS)
fn sweep(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let c = charts[which.x];
    let steep = vec3f(c.eye_on.x, 0.5 * (c.eye_on.x + c.eye_on.y), c.eye_on.y);
    let fall = steep * c.texel;
    let first = l * EACH;
    // How far a cause lies says how much of the disc it hides: one 17 km off takes 160 m of height to pass from the lower edge to the
    // upper. With only the two heights and not how far, half a sun over a far ridge came out as none: the ground beside a place always
    // stands just under its light, and stood in for the upper edge's.
    let wide = (steep.x - steep.z) * c.texel;
    // Sum the same four texels in the same order. The first row stays in registers while
    // the second is swept, saving a full-size pair of reaches and a second read of the heights.
    var sums : array<vec4f, EACH / 2u>;
    var bank = THREADS;
    for (var dy = 0u; dy < 2u; dy++) {
        let row = group.x * 2u + dy;
        var rim = NOTHING;
        if (l == THREADS - 1u) {
            if (c.hole != 0.0) { rim = at_rim(row); }
            rim = brought(rim, -0.5, fall);    // half a texel past the last
        }
        var ground : array<f32, EACH>;
        var top = brought(rim, f32(EACH), fall);
        for (var i = 0u; i < EACH; i++) {
            let h = textureLoad(whole, vec2u(first + i, row), 0).x;
            ground[i] = h;
            top = higher(top, brought(Cause(vec3f(h), vec3f(0.0)), f32(i), fall));
        }
        for (var by = 1u; by < THREADS; by *= 2u) {
            tops[bank + l] = top;
            workgroupBarrier();
            if (l + by < THREADS) { top = higher(top, brought(tops[bank + l + by], f32(by * EACH), fall)); }
            bank ^= THREADS;
        }
        tops[bank + l] = top;
        workgroupBarrier();
        var cause = rim;
        if (l + 1u < THREADS) { cause = tops[bank + l + 1u]; }
        // The next row may start before another lane reads this row's final neighbour.
        bank ^= THREADS;
        for (var j = EACH / 2u; j > 0u; j--) {
            let i = 2u * (j - 1u);
            let at = vec2u(first + i, row);
            let right = ground[i + 1u];
            cause = brought(cause, 1.0, fall);
            let b = sunlight(c, cause, at + vec2u(1u, 0u), right, wide);
            if (b.w > 0.0) { cause = higher(cause, Cause(vec3f(right), vec3f(0.0))); }
            let left = ground[i];
            cause = brought(cause, 1.0, fall);
            let a = sunlight(c, cause, at, left, wide);
            if (a.w > 0.0) { cause = higher(cause, Cause(vec3f(left), vec3f(0.0))); }
            sums[j - 1u] = sums[j - 1u] + a + b;
        }
    }
    for (var j = 0u; j < EACH / 2u; j++) {
        mean_height(vec2u(first / 2u + j, group.x), c, sums[j]);
    }
}
// A row goes on over the larger charts, each from where the one before it ends: up to 768 places on each, three for each thread. So every chart
// has all that throws shade on it, from the ground as it is and for the sun it is drawn for. The shade of the next larger
// chart was taken over at the edge instead, and one dune there darkened a whole row. The places are the texels of the larger chart, which lie on
// a grid fixed to the world: counted from the edge they went along with the eye, a crest was met now at its top and now beside it, and its shadow flashed.
const PLACES = 3u;
const FURTHEST = 6.0e5;         // metres: ground further off has sunk below 28 km of height
const TALLEST = 2.5e4;          // metres: no two places of the ground differ more
fn beyond(k: u32, c: Chart, row: u32, l: u32, steep: vec3f, fall: vec3f) -> Cause {
    var best = NOTHING;
    let edge = vec3f(c.half_, ((f32(row) + 0.5) / f32(SUN_SIZE) * 2.0 - 1.0) * c.half_, 0.0);
    var gone = 0.0;             // metres past the edge
    for (var bits = u32(c.hole); bits != 0u; bits &= bits - 1u) {
        let g = charts[(k + firstTrailingBit(bits)) % SUN_CHARTS];
        let at = across(c, g, edge).xy;
        let way = vec2f(dot(c.right, g.right), dot(c.right, g.up));
        // After the sun was set anew by one click a larger chart may still lie the old way, so that the light runs across it: then it is left by the side. Taken to
        // be left at the end, it kept the mountains that the ones after it know from throwing their shade for some 200 frames.
        let grain = 2.0 * g.half_ / f32(LAND_SIZE);
        let rim = 0.98 * g.half_;
        if (any(abs(at + way * gone) > vec2f(rim))) { continue; }
        let w = select(way, vec2f(1e-6), abs(way) < vec2f(1e-6));
        let out = (select(vec2f(-rim), vec2f(rim), w > vec2f(0.0)) - at) / w;
        let end = min(min(out.x, out.y), gone + f32(THREADS * PLACES - 1u) * grain);
        if (end <= gone) { continue; }
        let a = select(0u, 1u, abs(way.y) > abs(way.x));
        let from_ = (floor((at[a] + way[a] * gone) / grain) + 0.5) * grain;
        for (var j = 0u; j < PLACES; j++) {
            let s = (from_ + sign(way[a]) * f32(l * PLACES + j) * grain - at[a]) / way[a];
            if (s < 0.0 || s > end) { continue; }
            let p = at + way * s;
            let land = textureSampleLevel(lands, level_, p / (2.0 * g.half_) + 0.5, (g.lies >> 8u) * 2u, 0.0);
            if (land.x > NONE_NEAR) {
                let h = across(g, c, vec3f(p, (land.x + land.y) * g.half_)).z;
                best = higher(best, brought(Cause(vec3f(h), vec3f(0.0)), s / c.texel, fall));
            }
        }
        gone = end;
        let furthest = max(FURTHEST, 2.5 * c.half_);
        let span = c.half_ + gone;
        let tallest = TALLEST + min(1.3e7, span * span / 6.37e6);
        if (gone > furthest || (steep.z > 0.0 && gone * steep.z > tallest)) { break; }
    }
    return best;
}

// A height seen from above cannot tell an arch from a solid wall. Also keep the first
// surface the sun sees. Carry the fraction of light blocked beyond this chart
// and its first depth moment, so a moving sun can move a distant shadow too.
// Reproject the next chart at the sunward end of the ray, comparing BEFORE blending,
// so two surfaces with air between them never form a third one in the gap.
fn along_light(k: u32, c: Chart, id: vec2u) -> vec4f {
    let start = beam_start(c.room);
    let centre = heights[start + id.y * LAND_HALF + id.x];
    let hit = height_in(centre, c.room);
    let z = 2.0 * f32(hit) / FULL_HEIGHT - 1.0;
    let g = charts[(k + 1u) % SUN_CHARTS];
    // Estimate the distance to the blocker on both sides of a silhouette.
    // Only the filter radius uses the wider search, not the depth comparison.
    // The drawing number is in the high bits. All older hits lose, so unpack only the winner.
    let x0 = max(1u, id.x) - 1u;
    let x2 = min(LAND_HALF - 1u, id.x + 1u);
    let above = start + (max(1u, id.y) - 1u) * LAND_HALF;
    let row = start + id.y * LAND_HALF;
    let below = start + min(LAND_HALF - 1u, id.y + 1u) * LAND_HALF;
    let a = max(heights[above + id.x], max(heights[above + x0], heights[above + x2]));
    let b = max(centre, max(heights[row + x0], heights[row + x2]));
    let dmax = max(heights[below + id.x], max(heights[below + x0], heights[below + x2]));
    let high = 2.0 * f32(height_in(max(a, max(b, dmax)), c.room)) / FULL_HEIGHT - 1.0;
    var far = vec2f(0.0);
    if (g.half_ > 0.0 && level_of(g) == level_of(c) + 1u && (!WORLD_TREE || level_of(g)!=CROWN_LAST) && has_beam(g)) {
        let size = f32(LAND_HALF);
        let uv = (vec2f(id) + 0.5 - vec2f(f32(c.top) / 256.0, 0.0)) / size - 0.5;
        let d = normalize(vec2f(1.0, c.eye_on.z));
        let side = vec2f(-d.y, d.x) * uv.x;
        let end = (0.48 - sign(d) * side) / max(abs(d), vec2f(1e-6));
        let rim = side + d * min(end.x, end.y);
        let q = across(c, g, vec3f(rim.x, uv.y, rim.y) * (2.0 * c.half_));
        let p = beam_of(q / (2.0 * g.half_), g.eye_on.z);
        let pixel = (p.xy + 0.5) * size + vec2f(f32(g.top) / 256.0, 0.0) - 0.5;
        let base = vec2i(floor(pixel));
        let f = fract(pixel);
        // At the rim the nearest new blocker is already a quarter of a
        // parent chart away from the centre. Filter in the parent grid.
        let radius = clamp(0.125 * size * (c.eye_on.x - c.eye_on.y) * d.x * d.x, 1.25, 2.0);
        var total = 0.0;
        for (var i = 0; i < 16; i++) {
            let o = vec2i(i % 4, i / 4) - 1;
            let t = textureLoad(coarser, clamp(base + o, vec2i(0), vec2i(i32(LAND_HALF) - 1)), 1, 0);
            let r = (vec2f(o) - f) / radius;
            let w = max(0.0, 1.0 - dot(r, r));
            let local = smoothstep(-0.012, 0.0, t.x - p.z);
            let blocked = max(t.y, local);
            let moment = select(t.z, local * t.x, local > t.y);
            far += vec2f(blocked, blocked * dot(rim, d) + 2.0 * (moment - blocked * p.z)) * (w * w);
            total += w * w;
        }
        far /= total;
    }
    return vec4f(z, far, high);
}

@compute @workgroup_size(8, 8)
fn beam(@builtin(global_invocation_id) id: vec3u) {
    let k = which.x;
    textureStore(halved, id.xy, 1, along_light(k, charts[k], id.xy));
}
