//! uses field forest stones
// WHY: makes a brick's field from its parent's. Cubic B-spline refinement is exact: without the detail
// the child holds the very same surface, which is why no seam or step can open between two levels.

override FOR_SPLITS : bool = false;

@group(0) @binding(0) var<storage, read> lists : array<List>;          // each with its job
@group(0) @binding(1) var<storage, read_write> field : array<u32>;      // halves, two to a word
@group(0) @binding(2) var<uniform> F : Frame;

var<workgroup> made : array<f32, 256>;         // the weights, for the even points to write in pairs
// Basalt workgroups of level 20..25 span at most 256 column cells: precompute their centres and height offsets once.
var<workgroup> tile_grid : array<vec4f, 256>;
var<workgroup> wg_patches : array<f32, 8>;
var<workgroup> wg_tile : vec4i;                // lo_home.xy, span.x, span.y
var<workgroup> wg_mode : i32;                  // 0 general, 1 skip, 2 cached columns, 3 level 26
var<workgroup> wg_base_home : vec2i;
var<workgroup> wg_g0 : vec2f;
var<workgroup> wg_sx : vec2f;
var<workgroup> wg_sy : vec2f;
var<workgroup> wg_sz : vec2f;

fn prepare_columns(l: u32, group_x: u32, list: u32, job: Job) {
    if (job.level <= FIRST_RELIEF || job.level > LAST_RELIEF) {
        if (l == 0u) { wg_mode = 0; }
        return;
    }
    if (job.level >= PATCH_SMOOTH && l < 8u) { wg_patches[l] = lists[list].patches[l]; }
    if (l == 0u) {
        let h = cell_size(job.level);
        let corner = corner_of(job.at, job.level);
        let up_b = normalize(metres(Spot(corner, vec3f(8.0 * h))));
        let d_b = up_b - SITE_BASALT;
        var mode = 0;
        if (dot(d_b, d_b) < 0.94 * REGION.x) {
            var skip = false;
            if (job.level >= PATCH_SMOOTH) {
                let v = lists[list].patches;
                let p_min = min(min(min(v[0], v[1]), min(v[2], v[3])), min(min(v[4], v[5]), min(v[6], v[7])));
                let p_max = max(max(max(v[0], v[1]), max(v[2], v[3])), max(max(v[4], v[5]), max(v[6], v[7])));
                let p_hi = p_max + 0.25 * (p_max - p_min);
                if (job.level > 25u) {
                    mode = select(3, 1, outcrop_at(p_hi) <= 0.05);
                    skip = true;
                } else if (outcrop_at(p_hi) <= -COLUMN_STEP) {
                    mode = 1;
                    skip = true;
                }
            }
            if (!skip && job.level <= 25u) {
                let idx0 = group_x * 256u;
                let idx1 = min(WEIGHTS - 1u, idx0 + 255u);
                let iz0 = f32(i32(idx0 / (SIDE * SIDE)) - 1);
                let iz1 = f32(i32(idx1 / (SIDE * SIDE)) - 1);
                let iy0 = select(-1.0, f32(i32((idx0 / SIDE) % SIDE) - 1), iz0 == iz1);
                let iy1 = select(17.0, f32(i32((idx1 / SIDE) % SIDE) - 1), iz0 == iz1);
                let f0 = flat_at(Spot(corner, vec3f(0.0)), AXES_BASALT);
                let size = f32(1u << COLUMN_BITS) * STEP;
                let inv = h / (1024.0 * size);
                let sx = vec2f(f32(AXES_BASALT[0].x), f32(AXES_BASALT[1].x)) * inv;
                let sy = vec2f(f32(AXES_BASALT[0].y), f32(AXES_BASALT[1].y)) * inv;
                let sz = vec2f(f32(AXES_BASALT[0].z), f32(AXES_BASALT[1].z)) * inv;
                let g0 = (vec2f(f0.at & vec2i((1 << COLUMN_BITS) - 1)) * STEP + f0.rest) / size;
                let g_min = g0 + min(-sx, 17.0 * sx) + min(iy0 * sy, iy1 * sy) + min(iz0 * sz, iz1 * sz);
                let g_max = g0 + max(-sx, 17.0 * sx) + max(iy0 * sy, iy1 * sy) + max(iz0 * sz, iz1 * sz);
                let lo = vec2i(floor(g_min - vec2f(1e-3))) - vec2i(1);
                let hi = vec2i(floor(g_max + vec2f(1e-3))) + vec2i(1);
                let span = hi - lo + vec2i(1);
                if (span.x * span.y <= 256) {
                    wg_base_home = f0.at >> vec2u(COLUMN_BITS);
                    wg_g0 = g0; wg_sx = sx; wg_sy = sy; wg_sz = sz;
                    wg_tile = vec4i(lo.x, lo.y, span.x, span.y);
                    mode = 2;
                }
            }
        }
        wg_mode = mode;
    }
}

fn cached_columns(i: vec3i, level: u32, patch_: f32) -> vec2f {
    if (outcrop_at(patch_) <= -COLUMN_STEP) { return vec2f(0.0, 1.0); }
    let h = cell_size(level);
    let soft = vec2f(0.55 * h, 1.1 * h);
    let size = f32(1u << COLUMN_BITS) * STEP;
    let gp = wg_g0 + f32(i.x) * wg_sx + f32(i.y) * wg_sy + f32(i.z) * wg_sz;
    let home = vec2i(floor(gp)) - wg_tile.xy;
    let span_x = u32(wg_tile.z);
    var least = 99.0;
    var best = 0u;
    var there = vec2f(0.0);
    var best_off = 0.0;
    for (var dy = -1; dy <= 1; dy++) {
        let row = span_x * u32(home.y + dy);
        for (var dx = -1; dx <= 1; dx++) {
            let idx = u32(home.x + dx) + row;
            let t = tile_grid[idx];
            let way = t.xy - gp;
            let d = dot(way, way);
            if (d < least) { least = d; best = idx; there = way; best_off = t.z; }
        }
    }
    let bias = clamp(outcrop_at(patch_), -0.35, 0.16);
    var sum = vec2f(clamp(bias + best_off, 0.0, COLUMN_MOST));
    var total = vec2f(1.0);
    var edge = 9.0;
    let cut_w = 4.51 * soft.y;
    let need_e = max(max(0.075 + soft.y, 0.040 + 2.0 * soft.y), cut_w);
    let need2 = need_e * need_e;
    for (var dy = -1; dy <= 1; dy++) {
        let row = span_x * u32(home.y + dy);
        for (var dx = -1; dx <= 1; dx++) {
            let idx = u32(home.x + dx) + row;
            if (idx == best) { continue; }
            let t = tile_grid[idx];
            let way = t.xy - gp;
            let de = size * 0.5 * (dot(way, way) - least);
            let diff = way - there;
            let dist2 = max(dot(diff, diff), 0.0025);
            if (de * de >= need2 * dist2) { continue; }
            let e = de / sqrt(dist2);
            edge = min(edge, e);
            if (e < cut_w) {
                let w = max(exp(-e / soft) - FAINT, vec2f(0.0)) / (1.0 - FAINT);
                if (w.y > 0.0) {
                    sum += w * clamp(bias + t.z, 0.0, COLUMN_MOST);
                    total += w;
                }
            }
        }
    }
    let high = column_height(Tiles(sum / total, edge, 0u), soft);
    let plain = mix(1.0, 0.45, smoothstep(0.0, 0.05, high.x));
    return vec2f(clamp((high.x - high.y) / h, -MOST_ADDED, MOST_ADDED), plain);
}

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let index = group.x * 256u + l;
    // The bricks' jobs and lists come first, then those of the bricks that are split.
    let list = select(group.y, MOST_KIDS + group.y, FOR_SPLITS);
    let job = lists[list].job;
    if (WITH_COLUMNS && EARTHLIKE) {
        prepare_columns(l, group.x, list, job);
        if (workgroupUniformLoad(&wg_mode) == 2) {
            let span_x = u32(wg_tile.z);
            let total_t = span_x * u32(wg_tile.w);
            if (l < total_t) {
                let gx = i32(l % span_x);
                let gy = i32(l / span_x);
                let rel = wg_tile.xy + vec2i(gx, gy);
                let c = wg_base_home + rel;
                let h_t = tile_hash(c, COLUMN * 910u);
                let centre = vec2f(rel) + vec2f(0.25 + 0.5 * f32(c.y & 1), 0.5) + 0.56 * (vec2f(f32(h_t & 0xffffu), f32(h_t >> 16u)) / 65536.0 - 0.5);
                tile_grid[l] = vec4f(centre, tile_offset(c, h_t, COLUMN * 910u, COLUMN_STEP), 0.0);
            }
            workgroupBarrier();
        }
    }
    var value = 0.0;
    if (index < WEIGHTS) { value = weight(index, list, job); }
    made[l] = value;
    workgroupBarrier();
    // Two weights to a word, which is all a card without 16-bit floats can write: each even point writes its own
    // and the next one's. The second half of a brick's last word is padding.
    if ((l & 1u) == 0u && index < STRIDE) {
        field[job.target_ * WORDS + (index >> 1u)] = pack2x16float(vec2f(nearest_half(made[l]), nearest_half(made[l + 1u])));
    }
}

// Visit the same taps in the same order. A row fits in two words even when it starts
// on the second half. At the far edge the unused third value can be the padding.
fn add_row(sum: f32, o: u32, first: f32, middle: f32, y: f32, z: f32) -> f32 {
    let v = three_at(field[o >> 1u], field[(o >> 1u) + 1u], o);
    let edge = first * y * z;
    var r = sum + edge * v.x;
    r += middle * y * z * v.y;
    if (first == 0.125) { r += edge * v.z; }
    return r;
}

fn add_layer(sum: f32, o: u32, first: vec3f, middle: vec3f, z: f32) -> f32 {
    var r = add_row(sum, o, first.x, middle.x, first.y, z);
    r = add_row(r, o + SIDE, first.x, middle.x, middle.y, z);
    if (first.y == 0.125) { r = add_row(r, o + 2u * SIDE, first.x, middle.x, first.y, z); }
    return r;
}

fn weight(index: u32, list: u32, job: Job) -> f32 {
    let i = vec3i(vec3u(index % SIDE, (index / SIDE) % SIDE, index / (SIDE * SIDE))) - 1;

    var value : f32;
    if (job.source == NONE) {
        // Weights that give back the round shape itself, not its mean over a cell of 262 km: that lies 3.6 km lower.
        let g = vec3f(job.at * CELLS + i) * ROOT_CELL;
        let c = vec2f(ROOT_CELL, 0.0);
        let around = base_height(g + c.xyy) + base_height(g - c.xyy) + base_height(g + c.yxy) + base_height(g - c.yxy)
            + base_height(g + c.yyx) + base_height(g - c.yyx);
        value = (2.0 * base_height(g) - around / 6.0) / ROOT_CELL;
    } else {
        // Even points sit on a parent's point: 1 6 1 over 8. Odd ones between two: 1 1 over 2.
        let half_ = vec3i(vec3u(job.octant & 1u, (job.octant >> 1u) & 1u, job.octant >> 2u)) * 8;
        let odd = i & vec3i(1);
        let j = half_ + (i >> vec3u(1u)) + odd;      // array index of the first tap: lattice point - 1 + 1
        let base = job.source * STRIDE + u32(j.x) + SIDE * (u32(j.y) + SIDE * u32(j.z));
        let first = select(vec3f(0.125), vec3f(0.5), odd == vec3i(1));
        let middle = select(vec3f(0.75), vec3f(0.5), odd == vec3i(1));
        var sum = add_layer(0.0, base, first, middle, first.z);
        sum = add_layer(sum, base + SIDE * SIDE, first, middle, middle.z);
        if (odd.z == 0) { sum = add_layer(sum, base + 2u * SIDE * SIDE, first, middle, first.z); }
        // Far from the surface no detail will ever matter.
        let near_ = abs(sum) < 4.0 || job.level < 14u;
        let f = vec3f(i) / 16.0;
        var land = vec2f(0.0);
        var high = 0.0;
        if (job.level >= RELIEF_SMOOTH && near_) {
            let corners = lists[list].corners;
            land = mix(mix(mix(corners[0], corners[1], f.x), mix(corners[2], corners[3], f.x), f.y),
                mix(mix(corners[4], corners[5], f.x), mix(corners[6], corners[7], f.x), f.y), f.z);
        }
        if (job.level < ROCK_SMOOTH && near_) {      // a cell is a whole number of steps here
            let spot = Spot(corner_of(job.at, job.level) + i * (1 << (ROOT_BITS - 4u - job.level)), vec3f(0.0));
            if (job.level < RELIEF_SMOOTH) { land.x = relief_at(spot); }
            if (job.level >= 14u) { land.y = rockiness(spot, land.x); } else { high = altitude(spot) - sum * 2.0 * cell_size(job.level); }
        }
        value = sum * 2.0;
        if (MAPPED) {
            let h = cell_size(job.level);
            value = earth_ground(Spot(corner_of(job.at,job.level),vec3f(i)*h),value,job.level,h);
        }
        if (near_) {
            var fine = detail(job.level, job.at, i, steepness(job.level, land.x, land.y, high));
            if (job.level >= 20u) {
                let p = bay_local(Spot(corner_of(job.at,job.level),vec3f(i)*cell_size(job.level)));
                var cover = sand_cover(p);
                if (cover > 0.0) {
                    // Leave exposed stone alone, even when it has become part of the field.
                    for (var j = 0u; j < lists[list].far; j++) {
                        let s = lists[list].stones[ROOM_ - 1u - j];
                        let off = vec3f(i) - s.at;
                        let most = s.bound + 4.0;
                        if (dot(off,off)<most*most) { cover *= smoothstep(1.0,3.5,stone_at(s,vec3f(i)).w); }
                    }
                    fine = sand_detail(p,job.level,fine,cover);
                }
            }
            if (EARTHLIKE && job.level >= FIRST_RELIEF && job.level <= LAST_RELIEF && abs(value) < 3.5) {
                let mode = select(0, wg_mode, WITH_COLUMNS);
                if (mode != 1) {
                    var patch_ = 0.0;
                    if (job.level >= PATCH_SMOOTH) {
                        if (WITH_COLUMNS && mode >= 2) {
                            patch_ = mix(mix(mix(wg_patches[0], wg_patches[1], f.x), mix(wg_patches[2], wg_patches[3], f.x), f.y),
                                mix(mix(wg_patches[4], wg_patches[5], f.x), mix(wg_patches[6], wg_patches[7], f.x), f.y), f.z);
                        } else {
                            let v = lists[list].patches;
                            patch_ = mix(mix(mix(v[0], v[1], f.x), mix(v[2], v[3], f.x), f.y), mix(mix(v[4], v[5], f.x), mix(v[6], v[7], f.x), f.y), f.z);
                        }
                    } else {
                        patch_ = patch_at(Spot(corner_of(job.at,job.level),vec3f(i)*cell_size(job.level)));
                    }
                    var made : vec2f;
                    if (WITH_COLUMNS && mode == 2) {
                        made = cached_columns(i, job.level, patch_);
                    } else if (WITH_COLUMNS && mode == 3) {
                        made = vec2f(0.0, select(1.0, 0.5, outcrop_at(patch_) > 0.05));
                    } else {
                        let spot = Spot(corner_of(job.at,job.level),vec3f(i)*cell_size(job.level));
                        made = ground_relief(spot,job.level,land.y,patch_,value);
                    }
                    if (made.x != 0.0 || made.y != 1.0) {
                        // It is the ground's, and stops at the foot of the stones that have become part of it.
                        var apart = 1.0;
                        for (var j = 0u; j < lists[list].far; j++) {
                            let s = lists[list].stones[ROOM_ - 1u - j];
                            let off = vec3f(i) - s.at;
                            let most = s.bound + 3.0;
                            if (dot(off, off) < most * most) { apart = min(apart, smoothstep(0.3, 2.0, stone_at(s, vec3f(i)).w)); }
                        }
                        fine = fine * mix(1.0, made.y, apart) - made.x * apart;
                    }
                }
            }
            value += fine;
        }
        let k = ledge_level(job.level);
        if (k >= 0 && near_) {
            let kinds = lists[list].kinds;
            let kind = mix(mix(mix(kinds[0], kinds[1], f.x), mix(kinds[2], kinds[3], f.x), f.y),
                mix(mix(kinds[4], kinds[5], f.x), mix(kinds[6], kinds[7], f.x), f.y), f.z);
            // Beds do not run through stones swallowed at earlier levels. Gather
            // keeps precisely those stones at the far end of the list.
            var apart = 1.0;
            for (var j = 0u; j < lists[list].far; j++) {
                let s = lists[list].stones[ROOM_ - 1u - j];
                let off = vec3f(i) - s.at;
                let most = s.bound + 4.0;
                if (dot(off, off) < most * most) { apart = min(apart, smoothstep(1.0, 3.5, stone_at(s, vec3f(i)).w)); }
            }
            if (kind.x * apart > 0.0) {
                let spot = Spot(corner_of(job.at, job.level), vec3f(i) * cell_size(job.level));
                let bent = kind.w + folds(spot, 0u, FOLD_BITS - job.level);
                // Wind and water work on steep rock in the mountains. Under moss the beds lie as they were.
                value -= ledge(spot, altitude(spot) - value * cell_size(job.level), bent, kind.xyz, u32(k)) * mix(0.15, 1.0, land.x) * apart;
            }
        }
        if (EARTHLIKE && !MAPPED && job.level==2u) {
            let h = cell_size(job.level);
            let s = Spot(corner_of(job.at,job.level),vec3f(i)*h);
            value -= continents(s)/h;
        }
        if (job.level == LIFTED) {
            let s = Spot(corner_of(job.at,job.level),vec3f(i)*cell_size(job.level));
            value = landmarks(s,value-lift(land.x)/cell_size(LIFTED),cell_size(LIFTED));
        }
        if (EARTHLIKE && job.level>=select(6u,8u,MAPPED) && job.level<=16u && near_) {
            let h = cell_size(job.level);
            let s = Spot(corner_of(job.at,job.level),vec3f(i)*h);
            value = shelf_at(s,value,h);
        }
        if (EARTHLIKE && (job.level == 14u || (job.level == 23u && !WITH_WIND)) && near_) {
            let s = Spot(corner_of(job.at,job.level),vec3f(i)*cell_size(job.level));
            let sand = region(normalize(metres(s)),SITE_DUNES);
            if (sand>0.0) {
                if (job.level==14u) { value -= 0.43*sand*dune_wave(s); }
                else {
                    let local = vec3f(s.at & vec3i(255))*STEP+s.rest;
                    let phase = dot(local,vec3f(6,3,0))*6.2831853+2.1*noise_in(s,9u,991u);
                    value -= 0.23*sand*sin(phase);
                }
            }
        }
        // The stones that have grown large enough become ground.
        for (var k = lists[list].swallow; k < lists[list].near; k++) {
            let s = lists[list].stones[k];
            if (s.size + SWALLOWED == job.level) { value = min(value, stone_at(s, vec3f(i)).w); }
        }
    }
    return clamp(value, -60.0, 60.0);
}
