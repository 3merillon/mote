//! uses field forest stones skin
// WHY: turns a brick's field into splats. Every cell the surface passes through gives one splat, pulled
// onto the surface. Normal and colour are worked out here, once, and so is the look of the parent at the same
// spot: a new splat starts out as a piece of its parent and slides from there to itself.
//
// In three steps. `cells` finds the cells of a brick and takes room for their splats. `splats` makes them, 64 at a time: each
// chunk has 64 threads of its own. `page` sums the brick up. In one step it took a sixth longer: the 256 threads of a brick made
// its splats in two rounds, few bricks have enough for the second, and all of them held the room that one splat needs while
// they looked for cells.

// The chunks to fill: which job, which of its chunks (from bit 12), how many splats (from bit 16); and where it lies.
struct Queue { x : atomic<u32>, y : u32, z : u32, count : atomic<u32>, list : array<vec2u> }
struct QueueRead { x : u32, y : u32, z : u32, count : u32, list : array<vec2u> }
const AT_ONCE = 4u;             // chunks a group of `splats` fills

@group(0) @binding(0) var<storage, read> lists : array<List>;          // each brick's job, and the stones that touch it
@group(0) @binding(1) var<storage, read> field : array<u32>;      // halves, two to a word
@group(0) @binding(2) var<storage, read_write> pages : array<Page>;
@group(0) @binding(3) var<storage, read_write> place : array<u32>;     // and the parent's look, from elder_from(F). `cells` leaves each splat's cell in it
@group(0) @binding(4) var<storage, read_write> look : array<vec2u>;
@group(0) @binding(5) var<storage, read_write> table : array<u32>;     // the page of each chunk, the chunks of each page, its solid blocks
@group(0) @binding(6) var<storage, read_write> nodes : array<Node>;
@group(0) @binding(7) var<storage, read_write> control : Control;
@group(0) @binding(8) var<uniform> F : Frame;
@group(0) @binding(9) var<storage, read_write> made : array<Made>;
@group(0) @binding(10) var<storage, read_write> queue : Queue;
@group(0) @binding(10) var<storage, read> turns : QueueRead;           // the same, for `splats`, which is dispatched from it

const POINTS = 17u;
const MOST   = 512u;
const BAND   = 1.35;            // cells: all finer octaves together move the surface at most 0.75 in
const STANDS = 1.75;            // and out, with the stones still to come, which are half as large there
const SINK   = 1.3;             // cells: the hull stays this far below, so it never shows

fn weight(base: u32, c: vec3u) -> f32 { let o = base + c.x + SIDE * (c.y + SIDE * c.z); return half_at(field[o >> 1u], o); }

// Slope and value of the field at p, in cells.
fn sample(base: u32, p: vec3f) -> vec4f {
    let c = min(vec3u(p), vec3u(15u));
    let t = p - vec3f(c);
    let x = spline(t.x); let y = spline(t.y); let z = spline(t.z);
    let dx = spline_slope(t.x); let dy = spline_slope(t.y); let dz = spline_slope(t.z);
    var r = vec4f(0.0);
    for (var k = 0u; k < 4u; k++) {
        for (var j = 0u; j < 4u; j++) {
            let o = base + c.x + SIDE * (c.y + j + SIDE * (c.z + k));
            let word = o >> 1u;
            let row = four_at(field[word], field[word + 1u], field[word + 2u], o);
            let s = dot(row, x);
            r += vec4f(dot(row, dx) * y[j] * z[k], s * dy[j] * z[k], s * y[j] * dz[k], s * y[j] * z[k]);
        }
    }
    return r;
}

// The surface as it is drawn at a level: the ground, or a stone that stands out of it. `on` is that stone. Going through the
// whole list for every point and splat took two fifths of this pass, and most stones lie nowhere near. So only those of
// `some` are asked, the bits of the block that p lies in, and those past the 32nd, of which there are seldom any. The
// others would be passed over here.
struct Surface { field : vec4f, on : i32 }
const STONE_REACH = 3.0;
fn with_stones(list: u32, some: u32, near: u32, ground: vec4f, p: vec3f, level: u32) -> Surface {
    var r = Surface(ground, -1);
    var bits = some;
    var next = 32u;
    while (bits != 0u || next < near) {
        var k = next;
        if (bits != 0u) { k = firstTrailingBit(bits); bits &= bits - 1u; } else { next++; }
        let size = lists[list].stones[k].size;
        if (size > level || size + SWALLOWED <= level) { continue; }
        let off = p - lists[list].stones[k].at;
        let bound = lists[list].stones[k].bound;
        let most = min(bound + STONE_REACH, stone_within(bound, r.field.w));
        if (most <= 0.0 || dot(off, off) > most * most) { continue; }
        let d = stone_at(lists[list].stones[k], p);
        if (d.w < r.field.w) { r = Surface(d, i32(k)); }
    }
    return r;
}
// The bits of the stones that reach a block, or `margin` beyond it.
fn stones_near(list: u32, near: u32, block: vec3u, margin: f32) -> u32 {
    let low = vec3f(block * 4u) - margin;
    let high = vec3f(block * 4u + 4u) + margin;
    var bits = 0u;
    for (var k = 0u; k < min(near, 32u); k++) {
        let at = lists[list].stones[k].at;
        let most = lists[list].stones[k].bound + STONE_REACH + 0.01;       // and a little for rounding
        let gap = at - clamp(at, low, high);
        if (dot(gap, gap) <= most * most) { bits |= 1u << k; }
    }
    return bits;
}
fn block_of(c: vec3u) -> u32 { let b = min(c >> vec3u(2u), vec3u(3u)); return b.x + 4u * (b.y + 4u * b.z); }

// The parent's surface, in cells of the child. Beyond the parent's edge it goes straight on.
fn elder_at(list: u32, some: u32, near: u32, job: Job, p: vec3f) -> Surface {
    let q = vec3f(vec3u(job.octant & 1u, (job.octant >> 1u) & 1u, job.octant >> 2u)) * 16.0 + p;
    let c = clamp(q, vec3f(0.0), vec3f(31.998));
    let v = sample(job.source * STRIDE, c * 0.5);
    return with_stones(list, some, near, vec4f(v.xyz, 2.0 * v.w + dot(v.xyz, q - c)), p, job.level - 1u);
}

// Where a brick is small beside a wave, its corners say enough for all splats between. Levels from LAND_SMOOTH
// are so beside the waves of the land. Of the colour's waves it depends on the level.
const LAND_SMOOTH = 11u;        // a brick is 2 km wide, the shortest wave 33
const FOLD_BITS = ROOT_BITS + 6u;       // a fold must be 64 bricks long: the thinnest layer shows any error
fn land_between(list: u32, spot: Spot, p: vec3f, level: u32) -> Land {
    if (level < LAND_SMOOTH) { return land_at(spot); }
    let f = p / 16.0;
    let v = mix(mix(mix(made[list].lands[0], made[list].lands[1], f.x), mix(made[list].lands[2], made[list].lands[3], f.x), f.y),
        mix(mix(made[list].lands[4], made[list].lands[5], f.x), mix(made[list].lands[6], made[list].lands[7], f.x), f.y), f.z);
    let kind = mix(mix(mix(made[list].kinds[0].xyz, made[list].kinds[1].xyz, f.x), mix(made[list].kinds[2].xyz, made[list].kinds[3].xyz, f.x), f.y),
        mix(mix(made[list].kinds[4].xyz, made[list].kinds[5].xyz, f.x), mix(made[list].kinds[6].xyz, made[list].kinds[7].xyz, f.x), f.y), f.z);
    return Land(v.x, v.y, v.z, v.w, kind, ROOT_BITS + 3u - level, FOLD_BITS - level);
}

// A cell's turn. The coarsest choice of eighth changes fastest, so the first cells in line are spread over
// the whole brick; which eighth comes first is scrambled by the path so far.
fn rank_of(c: vec3u, seed: u32) -> u32 {
    var path = seed;
    var rank = 0u;
    for (var l = 0u; l < 4u; l++) {
        let s = 3u - l;
        let o = ((c.x >> s) & 1u) | (((c.y >> s) & 1u) << 1u) | (((c.z >> s) & 1u) << 2u);
        rank |= (o ^ (hash(path) >> 29u)) << (3u * l);
        path = hash2(path, o + 1u);
    }
    return rank;
}

// The three rows of weights round a corner in one layer, each summed along x.
fn rows_at(base: u32, foot: vec2u, z: u32) -> vec3f {
    var r : vec3f;
    for (var y = 0u; y < 3u; y++) {
        let o = base + foot.x + SIDE * (foot.y + y + SIDE * z);
        let h = three_at(field[o >> 1u], field[(o >> 1u) + 1u], o);
        r[y] = h.x + 4.0 * h.y + h.z;
    }
    return r;
}
// The least and the most of the four corners of a cell in one layer.
fn level_at(foot: vec2u, z: u32) -> vec2f {
    let o = foot.x + POINTS * (foot.y + POINTS * z);
    let v = vec4f(point[o], point[o + 1u], point[o + POINTS], point[o + POINTS + 1u]);
    return vec2f(min(min(v.x, v.y), min(v.z, v.w)), max(max(v.x, v.y), max(v.z, v.w)));
}

var<workgroup> point : array<f32, 4913>;
var<workgroup> mask : array<atomic<u32>, 128>;      // the cells that give a splat, by rank
var<workgroup> eights : array<u32, 16>;             // how many of them in each eight words of it, and before those
var<workgroup> before : array<u32, 16>;
var<workgroup> total : u32;
var<workgroup> chunks : array<u32, 8>;
var<workgroup> octants : atomic<u32>;
var<workgroup> hollow : array<atomic<u32>, 2>;      // a bit for each block of 4 x 4 x 4 cells that is not solid
// For each such block a bit for each of the first 32 stones that the block can meet.
var<workgroup> meeting : array<u32, 64>;

@compute @workgroup_size(256)
fn cells(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let list = group.x;
    let job = lists[list].job;
    let base = job.target_ * STRIDE;
    let seed = corner_hash(job.at, job.level);
    let near = lists[list].near;
    if (l < 64u) {
        let block = vec3u(l & 3u, (l >> 2u) & 3u, l >> 4u);
        meeting[l] = stones_near(list, near, block, 0.0);
        made[list].touching[l] = stones_near(list, near, block, 0.25 + SLIDE);
    }
    workgroupBarrier();

    // The field at the 17 x 17 x 17 corners of the cells. Each thread takes a column of them: going up, a corner shares two of
    // its three layers of weights with the one before. The last 33 columns are shared out, three corners a thread: with a
    // second round of whole columns 223 threads waited as long again.
    for (var turn = 0u; turn < 2u; turn++) {
        var i = l;
        var from_ = 0u;
        var to = POINTS;
        if (turn == 1u) {
            i = 256u + l % 33u;
            from_ = 3u * (l / 33u);
            to = min(from_ + 3u, POINTS);
        }
        if (from_ >= to) { break; }
        let foot = vec2u(i % POINTS, i / POINTS);
        var a = rows_at(base, foot, from_);
        var b = rows_at(base, foot, from_ + 1u);
        for (var z = from_; z < to; z++) {
            let d = rows_at(base, foot, z + 2u);
            let s = a.x + 4.0 * a.y + a.z + 4.0 * b.x + 16.0 * b.y + 4.0 * b.z + d.x + 4.0 * d.y + d.z;
            let c = vec3u(foot, z);
            point[i + POINTS * POINTS * z] = with_stones(list, meeting[block_of(c)], near, vec4f(0.0, 0.0, 0.0, s / 216.0), vec3f(c), job.level).field.w;
            a = b;
            b = d;
        }
    }
    workgroupBarrier();

    // Which cells the surface crosses, a column a thread. What only some cells need is asked after the whole column, one after
    // the other: asked on the way, all 32 columns that run together waited in every cell where one of them had to.
    let foot = vec2u(l & 15u, l >> 4u);
    var crossings = 0u;
    var close = 0u;
    var worth = 0u;
    var air = 0u;
    var under = level_at(foot, 0u);
    for (var z = 0u; z < 16u; z++) {
        let over = level_at(foot, z + 1u);
        let lo = min(under.x, over.x);
        let hi = max(under.y, over.y);
        if (hi >= -SINK) { air |= 1u << (z >> 2u); }
        if (lo < STANDS && hi > -BAND) { worth |= 1u << (z >> 3u); }
        if (lo < 0.0 && hi >= 0.0) { crossings |= 1u << z; }
        else if (lo < 1.0 && hi > -1.0) { close |= 1u << z; }
        under = over;
    }
    // A small stone can look out between the corners. Without those cells it was an arc or a few specks.
    for (; close != 0u; close &= close - 1u) {
        let c = vec3u(foot, firstTrailingBit(close));
        let some = meeting[block_of(c)];
        if (some == 0u && near <= 32u) { continue; }
        let a = level_at(foot, c.z);
        let b = level_at(foot, c.z + 1u);
        let d = with_stones(list, some, near, vec4f(0.0, 0.0, 0.0, 0.5 * (min(a.x, b.x) + max(a.y, b.y))), vec3f(c) + 0.5, job.level);
        if (d.on >= 0 && abs(d.field.w) < 0.45 * dot(abs(d.field.xyz), vec3f(1.0))) { crossings |= close & (~close + 1u); }
    }
    for (var bits = crossings; bits != 0u; bits &= bits - 1u) {
        let rank = rank_of(vec3u(foot, firstTrailingBit(bits)), seed);
        atomicOr(&mask[rank >> 5u], 1u << (rank & 31u));
    }
    let eighth = (foot.x >> 3u) | ((foot.y >> 3u) << 1u);
    if (worth != 0u) { atomicOr(&octants, ((worth & 1u) << eighth) | ((worth >> 1u) << (eighth + 4u))); }
    let block = (foot.x >> 2u) + 4u * (foot.y >> 2u);
    if ((air & 3u) != 0u) { atomicOr(&hollow[0], ((air & 1u) | ((air & 2u) << 15u)) << block); }
    if ((air & 12u) != 0u) { atomicOr(&hollow[1], (((air >> 2u) & 1u) | ((air & 8u) << 13u)) << block); }
    workgroupBarrier();

    if (l < 16u) {
        var sum = 0u;
        for (var k = 0u; k < 8u; k++) { sum += countOneBits(atomicLoad(&mask[8u * l + k])); }
        eights[l] = sum;
    }
    workgroupBarrier();
    if (l < 16u) {
        var sum = 0u;
        for (var k = 0u; k < l; k++) { sum += eights[k]; }
        before[l] = sum;
        if (l == 15u) {
            // Room for the splats. If the store is empty after all, the brick goes without some.
            sum += eights[15];
            let want = i32((min(sum, MOST) + CHUNK - 1u) / CHUNK);
            let top = atomicSub(&control.chunks, want);
            let got = clamp(top, 0, want);
            if (got < want) { atomicAdd(&control.chunks, want - got); }
            let count = min(sum, u32(got) * CHUNK);
            let turn = atomicAdd(&queue.count, u32(got));
            atomicMax(&queue.x, (turn + u32(got) + AT_ONCE - 1u) / AT_ONCE);
            for (var k = 0u; k < u32(got); k++) {
                let chunk = control.stacks[FAMILIES + FIELDS + u32(top) - 1u - k];
                chunks[k] = chunk;
                made[list].chunks[k] = chunk;
                table[chunks_from(F) + job.node * 8u + k] = chunk;
                table[chunk] = job.node;
                queue.list[turn + k] = vec2u(list | (k << 12u) | (min(count - k * CHUNK, CHUNK) << 16u), chunk);
            }
            total = count;
            made[list].count = count;
            table[hull_from(F) + 2u * job.node] = ~atomicLoad(&hollow[0]);     // a bit for each solid block of 4 cells
            table[hull_from(F) + 2u * job.node + 1u] = ~atomicLoad(&hollow[1]);
            nodes[job.node].state = BUILT | (atomicLoad(&octants) << 8u);
        }
    }
    workgroupBarrier();

    // Each cell's place is how many come before it, by rank.
    for (; crossings != 0u; crossings &= crossings - 1u) {
        let cell = vec3u(foot, firstTrailingBit(crossings));
        let rank = rank_of(cell, seed);
        let word = rank >> 5u;
        var i = before[word >> 3u] + countOneBits(atomicLoad(&mask[word]) & ((1u << (rank & 31u)) - 1u));
        for (var k = word & 0x78u; k < word; k++) { i += countOneBits(atomicLoad(&mask[k])); }
        if (i < total) { place[chunks[i / CHUNK] * CHUNK + i % CHUNK] = cell.x | (cell.y << 4u) | (cell.z << 8u); }
    }
}

var<workgroup> leans : array<vec3i, 256>;
var<workgroup> spots : array<vec3i, 256>;

@compute @workgroup_size(256)
fn splats(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) thread: u32) {
    let l = thread % CHUNK;
    let first = thread - l;
    let which = group.x * AT_ONCE + thread / CHUNK;
    let turn = turns.list[which];
    let list = turn.x & 0xfffu;
    let count = select(0u, turn.x >> 16u, which < turns.count);
    if (l < count) {
        let job = lists[list].job;
        let base = job.target_ * STRIDE;
        let h = cell_size(job.level);
        let seed = corner_hash(job.at, job.level);
        let corner = corner_of(job.at, job.level);
        let near = lists[list].near;
        let splat = turn.y * CHUNK + l;
        let id = place[splat];
        let cell = vec3u(id & 15u, (id >> 4u) & 15u, id >> 8u);
        let c = vec3f(cell);
        let some = made[list].touching[block_of(cell)];
        let dice = hash2(seed, id);
        var p = c + 0.1 + 0.8 * vec3f(unit(dice), unit(hash(dice)), unit(hash(dice + 1u)));
        for (var step = 0u; step < 3u; step++) {
            let s = with_stones(list, some, near, sample(base, p), p, job.level).field;
            let pull = s.xyz * (s.w / max(dot(s.xyz, s.xyz), 0.05));
            p = clamp(p - pull, c - 0.25, c + 1.25);
            p = clamp(p, vec3f(0.0), vec3f(15.998));
        }
        let end = with_stones(list, some, near, sample(base, p), p, job.level);
        let n = normalize(end.field.xyz + vec3f(0.0, 1e-5, 0.0));
        // The same spot on the parent: along the parent's normal until the parent's field is zero. All that asks the fields comes
        // before the colours: a thread that holds both at once needs twice the room, and half as many run side by side.
        var slide = 0.0;
        var way = n;
        var on_there = -1;
        if (job.source != NONE) {
            for (var step = 0u; step < 3u; step++) {
                let there = elder_at(list, some, near, job, p + way * slide);
                let turned = normalize(there.field.xyz + vec3f(0.0, 1e-5, 0.0));
                if (step == 0u) { way = turned; }
                slide = clamp(slide - there.field.w / max(dot(there.field.xyz, way), 0.35), -SLIDE, SLIDE);
                way = turned;
                on_there = there.on;
            }
        }
        let q = p + way * slide;
        var bend = 0.0;
        if (end.on >= 0) { bend = stone_bend(lists[list].stones[end.on], p); }
        var elder_bend = bend;
        if (job.source != NONE) {
            elder_bend = 0.0;
            if (on_there >= 0) { elder_bend = stone_bend(lists[list].stones[on_there], q); }
        }

        let spot = Spot(corner, p * h);
        let place_ = place_at(spot, h, land_between(list, spot, p, job.level), select(end.field.w * h, 0.0, end.on >= 0));
        let bare = bare_of(place_, spot, job.level);
        let own = skin(list, place_, 0u, bare.x, p, n, job.level, end.on);
        var packed = vec2u(pack_normal(n, own.rough), pack_colour(own.colour));
        var old = pack_elder(unpack_normal(packed.x), unpack_colour(packed.y), n, own.colour);
        if (job.source != NONE) {
            let look_there = skin(list, place_, 1u, bare.y, q, way, job.level - 1u, on_there);
            old = pack_elder(unpack_normal(packed.x), unpack_colour(packed.y), way, look_there.colour);
            packed.x = pack_normals(n, own.rough, look_there.rough);
            // The way is kept in few bits, so the last step follows it as it was kept.
            way = elder_normal(old, unpack_normal(packed.x));
            let there = elder_at(list, some, near, job, p + way * slide);
            slide = clamp(slide - there.field.w / max(dot(there.field.xyz, way), 0.35), -SLIDE, SLIDE);
        }
        place[splat] = pack_place(p / 16.0, slide);
        look[splat] = vec2u(packed.x, packed.y | pack_bend(bend, elder_bend));
        place[elder_from(F) + splat] = old;
        leans[thread] = vec3i(n * 4096.0);
        spots[thread] = vec3i(p * 256.0);
    }
    workgroupBarrier();
    // Three threads for each of the axes: the normals' sum, and the least and the most of the places.
    if (l < 9u && count > 0u) {
        let k = l % 3u;
        let part = (turn.x >> 12u) & 7u;
        var sum = 0;
        var low = 1 << 20u;
        var high = 0;
        for (var i = 0u; i < count; i++) {
            if (l < 3u) { sum += leans[first + i][k]; }
            else { low = min(low, spots[first + i][k]); high = max(high, spots[first + i][k]); }
        }
        if (l < 3u) { made[list].parts[part].lean[k] = sum; }
        else if (l < 6u) { made[list].parts[part].low[k] = low; }
        else { made[list].parts[part].high[k] = high; }
    }
}

var<workgroup> sums : Part;
var<workgroup> least : atomic<i32>;

@compute @workgroup_size(64)
fn page(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let list = group.x;
    let count = made[list].count;
    let full = (count + CHUNK - 1u) / CHUNK;
    if (l < 3u) {
        var sum = 0;
        var low = 1 << 20u;
        var high = 0;
        for (var k = 0u; k < full; k++) {
            sum += made[list].parts[k].lean[l];
            low = min(low, made[list].parts[k].low[l]);
            high = max(high, made[list].parts[k].high[l]);
        }
        sums.lean[l] = sum;
        sums.low[l] = low;
        sums.high[l] = high;
    }
    if (l == 0u) { atomicStore(&least, 1 << 20u); }
    workgroupBarrier();

    let sum = vec3f(f32(sums.lean[0]), f32(sums.lean[1]), f32(sums.lean[2]));
    let axis = normalize(sum + vec3f(0.0, 1e-3, 0.0));
    var mine = 1 << 20u;
    for (var k = 0u; k * CHUNK + l < count; k++) {
        mine = min(mine, i32(dot(unpack_normal(look[made[list].chunks[k] * CHUNK + l].x), axis) * 65536.0));
    }
    atomicMin(&least, mine);
    workgroupBarrier();

    if (l == 0u) {
        let job = lists[list].job;
        let h = cell_size(job.level);
        let a = vec3f(f32(sums.low[0]), f32(sums.low[1]), f32(sums.low[2])) / 256.0;
        let b = vec3f(f32(sums.high[0]), f32(sums.high[1]), f32(sums.high[2])) / 256.0;
        let close = f32(atomicLoad(&least)) / 65536.0;
        var middle = (a + b) * 0.5;
        var reach = length(b - a) * 0.5 + 1.2 + SLIDE;
        if (count == 0u) { middle = vec3f(8.0); reach = 13.9; }
        pages[job.node] = Page(
            corner_of(job.at, job.level), 16.0 * h,
            middle * h, reach * h,
            axis, select(sqrt(max(0.0, 1.0 - close * close)), 2.0, close <= 0.05 || count == 0u),
            h, count, job.level, sqrt(max(0.0, 1.0 - dot(sum, sum) / pow(4096.0 * f32(max(count, 1u)), 2.0))),
        );
    }
}
