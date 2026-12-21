//! uses field forest stones
// WHY: makes a brick's field from its parent's. Cubic B-spline refinement is exact: without the detail
// the child holds the very same surface, which is why no seam or step can open between two levels.

override FOR_SPLITS : bool = false;

@group(0) @binding(0) var<storage, read> lists : array<List>;          // each with its job
@group(0) @binding(1) var<storage, read_write> field : array<u32>;      // halves, two to a word
@group(0) @binding(2) var<uniform> F : Frame;

var<workgroup> made : array<f32, 256>;         // the weights, for the even points to write in pairs

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let index = group.x * 256u + l;
    // The bricks' jobs and lists come first, then those of the bricks that are split.
    let list = select(group.y, MOST_KIDS + group.y, FOR_SPLITS);
    let job = lists[list].job;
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
        if (EARTHLIKE && job.level==2u) {
            let h = cell_size(job.level);
            let s = Spot(corner_of(job.at,job.level),vec3f(i)*h);
            value -= continents(s)/h;
        }
        if (job.level == LIFTED) {
            let s = Spot(corner_of(job.at,job.level),vec3f(i)*cell_size(job.level));
            value = landmarks(s,value-lift(land.x)/cell_size(LIFTED),cell_size(LIFTED));
        }
        if (EARTHLIKE && job.level>=6u && job.level<=16u && near_) {
            let h = cell_size(job.level);
            let s = Spot(corner_of(job.at,job.level),vec3f(i)*h);
            value = shelf_at(s,value,h);
        }
        if (EARTHLIKE && (job.level == 14u || job.level == 23u) && near_) {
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
