//! uses field forest sun-map sun-map-bricks
// WHY: draws the tiles of this frame as the sun sees them. `cut` goes through all bricks once and sends each to the tiles it touches, thinned until its splats are a texel apart; `splat` draws them, and the
// nearest to the sun keeps the texel.

struct SunWorkRead { jobs : u32, drawn : u32, batches : u32 }

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> pages : array<Page>;
@group(0) @binding(2) var<storage, read> nodes : array<Node>;
@group(0) @binding(3) var<uniform> levels : array<SunLevel, SUN_MAPS>;
@group(0) @binding(4) var<storage, read> table : array<u32>;                // the chunks of each page, from chunks_from(F)
@group(0) @binding(5) var<storage, read> tiles : array<SunTileRead>;
@group(0) @binding(6) var<storage, read_write> work : SunWork;
@group(0) @binding(7) var<storage, read_write> batches : array<vec2u>;      // the brick in 22 bits and the job in 10; the chunk, and the number of its splats less one in the top 8
@group(0) @binding(8) var<storage, read> drawing : SunWorkRead;
@group(0) @binding(9) var<storage, read> drawn : array<vec2u>;              // the same two, to read
@group(0) @binding(10) var<storage, read> jobs : array<SunJobRead>;
@group(0) @binding(11) var<storage, read> place : array<u32>;
@group(0) @binding(12) var<storage, read> look : array<vec2u>;
@group(0) @binding(13) var<storage, read_write> depth : array<atomic<u32>>;
@group(0) @binding(14) var<storage, read_write> sizes : SunSizes;

@compute @workgroup_size(64)
fn cut(@builtin(global_invocation_id) id: vec3u) {
    let index = id.x;
    if (index >= F.pages || pages[index].count == 0u || !stands(index)) { return; }
    let page = pages[index];
    let open = (nodes[index].state & OPEN) != 0u;
    let own = own_level(index);
    // The levels it is drawn on: its own, the finer ones where it has no children, and the coarser ones where its parent cannot stand for it.
    let first = select(max(own - 6, 0), own, open);
    let last = select(own, own + SMALLER, begins(index));
    if (first > 31) { return; }
    var bits = atomicLoad(&work.drawn) & (0xffffffffu << u32(first)) & (0xffffffffu >> u32(max(31 - last, 0)));
    if (bits == 0u) { return; }
    let rel = from_eye(F, page.origin) + page.centre;
    for (; bits != 0u; bits &= bits - 1u) {
        for (var level = firstTrailingBit(bits); level < SUN_MAPS; level += SUN_LEVELS) { if (levels[level].used != 0u) { send(index, page, level, rel, i32(level % SUN_LEVELS) > own); } }
    }
}
// To the tiles of one level that are drawn and that the brick touches.
fn send(index: u32, page: Page, level: u32, rel: vec3f, small: bool) {
    let m = levels[level];
    if (F.radius * page.size / 16.0 > SUN_WIDEST * m.texel) { return; }     // by its cells as well: `own_level`
    // Turned away from the sun, all of it: it lies behind something that is not.
    if (dot(page.axis, m.towards) < -page.spread - 0.35) { return; }
    let span = tiles_under(m, rel, page.reach);
    // A small rock is only a few texels wide there, and has few splats. So it is drawn with four times as many, for a hole would be a good part of it, and with no less than one batch holds, which costs the same.
    let texels = page.spacing / m.texel * select(1.0, 2.0, small);
    let least = select(1u, min(CHUNK, page.count), small);
    let count = clamp(u32(ceil(min(texels * texels, 1.0) * f32(page.count))), least, page.count);
    let groups = (count + CHUNK - 1u) / CHUNK;
    let lowest = on_sun(m, rel).z - page.reach / m.texel;
    for (var y = span.y; y <= span.w; y++) {
        for (var x = span.x; x <= span.z; x++) {
            let e = sun_entry(level, m.tile + vec2i(x, y));
            let job = tiles[e].job;
            if (job == NO_JOB || lowest > f32(tiles[e].roof)) { continue; }
            let used = atomicAdd(&work.batches, groups);
            if (used + groups > arrayLength(&batches)) { return; }
            for (var j = 0u; j < groups; j++) {
                batches[used + j] = vec2u(index | (job << 22u), table[chunks_from(F) + index * PER_PAGE + j] | ((min(CHUNK, count - j * CHUNK) - 1u) << 24u));
            }
        }
    }
}
@compute @workgroup_size(1)
fn order() { sizes.splat = vec4u(256u, (min(atomicLoad(&work.batches), arrayLength(&batches)) + 255u) / 256u, 1u, 0u); }

// One splat as the sun sees it: which texels it touches, how high its middle lies and how it leans.
struct Seen { job : u32, on : vec2f, z : f32, r : f32, lean : vec2f, most : f32, lo : vec2i, span : vec2i }
fn seen_by_sun(group: vec3u, lane: u32) -> Seen {
    var s : Seen;
    let at = group.y * 256u + group.x;
    if (at >= min(drawing.batches, arrayLength(&drawn))) { return s; }
    let entry = drawn[at];
    if (lane > (entry.y >> 24u)) { return s; }
    let index = entry.x & 0x3fffffu;
    let job = entry.x >> 22u;
    let level = jobs[job].level;
    let m = levels[level];
    let page = pages[index];
    let id = (entry.y & 0xffffffu) * CHUNK + lane;
    let word = place[id];
    var normal = unpack_normal(look[id].x);
    var p = from_eye(F, page.origin) + page.size * unpack_place(word);
    // A brick that has split is drawn as it is. One that has not is drawn as it is seen.
    let slide = select(nodes[index].slide, 1.0, (nodes[index].state & OPEN) != 0u);
    if (slide < 1.0) {
        let way = elder_normal(place[elder_from(F) + id], normal);
        p += way * (unpack_slide(word) * page.spacing * (1.0 - slide));
        normal = normalize(mix(way, normal, slide));
    }
    let n = vec3f(dot(normal, m.right), dot(normal, m.up), dot(normal, m.towards));
    if (n.z <= -0.35) { return s; }
    let seen_ = on_sun(m, p);
    s.job = job;
    s.on = seen_.xy - vec2f((jobs[job].at - m.tile) * SUN_TILE - SUN_RIM);
    s.z = seen_.z;
    let steep = max(n.z, 0.18);
    s.r = min(F.radius * max(page.spacing / m.texel, 0.64), SUN_WIDEST);
    s.lean = -n.xy / steep;
    s.most = s.r * sqrt(max(0.0, 1.0 - steep * steep));
    let reach = s.r * sqrt(max(vec2f(0.0), 1.0 - s.lean * s.lean / (1.0 + dot(s.lean, s.lean)))) * 1.001 + 0.002;
    s.lo = max(vec2i(ceil(s.on - reach - 0.5)), vec2i(0));
    let hi = min(vec2i(floor(s.on + reach - 0.5)), vec2i(SUN_ROOM - 1));
    s.span = max(hi - s.lo + 1, vec2i(0));
    return s;
}
// How high it lies over the middle of a texel, or NO_HEIGHT where it is not.
const NO_HEIGHT = -1e9;
fn height_at(s: Seen, texel: vec2i, roof: f32) -> f32 {
    let off = vec2f(texel) + 0.5 - s.on;
    let rise = dot(off, s.lean);
    let far2 = dot(off, off) + rise * rise;
    if (far2 > s.r * s.r) { return NO_HEIGHT; }
    // A disc goes on past the crest it leads up to: its rim bends back a little.
    let high = s.z + clamp(rise, -s.most, s.most) - 0.25 * s.most * far2 / (s.r * s.r);
    return select(high, NO_HEIGHT, high > roof || high < -4095.0);
}
fn in_eighths(high: f32) -> u32 { return u32(high * SUN_FINE + SUN_MIDDLE + 0.5); }

@compute @workgroup_size(64)
fn splat(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
    let s = seen_by_sun(group, lane);
    let roof = f32(jobs[s.job].roof);
    for (var i = 0; i < s.span.x * s.span.y; i++) {
        let texel = s.lo + vec2i(i % s.span.x, i / s.span.x);
        let high = height_at(s, texel, roof);
        if (high == NO_HEIGHT) { continue; }
        atomicMax(&depth[s.job * u32(SUN_ROOM * SUN_ROOM) + u32(texel.y * SUN_ROOM + texel.x)], in_eighths(high));
    }
}

// The same once more for the layer under the first: only what lies so much deeper than what the store has there that it is not the same ground.
const DEEPER = 32.0;                    // texels
@group(0) @binding(15) var store : texture_2d_array<u32>;
@compute @workgroup_size(64)
fn splat_under(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
    let s = seen_by_sun(group, lane);
    let roof = f32(jobs[s.job].roof);
    // As high over the highest place that is looked up here as the level counts for in full. That one is only known to a row, so half of one less.
    let within = (f32(jobs[s.job].high) - 0.5) * SUN_ROW + sun_far(F.sun_wide);
    let slot = jobs[s.job].over;
    let corner = vec2i(vec2u(slot % SUN_ACROSS, (slot / SUN_ACROSS) % SUN_ACROSS)) * SUN_ROOM;
    for (var i = 0; i < s.span.x * s.span.y; i++) {
        let texel = s.lo + vec2i(i % s.span.x, i / s.span.x);
        let high = height_at(s, texel, roof);
        if (high == NO_HEIGHT) { continue; }
        let mine = in_eighths(high);
        if (mine + u32(DEEPER * SUN_FINE) > textureLoad(store, corner + texel, slot / (SUN_ACROSS * SUN_ACROSS), 0).x) { continue; }
        atomicMax(&depth[s.job * u32(SUN_ROOM * SUN_ROOM) + u32(texel.y * SUN_ROOM + texel.x)], mine | select(0u, SUN_WITHIN, high <= within));
    }
}
