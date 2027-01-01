//! uses field edits forest stones rock-levels blocks pans sand gravel refine-queue refine-core refine-more
// WHY: ultra-light specialization of `refine.wgsl` for plain fine bricks (level >= SMOOTH, no rock ledges, no stones that join it or break),
// which on moist low land are most of them; where rock breaks or sand and gravel lie it gives them back (refine-more.wgsl). Eliminating `line[3648]` (14.6 KB), `aside[960]` (3.8 KB), `beds`, `kinds`,
// `rough_row`, and `stone_at` cuts workgroup shared memory by 6.2x (24.6 KiB -> 3.9 KiB) and streams directly to `field`
// with a single f16 quantization (bit-for-bit identical to `refine.wgsl`).

override LIST_PART   : u32  = 0u;       // `lists_from`, forest.wgsl
override ORDER_INDEX : u32  = 3u;       // in plans.orders: 3 kids, 9 splits, 12 again
override HALVES      : bool = false;
override KEEP_LAND   : bool = false;

@group(0) @binding(0) var<storage, read> lists : array<List>;
@group(0) @binding(1) var<storage, read_write> field : array<u32>;
@group(0) @binding(2) var<storage, read> plans : array<u32>;
@group(0) @binding(3) var<storage, read_write> made : array<Made>;
@group(0) @binding(4) var<storage, read_write> plain_q : RefineQueue;
@group(0) @binding(5) var<storage, read_write> full_q : array<atomic<u32>>;     // one for each program of refine.wgsl: `queue_from`
@group(0) @binding(6) var<storage, read> queue_in : RefineQueueRead;
@group(0) @binding(7) var<uniform> F : Frame;
@group(0) @binding(8) var<uniform> RULE : RockRule;

// Routes each brick into either `plain_q` (3.9 KiB shared-mem fast kernel) or `full_q` (`refine.wgsl`), by its level, its stones and what the land is in its middle (refine-more.wgsl).
@compute @workgroup_size(64)
fn route(@builtin(global_invocation_id) id: vec3u) {
    let total = plans[ORDER_INDEX];
    if (id.x >= total) { return; }
    let list = lists_from(LIST_PART, arrayLength(&lists)) + id.x;
    let job = lists[list].job;
    var plain = job.source != NONE && job.level >= SMOOTH && ledge_level(job.level) < 0 && lists[list].role == 0u;
    if (plain) {
        let near = lists[list].near;
        for (var i = 0u; i < near; i++) {
            if (lists[list].stones[i].size + SWALLOWED == job.level) { plain = false; break; }
        }
        if (block_level(job.level) >= 0) {
            for (var i = 0u; i < lists[list].far; i++) {
                if (breaks_too(lists[list].stones[ROOM_ - 1u - i].size, job.level, 0u)) { plain = false; break; }
            }
        }
        if (plain) { plain = !more_around(job); }
    }
    let groups = select(1u, 2u, HALVES);
    let entry = list | select(0u, TWO_GROUPS, HALVES);
    if (plain) {
        let slot = atomicAdd(&plain_q.x, groups);
        plain_q.list[slot] = entry;
        if (HALVES) { plain_q.list[slot + 1u] = entry | OTHER_HALF; }
    } else {
        hand_on(job.level, entry);
        if (HALVES) { hand_on(job.level, entry | OTHER_HALF); }
    }
}
fn hand_on(level: u32, entry: u32) {
    let part = part_of(level);
    atomicStore(&full_q[queue_from(part, arrayLength(&full_q)) + atomicAdd(&full_q[4u * part], 1u)], entry);
}
var<workgroup> gives_back : atomic<u32>;        // the brick, or this half of it, needs more than is done here: refine-more.wgsl. `ASKS`: at a corner or a weight it does, if soil lies nowhere deep over it; `EXPOSED`: so at one corner at least
const ASKS = 1u;
const EXPOSED = 2u;

// Workgroup memory for `main`: 3.9 KiB (HALVES=false) / 4.6 KiB (HALVES=true) vs 24.6 KiB in `refine.wgsl`.
var<workgroup> src : array<u32, 726>;
var<workgroup> meets : atomic<u32>;
var<workgroup> wide : array<f32, 190>;          // as in refine.wgsl
var<workgroup> corners : array<vec2f, 8>;
var<workgroup> waves : array<u32, 75>;          // only wave 0 (detail) and waves 1..2 (rockiness)
var<workgroup> seam : array<f32, 183>;          // HALVES=true only: 1 boundary weight per row (732 B vs 14.6 KB)

fn emit_plain_row(job: Job, origin: vec3i, row: u32, busy: bool, rocky: bool, turn: u32, held: ptr<function, f32>, l: u32) -> bool {
    let yz = vec2u(row % SIDE, row / SIDE);
    var more = false;
    var p = parents_begin(yz);
    var land_a = vec2f(0.0);
    var land_b = vec2f(0.0);
    var own = Own(vec4u(0u), vec2f(0.0), Run(vec2f(0.0), vec2f(0.0)));
    var steps = 0;
    var from_ = vec3i(0);
    var begin = vec2f(0.0);
    var cell = vec2f(-1.0);
    var rock_a = Run(vec2f(0.0), vec2f(0.0));
    var rock_b = rock_a;
    let long = vec2f(4096.0, 2048.0);
    let shift = fract(vec2f(91.0, 92.0) * 0.618);
    if (busy) {
        let f = on_side(yz);
        land_a = mix(mix(corners[0], corners[2], f.x), mix(corners[4], corners[6], f.x), f.y);
        land_b = mix(mix(corners[1], corners[3], f.x), mix(corners[5], corners[7], f.x), f.y);
        own = own_begin(yz);
        if (rocky) {
            steps = 1 << (ROOT_BITS - 4u - min(job.level, 26u));
            from_ = origin - steps;
            begin = vec2f(from_.xx & (vec2i(long) - 1)) / long;
        }
    }
    let base_out = job.target_ * WORDS;
    let row_off = row * SIDE;
    for (var x = 0u; x < SIDE; x++) {
        var value = parent_step(&p, x, yz);
        if (busy) {
            own_step(&own, x);
            var t = vec2f(0.0);
            if (rocky) {
                let way = begin + f32(x) * f32(steps) / long;
                let g = fract(way) + shift;
                let here = floor(way) + floor(g);
                if (any(here != cell)) {
                    let c = vec2u(here - floor(begin + shift));
                    rock_a = kept_run(1u, c.x, from_, steps, yz);
                    rock_b = kept_run(2u, c.y, from_, steps, yz);
                    cell = here;
                }
                t = fract(g);
            }
            if (abs(value) < 2.0 * NEAR) {
                var land = mix(land_a, land_b, between_corners(x));
                if (rocky) {
                    land.y = rockiness_of(vec2f(between(rock_a, t.x), between(rock_b, t.y)), land.x);
                    more = more || more_here(job.level, land);
                }
                var detail = octave(own_at(own, x), steepness(job.level, land.x, land.y, 0.0));
//! tree-begin
                let wood = fine_bark(origin,x,yz,job.level);
                detail = detail*wood.y + wood.x;
//! tree-end
                value += detail;
            }
        }
        let v = nearest_half(clamp(value, -60.0, 60.0));
        if (HALVES) {
            let odd_row = (row & 1u) == 1u;
            if (odd_row) {
                if (x == 0u) { seam[l] = v; }
                else if ((x & 1u) == 1u) { *held = v; }
                else { field[base_out + (row_off + x - 1u) / 2u] = pack2x16float(vec2f(*held, v)); }
            } else {
                if ((x & 1u) == 0u) { *held = v; }
                else { field[base_out + (row_off + x - 1u) / 2u] = pack2x16float(vec2f(*held, v)); }
            }
        } else {
            if (((x + turn) & 1u) == 0u) { *held = v; }
            else { field[base_out + (row_off + x) / 2u] = pack2x16float(vec2f(*held, v)); }
        }
    }
    return more;
}

@compute @workgroup_size(GROUP)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let entry = queue_in.list[group.x];
    let list = entry & WHICH_LIST;
    let job = lists[list].job;
    let origin = corner_of(job.at, job.level);
    // Load parent weights and test `meets` FIRST so `!busy` bricks skip all wide/waves/corner noise.
    let half_ = vec3u(job.octant & 1u, (job.octant >> 1u) & 1u, (job.octant >> 2u) & 1u) * 8u;
    let base = job.source * STRIDE;
    var sides_ = 0u;
    for (var p = l; p < 726u; p += GROUP) {
        let o = base + half_.x + 2u * (p % 6u) + SIDE * (half_.y + (p / 6u) % 11u + SIDE * (half_.z + p / 66u));
        let word = field[o >> 1u];
        let two = select(word, (word >> 16u) | (field[(o >> 1u) + 1u] << 16u), (o & 1u) == 1u);
        src[p] = two;
        let v = unpack2x16float(two);
        sides_ |= select(0u, 1u, min(v.x, v.y) < NEAR) | select(0u, 2u, max(v.x, v.y) > -NEAR);
    }
    atomicOr(&meets, sides_);
    workgroupBarrier();

    let busy = atomicLoad(&meets) == 3u;
    let need_land = KEEP_LAND && (busy || lists[list].near > 0u);
    let rocky = busy && job.level < ROCK_SMOOTH;
    if (!busy && !need_land) {
        if (KEEP_LAND && l == 0u) { made[list].rock = 0u; }
    } else {
        // Compute only the `wide` waves actually used: KEEP_LAND needs all 190 (filtering out skipped tones),
        // whereas !KEEP_LAND needs only relief (0..23), how dry it is (24..39) and rockiness (72..87, when level >= ROCK_SMOOTH).
        if (l < 190u) {
            var want = need_land;
            let wave_id = l >> 3u;
            if (!need_land) {
                want = wave_id < 3u || (!rocky && (wave_id == 9u || wave_id == 10u)) || wave_id == 3u || wave_id == 4u;
            } else if (l >= 120u && l < 168u) {
                want = WIDE[wave_id].x >= land_from(job.level);
            }
            if (want) {
                var at = corner_of(job.at + vec3i(vec3u(l & 1u, (l >> 1u) & 1u, (l >> 2u) & 1u)), job.level);
                var wave = wave_id;
                if (l >= 184u) {
                    at = middle_of(job);
                    wave = l - select(175u, 177u, l < 186u);
                }
                wide[l] = noise_in(Spot(at, vec3f(0.0)), WIDE[wave].x, WIDE[wave].y);
            }
        }
        if (busy && (l < 25u || (rocky && l < 75u))) {
            let wave = l / 25u;
            var begin = job.at * 2 - 1;
            var seed = 200u + job.level;
            if (wave > 0u) {
                begin = cell_in(origin - (1 << (ROOT_BITS - 4u - job.level)), RUNS[wave].x, RUNS[wave].y).at;
                seed = RUNS[wave].y;
            }
            let first = begin + vec3i(0, i32(l % 5u), i32((l / 5u) % 5u));
            var row = 0u;
            for (var x = 0u; x < 5u; x++) { row |= slope_of(first + vec3i(i32(x), 0, 0), seed) << (6u * x); }
            waves[l] = row;
        }
    }
    workgroupBarrier();
    if (busy || need_land) {
        if (l < 8u) {
            let relief = relief_of(vec3f(wide[l], wide[8u + l], wide[16u + l]));
            corners[l] = vec2f(relief, select(0.0, rockiness_of(vec2f(wide[72u + l], wide[80u + l]), relief), !rocky || need_land));
            let dry = arid_of(Spot(corner_of(job.at + vec3i(vec3u(l & 1u, (l >> 1u) & 1u, l >> 2u)), job.level), vec3f(0.0)), vec2f(wide[24u + l], wide[32u + l]));
            if (busy) {
                let tilt = tilt_of(faces_at(job, l), normalize(vec3f(corner_of(job.at, job.level))));
                atomicOr(&gives_back, select(0u, ASKS, more_at(job.level, corners[l], dry)) | select(EXPOSED, 0u, closed(relief, dry, tilt)));
            }
            if (need_land) {
                let kind = kind_of(vec4f(wide[40u + l], wide[48u + l], wide[56u + l], wide[64u + l]));
                keep_land(list, job, l, relief, kind);
            }
        }
        if (need_land && l == 97u) {
            made[list].rock = rock_of(0u);
            made[list].deep = deep_of(job);
        }
    }
    workgroupBarrier();

    // Given back already: its rows would only be made for nothing.
    let given = atomicLoad(&gives_back) == (ASKS | EXPOSED);
    var more = false;
    var held = 0.0;
    if (HALVES) {
        let above = HALF * (entry >> 31u);
        let row = above + l;
        let mine = l < HALF && row < ROWS && !given;
        if (mine) { more = emit_plain_row(job, origin, row, busy, rocky, 0u, &held, l); }
        if (more) { atomicOr(&gives_back, ASKS); }
        workgroupBarrier();
        if (mine && (row & 1u) == 0u) {
            let next0 = select(0.0, seam[l + 1u], row + 1u < ROWS);
            field[job.target_ * WORDS + (row * SIDE + 18u) / 2u] = pack2x16float(vec2f(held, next0));
        }
    } else {
        for (var turn = 0u; turn < 2u && l <= ROWS / 2u && !given; turn++) {
            let row = 2u * l + turn;
            if (row == ROWS) { field[job.target_ * WORDS + WORDS - 1u] = pack2x16float(vec2f(held, 0.0)); break; }
            more = emit_plain_row(job, origin, row, busy, rocky, turn, &held, l) || more;
        }
        if (more) { atomicOr(&gives_back, ASKS); }
        workgroupBarrier();
    }
    // What was written of it lies where refine.wgsl writes all of it again before anybody reads it.
    if (l == 0u && atomicLoad(&gives_back) == (ASKS | EXPOSED)) { hand_on(job.level, entry); }
}
