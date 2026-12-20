//! uses field forest stones
// WHY: makes a brick's field from its parent's. Cubic B-spline refinement is exact: without the detail
// the child holds the very same surface, which is why no seam or step can open between two levels.

override FOR_SPLITS : bool = false;

@group(0) @binding(0) var<storage, read> lists : array<List>;          // each with its job
@group(0) @binding(1) var<storage, read_write> field : array<u32>;      // halves, two to a word
@group(0) @binding(2) var<uniform> F : Frame;

// Mountains, and how rocky it is, at the corners of the brick. Where the brick is small beside their waves that
// is enough for all points between: asking at each of them took twice as long as all the rest.
var<workgroup> corners : array<vec2f, 8>;
var<workgroup> kinds : array<vec4f, 8>;        // of the rock, and its long folds: only where ledges are cut
var<workgroup> made : array<f32, 256>;         // the weights, for the even points to write in pairs
const RELIEF_SMOOTH = 10u;      // a brick is 4 km wide, the shortest wave 33
const FOLD_BITS = ROOT_BITS + 6u;       // as in emit.wgsl
const ROCK_SMOOTH = 22u;        // a brick is a metre wide, the shortest wave 8

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let index = group.x * 256u + l;
    // The bricks' jobs and lists come first, then those of the bricks that are split.
    let list = select(group.y, MOST_KIDS + group.y, FOR_SPLITS);
    let job = lists[list].job;
    if (job.level >= RELIEF_SMOOTH && l < 8u) {
        let spot = Spot(corner_of(job.at + vec3i(vec3u(l & 1u, (l >> 1u) & 1u, l >> 2u)), job.level), vec3f(0.0));
        let relief = relief_at(spot);
        corners[l] = vec2f(relief, 0.0);
        if (job.level >= ROCK_SMOOTH) { corners[l].y = rockiness(spot, relief); }
        if (ledge_level(job.level) >= 0) { kinds[l] = vec4f(rock_kind(spot), folds(spot, FOLD_BITS - job.level, 99u)); }
    }
    workgroupBarrier();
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
        var sum = 0.0;
        for (var z = 0; z < 3 - odd.z; z++) {
            let wz = select(select(1.0, 6.0, z == 1) / 8.0, 0.5, odd.z == 1);
            for (var y = 0; y < 3 - odd.y; y++) {
                let wy = select(select(1.0, 6.0, y == 1) / 8.0, 0.5, odd.y == 1);
                for (var x = 0; x < 3 - odd.x; x++) {
                    let wx = select(select(1.0, 6.0, x == 1) / 8.0, 0.5, odd.x == 1);
                    let tap = vec3u(j + vec3i(x, y, z));
                    let o = job.source * STRIDE + tap.x + SIDE * (tap.y + SIDE * tap.z);
                    sum += wx * wy * wz * half_at(field[o >> 1u], o);
                }
            }
        }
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
            if (job.level >= 14u) { land.y = rockiness(spot, land.x); } else { high = altitude(spot) - sum * 2.0 * cell_size(job.level); }
        }
        // Far from the surface no detail will ever matter.
        let near_ = abs(sum) < 4.0 || job.level < 14u;
        value = sum * 2.0;
        if (near_) { value += detail(job.level, job.at, i, steepness(job.level, land.x, land.y, high)); }     // the child's cells are half as long
        let k = ledge_level(job.level);
        if (k >= 0 && near_) {
            let kind = mix(mix(mix(kinds[0], kinds[1], f.x), mix(kinds[2], kinds[3], f.x), f.y),
                mix(mix(kinds[4], kinds[5], f.x), mix(kinds[6], kinds[7], f.x), f.y), f.z);
            // Stones came from elsewhere: the beds of the hill do not go on in them. Those the ground has swallowed are
            // ground by now, so they must be asked for.
            var apart = 1.0;
            for (var j = 0u; j < lists[list].near + lists[list].far; j++) {
                let s = lists[list].stones[select(ROOM_ - 1u - (j - lists[list].near), j, j < lists[list].near)];
                if (s.size + SWALLOWED >= job.level) { continue; }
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
        if (job.level == LIFTED) { value -= lift(land.x) / cell_size(LIFTED); }
        // The stones that have grown large enough become ground.
        for (var k = 0u; k < lists[list].near; k++) {
            let s = lists[list].stones[k];
            if (s.size + SWALLOWED == job.level) { value = min(value, stone_at(s, vec3f(i)).w); }
        }
    }
    return clamp(value, -60.0, 60.0);
}
