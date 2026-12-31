// WHY: how much of the sun a place sees, read from the sun's own view of the world (sun-map.wgsl). Whoever uses this file declares `levels`, `sun_table`, `sun_store`, `sun_roofs` and `texels_`, a sampler that blends nothing.
//
// The sun is a disc, and the way from a place to it a narrow cone. What stands in the cone takes some of the light away: close by the cone is thin, and the shadow has a sharp edge; far off it is
// wide. The cone is followed from level to level. On each it is as broad as the six by six texels round the place, for what lies about 260 texels off, and what lies nearer or further counts for less there and
// as much more on the next: together always one. All of these texels are asked, each for so much as it lies near the middle: eight single looks cost as much, and drew a pebble or a gap eight times.
// The cone has four quarters, which go over into one another, and what has shut one of them once has shut it. So a roof close by and a mountain behind it do not add up to more than there is, no level has a
// border, and nothing here is left to chance: the same place gets the same answer in every frame.

const REACH = 3.0;                      // texels from the place, along either edge, at which a texel no longer counts
const CLOSE = 0.06;                     // of the stretch a level counts for: what stands no further off than this throws so sharp an edge that the place alone is asked, and not the cone
const GOES_OVER = 1.5;                  // texels to either side of the middle over which one quarter goes over into the next
// Right at the place it goes by pixels, and not by texels: `finer()` times as many texels as here.
const EDGE = 1.12;                      // so far round the place a sharp edge is blurred, or every texel of it would show as a tooth,
const OFF_GROUND = 0.7;                 // so far over its ground a place is asked for,
const NO_NEARER = 0.4;                  // and what lies nearer than this is that ground itself: it slides as the eye comes closer, and shaded itself where this went by finer texels
const GIVES_WAY = 0.35;                 // levels: over so much of the way to the next one a level gives way to it

fn finer() -> f32 { return clamp(1.0 / levels[0].grain, 1.0, 2.0); }
fn edge_round() -> f32 { return min(EDGE * finer(), 2.0); }       // four texels are asked along either edge, so no further than two

// A place on a level: where in the store, in texels, and how far towards the sun, as the store has it.
struct SunSpot { at : vec2f, layer : u32, z : f32, top : f32, under : u32 }        // `under`: the word of the layer beneath, or 0

fn sun_spot(level: u32, rel: vec3f, spot: ptr<function, SunSpot>) -> bool {
    let m = levels[level];
    let on = on_sun(m, rel);
    let off = sun_tile(on.xy);
    if (!in_window(off)) { return false; }
    let words = textureLoad(sun_table, in_table(m.tile + off), level, 0).xy;
    let word = words.x;
    if (word == 0u) { return false; }
    let slot = word & SUN_SLOT;
    (*spot).at = corner_of_slot(slot) + f32(SUN_RIM) + on.xy - vec2f(off * SUN_TILE);
    (*spot).layer = slot / (SUN_ACROSS * SUN_ACROSS);
    (*spot).under = words.y;
    (*spot).z = (on.z - steps_over(word, m.step) * SUN_STEP) * SUN_FINE + SUN_MIDDLE;
    (*spot).top = f32((word >> 21u) * 32u);
    return true;
}
fn corner_of_slot(slot: u32) -> vec2f { return vec2f(vec2u(slot % SUN_ACROSS, (slot / SUN_ACROSS) % SUN_ACROSS) * u32(SUN_ROOM)); }
// The same place in the layer beneath: what the first thing towards the sun hides there.
fn go_beneath(spot: ptr<function, SunSpot>) {
    let slot = (*spot).under & SUN_SLOT;
    (*spot).at = (*spot).at % f32(SUN_ROOM) + corner_of_slot(slot);
    (*spot).layer = slot / (SUN_ACROSS * SUN_ACROSS);
}
// How far towards the sun of it anything reaches within three texels of the place, and how far everything does, texels.
fn sun_over(spot: SunSpot) -> vec2f {
    let word = textureLoad(sun_roofs, vec2u(spot.at / 8.0), spot.layer, 0).x;
    return (vec2f(f32(word & 0xffffu), f32(word >> 16u)) - spot.z) * (1.0 / SUN_FINE);
}

const STORE = f32(SUN_ACROSS) * f32(SUN_ROOM);
// The four texels round a place, how far each lies towards the sun of it in texels: (0,1), (1,1), (1,0), (0,0).
fn four(at: vec2f, spot: SunSpot) -> vec4f {
    return (vec4f(textureGather(0, sun_store, texels_, at / STORE, spot.layer)) - spot.z) * (1.0 / SUN_FINE);
}

// How much of each quarter of the cone is shut by what is about as far off as a level counts for. `plane`: how the ground rises there itself, texels to a texel. `first`: on the first level what is
// nearer counts too, for less and less the closer it stands, and `close_by` adds the rest. `last`: no level comes after it. `hidden`: `spot` is in the layer beneath `above`, and only what it shuts more than that counts.
fn in_cone(spot: SunSpot, above: SunSpot, hidden: bool, plane: vec2f, far: f32, first: bool, last: bool) -> vec4f {
    let corner = floor(spot.at - 0.5);
    let from_ = corner + 0.5 - spot.at;                 // from the place to the middle of that texel
    // All that rises and falls with how far off a thing is, as four figures: up by x and from y, and down by z and from w.
    let hat = vec4f(select(vec2f(2.0, -1.0), vec2f(1.0, -CLOSE) / (1.0 - CLOSE), first), select(vec2f(-1.0, 2.0), vec2f(0.0, 1.0), last)) * vec4f(1.0 / far, 1.0, 1.0 / far, 1.0);
    // Written out and not as a loop over small arrays: those took so much room on the card that every pixel paid for it, asked or not.
    let left = pair(from_.x - 2.0);
    let mid = pair(from_.x);
    let right = pair(from_.x + 2.0);
    let across_ = left + mid + right;
    var up = vec2f(0.0);
    var down = vec2f(0.0);
    var tall = vec4f(0.0);
    for (var y = -2.0; y < 3.0; y += 2.0) {
        let rows = pair(from_.y + y);
        let base = dot(plane, from_ + vec2f(0.0, y));
        let a = in_four(corner + vec2f(-1.0, y + 1.0), spot, above, hidden, base - 2.0 * plane.x, plane, hat);
        let b = in_four(corner + vec2f(1.0, y + 1.0), spot, above, hidden, base, plane, hat);
        let c = in_four(corner + vec2f(3.0, y + 1.0), spot, above, hidden, base + 2.0 * plane.x, plane, hat);
        // Of the two texels above and of the two below, what falls to the right and what to the left.
        let upper = vec2f(dot(a.xy, left.xy) + dot(b.xy, mid.xy) + dot(c.xy, right.xy), dot(a.xy, left.zw) + dot(b.xy, mid.zw) + dot(c.xy, right.zw));
        let lower = vec2f(dot(a.wz, left.xy) + dot(b.wz, mid.xy) + dot(c.wz, right.xy), dot(a.wz, left.zw) + dot(b.wz, mid.zw) + dot(c.wz, right.zw));
        up += upper * rows.y + lower * rows.x;
        down += upper * rows.w + lower * rows.z;
        tall += rows;
    }
    let sides = vec2f(across_.x + across_.y, across_.z + across_.w);
    return vec4f(up / (sides * (tall.x + tall.y)), down / (sides * (tall.z + tall.w)));
}
// How much each of four texels shuts. `base`: how high the ground of the place itself would be at the first of them.
fn in_four(at: vec2f, spot: SunSpot, above: SunSpot, hidden: bool, base: f32, plane: vec2f, hat: vec4f) -> vec4f {
    let ground = base + plane.x * vec4f(0.0, 1.0, 1.0, 0.0) + plane.y * vec4f(1.0, 1.0, 0.0, 0.0);
    let shuts = under_hat(four(at, spot) - ground, hat);
    if (hidden) { return max(shuts - under_hat(four(at - spot.at + above.at, above) - ground, hat), vec4f(0.0)); }
    return shuts;
}
fn under_hat(d: vec4f, hat: vec4f) -> vec4f { return clamp(min(hat.x * d + hat.y, hat.z * d + hat.w), vec4f(0.0), vec4f(1.0)); }
// What two texels next to each other count for, the first so far from the place: for the half on the far side, and for the half on the near side.
fn pair(from_: f32) -> vec4f {
    let d = from_ + vec2f(0.0, 1.0);
    let weight = max(1.0 - d * d / (REACH * REACH), vec2f(0.0));
    let side = clamp(0.5 + d / (2.0 * GOES_OVER), vec2f(0.0), vec2f(1.0));
    return vec4f(weight * side, weight * (1.0 - side));
}

// How much of the sun is free, 0 to 1. `rel` is seen from the eye, `n` is the way the surface faces there. While the sun moves the picture goes over from one side of the levels to the other.
fn sun_free(rel: vec3f, n: vec3f) -> f32 {
    if (in_the_night(rel - F.middle, F.sun, F.great_count)) { return 0.0; }
    var free = 0.0;
    for (var side = 0u; side < SUN_MAPS; side += SUN_LEVELS) { if (levels[side].share > 0.0) { free += levels[side].share * free_on(side, rel, n); } }
    return free;
}
// `side`: the number its levels start from.
fn free_on(side: u32, rel: vec3f, n: vec3f) -> f32 {
    let want = sun_level(length(rel), levels[0], F.focal);
    let first = u32(ceil(want));
    let far = sun_far(F.sun_wide);
    // Between two first levels both are asked for what is near, and all the rest is the same for both.
    var next = select(0.0, max(1.0 - (f32(first) - want) / GIVES_WAY, 0.0), want > 0.0);
    var shut = vec4f(0.0);              // of each quarter of the cone, how much of it
    var also = vec4f(1.0);
    var below = vec2u(0u);              // the levels on which something is hidden under something else: of what is near, and of all that comes after
    var covered = false;                // is there something all over the place on the level before, so far off that it counts here too?
    let found = sun_near(side, first, rel, n, far, &shut, &covered, &below);
    var joins = SUN_LEVELS;
    if (found != first) { next = 0.0; }
    if (next > 0.0) { also = vec4f(0.0); var there = false; joins = sun_near(side, first + 1u, rel, n, far, &also, &there, &below); }

    var spot : SunSpot;
    for (var level = found + 1u; level < SUN_LEVELS; level++) {
        let before = covered;
        covered = false;
        if (!sun_spot(side + level, rel, &spot)) { continue; }
        // It counts for what lies further than half of its stretch.
        if (spot.top <= spot.z + 0.5 * far * SUN_FINE) { continue; }
        let last = level + 1u == SUN_LEVELS;
        let over = sun_over(spot);
        if (over.x <= 0.5 * far) { continue; }
        covered = over.y >= far;
        // Nothing it hides counts for more than it does itself, unless it stands further off than what this level counts for in full.
        if (spot.under != 0u && over.x > far) { below.y |= 1u << level; }
        if (over.y >= 2.0 * far && !last) { continue; }
        // Covered from edge to edge here and on the level before, by what lies where these two count for all there is: then it is dark, however they share it.
        if (before && over.y >= 0.5 * far && (over.x <= far || last)) { return 0.0; }
        if (all(min(shut, also) >= vec4f(1.0))) { return 0.0; }
        let more = in_cone(spot, spot, false, vec2f(0.0), far, false, last);
        shut += more;
        if (level > joins) { also += more; }
    }
    // Most of these places are dark as it is, for they lie deep in the shadow of what hides the rest.
    if (any(below != vec2u(0u)) && any(min(shut, also) < vec4f(1.0))) { add_hidden(side, found, joins, rel, n, far, below, &shut, &also); }
    return 1.0 - dot(mix(min(shut, vec4f(1.0)), min(also, vec4f(1.0)), next), vec4f(0.25));
}

// The first level there is, from `first` on. It has all that lies near too. That is asked for right at the place, and the rest in the cone, more and more of it the further off it is. Gives back which level it was.
fn sun_near(side: u32, first: u32, rel: vec3f, n: vec3f, far: f32, shut: ptr<function, vec4f>, covered: ptr<function, bool>, below: ptr<function, vec2u>) -> u32 {
    var spot : SunSpot;
    var level = first;
    for (; level < SUN_LEVELS; level++) { if (sun_spot(side + level, rel + n * (OFF_GROUND * finer() * levels[side + level].texel), &spot)) { break; } }
    if (level == SUN_LEVELS) { return level; }
    let lie = lie_of(levels[side + level], n);
    let over = sun_over(spot);
    *covered = over.y >= far + lie.rise;
    if (spot.under != 0u && over.x > far) { (*below).x |= 1u << level; }
    if (over.x > lie.least && over.y < 2.0 * far + lie.rise) {
        if (over.y > lie.least + finer() + lie.rise && over.x < far - lie.rise) { *shut = vec4f(1.0); return level; }
        *shut = vec4f(close_by(spot, spot, false, lie, edge_round(), far));
        if (over.x + lie.rise > CLOSE * far) { *shut += in_cone(spot, spot, false, lie.plane, far, true, false); }
    }
    return level;
}
// How the ground lies on a level at the place itself: how it rises there, texels to a texel, from how high over the place a thing counts, and how much of the ground anybody sees who looks round.
struct Lie { plane : vec2f, least : f32, rise : f32 }
fn lie_of(m: SunLevel, n: vec3f) -> Lie {
    let plane = -vec2f(dot(n, m.right), dot(n, m.up)) / max(dot(n, m.towards), 0.1);
    let steep = abs(plane.x) + abs(plane.y);
    return Lie(plane, (NO_NEARER + 0.35 * steep) * finer(), (REACH + 1.0) * steep);
}
fn hits(d: vec4f, least: f32, far: f32) -> vec4f { return clamp((d - least) * 1.5 / finer(), vec4f(0.0), vec4f(1.0)) * clamp((1.0 - d / far) / (1.0 - CLOSE), vec4f(0.0), vec4f(1.0)); }
// What stands close by, right over the place: four times four texels, each for so much as it lies near. `round_`: how far off one counts for nothing any more, texels.
fn close_by(spot: SunSpot, above: SunSpot, hidden: bool, lie: Lie, round_: f32, far: f32) -> f32 {
    let corner = floor(spot.at - 0.5);
    let from_ = corner + 0.5 - spot.at;                 // from the place to the middle of that texel
    let x = from_.x + vec4f(-1.0, 0.0, 1.0, 2.0);
    let y = from_.y + vec4f(-1.0, 0.0, 1.0, 2.0);
    let across_ = max(1.0 - x * x / (round_ * round_), vec4f(0.0));
    let along = max(1.0 - y * y / (round_ * round_), vec4f(0.0));
    let rises = lie.plane.x * vec4f(0.0, 1.0, 1.0, 0.0) + lie.plane.y * vec4f(1.0, 1.0, 0.0, 0.0);
    var close = 0.0;
    for (var k = 0u; k < 4u; k++) {
        let right_ = (k & 1u) == 1u;
        let up_ = k > 1u;
        let on = vec2f(select(0.0, 2.0, right_), select(0.0, 2.0, up_));
        let ground = dot(lie.plane, from_ + on - 1.0) + rises;
        var hit = hits(four(corner + on, spot) - ground, lie.least, far);
        if (hidden) { hit = max(hit - hits(four(corner + on - spot.at + above.at, above) - ground, lie.least, far), vec4f(0.0)); }
        let wx = select(across_.xy, across_.zw, right_);
        let wy = select(along.xy, along.zw, up_);
        close += dot(hit, vec4f(wx.x * wy.y, wx.y * wy.y, wx.y * wy.x, wx.x * wy.x));
    }
    return close / (dot(across_, vec4f(1.0)) * dot(along, vec4f(1.0)));
}

// The same for the layers beneath, where there are any. Few places have one, so they have a way of their own and the others do not pay for it. `below`: on which levels, for what is near and for the rest.
fn add_hidden(side: u32, found: u32, joins: u32, rel: vec3f, n: vec3f, far: f32, below: vec2u, shut: ptr<function, vec4f>, also: ptr<function, vec4f>) {
    var left = below;
    for (; any(left != vec2u(0u));) {
        let near = left.x != 0u;
        let level = firstTrailingBit(select(left.y, left.x, near));
        if (near) { left.x &= left.x - 1u; } else { left.y &= left.y - 1u; }
        let m = levels[side + level];
        var spot : SunSpot;
        if (!sun_spot(side + level, rel + n * select(0.0, OFF_GROUND * finer() * m.texel, near), &spot)) { continue; }
        let above = spot;
        go_beneath(&spot);
        let last = level + 1u == SUN_LEVELS && !near;
        var lie = Lie(vec2f(0.0), 0.5 * far, 0.0);
        if (near) { lie = lie_of(m, n); }
        let over = sun_over(spot);
        if (over.x <= lie.least || (over.y >= 2.0 * far + lie.rise && !last)) { continue; }
        var more = in_cone(spot, above, true, lie.plane, far, near, last);
        if (near) { more += vec4f(close_by(spot, above, true, lie, edge_round(), far)); }
        if (!near || level == found) { *shut += more; }
        if (select(level > joins, level == joins, near)) { *also += more; }
    }
}
