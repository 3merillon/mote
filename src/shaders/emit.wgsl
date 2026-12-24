//! uses field forest stones skin
// WHY: turns a brick's field into splats. Every cell the surface passes through gives one splat, pulled
// onto the surface. Normal and colour are worked out here, once, and so is the look of the parent at the same
// spot: a new splat starts out as a piece of its parent and slides from there to itself.

@group(0) @binding(0) var<storage, read> lists : array<List>;          // each brick's job, and the stones that touch it
@group(0) @binding(1) var<storage, read> field : array<u32>;      // halves, two to a word
@group(0) @binding(2) var<storage, read_write> pages : array<Page>;
@group(0) @binding(3) var<storage, read_write> place : array<Splat>;
@group(0) @binding(4) var<storage, read_write> look : array<u32>;
@group(0) @binding(5) var<storage, read_write> table : array<u32>;     // the page of each chunk, the chunks of each page, its solid blocks
@group(0) @binding(6) var<storage, read_write> nodes : array<Node>;
@group(0) @binding(7) var<storage, read_write> control : Control;
@group(0) @binding(8) var<uniform> F : Frame;

const POINTS = 17u;
const MOST   = 512u;
const BAND   = 1.35;            // cells: all finer octaves together move the surface at most 0.75 in
const STANDS = 1.75;            // and out, with the stones still to come, which are half as large there
const SINK   = 1.3;             // cells: the hull stays this far below, so it never shows

// The same near stones are tested at thousands of points and at both levels.
var<workgroup> stones_here : array<Stone, ROOM_ - ROOM_FAR>;
var<workgroup> own_stones : array<u32, ROOM_ - ROOM_FAR>;
var<workgroup> elder_stones : array<u32, ROOM_ - ROOM_FAR>;
var<workgroup> own_count : u32;
var<workgroup> elder_count : u32;
var<workgroup> point : array<f32, 4913>;
var<workgroup> mask : array<atomic<u32>, 128>;      // the cells that give a splat, by rank
var<workgroup> before : array<u32, 128>;

var<workgroup> total : u32;
var<workgroup> chunks : array<u32, 8>;
var<workgroup> octants : atomic<u32>;
var<workgroup> solid : array<atomic<u32>, 2>;

// The wide waves of the land at the brick's corners: relief, dryness, colour. See `land_between`.
var<workgroup> lands : array<vec4f, 8>;
var<workgroup> kinds : array<vec3f, 8>;
var<workgroup> patches : array<f32, 8>;
var<workgroup> lean : array<atomic<i32>, 3>;
var<workgroup> least : atomic<i32>;
var<workgroup> low : array<atomic<i32>, 3>;
var<workgroup> high : array<atomic<i32>, 3>;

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

// The surface as it is drawn at a level: the ground, or a stone that stands out of it. `on` is that stone.
struct Surface { field : vec4f, on : i32 }
fn with_own(ground: vec4f, p: vec3f, count: u32) -> Surface {
    var r = Surface(ground, -1);
    for (var a = 0u; a < count; a++) {
        let k = own_stones[a];
        let s = stones_here[k];
        let off = p - s.at;
        let most = s.bound + 3.0;
        if (dot(off, off) > most * most) { continue; }
        let d = stone_at(s, p);
        if (d.w < r.field.w) { r = Surface(d, i32(k)); }
    }
    return r;
}
fn with_elder(ground: vec4f, p: vec3f, count: u32) -> Surface {
    var r = Surface(ground, -1);
    for (var a = 0u; a < count; a++) {
        let k = elder_stones[a];
        let s = stones_here[k];
        let off = p - s.at;
        let most = s.bound + 3.0;
        if (dot(off, off) > most * most) { continue; }
        let d = stone_at(s, p);
        if (d.w < r.field.w) { r = Surface(d, i32(k)); }
    }
    return r;
}
// The parent's surface, in cells of the child. Beyond the parent's edge it goes straight on.
fn elder_at(job: Job, p: vec3f, elder_n: u32) -> Surface {
    let q = vec3f(vec3u(job.octant & 1u, (job.octant >> 1u) & 1u, job.octant >> 2u)) * 16.0 + p;
    let c = clamp(q, vec3f(0.0), vec3f(31.998));
    let v = sample(job.source * STRIDE, c * 0.5);
    return with_elder(vec4f(v.xyz, 2.0 * v.w + dot(v.xyz, q - c)), p, elder_n);
}

// Where a brick is small beside a wave, its corners say enough for all splats between. Levels from LAND_SMOOTH
// are so beside the waves of the land. Of the colour's waves it depends on the level.
const LAND_SMOOTH = 11u;        // a brick is 2 km wide, the shortest wave 33
fn land_between(spot: Spot, p: vec3f, level: u32) -> Land {
    if (level < LAND_SMOOTH) { return land_at(spot); }
    let f = p / 16.0;
    let v = mix(mix(mix(lands[0], lands[1], f.x), mix(lands[2], lands[3], f.x), f.y),
        mix(mix(lands[4], lands[5], f.x), mix(lands[6], lands[7], f.x), f.y), f.z);
    let kind = mix(mix(mix(kinds[0], kinds[1], f.x), mix(kinds[2], kinds[3], f.x), f.y),
        mix(mix(kinds[4], kinds[5], f.x), mix(kinds[6], kinds[7], f.x), f.y), f.z);
    var patch_ = NO_PATCH;
    if (EARTHLIKE && level >= PATCH_SMOOTH) {
        patch_ = mix(mix(mix(patches[0], patches[1], f.x), mix(patches[2], patches[3], f.x), f.y),
            mix(mix(patches[4], patches[5], f.x), mix(patches[6], patches[7], f.x), f.y), f.z);
    }
    return Land(v.x, v.y, v.z, v.w, kind, patch_, ROOT_BITS + 3u - level, FOLD_BITS - level);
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

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let job = lists[group.x].job;
    let near_n = lists[group.x].near;
    if (l < near_n) { stones_here[l] = lists[group.x].stones[l]; }
    workgroupBarrier();
    let base = job.target_ * STRIDE;
    let h = cell_size(job.level);
    let seed = corner_hash(job.at, job.level);
    let list = group.x;
    let corner = corner_of(job.at, job.level);
    if (l == 0u) {
        var o = 0u;
        var e = 0u;
        for (var k = 0u; k < near_n; k++) {
            let sz = stones_here[k].size;
            if (sz <= job.level && sz + SWALLOWED > job.level) { own_stones[o] = k; o++; }
            if (job.source != NONE && sz <= job.level - 1u && sz + SWALLOWED > job.level - 1u) { elder_stones[e] = k; e++; }
        }
        own_count = o;
        elder_count = e;
    }
    if (l < 8u && job.level >= LAND_SMOOTH) {
        let spot = Spot(corner_of(job.at + vec3i(vec3u(l & 1u, (l >> 1u) & 1u, l >> 2u)), job.level), vec3f(0.0));
        lands[l] = vec4f(lists[list].corners[l].x, arid_at(spot), wide_tone(spot, ROOT_BITS + 3u - job.level), folds(spot, FOLD_BITS - job.level, 99u));
        if (job.level >= 14u) { kinds[l] = rock_kind(spot); }
        if (EARTHLIKE && job.level >= PATCH_SMOOTH) { patches[l] = lists[list].patches[l]; }
    }

    // The field at the 17 x 17 x 17 corners of the cells.
    for (var i = l; i < 4913u; i += 256u) {
        let c = vec3u(i % POINTS, (i / POINTS) % POINTS, i / (POINTS * POINTS));
        var s = 0.0;
        for (var z = 0u; z < 3u; z++) {
            for (var y = 0u; y < 3u; y++) {
                let o = base + c.x + SIDE * (c.y + y + SIDE * (c.z + z));
                let h = three_at(field[o >> 1u], field[(o >> 1u) + 1u], o);
                s += select(1.0, 4.0, y == 1u) * select(1.0, 4.0, z == 1u) * (h.x + 4.0 * h.y + h.z);
            }
        }
        point[i] = s / 216.0;
    }
    workgroupBarrier();

    // Carve each active stone into only the corners inside its reach, all lanes on one stone at a time.
    let own_n = workgroupUniformLoad(&own_count);
    let elder_n = workgroupUniformLoad(&elder_count);
    for (var a = 0u; a < own_n; a++) {
        let s = stones_here[own_stones[a]];
        let most = s.bound + 3.0;
        let lo_i = max(vec3i(floor(s.at - most)), vec3i(0));
        let hi_i = min(vec3i(ceil(s.at + most)), vec3i(16));
        if (all(lo_i <= hi_i)) {
            let lo_c = vec3u(lo_i);
            let span = vec3u(hi_i - lo_i + 1);
            let vol = span.x * span.y * span.z;
            let most2 = most * most;
            for (var t = l; t < vol; t += 256u) {
                let c = lo_c + vec3u(t % span.x, (t / span.x) % span.y, t / (span.x * span.y));
                let off = vec3f(c) - s.at;
                if (dot(off, off) <= most2) {
                    let idx = c.x + POINTS * (c.y + POINTS * c.z);
                    let d = stone_at(s, vec3f(c)).w;
                    if (d < point[idx]) { point[idx] = d; }
                }
            }
        }
        workgroupBarrier();
    }

    // One lane owns a column of 16 cells. Remember just the crossings in z.
    var hits = 0u;
    for (var i = l; i < 4096u; i += 256u) {
        let c = vec3u(i & 15u, (i >> 4u) & 15u, i >> 8u);
        var lo = 1e9; var hi = -1e9;
        for (var q = 0u; q < 8u; q++) {
            let v = point[c.x + (q & 1u) + POINTS * (c.y + ((q >> 1u) & 1u) + POINTS * (c.z + (q >> 2u)))];
            lo = min(lo, v); hi = max(hi, v);
        }
        if (lo < STANDS && hi > -BAND) { atomicOr(&octants, 1u << ((c.x >> 3u) | ((c.y >> 3u) << 1u) | ((c.z >> 3u) << 2u))); }
        // A small stone can look out between the corners. Without those cells it was an arc or a few specks.
        var crossed = lo < 0.0 && hi >= 0.0;
        if (!crossed && lo < 1.0 && hi > -1.0 && own_n > 0u) {
            let d = with_own(vec4f(0.0, 0.0, 0.0, 0.5 * (lo + hi)), vec3f(c) + 0.5, own_n);
            crossed = d.on >= 0 && abs(d.field.w) < 0.45 * dot(abs(d.field.xyz), vec3f(1.0));
        }
        if (crossed) {
            hits |= 1u << c.z;
            let rank = rank_of(c, seed);
            atomicOr(&mask[rank >> 5u], 1u << (rank & 31u));
        }
    }
    if (l < 64u) {
        let b = vec3u(l & 3u, (l >> 2u) & 3u, l >> 4u) * 4u;
        var top = -1e9;
        for (var q = 0u; q < 125u; q++) {
            top = max(top, point[b.x + q % 5u + POINTS * (b.y + (q / 5u) % 5u + POINTS * (b.z + q / 25u))]);
        }
        if (top < -SINK) { atomicOr(&solid[l >> 5u], 1u << (l & 31u)); }
    }
    workgroupBarrier();

    if (l == 0u) {
        var sum = 0u;
        for (var i = 0u; i < 128u; i++) { before[i] = sum; sum += countOneBits(atomicLoad(&mask[i])); }
        // Room for the splats. If the store is empty after all, the brick goes without some.
        let want = i32((min(sum, MOST) + CHUNK - 1u) / CHUNK);
        let top = atomicSub(&control.chunks, want);
        let got = clamp(top, 0, want);
        if (got < want) { atomicAdd(&control.chunks, want - got); }
        for (var k = 0; k < got; k++) {
            let chunk = control.stacks[FAMILIES + FIELDS + u32(top - 1 - k)];
            chunks[k] = chunk;
            table[chunks_from(F) + job.node * 8u + u32(k)] = chunk;
            table[chunk] = job.node;
        }
        total = min(sum, u32(got) * CHUNK);
        atomicStore(&least, 1 << 20u);
        for (var k = 0u; k < 3u; k++) { atomicStore(&low[k], 1 << 20u); }
    }
    workgroupBarrier();

    // All lanes have finished reading the field. Reuse its first 512 words
    // for the cell numbers in page order. All 4096 numbers are exact in f32.
    while (hits != 0u) {
        let i = l + (firstTrailingBit(hits) << 8u);
        hits &= hits - 1u;
        let c = vec3u(i & 15u, (i >> 4u) & 15u, i >> 8u);
        let rank = rank_of(c, seed);
        let word = atomicLoad(&mask[rank >> 5u]);
        let bit = 1u << (rank & 31u);
        let turn = before[rank >> 5u] + countOneBits(word & (bit - 1u));
        if (turn < MOST) { point[turn] = f32(i); }
    }
    workgroupBarrier();

    let crossed = workgroupUniformLoad(&total);
    let count = min(crossed, MOST);
    // At most two splats per lane. Keep their normals until we know the mean.
    var faces = vec2u(0u);
    for (var i = l; i < count; i += 256u) {
        let id = u32(point[i]);
        let c = vec3f(vec3u(id & 15u, (id >> 4u) & 15u, id >> 8u));
        let dice = hash2(seed, id);
        var p = c + 0.1 + 0.8 * vec3f(unit(dice), unit(hash(dice)), unit(hash(dice + 1u)));
        for (var step = 0u; step < 3u; step++) {
            let s = with_own(sample(base, p), p, own_n).field;
            let pull = s.xyz * (s.w / max(dot(s.xyz, s.xyz), 0.05));
            p = clamp(p - pull, c - 0.25, c + 1.25);
            p = clamp(p, vec3f(0.0), vec3f(15.998));
        }
        let end = with_own(sample(base, p), p, own_n);
        let n = normalize(end.field.xyz + vec3f(0.0, 1e-5, 0.0));
        let facing = pack_normal(n);
        var bends = vec2f(0.0);
        if (end.on >= 0) { bends = vec2f(stone_bend_n(stones_here[end.on], p, end.field.xyz)); }

        // The same spot on the parent: along the parent's normal until the parent's field is zero. Both surfaces are found
        // before either is coloured, so that a thread need not carry all it knows of the place through the search.
        var slide = 0.0;
        var q = p;
        var way = n;
        var ons = vec2i(end.on);
        let last = job.source != NONE;
        if (last) {
            var there : Surface;
            for (var step = 0u; step < 3u; step++) {
                there = elder_at(job, p + way * slide, elder_n);
                let turned = normalize(there.field.xyz + vec3f(0.0, 1e-5, 0.0));
                if (step == 0u) { way = turned; }
                slide = clamp(slide - there.field.w / max(dot(there.field.xyz, way), 0.35), -SLIDE, SLIDE);
                way = turned;
            }
            q = p + way * slide;
            ons.y = there.on;
            bends.y = 0.0;
            if (there.on >= 0) { bends.y = stone_bend(stones_here[there.on], q); }
        }

        let spot = Spot(corner, p * h);
        var terrain = land_between(spot, p, job.level);
        // Under a stone the ground has no colour to work out. Whether it is clay still matters: no grass grows there.
        let here = terrain.patch_;
        let stony = EARTHLIKE && ons.x >= 0 && ons.y >= 0 && here != NO_PATCH;
        if (stony) { terrain.patch_ = COVERED; }
        let place_ = place_at(spot, h, terrain, select(end.field.w * h, 0.0, end.on >= 0));
        let bare = bare_of(place_, spot, job.level);
        // The splat's own look, then its parent's: written out twice, not kept in arrays, which are slow.
        let under = under_at(place_, 0u, bare.x, n, job.level);
        var under_there = under;
        if (last) { under_there = under_at(place_, 1u, bare.y, way, job.level - 1u); }
        let beach = place_.beach;
        let grown = growth_at(place_, vec2f(dot(n,place_.up),dot(way,place_.up)), terrain.arid);
        var clay = select(0.0, place_.coat.cover.x, place_.coat.kind==PLATE);
        if (stony) { clay = clay_at(here, place_.up, place_.elevation); }
        let grows = EARTHLIKE && beach<0.12 && clay<=0.2;
        let own = skin(list, under, p, n, job.level, ons.x);
        var elder = own;
        if (last) { elder = skin(list, under_there, q, way, job.level - 1u, ons.y); }
        var colour = pack_colour(own.colour);
        // Feet leave no print in a stone (`loose_at`).
        if (beach>0.0 || EARTHLIKE) {
            colour = (colour & ~STONE_BIT) | select(0u,STONE_BIT,own.solid);
        }
        let old = pack_elder(unpack_normal(facing), unpack_colour(colour), way, elder.colour);
        if (last) {
            // The way is kept in few bits, so the last step follows the way as it was kept.
            let kept_way = elder_normal(old, unpack_normal(facing));
            let there = elder_at(job, p + kept_way * slide, elder_n);
            slide = clamp(slide - there.field.w / max(dot(there.field.xyz, kept_way), 0.35), -SLIDE, SLIDE);
        }
        let splat = chunks[i / CHUNK] * CHUNK + i % CHUNK;
        place[splat] = Splat(pack_place(p / 16.0, slide), facing | pack_bend(bends.x, bends.y));
        var finish = pack_rough(own.rough, elder.rough);
        // Ordinary soil has roughness 14/15 at both levels. Either
        // nibble below two is unused by terrain (minimum roughness 0.18).
        // Keep the underlying colour for shadows and the density switch.
        if (grows && finish==0xee000000u) { finish = canopy_at(grown, vec2<bool>(own.solid, elder.solid)); }
        look[splat] = colour | finish;
        look[elder_from(F) + splat] = old;
        faces[i >> 8u] = facing;
        for (var k = 0u; k < 3u; k++) {
            atomicAdd(&lean[k], i32(n[k] * 4096.0));
            atomicMin(&low[k], i32(p[k] * 256.0));
            atomicMax(&high[k], i32(p[k] * 256.0));
        }
    }
    workgroupBarrier();

    let sum = vec3f(f32(atomicLoad(&lean[0])), f32(atomicLoad(&lean[1])), f32(atomicLoad(&lean[2])));
    let axis = normalize(sum + vec3f(0.0, 1e-3, 0.0));
    for (var i = l; i < count; i += 256u) { atomicMin(&least, i32(dot(unpack_normal(faces[i >> 8u]), axis) * 65536.0)); }
    workgroupBarrier();

    if (l == 0u) {
        let a = vec3f(f32(atomicLoad(&low[0])), f32(atomicLoad(&low[1])), f32(atomicLoad(&low[2]))) / 256.0;
        let b = vec3f(f32(atomicLoad(&high[0])), f32(atomicLoad(&high[1])), f32(atomicLoad(&high[2]))) / 256.0;
        let close = f32(atomicLoad(&least)) / 65536.0;
        var middle = (a + b) * 0.5;
        var reach = length(b - a) * 0.5 + 1.2 + SLIDE;
        if (count == 0u) { middle = vec3f(8.0); reach = 13.9; }
        pages[job.node] = Page(
            corner, 16.0 * h,
            middle * h, reach * h,
            axis, select(sqrt(max(0.0, 1.0 - close * close)), 2.0, close <= 0.05 || count == 0u),
            h, count, job.level, sqrt(max(0.0, 1.0 - dot(sum, sum) / pow(4096.0 * f32(max(count, 1u)), 2.0))) * relief_told(corner, job.level),
        );
        table[hull_from(F) + 2u * job.node] = atomicLoad(&solid[0]);     // a bit for each solid block of 4 cells
        table[hull_from(F) + 2u * job.node + 1u] = atomicLoad(&solid[1]);
        nodes[job.node].state = BUILT | (atomicLoad(&octants) << 8u);
    }
}
