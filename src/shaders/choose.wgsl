//! uses field edits forest stones skyline rock-levels footings
// WHY: decides what ground exists and what is drawn, for every brick at once, with nothing asked of the
// processor. In order: choose, control, retire, accept, orders; then the bricks are made; then commit.
//
// The measure is always the same: how many times too large do a brick's cells look. The worst come first,
// so near ground comes before far ground, and coarse ground beside fine ground, which would crack, comes
// before both. It is measured from where the eye is and from where it is about to be.

// A plan is one word: how badly the brick wants children (its bucket + 1, or 0), and flags.
// The bricks are made by dispatches whose sizes are written here by `order` and read straight from here. So none of those may
// write to this store: a dispatch may not be sized from one that it writes to itself. `route`, refine-plain.wgsl, reads how many there are.
struct Plans { orders : array<u32, 24>, each : array<u32> }
const PLAN_WISH = 127u;
const PLAN_OPEN = 256u;
const PLAN_DROP = 512u;
const PLAN_HIDDEN = 1024u;
const PLAN_LET_GO = 2048u;      // of the field only
const PLAN_FOOT = 4096u;
const PLAN_READY = 8192u;       // it would open now if it had its children
const PLAN_NEXT = 32768u;       // it wants another family beside the one it has
const PLAN_NEWS = 16384u;       // it opens, closes, or the skyline judges it another way
const PLAN_SAW = 65536u;        // of a `LONE` one that has no field: its parent has one

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read_write> nodes : array<Node>;
@group(0) @binding(2) var<storage, read_write> plans : Plans;          // indirect dispatches, then a plan for each brick
@group(0) @binding(3) var<storage, read_write> control : Control;      // and the stacks of free places
@group(0) @binding(4) var<storage, read_write> pages : array<Page>;
@group(0) @binding(5) var<storage, read_write> table : array<u32>;     // the chunks of each page, 8 for each, from chunks_from(F)
@group(0) @binding(6) var<storage, read_write> lists : array<List>;    // the jobs of the bricks made, then of those split
@group(0) @binding(7) var<storage, read_write> skyline : array<atomic<i32>>;
// The same store for those who read what nobody is writing: an `atomicLoad` goes all the way to the memory for each number.
@group(0) @binding(7) var<storage, read_write> skyline_done : array<i32>;
@group(0) @binding(9) var<uniform> E : Edits;
@group(0) @binding(8) var<storage, read_write> sight : array<atomic<u32>>;     // when each brick was last on screen, by F.clock. After them for each who waits for it: footings.wgsl

// How many of each there is room for, and how many families are made in a frame at most.
fn families() -> u32 { return arrayLength(&nodes) / 8u; }
fn chunks_() -> u32 { return F.chunks; }
fn fields() -> u32 { return arrayLength(&control.stacks) - families() - chunks_(); }
fn most_kids() -> u32 { return lists_from(SPLITS_PART, arrayLength(&lists)); }
fn most_splits() -> u32 { return lists_from(1u, arrayLength(&lists)); }

const AHEAD      = 1.05;        // ground is made this much before it is needed, beside what motion asks for
const OUT        = 0.55;        // far ground out of sight may be this much coarser; close round the eye it stays whole
const SLIDE_OVER = 0.82;        // the slide is done when the parent's cells are this much too large
const LATE_SLIDE = 0.16;        // seconds a late brick takes to slide in, less when it is badly late
const KEEP_SEEN  = 0.9;         // ground in view is let go below this need, however full the store
const KEEP_MOST  = 2.0;         // and ground out of view below this, at most, before all of it gets coarser: 3.6 times
                                // too coarse. At 6, turning round in a short store found ground behind the eye far too
                                // coarse, and holes at rest. Where the store is short for good, it wants more room
const UNSEEN_BEARS = 1.5;       // and out of view so many times more than `Edits.bears`
const WHOLE = 1u << 12u;        // what counts for a brick that has nothing yet of what is to come: more than is ever let pass
const SWAP_FIRST = 52u;         // and from here on what a change on its way waits for
const SEEN_FIRST = 24u;         // buckets ground in view is served before ground out of view: 16 times its need

// Is there a change on its way (edits.wgsl)? Bricks that it touches get a second family beside the one in the picture, and all below that is made as it will be.
fn coming() -> bool { return E.shown != E.coming; }
// Does the change touch a brick? It does where one of its weights may come out otherwise: `SPARE_CELLS` to each side of one that a shape has changed, and no shape changes any further out than `TAKES_TO`. All other bricks are
// kept as they are, so this may not be a cell too little. It was four cells in all, as if the ground were nowhere steeper than one cell in each.
fn reached(at: vec3i, level: u32) -> bool {
    let margin = TAKES_TO * cell_size(E.first);
    let cells = FIELD_HALF + SPARE_CELLS * cell_size(E.first) / cell_size(level);
    let half_ = cells * cell_size(level);
    if (E.reach < VAST) {       // most are nowhere near
        let gap = max(abs(vec3f(corner_of(at, level) + (1 << (ROOT_BITS - 1u - level)) - E.mid) * STEP) - half_, vec3f(0.0));
        let far = (1.0 + LENDS) * E.reach + margin;
        if (dot(gap, gap) > far * far) { return false; }
    }
    for (var k = 0u; k < E.count; k++) { if (box_near(E.change[k], at, level, cells, margin)) { return true; } }
    return false;
}
fn reached_eighths(at: vec3i, level: u32) -> u32 {
    var r = 0u;
    for (var o = 0u; o < 8u; o++) { if (reached(at * 2 + vec3i(vec3u(o & 1u, (o >> 1u) & 1u, o >> 2u)), level + 1u)) { r |= 1u << o; } }
    return r;
}
// Does one look past the change to see it, or past what lies within `wider` metres of it? Then what hides it may be gone after the swap.
fn beyond(ball: vec4f, wider: f32) -> bool {
    let to = from_eye(F, E.mid);
    let t = clamp(dot(to, ball.xyz) / max(dot(ball.xyz, ball.xyz), 1e-6), 0.0, 1.0);
    return length(to - t * ball.xyz) < E.reach + wider + t * ball.w;
}
const UNSEEN_FOR = 40u;         // ticks of the clock until the skyline may say that a brick is hidden
const TURNS = 8u;
// The bricks at the very top cannot be made a second time, and show nothing of any shape. Smaller ones nobody would see there, but one as large as a continent begins right below them only because nothing is above: the
// planet was whole again for whoever flew off from what was left of it. Once there is such a shape those bricks are always split.
const ALWAYS = 4.0;             // times too large they count as then
fn top_split(level: u32) -> bool { return level == 0u && (E.levels & 2u) != 0u; }
// Is one of these children, which stand alone, about to be made again from this brick's field? Then that is no time to let it go.
fn lone_asks(kids: u32) -> bool {
    if (kids == NONE) { return false; }
    for (var o = 0u; o < 8u; o++) { let kid = nodes[kids * 8u + o]; if ((kid.state & LONE) != 0u && kid.field == NONE) { return true; } }
    return false;
}
fn fresh_job(spare: u32) -> u32 { return select(0u, JOB_FRESH, (spare & PENDING) != 0u || !coming()); }

// Will a walker ask for the ground here (feet.wgsl)? It looks in a bubble round the eye, down round the feet, and along the way for the next 0.8 s. Its
// answers come from the field of the bricks whose children are drawn, so those bricks keep it.
fn under_foot(centre: vec3f, half_: f32) -> bool {
    if (half_ >= 2.0 && dot(F.speed, F.speed) < 400.0 && length(max(abs(centre) - half_, vec3f(0.0))) < 3.5) { return true; }
    let below = F.feet + F.down * max(0.0, dot(centre - F.feet, F.down));
    let way = 0.8 * (F.course * (F.arc * length(F.middle) + F.straight) - F.down * F.rise);
    let along = dot(way, way);
    let next = 0.03 * sqrt(along);      // how far it all moves until these fields are asked for
    if (length(max(abs(below - centre) - half_, vec3f(0.0))) < 0.8 + next) { return true; }
    let near_ = way * clamp(dot(centre, way) / max(along, 1e-6), 0.0, 1.0);
    return length(max(abs(near_ - centre) - half_, vec3f(0.0))) < 0.2 + next;
}

// A place for the field of `e`, which is made again there. All it needs is kept: a brick with children has a parent that keeps
// its field. `most` lists are free for this.
fn again(e: u32, most: u32) {
    let n = nodes[e];
    let i = atomicAdd(&control.again, 1u);
    if (i >= most) { return; }
    let top = atomicSub(&control.fields, 1);
    if (top <= 0) { atomicAdd(&control.fields, 1); lists[most_kids() + most_splits() + i].job = Job(fields(), NONE, 0u, 0u, n.at, NONE); return; }     // into a place that is made anew after
    let field = control.stacks[families() + u32(top - 1)];
    let source = select(NONE, nodes[n.parent].field, n.parent != NONE);
    lists[most_kids() + most_splits() + i].job = Job(field, source, octant_of(n) | fresh_job(n.spare), n.level, n.at, e);
    nodes[e].field = field;
}
// The same, asked for by whoever is of this family of its children or makes another beside it: once for all of them.
fn again_for(family: u32, e: u32) {
    let bit = 1i << (family & 15u);
    if ((atomicOr(&skyline[2u * WAYS * RINGS + (family >> 4u)], bit) & bit) == 0) { again(e, 2u * most_splits()); }
}
fn octant_of(n: Node) -> u32 { return u32(n.at.x & 1) | (u32(n.at.y & 1) << 1u) | (u32(n.at.z & 1) << 2u); }

fn roots_first(e: u32) -> vec3i {
    return vec3i(vec3u(e % 4u, (e / 4u) % 4u, e / 16u)) + ROOT_LOW;
}

@compute @workgroup_size(64)
fn init(@builtin(global_invocation_id) id: vec3u) {
    let i = id.x;
    let root_families = ROOT_COUNT / 8u;
    if (i < families() - root_families) { control.stacks[i] = families() - 1u - i; }
    if (i < fields()) { control.stacks[families() + i] = fields() - 1u - i; }
    if (i < chunks_()) { control.stacks[families() + fields() + i] = chunks_() - 1u - i; }
    if (i < ROOT_COUNT) {
        nodes[i] = Node(roots_first(i), 0u, NONE, NONE, NONE, 0u, -10.0, 1.0, 0u, 0u);
        lists[i].job = Job(fields() + i, NONE, 0u, 0u, roots_first(i), i);
    }
    if (i == 0u) {
        atomicStore(&control.families, i32(families() - root_families));
        atomicStore(&control.fields, i32(fields()));
        atomicStore(&control.chunks, i32(chunks_()));
        atomicStore(&control.kids, ROOT_COUNT);
        atomicStore(&control.splits, 0u);
        atomicStore(&control.dropping, 0u);
        atomicStore(&control.unready, 0u);
        atomicStore(&control.behind, 0u);
        atomicStore(&control.aside, 0u);
        control.keep = 0.2;
        control.strain = 1.0;
    }
}

// The highest slope a patch of ground reaches: at its near edge, its far edge or its middle. A ball around it
// would count far too much level ground as seen.
fn highest(page: Page, rel: vec3f) -> f32 {
    let up = normalize(-F.middle);
    let out = normalize(rel - up * dot(rel, up) + vec3f(1e-5));
    let along = normalize(out - page.axis * dot(out, page.axis) + out * 1e-3) * page.reach;
    let b = bearing(rel);
    return max(b.slope, max(bearing(rel + along).slope, bearing(rel - along).slope)) + 0.8 * page.uneven * page.reach / b.away;
}
// From "how high in this ring" to "how high in all nearer rings". A thread for each ring: one thread for a whole direction
// waited for 512 numbers one after the other.
const LOWEST = i32(-30.0 * FINE);
var<workgroup> rings : array<i32, RINGS>;
@compute @workgroup_size(64)
fn skyline_out(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) r: u32) {
    var airy = false;
    for (var k = max(r, 3u) - 3u; k <= min(r + 3u, RINGS - 1u); k++) {
        airy = airy || skyline_done[(WAYS + group.x) * RINGS + k] > i32(-31.0 * FINE);
    }
    rings[r] = select(skyline_done[group.x * RINGS + r], LOWEST, airy);
    workgroupBarrier();
    var most = LOWEST;
    for (var k = 0u; k < r; k++) { most = max(most, rings[k]); }
    skyline_done[group.x * RINGS + r] = most;
}

// How far off whatever hides a patch stands: at the nearest ring from which on the skyline is higher than its `top`. `ring`: its own.
fn crest_off(way: u32, ring: u32, top: f32) -> f32 {
    var low = 0u;
    var high = ring;
    for (var k = 0u; k < 6u; k++) {
        let half_ = (low + high) / 2u;
        if (f32(skyline_done[way * RINGS + half_]) / FINE > top) { high = half_; } else { low = min(half_ + 1u, high); }
    }
    return ring_starts(max(high, 1u) - 1u);
}
// 1 for ground that can be seen, about a half for what soon may be, an eighth for what stays hidden.
// Also return the fraction worth preparing just behind the crest.
fn in_the_open(rel: vec3f, reach: f32, top: f32) -> vec2f {
    let b = bearing(rel);
    if (b.away < 2.0 * reach) { return vec2f(1.0); }
    let half_ = reach / b.away / 6.2831853 * f32(WAYS);
    if (half_ > 12.0) { return vec2f(1.0); }
    var lowest = 1 << 30u;
    let ring = ring_of(b.away - reach);
    for (var w = i32(floor(b.way - half_)); w <= i32(floor(b.way + half_)); w++) {
        lowest = min(lowest, skyline_done[(u32(w) & (WAYS - 1u)) * RINGS + ring]);
    }
    let below = f32(lowest) / FINE - top;
    if (below <= 0.0) { return vec2f(1.0); }
    // How long until it comes into view? Either the eye rises as far as it lies below the skyline, or it passes over whatever hides it. That may be much nearer than the ground itself: by the way to that, the far wall
    // of a crater was taken for hidden for long until the eye came over the rim, and then all of it was late.
    let speed = length(F.speed);
    let crest_away = min(b.away, crest_off(u32(i32(floor(b.way))) & (WAYS - 1u), ring, top));
    let seconds = min(below * b.away * 0.3, crest_away) / (speed + 3.0);
    let weight = mix(mix(1.0, 0.5, clamp(seconds * 4.0, 0.0, 1.0)), 0.12, clamp(seconds * 0.5 - 0.1, 0.0, 1.0));
    let crest = 1.0 - smoothstep(0.2, 1.0, below * b.away / min(240.0, 25.0 + 0.08 * b.away));
    return vec2f(weight, crest);
}

// How far a brick has come from its parent's looks to its own. The slide is a matter of distance: it starts where the family
// opens and ends well before one of its members opens in turn. A family that came late slides in over time instead.
fn slide_of(n: Node) -> f32 {
    if (n.parent == NONE || (F.flags & NO_SLIDING) != 0u || top_split(n.level - 1u)) { return 1.0; }
    let parent = too_large(n.at >> vec3u(1u), n.level - 1u, vec3f(0.0), control.strain) * slope_allows(pages[n.parent], vec3f(0.0)) * crowded(nodes[n.parent].state, pages[n.parent]);
    let far = clamp((parent - 1.0) / SLIDE_OVER, 0.0, 1.0);
    let grown = select(clamp((F.time - n.born) * max(parent, 1.0) / LATE_SLIDE, 0.0, 1.0), 1.0, (n.spare & PENDING) != 0u);
    let slide = min(far * far * (3.0 - 2.0 * far), grown);
    return select(slide, 1.0, slide > 0.995);
}

@compute @workgroup_size(64)
fn choose(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x;
    let n = nodes[e];
    if ((n.state & BUILT) == 0u) { plans.each[e] = 0u; return; }
    let fresh = (n.spare & PENDING) != 0u;
    if (fresh) {
        if ((n.spare & SHARED) != 0u) { plans.each[e] = 0u; return; }
        let twin = n.spare & INDEX;
        atomicStore(&sight[e], atomicLoad(&sight[select(twin, n.parent, twin == NOBODY)]));
    }
    // Closing still uses the last picture's slide. A prepared family may
    // open as soon as this picture's slide finishes.
    let slide = slide_of(n);
    if (slide != n.slide) { nodes[e].slide = slide; }

    // From three places: here, there, and half way, so that passing by close is not missed.
    let half_way = 0.5 * F.soon;
    // When the eye only turns all three places coincide. The two directions below can still differ.
    let moving = any(F.soon != vec3f(0.0));
    let strain = control.strain;
    var large = vec3f(too_large(n.at, n.level, vec3f(0.0), strain));
    if (moving) {
        large.y = too_large(n.at, n.level, F.soon, strain);
        large.z = too_large(n.at, n.level, half_way, strain);
    }
    let most_large = max(large.x, max(large.y, large.z));
    // Most bricks have no children and look fine enough from everywhere. They want nothing, and their page is not read: all
    // that follows only makes a need smaller, save what a brick asks for by itself.
    let most_asked = WORTH.y * select(1.0, MOST_APART, (n.state & PACKED) != 0u);
    let top = top_split(n.level);
    let footing = footing_asked(e);
    if (n.kids == NONE && most_large * most_asked * AHEAD <= 1.0 && !top && footing == 0u) {
        plans.each[e] = select(0u, PLAN_NEWS, (n.state & HIDDEN) != 0u);
        return;
    }

    let page = pages[e];
    large *= crowded(n.state, page);
    var now = large.x * slope_allows(page, vec3f(0.0));
    if (top) { now = max(now, ALWAYS); }
    var soon = now;
    if (moving) { soon = max(large.y * slope_allows(page, F.soon), large.z * slope_allows(page, half_way)); }
    let h = cell_size(n.level);
    let centre = from_eye(F, corner_of(n.at, n.level)) + 8.0 * h;
    let reach = 13.9 * h;
    var need = max(now, soon) * AHEAD;
    // The same ball round its splats as show.wgsl asks about, or a brick at the edge of the picture would be wanted
    // by one and not by the other.
    var ball = vec4f(centre, reach);
    if (page.count > 0u) { ball = vec4f(from_eye(F, page.origin) + page.centre, max(page.reach, reach)); }
    // Bound the guard band by the actual picture. Keep the wider cones
    // for motion and turns. Outside them, cap magnification at the usual
    // 60 degree vertical field of view (0.5 / tan(30 degrees)).
    let ordinary = min(1.0, 0.8660254 * F.height / F.focal);
    let turning = dot(F.soon, F.soon) < 1.0 && dot(F.ahead, F.soon_ahead) < 0.998;
    let on_screen = in_view(F, ball.xyz, ball.w);
    let seen_now = in_view(F, ball.xyz, ball.w + 0.14 * ordinary * length(ball.xyz)) || (turning && in_sight(ball.xyz, ball.w, F.ahead));
    let in_view = seen_now || ((moving || turning) && in_sight(ball.xyz - F.soon, ball.w, F.soon_ahead));
    let bubble = clamp(F.deep * 6.0, 10.0, 25.0);
    let up_here = normalize(-F.middle);
    let sun_up = dot(F.sun, up_here) > -0.05;
    let away_ball = length(ball.xyz);
    let sun_focus = ball.xyz - F.ahead * min(2.0 * bubble, 0.45 * away_ball);
    let speed2 = dot(F.speed, F.speed);
    let fast_hold = 1.0 - 0.35 * smoothstep(3600.0, 560000.0, speed2);
    let sun_corridor = (F.flags & (PLAIN_LIGHT | NO_SHADOWS)) == 0u && sun_up && speed2 < 900000.0 && dot(sun_focus, F.sun) + ball.w > 0.0;
    let casts_shade = sun_corridor && away_ball < 16.0 * bubble;
    let far_caster = sun_corridor && n.level <= 17u && away_ball < min(4500.0, 24.0 * F.deep + 650.0 / max(dot(F.sun, up_here), 0.12));
    // A full store takes its room from ground out of view first: `keep` rises to `KEEP_MOST` for that, but never past
    // `KEEP_SEEN` for what is in view, and terrain sunward of the nearby view keeps shadow-grade detail too so off-screen
    // ridges and boulders never cast huge coarse-splat disc shadows onto the ground before the eye.
    // Close round the eye counts as in view: let go there, it came back coarse enough to leave holes at a runner's feet.
    let close_by = away_ball < 2.2 * bubble;
    if (!in_view) { need *= ordinary; }
    // Keep roughly one level in reserve around the eye for a reversal.
    // The rest of the world can give up more space under pressure.
    let nearby_keep = mix(1.02, KEEP_MOST, smoothstep(8.0 * bubble, 15.0 * bubble, away_ball));
    let keep = min(control.keep, select(nearby_keep, KEEP_SEEN, in_view || close_by));
    if (!in_view) {
        let out_floor = select(OUT, 0.82 * fast_hold, casts_shade);
        need *= mix(1.0, out_floor, smoothstep(bubble, select(2.2, 5.0, casts_shade) * bubble, away_ball));
    }
    // What was on screen a moment ago is not hidden, whatever the skyline says: that is an estimate, and caves and
    // arches fool it. Close round the eye stays ready too, so turning your head never waits on nearby stones or their
    // shadows. The clock stands while the eye is still, or bricks would come and go for ever.
    if ((n.state & OPEN) != 0u) {
        var last = 0u;
        for (var o = 0u; o < 8u; o++) { last = max(last, atomicLoad(&sight[n.kids * 8u + o])); }
        atomicStore(&sight[e], last);
    }
    // A separate score for spare work. Warm a strip behind the crest
    // and the flanks of the view, tapering off from 12 to 50 m/s.
    // Leave the skyline judgement and the actual opening threshold alone.
    let before = need;
    var reserve = 0.0;
    // Ground that a change touches is wanted whatever hides it: that may be gone.
    let changes = coming();
    let touched = changes && n.level < E.first && reached(n.at, n.level);
    // Whoever flies by looks past the change at other ground in every frame: that is asked for a tenth of a second ahead.
    let bared = fresh || touched || (changes && beyond(ball, 0.1 * sqrt(speed2)));
    if (!bared && !casts_shade && need > 0.12 && away_ball > 2.2 * bubble && F.clock - atomicLoad(&sight[e]) > UNSEEN_FOR) {
        let caster_floor = select(0.0, min(before, 0.42 * fast_hold), far_caster);
        var shelter: vec2f;
        if (page.count > 0u) {
            shelter = in_the_open(ball.xyz, page.reach, highest(page, ball.xyz));
        } else {
            let b = bearing(centre);
            shelter = in_the_open(centre, reach, b.slope + 0.62 * reach / b.away);
        }
        // What goes behind the skyline and comes out again `TURNS` times while the eye stands still stays out until it moves. A brick makes another skyline with its children than without: drawn fine it hid ground that it
        // did not hide drawn coarse, and in a stacked cave five families were made and let go in turn for as long as one stood there. After the first time already it would hold much that is only on its way in. The turns
        // are counted in the note of when it was last seen, and in flight the clock runs ahead of them.
        if (shelter.x >= 1.0 && (n.state & HIDDEN) != 0u) { atomicStore(&sight[e], max(atomicLoad(&sight[e]), F.clock - UNSEEN_FOR - TURNS) + 1u); }
        need = max(caster_floor, need * shelter.x);
        if (in_view && control.keep <= KEEP_SEEN) {
            reserve = before * shelter.y * (1.0 - smoothstep(144.0, 2500.0, speed2));
        }
    }
    if (!in_view && speed2 < 2500.0 && control.keep <= KEEP_SEEN) {
        let side = smoothstep(-0.45, 0.65, dot(F.ahead, ball.xyz) / max(away_ball, 0.01));
        reserve = min(now * ordinary, need * (1.0 + 0.74 * side)) * (1.0 - smoothstep(144.0, 2500.0, speed2));
    }
    if (top) { need = max(need, ALWAYS); }
    var extra = 0u;
    if (touched && !fresh) {
        let eighths = reached_eighths(n.at, n.level);
        if (n.level + 1u == E.first) { if ((n.spare & MARKS) == 0u) { extra = eighths; } }
        // Further up it only has to know that there will be something below: a hole deep in the rock, or a hill in the air.
        else if (n.kids == NONE && ((n.state >> 8u) & eighths) != eighths) { nodes[e].state = n.state | (eighths << 8u); }
    }
    let can_split = n.level < DEEPEST && ((n.state >> 8u) & 255u) != 0u && extra == 0u && (n.spare & (DOOMED | HAS_NEXT)) == 0u;
    let next = extra != 0u && n.level < DEEPEST && (n.kids != NONE || need > max(1.0, keep));

    let kid_open = n.kids != NONE && (n.kin & 0xffu) != 0u;
    // Those that wait for the swap count as well, though `kin` only knows of the children in the picture. Their fields are made from this one's, and it was let go while they stood below it: whatever split there later
    // was made from nothing, and pieces of some other ground stood in the wall of a pit.
    let grandkids = n.kids != NONE && ((n.kin & 0xff00u) != 0u || (n.spare & HAS_NEXT) != 0u);
    let was_open = (n.state & OPEN) != 0u;
    var open = was_open;
    if (was_open) {
        // What is in sight is not shut by `keep` or the skyline, so pages do not pop back after stopping; but it must
        // always close before its own slide begins, or fine and coarse ground part at silhouette edges and leave cracks.
        open = (now >= 0.97 && n.slide >= 0.999 && (seen_now || need >= keep)) || kid_open;
    } else if (n.kids != NONE && now > 1.0 && need >= keep && slide >= 0.999) {
        open = n.parent == NONE || (nodes[n.parent].state & OPEN) != 0u;
    }
    let prepare = need <= 1.0 && reserve > 1.0 && control.room > 0.16 && control.strain == 1.0 && F.budget > 64u;
    if (footing != 0u && n.kids == NONE && !can_split) { refuse_footing(e); }
    let wants = n.kids == NONE && can_split && (need > max(1.0, keep) || prepare || footing != 0u);
    let foot = (n.kids != NONE || wants) && under_foot(centre, 8.0 * h);
    let hidden = need < before;
    let ready = !open && now > 1.0 && slide >= 0.999 && !hidden && need >= keep;
    var plan = select(0u, PLAN_OPEN, open) | select(0u, PLAN_HIDDEN, hidden) | select(0u, PLAN_FOOT, foot)
        | select(0u, PLAN_READY, ready)
        | select(0u, PLAN_NEWS, (ready && n.kids != NONE) || open != was_open || hidden != ((n.state & HIDDEN) != 0u));
    if (n.kids != NONE) {
        // Turning back can need the same families again within a second.
        // Retain recent winners longer than the rest, still releasing fields.
        var unwanted = !open && !was_open && max(need, reserve) < keep && (n.spare & MARKS) == 0u && !next && footing == 0u;
        if (unwanted && turning && (control.keep < KEEP_MOST - 0.1 || control.room > 0.06) && now > 0.8) {
            let last = atomicLoad(&sight[e]);
            if ((last != 0u && F.clock - last < 135u) || (control.room > 0.10 && now > 1.15)) { unwanted = false; }
        }
        // Count only the families retire can return this frame. An unwanted
        // parent with live grandchildren may stay for the entire view under
        // a roof and cannot give its slot to the bricks waiting for it.
        if (unwanted && !grandkids) { atomicAdd(&control.dropping, 1u); }
        // Its family goes, or its field comes back, or its field goes: never two of them. A place taken for the field of a brick that
        // `retire` lets go in the same frame went straight to the next one, and two bricks were made into it at once: slabs of
        // other ground stood in a meadow on the way of a fast flight.
        if (unwanted && !grandkids) { plan |= PLAN_DROP; }
        else if (n.field == NONE) { if (foot || (n.kin >> 16u) != 0u) { again(e, most_splits()); } }
        else if (!grandkids && !foot && !fresh && (n.kin >> 16u) == 0u && !lone_asks(n.kids)) { plan |= PLAN_LET_GO; }
    }
    // In the middle of a hole as large as the world there is nothing but such bricks. Asked by its parent's field, the ground was where it had always been, and nobody was let into the hole.
    // It waits one round after it has first seen a field there. Its parent asks for its own in this same pass, and whichever of the two threads came first decided whether both fields were made at once: then this one was made
    // from whatever had lain in that place before. The brick went on to say that it is air while its field said rock, for good, and every brick made from it later would have stood in the hole. In the round after that the
    // parent's is made, and the parent has heard of this one, and keeps it.
    else if ((n.state & LONE) != 0u && n.field == NONE && !fresh) {
        let there = n.parent == NONE || nodes[n.parent].field != NONE;
        if (there && (plans.each[e] & PLAN_SAW) != 0u) { again(e, most_splits()); }
        plan |= PLAN_NEWS | select(0u, PLAN_SAW, there);         // news: so that its parent hears of it
    }

    // Only children that would be kept: with `keep` above 1, ground out of view was made and let go again in every frame.
    if (wants || next) {
        // Worst first, but what is in view before what is not: served by need alone, the ground on screen waited
        // until the store was full of ground behind the eye, and rocks came in for seconds.
        let off_bucket = min(SEEN_FIRST - 1u, u32(log2(need) * 6.0) + select(0u, SEEN_FIRST - 2u, close_by));
        // The sight stamp comes from pixel winners. A newly exposed
        // surface more than 1.6 times too coarse gets the same boost.
        // Bucket zero gets only the spare capacity left after normal work.
        let recent = on_screen && F.clock - atomicLoad(&sight[e]) <= 6u;
        let priority = SEEN_FIRST + select(0u, 4u, on_screen) + select(0u, 7u, recent || need > 1.6);
        var bucket = select(max(1u, off_bucket), min(62u, u32(log2(need) * 6.0) + priority), in_view);
        if (prepare) { bucket = 0u; }
        if (changes) {
            // What the swap waits for: what is in view, and round the eye and toward the sun what is far too coarse. The longer it takes the less it insists on.
            // As seen from here: what the eye will want a third of a second on comes in after the swap as it does everywhere. And what is behind the change and in the picture already gets no coarser by it. Waiting for
            // both, whoever flew fast into what they were digging saw it two seconds late.
            let bears = E.bears * select(UNSEEN_BEARS, 1.0, in_view);
            let asks = min(need, max(now, select(0.0, ALWAYS, top)) * AHEAD);
            let uncovered = fresh || touched || (bared && !recent);
            let now_uncovered = uncovered && (fresh || touched || beyond(ball, 0.0));
            // Nor for what crossed the line in the last twentieth of a second: that is being made. With the eye at rest nothing does.
            let line = bears * (1.0 + min(1.0, 0.05 * sqrt(speed2) / max(away_ball - ball.w, 1.0)));
            let missing = select(now_uncovered && !prepare && asks > line && (seen_now || (fresh && (close_by || casts_shade))), n.kids != NONE || in_view, next);
            // As areas, against the rest of the picture: `order`. A brick that is not there at all is never made up for.
            let excess = u32(clamp(asks * asks / (bears * bears), 1.0, 256.0));
            if (missing) { atomicAdd(&control.unready, select(excess, WHOLE, next)); }
            else if (!uncovered && recent && asks > bears) { atomicAdd(&control.behind, excess); }
            if (fresh || next) { atomicAdd(&control.aside, 1u); }
            // It goes before all other ground: whoever dug while flying close to a cliff waited seconds, one of sixty thousand in a queue, and the old ground was refined in the meantime only to be taken away.
            // So does what will be seen through the hole: it stands in the picture's own ground and the swap waits for it as well. And just after them what will be missing a third of a second on: close to a wall some brick
            // or other crosses the line in every frame, and made only then there was always one that lacked.
            let will = uncovered && !prepare && in_view && need > bears;
            // In every fourth round it stands in line with the rest. A slow card has a large hole on its way for a second or more, and whoever flew on meanwhile would see the old ground stay as coarse as it was.
            let first = (F.clock * max(E.rounds, 1u) + control.round) % 4u != 3u;
            bucket = min(bucket, select(SWAP_FIRST - 1u, SEEN_FIRST + 5u, fresh && !missing && !will));
            if (missing || will) {
                let worse = max(0.0, log2(asks / bears));
                bucket = select(min(SWAP_FIRST - 1u, SEEN_FIRST + 11u + u32(worse * 6.0)), min(62u, SWAP_FIRST + select(0u, 3u + u32(worse * 3.0), missing)), first);
            }
            // First of all the tops of what is to come, all of them: a stone looks for the ground it stands on in the bricks beside its own.
            if (next) { bucket = 63u; plan |= PLAN_NEXT; nodes[e].spare = n.spare | AWAITS; }
        }
        // Nobody stands on ground that is not there yet. Whoever is asked for by others comes as soon as they would. To look costs a walk down for every brick beside, so only those look that by what it took in the last round would get in:
        // with twenty thousand waiting it was half a millisecond a frame. Where it takes less all at once the rest look in the round after.
        bucket = max(bucket, footing);
        if (control.waiting != 0u && bucket + 1u < control.bar) {
            atomicAdd(&control.wish[bucket], 1u);
        } else if (footing_there(n, bucket)) {
            atomicAdd(&control.wish[bucket], 1u);
            plan |= bucket + 1u;
        } else { plan &= ~PLAN_NEXT; }
    }
    plans.each[e] = plan;
}

var<workgroup> wished : array<i32, 64>;
@compute @workgroup_size(64)
fn govern(@builtin(local_invocation_index) i: u32) {
    // All at once: one thread waited for them one after the other.
    wished[i] = i32(atomicLoad(&control.wish[i]));
    workgroupBarrier();
    if (i != 0u) { return; }
    var all = 0;
    var seen = 0;
    for (var b = 0u; b < 64u; b++) {
        all += wished[b];
        if (b >= SEEN_FIRST - 2u) { seen += wished[b]; }
    }

    // How full is the fullest store, counting what is waiting to be made and what is already on its way out?
    // Lowering `keep` or `strain` while a long queue was building, or raising `strain` while old families were still
    // peeling off one level a frame, bounced detail back a second after stopping.
    let dropping = i32(atomicLoad(&control.dropping));
    let kept = select(0.0, 0.05, (E.flags & KEEPS_ROOM) != 0u && !coming());       // for the next change
    let room = max(0.0, min(f32(atomicLoad(&control.families)) / f32(families()),
        min(f32(atomicLoad(&control.fields)) / f32(fields()), f32(atomicLoad(&control.chunks)) / f32(chunks_()))) - kept);
    // Optional work never raises demand, delays arrival, or holds up
    // recovery from a full store. Admission uses last frame's free room.
    all -= wished[0];
    let free_after = room + f32(dropping - all) / f32(families());
    control.room = room;
    // Past `KEEP_SEEN` only while the store itself is nearly full, not while much is waiting: on a long queue alone, ground
    // out of view grew six times coarser in a store a third full, and at 90 % full, where the store usually stands, turning
    // round found the ground behind the eye three times too coarse. It comes back quickly.
    let short_ = room < 0.03;
    if (free_after < 0.10 || short_) { control.keep = max(control.keep, min(select(KEEP_SEEN, KEEP_MOST, short_), control.keep + 0.05)); }
    if (free_after > 0.18 && room > 0.14) {
        control.keep = select(max(0.15, control.keep - 0.01), max(KEEP_SEEN, control.keep * 0.98), control.keep > KEEP_SEEN);
    }
    // Cells grow larger everywhere only when ground in view waits for room that nothing on its way out will free, and
    // ground out of view has already given what it can. Waiting for the drops to stop as well, a store that was always
    // turning never grew coarser, and settled with a few bricks in view left behind.
    let hidden_ = select(0, i32(atomicLoad(&control.aside)), coming() && room > 0.005);      // once the reserve is used up a change counts like all other ground
    if (short_ && (seen - hidden_ > dropping || (room == 0.0 && all - hidden_ > 0 && dropping == 0)) && control.keep >= KEEP_MOST - 0.01) { control.strain = min(4.0, control.strain * 1.008); }
    // Back to finer cells only when the queue is clear and there is room to hold them without bouncing back.
    if (all == 0 && room > 0.08) { control.strain = max(1.0, control.strain * 0.997); }

    // Half speed in the last four per cent while old off-screen families are still peeling off one level a frame;
    // full speed once they are gone so settling finishes promptly.
    // A split may take two fields: its parent's, made again, and its own where a walker comes. And of the chunks all that eight bricks can hold: reckoned with half of that, as many as most of them take, the last families
    // that a nearly full store let in found nothing left for some of their bricks, which counted as made and showed the sky.
    let spare = max(0, min(atomicLoad(&control.families) - i32(kept * f32(families())), min((atomicLoad(&control.fields) - i32(kept * f32(fields()))) / 2, (atomicLoad(&control.chunks) - i32(kept * f32(chunks_()))) / i32(8u * PER_PAGE))));
    atomicStore(&control.again, min(atomicLoad(&control.again), most_splits()));
    let pace = select(i32(F.budget), max(32, i32(F.budget) / 2), room < 0.04 && !coming() && (control.keep < KEEP_MOST - 0.01 || dropping > 32));
    // With several rounds in a frame each has its share, and what those before it left: so the deepest level is not always the one that finds nothing over.
    let rounds = max(E.rounds, 1u);
    let shared_pace = i32(u32(pace) * (min(control.round, rounds - 1u) + 1u) / rounds) - i32(control.spent);
    let budget = clamp(shared_pace, 0, min(spare, i32(most_splits())));
    var bar = 64u;
    var left = budget;
    for (var b = 63; b >= 0; b--) {
        // Include ordinary work in the quarter-budget limit for prefetch.
        if (b == 0) { left = min(left, max(0, budget / 4 - all)); }
        let n = wished[b];
        // An empty bucket changes nothing. It once set the places of the last one served to none, and a lone brick,
        // the last that waited, was never made.
        if (n > 0 && (bar == 64u || left > 0)) {
            bar = u32(b);
            atomicStore(&control.left, min(n, left));
            left = max(0, left - n);
        }
    }
    control.bar = bar;
    control.waiting = u32(max(0, all - budget));
    atomicStore(&control.splits, 0u);
    atomicStore(&control.kids, 0u);
}

// The stacks lie in Control beside their counts, so a count comes in as the place it gave: a pointer into Control
// would alias the stacks.
fn give_back(at: i32, base: u32, value: u32) {
    control.stacks[base + u32(at)] = value;
}

@compute @workgroup_size(64)
fn retire(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x;
    let plan = plans.each[e];
    if ((plan & (PLAN_DROP | PLAN_LET_GO)) == 0u) { return; }
    if ((plan & PLAN_DROP) != 0u && footing_asked_now(e)) { return; }
    let family = nodes[e].kids;
    // Not while one of them asks for children of its own, which it may where its parent counts as hidden and it
    // does not. Its place would be given away and filled in the same frame.
    for (var o = 0u; o < 8u; o++) { if ((plans.each[family * 8u + o] & PLAN_WISH) != 0u) { return; } }
    if (nodes[e].field != NONE) {
        give_back(atomicAdd(&control.fields, 1), families(), nodes[e].field);
        nodes[e].field = NONE;
    }
    if ((plan & PLAN_DROP) == 0u) { return; }
    for (var o = 0u; o < 8u; o++) {
        let kid = family * 8u + o;
        if (nodes[kid].field != NONE) { give_back(atomicAdd(&control.fields, 1), families(), nodes[kid].field); nodes[kid].field = NONE; }     // of a `LONE` one
        let chunks = (pages[kid].count + CHUNK - 1u) / CHUNK;
        for (var k = 0u; k < chunks; k++) { give_back(atomicAdd(&control.chunks, 1), families() + fields(), table[chunks_from(F) + kid * PER_PAGE + k]); }
        pages[kid].count = 0u;
        pages[kid].owner = 0u;
        nodes[kid].state = 0u;
    }
    give_back(atomicAdd(&control.families, 1), 0u, family);
    nodes[e].kids = NONE;
}

// What a brick is before anything is made of it. One that is rock or air all through stays so, until somebody digs a hole below it that it is too coarse for: then it is open, and what hangs in it is its own. It had
// never been written down, and blocks of rock as large as a town stood in the air of a shaft, where the brick had been that had this place before.
fn bare(e: u32, at: vec3i, level: u32, solid: vec2u) {
    let h = cell_size(level);
    pages[e] = Page(corner_of(at, level), 16.0 * h, vec3f(8.0 * h), 13.9 * h, vec3f(0.0, 1.0, 0.0), 2.0, h, 0u, 0u, 0.0);
    table[hull_from(F) + 2u * e] = solid.x;
    table[hull_from(F) + 2u * e + 1u] = solid.y;
    for (var o = 0u; o < PRINTS; o++) { table[prints_from(F) + PRINTS * e + o] = 0u; }
}
// In which eighths are two bricks the same to the bit, as far as what is made from them goes? Not where nobody can tell: a brick that was never made into splats.
fn same_eighths(a: u32, b: u32) -> u32 {
    var r = 0u;
    for (var o = 0u; o < PRINTS; o++) {
        let one = table[prints_from(F) + PRINTS * a + o];
        if (one != 0u && one == table[prints_from(F) + PRINTS * b + o]) { r |= 1u << o; }
    }
    return r;
}

@compute @workgroup_size(64)
fn accept(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x;
    let plan = plans.each[e];
    let wish = plan & PLAN_WISH;
    if (wish == 0u || wish - 1u < control.bar) { return; }
    // `retire` may have let its family go in this very round: who splits only because a boulder stands on it may be wanted less than its parent. Split all the same, it stood in a place that was somebody else's, and
    // slabs of rock hung in a pit.
    if ((nodes[e].state & BUILT) == 0u) { return; }
    if (wish - 1u == control.bar && atomicSub(&control.left, 1) <= 0) { return; }
    let n = nodes[e];
    let family = control.stacks[u32(atomicSub(&control.families, 1) - 1)];
    let turn = atomicAdd(&control.splits, 1u);
    // Its field serves its children, made in this frame, from a place of its own behind theirs. It is kept only for a walker.
    var field = fields() + most_kids() + turn;
    // Or where some of its children take over what their twins in the picture have, whole trees at the swap: from then on it has grandchildren, and only one that has its field may have any.
    let next = (plan & PLAN_NEXT) != 0u;
    let fresh = (n.spare & PENDING) != 0u;
    var old = NONE;             // the family in the picture whose place this one takes
    if (next) {
        nodes[e].spare = HAS_NEXT | family;
        old = n.kids;
    } else {
        nodes[e].kids = family;
        nodes[e].kin = 0u;
        if (fresh && (n.spare & INDEX) != NOBODY) { old = nodes[n.spare & INDEX].kids; }
    }
    var changed = 255u;
    if (next || fresh) { changed = reached_eighths(n.at, n.level); }
    // The brick above the change is the same one with either family. Any other may differ from its twin further out than the change goes: prints.wgsl.
    if (fresh && old != NONE) { changed |= 255u & ~same_eighths(e, n.spare & INDEX); }
    let shared_ = select(0u, 255u & ~changed, old != NONE);
    if (n.kids == NONE && n.field != NONE) { if (!next) { field = n.field; } }        // a `LONE` one, until it has children
    else if (n.kids == NONE && (((plan & PLAN_FOOT) != 0u && !next) || shared_ != 0u)) {
        field = control.stacks[families() + u32(atomicSub(&control.fields, 1) - 1)];
        nodes[e].field = field;
    } else if (shared_ != 0u && n.field == NONE) { again_for(n.kids, e); }
    // It is made from its parent's, which is made again where it was let go. Up to eight of a family split at once: the
    // first one here sees to it. `resolve` then says where it lies.
    if (n.parent != NONE && nodes[n.parent].field == NONE) { again_for(e >> 3u, n.parent); }
    // Those worth making get lists side by side: gather.wgsl fills them together.
    var worth = (n.state >> 8u) & 255u;
    if (next) { worth |= changed; }
    worth &= ~shared_;
    let own_flag = fresh_job(n.spare);
    let kid_flag = select(own_flag, JOB_FRESH, next);
    var i = atomicAdd(&control.kids, countOneBits(worth));
    lists[most_kids() + turn].job = Job(field, NONE, octant_of(n) | own_flag | select(0u, JOB_NEXT, next), n.level, n.at, e);
    lists[most_kids() + turn].kids = i | (countOneBits(worth) << 16u);
    let solid = vec2u(table[hull_from(F) + 2u * e], table[hull_from(F) + 2u * e + 1u]);
    for (var o = 0u; o < 8u; o++) {
        let kid = family * 8u + o;
        let at = n.at * 2 + vec3i(vec3u(o & 1u, (o >> 1u) & 1u, o >> 2u));
        bare(kid, at, n.level + 1u, solid_in(solid, o));
        atomicStore(&sight[kid], atomicLoad(&sight[e]));
        let made = ((worth >> o) & 1u) != 0u;
        // One that nobody makes is done, and says itself whether it is ground or air: without that rays and the sun's gas went through solid rock there. Its parent's field says which. The hull once did, where all of its
        // blocks were solid: but that stays further below the ground than a surface is looked for, and a brick with one corner that near to it called itself air, however deep in the rock the rest of it lay.
        let whole = select(0u, FILLED | (255u << ROCK_FROM), ((n.state >> (ROCK_FROM + o)) & 1u) != 0u);
        nodes[kid] = Node(at, n.level + 1u, e, NONE, NONE, select(BUILT | whole, 0u, made), now_in(control.round), select(0.0, 1.0, (F.flags & NO_SLIDING) != 0u), 0u, 0u);
        if (next || fresh) {
            let same = ((shared_ >> o) & 1u) != 0u;
            nodes[kid].spare = PENDING | select(0u, SHARED, same) | select(old * 8u + o, NOBODY, old == NONE);
            if (old != NONE) { nodes[old * 8u + o].spare = select(DOOMED, GIVEN, same); }
        }
        plans.each[kid] = 0u;       // it was of the brick that had this place before
        if (made) {
            lists[i].job = Job(fields() + i, field, o | kid_flag, n.level + 1u, at, kid);
            i++;
        }
    }
}

@compute @workgroup_size(64)
fn resolve(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= atomicLoad(&control.splits)) { return; }
    let parent = nodes[lists[most_kids() + id.x].job.node].parent;
    if (parent != NONE) { lists[most_kids() + id.x].job.source = nodes[parent].field; }
}

@compute @workgroup_size(1)
fn order() {
    let splits_now = atomicLoad(&control.splits);
    let kids_now = atomicLoad(&control.kids);
    plans.orders[0] = splits_now; plans.orders[1] = 1u; plans.orders[2] = 1u;
    plans.orders[3] = kids_now; plans.orders[4] = 1u; plans.orders[5] = 1u;
    plans.orders[6] = kids_now; plans.orders[7] = 1u; plans.orders[8] = 1u;
    plans.orders[9] = splits_now; plans.orders[10] = 1u; plans.orders[11] = 1u;
    plans.orders[12] = min(atomicLoad(&control.again), 2u * most_splits()); plans.orders[13] = 1u; plans.orders[14] = 1u;
    atomicStore(&control.again, 0u);
    // Close to a wall in a fast flight some brick or other crosses the line in every frame, and a change waited for the one frame without. It goes in as soon as it lacks no more than a sixty-fourth of what the picture
    // lacks already: nobody sees that. Whoever stands and looks has a picture that lacks nothing, and then it waits for all of it.
    let unready = atomicLoad(&control.unready);
    let lacks = select(min(unready, 0xfffffu), 0u, unready <= min(atomicLoad(&control.behind) / 64u, WHOLE - 1u));
    atomicStore(&control.left, i32(lacks | (E.stamp << 20u)));
    atomicStore(&control.unready, 0u);
    atomicStore(&control.behind, 0u);
    atomicStore(&control.aside, 0u);
    control.made += splits_now;
    let last = control.round + 1u >= E.rounds;
    control.spent = select(control.spent + splits_now, 0u, last);
    control.round = select(control.round + 1u, 0u, last);
    atomicStore(&control.dropping, 0u);
    for (var b = 0u; b < 64u; b++) { atomicStore(&control.wish[b], 0u); }
}

// Puts the plans into effect, a family at a time. Only where there is news: written anew for every brick in every frame, it was
// the second dearest step of choosing, and next to nothing had changed.
@compute @workgroup_size(64)
fn commit(@builtin(global_invocation_id) id: vec3u) {
    let first = id.x * 8u;
    var news = 0u;
    for (var o = 0u; o < 8u; o++) { news |= plans.each[first + o]; }
    if ((news & (PLAN_NEWS | PLAN_WISH | PLAN_DROP)) == 0u) { return; }
    let parent = nodes[first].parent;       // of all eight. The roots lie in eights too, but have none
    var kin = 0u;
    for (var o = 0u; o < 8u; o++) {
        let e = first + o;
        let state = nodes[e].state;
        if ((state & BUILT) == 0u) { continue; }
        let plan = plans.each[e];
        let kids = nodes[e].kids;
        var open = (plan & PLAN_OPEN) != 0u;
        // A family may have arrived in accept, or already be waiting
        // behind its parent. Use the parent's plan here as commit writes
        // its state concurrently. Hidden families wait for a fresh judgement.
        if (!open && (plan & PLAN_READY) != 0u && kids != NONE) {
            open = parent == NONE || (plans.each[parent] & PLAN_OPEN) != 0u;
        }
        let next = (state & ~(OPEN | HIDDEN)) | select(0u, OPEN, open) | select(0u, HIDDEN, (plan & PLAN_HIDDEN) != 0u);
        if (next != state) { nodes[e].state = next; }
        kin |= (select(0u, 1u, open) | select(0u, 256u, kids != NONE || (nodes[e].spare & HAS_NEXT) != 0u) | select(0u, 65536u, (state & LONE) != 0u)) << o;
    }
    // What the parent must know of them, for `choose` and show.wgsl: read from eight records, that was as much as all the rest.
    if (parent != NONE && ((nodes[parent].spare & HAS_NEXT) == 0u || (nodes[first].spare & PENDING) == 0u)) { nodes[parent].kin = kin; }
}

// The swap, run in the one frame that the host names (src/world/edits.ts), once nothing is lacking any more. Four passes over all bricks, 0.3 ms.
// First whoever stands below a brick that goes, goes too.
@compute @workgroup_size(64)
fn condemn(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x;
    if ((nodes[e].state & BUILT) == 0u || (nodes[e].spare & MARKS) != 0u) { return; }
    var k = nodes[e].parent;
    while (k != NONE) {
        let marks = nodes[k].spare & (DOOMED | GIVEN);
        if (marks != 0u) { if ((marks & DOOMED) != 0u) { nodes[e].spare = DOOMED; } return; }
        k = nodes[k].parent;
    }
}
// Then those that were made beside the picture take their places in it, and those in which nothing has changed all that their twins had.
@compute @workgroup_size(64)
fn take(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x;
    if ((nodes[e].state & BUILT) == 0u) { return; }
    let n = nodes[e];
    if (n.level < E.first && reached(n.at, n.level)) {
        let at = hull_from(F) + 2u * e;
        let eighths = reached_eighths(n.at, n.level);
        let solid = known_solid(vec2u(table[at], table[at + 1u]), eighths);
        table[at] = solid.x;
        table[at + 1u] = solid.y;
        // And for good, whatever its children are now: they will be let go and made again. It was never written down where nobody wanted children just then, nor where they changed places, and whoever flew off from a
        // pit and came back found a cube of nothing in its wall.
        nodes[e].state = n.state | (eighths << 8u);
    }
    if ((n.spare & PENDING) == 0u) { return; }
    if ((n.spare & SHARED) != 0u) {
        let t = n.spare & INDEX;
        let was = nodes[t];
        nodes[e].state = was.state; nodes[e].kids = was.kids; nodes[e].field = was.field; nodes[e].slide = was.slide; nodes[e].kin = was.kin; nodes[e].born = was.born;
        pages[e] = pages[t];
        pages[e].owner = (pages[t].owner & ~OWNER_NODE) | n.parent;
        atomicStore(&sight[e], atomicLoad(&sight[t]));
        for (var k = 0u; k * CHUNK < pages[t].count; k++) {
            let chunk = table[chunks_from(F) + t * PER_PAGE + k];
            table[chunks_from(F) + e * PER_PAGE + k] = chunk;
            table[chunk] = e;
        }
        table[hull_from(F) + 2u * e] = table[hull_from(F) + 2u * t];
        table[hull_from(F) + 2u * e + 1u] = table[hull_from(F) + 2u * t + 1u];
        for (var o = 0u; o < PRINTS; o++) { table[prints_from(F) + PRINTS * e + o] = table[prints_from(F) + PRINTS * t + o]; }
        if (was.kids != NONE) {
            for (var o = 0u; o < 8u; o++) {
                let kid = was.kids * 8u + o;
                nodes[kid].parent = e;
                pages[kid].owner = (pages[kid].owner & ~OWNER_NODE) | e;
            }
        }
    } else { nodes[e].born = -10.0; }
    nodes[e].spare = 0u;
    if ((e & 7u) == 0u && (nodes[n.parent].spare & HAS_NEXT) != 0u) { nodes[n.parent].kids = e >> 3u; }
}
// Then the rooms of those that go are free.
@compute @workgroup_size(64)
fn bury(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x;
    if ((nodes[e].state & BUILT) == 0u) { return; }
    let n = nodes[e];
    if ((n.spare & (HAS_NEXT | AWAITS)) != 0u) { nodes[e].spare = 0u; return; }
    if ((n.spare & (DOOMED | GIVEN)) == 0u) { return; }
    if ((n.spare & DOOMED) != 0u) {
        if (n.field != NONE) { give_back(atomicAdd(&control.fields, 1), families(), n.field); }
        let chunks = (pages[e].count + CHUNK - 1u) / CHUNK;
        for (var k = 0u; k < chunks; k++) { give_back(atomicAdd(&control.chunks, 1), families() + fields(), table[chunks_from(F) + e * PER_PAGE + k]); }
    }
    pages[e].count = 0u;
    pages[e].owner = 0u;
    nodes[e] = Node(n.at, n.level, NONE, NONE, NONE, 0u, 0.0, 1.0, 0u, 0u);
    if ((e & 7u) == 0u) { give_back(atomicAdd(&control.families, 1), 0u, e >> 3u); }
}
// And every brick knows its children again.
@compute @workgroup_size(64)
fn kin_anew(@builtin(global_invocation_id) id: vec3u) {
    let first = id.x * 8u;
    if ((nodes[first].state & BUILT) == 0u) { return; }
    let parent = nodes[first].parent;
    if (parent == NONE) { return; }
    var kin = 0u;
    for (var o = 0u; o < 8u; o++) {
        let n = nodes[first + o];
        kin |= (select(0u, 1u, (n.state & OPEN) != 0u) | select(0u, 256u, n.kids != NONE) | select(0u, 65536u, (n.state & LONE) != 0u)) << o;       // no marks are left by now
    }
    nodes[parent].kin = kin;
}
