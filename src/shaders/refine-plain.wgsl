//! uses field forest stones refine-core
// WHY: ultra-light specialization of `refine.wgsl` for plain fine bricks (level >= SMOOTH, no rock ledges, no joining stones),
// which represent ~80% of bricks in flight. Eliminating `line[3648]` (14.6 KB), `aside[960]` (3.8 KB), `beds`, `kinds`,
// `rough_row`, and `stone_at` cuts workgroup shared memory by 5.8x (22.8 KiB -> 3.9 KiB) and streams directly to `field`
// with a single f16 quantization (bit-for-bit identical to `refine.wgsl`).

override LIST_BASE   : u32  = 0u;
override ORDER_INDEX : u32  = 3u;       // in plans.orders: 3 kids, 9 splits, 12 again
override HALVES      : bool = false;
override KEEP_LAND   : bool = false;

@group(0) @binding(0) var<storage, read> lists : array<List>;
@group(0) @binding(1) var<storage, read_write> field : array<u32>;
@group(0) @binding(2) var<storage, read> plans : array<u32>;
@group(0) @binding(3) var<storage, read_write> made : array<Made>;
@group(0) @binding(4) var<storage, read_write> plain_q : RefineQueue;
@group(0) @binding(5) var<storage, read_write> full_q : RefineQueue;
@group(0) @binding(6) var<storage, read> queue_in : RefineQueueRead;
@group(0) @binding(7) var<uniform> F : Frame;

// Routes each brick into either `plain_q` (3.9 KiB shared-mem fast kernel) or `full_q` (`refine.wgsl`).
@compute @workgroup_size(64)
fn route(@builtin(global_invocation_id) id: vec3u) {
    let total = plans[ORDER_INDEX];
    if (id.x >= total) { return; }
    let list = LIST_BASE + id.x;
    let job = lists[list].job;
    var plain = job.source != NONE && job.level >= SMOOTH && ledge_level(job.level) < 0;
    if (plain) {
        let near = lists[list].near;
        for (var i = 0u; i < near; i++) {
            if (lists[list].stones[i].size + SWALLOWED == job.level) { plain = false; break; }
        }
    }
    // Ground with a shape of its own goes through the full one. Cracked rock may lie nearly anywhere, so where the corners say for
    // certain that there is none the brick is plain: with that left out, all fine ground of the visitor's world took the slow way.
    if (plain && EARTHLIKE) {
        if (!WITH_WIND && job.level == 23u) { plain = false; }      // `shores_row` draws the ripples of the dunes there
        let special = specials_of(job);
        if (special != 0u) { plain = plain && job.level >= PATCH_SMOOTH && left_here(job, special) == 0u; }
    }
    let step = select(1u, 2u, HALVES);
    let shift = select(0u, 1u, HALVES);
    if (plain) {
        let slot = atomicAdd(&plain_q.x, step) >> shift;
        plain_q.list[slot] = list;
    } else {
        let slot = atomicAdd(&full_q.x, step) >> shift;
        full_q.list[slot] = list;
    }
}

// `still_special` (refine.wgsl), before anything of the brick has been worked out.
fn left_here(job: Job, special: u32) -> u32 {
    if ((special & ~(MAY_LAVA | MAY_CRACK)) != 0u) { return special; }
    var least = vec2f(9.0);
    var most = vec2f(-9.0);
    for (var c = 0u; c < 8u; c++) {
        let spot = Spot(corner_of(job.at + vec3i(vec3u(c & 1u, (c >> 1u) & 1u, c >> 2u)), job.level), vec3f(0.0));
        var v = vec2f(patch_at(spot), 1.0);
        if ((special & MAY_CRACK) != 0u) {
            let relief = relief_of(spot, vec3f(noise_in(spot, WIDE[0].x, WIDE[0].y), noise_in(spot, WIDE[1].x, WIDE[1].y), noise_in(spot, WIDE[2].x, WIDE[2].y)));
            v.y = rockiness_of(vec2f(noise_in(spot, WIDE[9].x, WIDE[9].y), noise_in(spot, WIDE[10].x, WIDE[10].y)), relief);
        }
        least = min(least, v);
        most = max(most, v);
    }
    return left_of(job, special, least, most);
}

// Workgroup memory for `main`: 3.9 KiB (HALVES=false) / 4.6 KiB (HALVES=true) vs 22.8 KiB in `refine.wgsl`.
var<workgroup> src : array<u32, 726>;
var<workgroup> meets : atomic<u32>;
var<workgroup> wide : array<f32, 174>;
var<workgroup> corners : array<vec2f, 8>;
var<workgroup> waves : array<u32, 75>;          // only wave 0 (detail) and waves 1..2 (rockiness)
var<workgroup> seam : array<f32, 183>;          // HALVES=true only: 1 boundary weight per row (732 B vs 14.6 KB)

fn parents_in(o: u32, share: vec3f, odd: u32) -> vec2f {
    var r = share.x * unpack2x16float(src[o]) + share.y * unpack2x16float(src[o + 6u]);
    if (odd == 1u) { r += share.z * unpack2x16float(src[o + 12u]); }
    return r;
}
fn parents_at(two: u32, yz: vec2u) -> vec2f {
    let odd = yz & vec2u(1u);
    let first = two + 6u * ((yz.x >> 1u) + 11u * (yz.y >> 1u));
    let share = select(vec3f(0.5, 0.5, 0.0), vec3f(0.125, 0.75, 0.125), odd.x == 1u);
    let deep = select(vec3f(0.5, 0.5, 0.0), vec3f(0.125, 0.75, 0.125), odd.y == 1u);
    var r = deep.x * parents_in(first, share, odd.x) + deep.y * parents_in(first + 66u, share, odd.x);
    if (odd.y == 1u) { r += deep.z * parents_in(first + 132u, share, odd.x); }
    return r;
}
fn parents_begin(yz: vec2u) -> vec4f { return vec4f(parents_at(0u, yz), parents_at(1u, yz)); }
fn parent_step(p: ptr<function, vec4f>, x: u32, yz: vec2u) -> f32 {
    if (x > 0u && (x & 3u) == 0u) { *p = vec4f((*p).zw, parents_at((x >> 2u) + 1u, yz)); }
    let q = select((*p).xyz, (*p).yzw, (x & 2u) != 0u);
    return select(q.x + q.y, 0.25 * (q.x + q.z) + 1.5 * q.y, (x & 1u) == 1u);
}

struct Own { ways : vec4u, t : vec2f, run : Run }
fn own_begin(yz: vec2u) -> Own {
    let i = yz + 7u;
    let o = (i.x >> 3u) + 5u * (i.y >> 3u);
    return Own(vec4u(waves[o], waves[o + 1u], waves[o + 5u], waves[o + 6u]), vec2f(i & vec2u(7u)) / 8.0, Run(vec2f(0.0), vec2f(0.0)));
}
fn own_step(own: ptr<function, Own>, x: u32) {
    if (x != 0u && (x & 7u) != 1u) { return; }
    let ways = (*own).ways >> vec4u(6u * ((x + 7u) >> 3u));
    (*own).run = Run(across(ways & vec4u(63u), (*own).t), across((ways >> vec4u(6u)) & vec4u(63u), (*own).t));
}
fn own_at(own: Own, x: u32) -> f32 { return between(own.run, f32((x + 7u) & 7u) / 8.0); }

fn kept_run(wave: u32, c: u32, from_: vec3i, steps: i32, yz: vec2u) -> Run {
    let whole = cell_in(from_, RUNS[wave].x, RUNS[wave].y).at.yz;
    let here = cell_in(from_ + vec3i(0, vec2i(yz) * steps), RUNS[wave].x, RUNS[wave].y);
    let o = 25u * wave + dot(vec2u(here.at.yz - whole), vec2u(1u, 5u));
    let ways = vec4u(waves[o], waves[o + 1u], waves[o + 5u], waves[o + 6u]) >> vec4u(6u * c);
    return Run(across(ways & vec4u(63u), here.t.yz), across((ways >> vec4u(6u)) & vec4u(63u), here.t.yz));
}

fn rock_of_0() -> u32 {
    var bedded = 0.0;
    var least = vec2f(1e9);
    var most = vec2f(-1e9);
    for (var c = 0u; c < 8u; c++) {
        let kind = kind_of(vec4f(wide[40u + c], wide[48u + c], wide[56u + c], wide[64u + c]));
        bedded = max(bedded, kind.x);
        least = min(least, kind.yz);
        most = max(most, kind.yz);
    }
    let zone = fault_zone(0u) + 0.25 * (most - least);
    let clear = (least > zone) | (most < -zone);
    return select(0u, 1u, bedded > 0.0) | select(2u, 0u, all(clear)) | (u32(2.0 * slipped(wide[56], wide[64])) << 8u);
}
fn deep_of_plain(job: Job) -> f32 {
    let value = clamp(2.0 * unpack2x16float(src[362]).y, -8.0, 8.0);
    var d = altitude(Spot(middle_of(job), vec3f(0.0))) - value * cell_size(job.level) + slipped(wide[168], wide[169]);
    for (var j = 0u; j < 4u; j++) { d += FOLDS[j].y * wide[170u + j]; }
    return d;
}

fn emit_plain_row(job: Job, origin: vec3i, row: u32, busy: bool, rocky: bool, turn: u32, held: ptr<function, f32>, l: u32) {
    let yz = vec2u(row % SIDE, row / SIDE);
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
        let f = (vec2f(yz) - 1.0) / 16.0;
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
                var land = mix(land_a, land_b, (f32(x) - 1.0) / 16.0);
                if (rocky) { land.y = rockiness_of(vec2f(between(rock_a, t.x), between(rock_b, t.y)), land.x); }
                value += octave(own_at(own, x), steepness(job.level, land.x, land.y, 0.0));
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
}

@compute @workgroup_size(GROUP)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let list = queue_in.list[select(group.x, group.x >> 1u, HALVES)];
    let job = lists[list].job;
    let origin = corner_of(job.at, job.level);
    // Load parent weights and test `meets` FIRST so `!busy` bricks skip all wide/waves/corner noise.
    let half_ = vec3u(job.octant & 1u, (job.octant >> 1u) & 1u, job.octant >> 2u) * 8u;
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
        // Compute only the `wide` waves actually used: KEEP_LAND needs all 174 (filtering out skipped tones),
        // whereas !KEEP_LAND needs only relief (0..23) and rockiness (72..87, when level >= ROCK_SMOOTH).
        if (l < 174u) {
            var want = need_land;
            let wave_id = l >> 3u;
            if (!need_land) {
                want = wave_id < 3u || (!rocky && (wave_id == 9u || wave_id == 10u));
            } else if (l >= 120u && l < 168u) {
                want = WIDE[wave_id].x >= land_from(job.level);
            }
            if (want) {
                var at = corner_of(job.at + vec3i(vec3u(l & 1u, (l >> 1u) & 1u, (l >> 2u) & 1u)), job.level);
                var wave = wave_id;
                if (l >= 168u) {
                    at = middle_of(job);
                    wave = l - select(159u, 161u, l < 170u);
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
            let spot = Spot(corner_of(job.at + vec3i(vec3u(l & 1u, (l >> 1u) & 1u, l >> 2u)), job.level), vec3f(0.0));
            let relief = relief_of(spot, vec3f(wide[l], wide[8u + l], wide[16u + l]));
            corners[l] = vec2f(relief, select(0.0, rockiness_of(vec2f(wide[72u + l], wide[80u + l]), relief), !rocky || need_land));
            if (need_land) {
                let kind = kind_of(vec4f(wide[40u + l], wide[48u + l], wide[56u + l], wide[64u + l]));
                let least = land_from(job.level);
                var tone = 0.0;
                for (var j = 0u; j < 6u; j++) { if (WIDE[15u + j].x >= least) { tone += wide[120u + 8u * j + l]; } }
                var fold = 0.0;
                for (var j = 0u; j < 4u; j++) { if (u32(FOLDS[j].x) >= folds_from(job.level)) { fold += FOLDS[j].y * wide[88u + 8u * j + l]; } }
                let rocky_sum = select(0.0, wide[72u + l], WIDE[9].x >= least) + 0.4 * select(0.0, wide[80u + l], WIDE[10].x >= least);
                made[list].lands[l] = vec4f(relief, arid_of(spot, vec2f(wide[24u + l], wide[32u + l])), tone, fold);
                made[list].kinds[l] = vec4f(kind, rocky_sum);
                if (EARTHLIKE && job.level >= PATCH_SMOOTH) { made[list].patches[l] = patch_at(spot); }
            }
        }
        if (need_land && l == 97u) {
            made[list].rock = rock_of_0();
            made[list].deep = deep_of_plain(job);
        }
    }
    workgroupBarrier();

    var held = 0.0;
    if (HALVES) {
        let above = HALF * (group.x & 1u);
        let row = above + l;
        let mine = l < HALF && row < ROWS;
        if (mine) { emit_plain_row(job, origin, row, busy, rocky, 0u, &held, l); }
        workgroupBarrier();
        if (mine && (row & 1u) == 0u) {
            let next0 = select(0.0, seam[l + 1u], row + 1u < ROWS);
            field[job.target_ * WORDS + (row * SIDE + 18u) / 2u] = pack2x16float(vec2f(held, next0));
        }
        return;
    }
    if (l > ROWS / 2u) { return; }
    for (var turn = 0u; turn < 2u; turn++) {
        let row = 2u * l + turn;
        if (row == ROWS) { field[job.target_ * WORDS + WORDS - 1u] = pack2x16float(vec2f(held, 0.0)); break; }
        emit_plain_row(job, origin, row, busy, rocky, turn, &held, l);
    }
}
