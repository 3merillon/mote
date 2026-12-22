//! uses field forest stones
// WHY: makes a brick's field from its parent's. Cubic B-spline refinement is exact: without the detail
// the child holds the very same surface, which is why no seam or step can open between two levels.

override LIST_BASE : u32 = 0u;

@group(0) @binding(0) var<storage, read> lists : array<List>;          // each with its job
@group(0) @binding(1) var<storage, read_write> field : array<u32>;      // halves, two to a word
@group(0) @binding(2) var<uniform> F : Frame;

// Mountains, and how rocky it is, at the corners of the brick. Where the brick is small beside their waves that
// is enough for all points between: asking at each of them took twice as long as all the rest.
var<workgroup> corners : array<vec2f, 8>;
var<workgroup> kinds : array<vec4f, 8>;        // of the rock, and its long folds: only where ledges are cut
var<workgroup> made : array<f32, 256>;         // the weights, for the even points to write in pairs
// One workgroup makes the whole brick: the 11 x 11 x 11 parent weights needed are loaded once into shared memory,
// then subdivided along X into 19 x 11 x 11 (`bufX`), and along Y and Z when each weight is made (15.4 KB total).
var<workgroup> src : array<f32, 1331>;
var<workgroup> bufX : array<f32, 2299>;
// Of the stones on the list, a bit each: those that become ground here, and those the beds are kept off. Asked once for the
// brick: for each weight, the way through the whole list took a third of this pass.
var<workgroup> joining : array<atomic<u32>, 2>;     // by their place from the front
var<workgroup> in_beds : array<atomic<u32>, 3>;     // by their turn: from the front, then from the back
// The slopes of the detail's waves, at the 5 x 5 x 5 points of its lattice that a brick meets. Its waves are 8 cells long.
var<workgroup> waves : array<u32, 125>;
const RELIEF_SMOOTH = 10u;      // a brick is 4 km wide, the shortest wave 33
const FOLD_BITS = ROOT_BITS + 6u;       // as in emit.wgsl
const ROCK_SMOOTH = 22u;        // a brick is a metre wide, the shortest wave 8

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    // The bricks' jobs and lists come first, then those of the bricks that are split.
    let list = LIST_BASE + group.x;
    let job = lists[list].job;
    if (job.level >= RELIEF_SMOOTH && l < 8u) {
        let spot = Spot(corner_of(job.at + vec3i(vec3u(l & 1u, (l >> 1u) & 1u, l >> 2u)), job.level), vec3f(0.0));
        let relief = relief_at(spot);
        corners[l] = vec2f(relief, 0.0);
        if (job.level >= ROCK_SMOOTH) { corners[l].y = rockiness(spot, relief); }
        if (ledge_level(job.level) >= 0) { kinds[l] = vec4f(rock_kind(spot), folds(spot, FOLD_BITS - job.level, 99u)); }
    }
    if (l < 125u) { waves[l] = slope_of(job.at * 2 + vec3i(vec3u(l % 5u, (l / 5u) % 5u, l / 25u)) - 1, 200u + job.level); }
    let near = lists[list].near;
    if (l < near + lists[list].far) {
        let s = lists[list].stones[select(ROOM_ - 1u - (l - near), l, l < near)];
        if (l < near && s.size + SWALLOWED == job.level) { atomicOr(&joining[l >> 5u], 1u << (l & 31u)); }
        let gap = s.at - clamp(s.at, vec3f(-1.0), vec3f(17.0));
        let most = s.bound + 4.01;
        if (s.size + SWALLOWED < job.level && dot(gap, gap) < most * most) { atomicOr(&in_beds[l >> 5u], 1u << (l & 31u)); }
    }
    if (job.source != NONE) {
        let half_ = vec3u(job.octant & 1u, (job.octant >> 1u) & 1u, job.octant >> 2u) * 8u;
        let src_base = job.source * STRIDE;
        for (var p = l; p < 1331u; p += 256u) {
            let lx = p % 11u;
            let ly = (p / 11u) % 11u;
            let lz = p / 121u;
            let o = src_base + (half_.x + lx) + SIDE * ((half_.y + ly) + SIDE * (half_.z + lz));
            src[p] = half_at(field[o >> 1u], o);
        }
    }
    workgroupBarrier();
    if (job.source != NONE) {
        for (var p = l; p < 2299u; p += 256u) {
            let ux = p % SIDE;
            let ly = (p / SIDE) % 11u;
            let lz = p / (SIDE * 11u);
            let row = (lz * 11u + ly) * 11u;
            let k = ux >> 1u;
            if ((ux & 1u) == 0u) {
                bufX[p] = 0.5 * (src[row + k] + src[row + k + 1u]);
            } else {
                bufX[p] = 0.125 * (src[row + k] + src[row + k + 2u]) + 0.75 * src[row + k + 1u];
            }
        }
    }
    workgroupBarrier();
    for (var base_i = 0u; base_i < STRIDE; base_i += 256u) {
        let index = base_i + l;
        var value = 0.0;
        if (index < WEIGHTS) { value = weight(index, list, job); }
        made[l] = value;
        workgroupBarrier();
        // Two weights to a word, which is all a card without 16-bit floats can write: each even point writes its own
        // and the next one's. The second half of a brick's last word is padding.
        if ((l & 1u) == 0u && index < STRIDE) {
            field[job.target_ * WORDS + (index >> 1u)] = pack2x16float(vec2f(nearest_half(made[l]), nearest_half(made[l + 1u])));
        }
        workgroupBarrier();
    }
}

// The octave a level adds, at lattice point i of a brick, before its steepness: `noise` (field.wgsl) with the slopes kept in
// `waves`, which are the same for all of a brick's weights. The same sums.
fn wave_at(i: vec3i) -> f32 {
    let f = vec3f(i & vec3i(7)) / 8.0;
    let w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    let c = vec3u((i >> vec3u(3u)) + 1);
    let first = c.x + 5u * (c.y + 5u * c.z);
    var v : array<f32, 4>;
    for (var k = 0u; k < 4u; k++) {
        let o = vec3f(0.0, f32(k & 1u), f32(k >> 1u));
        let at = first + 5u * (k & 1u) + 25u * (k >> 1u);
        v[k] = mix(along_slope(waves[at], f - o), along_slope(waves[at + 1u], f - o - vec3f(1.0, 0.0, 0.0)), w.x);
    }
    return mix(mix(v[0], v[1], w.y), mix(v[2], v[3], w.y), w.z);
}

fn sub_y(ux: u32, uy: u32, lz: u32) -> f32 {
    let ky = uy >> 1u;
    let base_yz = ux + SIDE * (ky + 11u * lz);
    if ((uy & 1u) == 0u) { return 0.5 * (bufX[base_yz] + bufX[base_yz + SIDE]); }
    return 0.125 * (bufX[base_yz] + bufX[base_yz + 2u * SIDE]) + 0.75 * bufX[base_yz + SIDE];
}

fn weight(index: u32, list: u32, job: Job) -> f32 {
    let ux = index % SIDE;
    let uy = (index / SIDE) % SIDE;
    let uz = index / (SIDE * SIDE);
    let i = vec3i(vec3u(ux, uy, uz)) - 1;

    var value : f32;
    if (job.source == NONE) {
        // Weights that give back the round shape itself, not its mean over a cell of 262 km: that lies 3.6 km lower.
        let g = vec3f(job.at * CELLS + i) * ROOT_CELL;
        let c = vec2f(ROOT_CELL, 0.0);
        let around = base_height(g + c.xyy) + base_height(g - c.xyy) + base_height(g + c.yxy) + base_height(g - c.yxy)
            + base_height(g + c.yyx) + base_height(g - c.yyx);
        value = (2.0 * base_height(g) - around / 6.0) / ROOT_CELL;
    } else {
        // Even lattice points (`u` odd) sit on a parent's point: 1 6 1 over 8. Odd ones (`u` even) between two: 1 1 over 2.
        let kz = uz >> 1u;
        var sum = 0.0;
        if ((uz & 1u) == 0u) {
            sum = 0.5 * (sub_y(ux, uy, kz) + sub_y(ux, uy, kz + 1u));
        } else {
            sum = 0.125 * (sub_y(ux, uy, kz) + sub_y(ux, uy, kz + 2u)) + 0.75 * sub_y(ux, uy, kz + 1u);
        }
        // Far from the surface no detail will ever matter.
        let near_ = abs(sum) < 4.0 || job.level < 14u;
        let f = vec3f(i) / 16.0;
        var land = vec2f(0.0);
        var high = 0.0;
        if (job.level >= RELIEF_SMOOTH) {
            land = mix(mix(mix(corners[0], corners[1], f.x), mix(corners[2], corners[3], f.x), f.y),
                mix(mix(corners[4], corners[5], f.x), mix(corners[6], corners[7], f.x), f.y), f.z);
        }
        if (job.level < ROCK_SMOOTH) {      // a cell is a whole number of steps here
            let spot = Spot(corner_of(job.at, job.level) + i * (1 << (ROOT_BITS - 4u - job.level)), vec3f(0.0));
            if (job.level < RELIEF_SMOOTH) { land.x = relief_at(spot); }
            if (job.level < 14u) { high = altitude(spot) - sum * 2.0 * cell_size(job.level); }
            else if (near_) { land.y = rockiness(spot, land.x); }
        }
        value = sum * 2.0;
        if (near_) { value += octave(wave_at(i), steepness(job.level, land.x, land.y, high)); }     // the child's cells are half as long
        let k = ledge_level(job.level);
        if (k >= 0 && near_) {
            let kind = mix(mix(mix(kinds[0], kinds[1], f.x), mix(kinds[2], kinds[3], f.x), f.y),
                mix(mix(kinds[4], kinds[5], f.x), mix(kinds[6], kinds[7], f.x), f.y), f.z);
            // Stones came from elsewhere: the beds of the hill do not go on in them. Those the ground has swallowed are
            // ground by now, so they must be asked for.
            var apart = 1.0;
            for (var word = 0u; word < 3u; word++) {
                for (var bits = atomicLoad(&in_beds[word]); bits != 0u; bits &= bits - 1u) {
                    let j = 32u * word + firstTrailingBit(bits);
                    let s = lists[list].stones[select(ROOM_ - 1u - (j - lists[list].near), j, j < lists[list].near)];
                    let off = vec3f(i) - s.at;
                    let most = s.bound + 4.0;
                    if (dot(off, off) < most * most) { apart = min(apart, smoothstep(1.0, 3.5, stone_at(s, vec3f(i)).w)); }
                }
            }
            if (kind.x * apart > 0.0) {
                let spot = Spot(corner_of(job.at, job.level), vec3f(i) * cell_size(job.level));
                let bent = kind.w + folds(spot, 0u, FOLD_BITS - job.level);
                // Wind and water work on steep rock in the mountains. Under moss the beds lie as they were.
                value -= ledge(spot, altitude(spot) - value * cell_size(job.level), bent, kind.xyz, u32(k)) * mix(0.15, 1.0, land.x) * apart;
            }
        }
        if (job.level == LIFTED) { value -= lift(land.x) / cell_size(LIFTED); }
        // The stones that have grown large enough become ground.
        for (var word = 0u; word < 2u; word++) {
            for (var bits = atomicLoad(&joining[word]); bits != 0u; bits &= bits - 1u) {
                let k = 32u * word + firstTrailingBit(bits);
                let off = vec3f(i) - lists[list].stones[k].at;
                let most = stone_within(lists[list].stones[k].bound, value);
                if (most > 0.0 && dot(off, off) < most * most) { value = min(value, stone_at(lists[list].stones[k], vec3f(i)).w); }
            }
        }
    }
    return clamp(value, -60.0, 60.0);
}
