// WHY: grounds with a shape of their own: basalt columns, jointed rock, cracked clay, wind ripples. Each is a height in
// metres over the smooth ground, worked out from the place alone, so every brick and level that asks finds the same.
//
// A level adds only what its parent could not hold: the height softened to its own cell less the height softened to the
// parent's, and never more than MOST_ADDED of a cell. Over the levels that adds up to the whole. Without the limit a deep
// joint would break through the hull, or leave the bricks its parent made room for. Where it bites, walls come out leaning.
//
// grounds.ts puts the switches in front (WITH_COLUMNS, WITH_CLAY and so on).

const MOST_ADDED = 0.5;         // of a cell
const FIRST_RELIEF = 19u;       // cells of half a metre
const LAST_RELIEF  = 26u;       // of 4 mm

// A place on the plane of two axes given in steps of 1/1024: whole steps of 1/256 m, and metres beyond. The products wrap
// round and come out right, for the sum is never more than the way to the middle of the world.
struct Flat { at : vec2i, rest : vec2f }
fn flat_at(s: Spot, axes: array<vec3i, 2>) -> Flat {
    let hi = s.at >> vec3u(10u);
    let lo = s.at & vec3i(1023);
    let part = vec2f(vec2i(dot(lo, axes[0]), dot(lo, axes[1]))) / 1024.0;
    let whole = floor(part);
    return Flat(vec2i(dot(hi, axes[0]), dot(hi, axes[1])) + vec2i(whole),
        (part - whole) * STEP + vec2f(dot(s.rest, vec3f(axes[0])), dot(s.rest, vec3f(axes[1]))) / 1024.0);
}

// Uneven tiles that fill a plane, near to hexagons: those of basalt columns and of dried mud. Every tile has a height of
// its own, `bias` more or less by up to `step`, and at least 0, where the ground around lies over it.
struct Tiles {
    high : vec2f,       // softened over the two widths asked for, metres
    edge : f32,         // metres to the nearest joint
    id   : u32,
}
fn tile_hash(c: vec2i, seed: u32) -> u32 { return hash((bitcast<u32>(c.x) * 73856093u) ^ (bitcast<u32>(c.y) * 19349663u) ^ seed); }
// Neighbours stand together in steps, and each a little off its step.
fn tile_offset(c: vec2i, h: u32, seed: u32, step: f32) -> f32 {
    let group = hash((bitcast<u32>((c.x + i32(h & 3u)) >> 3u) * 83492791u) ^ (bitcast<u32>((c.y + i32((h >> 2u) & 3u)) >> 2u) * 73856093u) ^ seed);
    let own = f32((h >> 8u) & 0xffffu) / 65536.0;
    return step * (0.62 * (2.0 * unit(group) - 1.0) + 0.38 * (2.0 * own - 1.0));
}
fn tile_height(c: vec2i, h: u32, seed: u32, bias: f32, step: f32, most: f32) -> f32 {
    return clamp(bias + tile_offset(c, h, seed, step), 0.0, most);
}
// The way from a place to the middle of a tile, in tiles. Every other row stands half a tile aside. Worked out twice rather
// than kept: an array that a loop walks through lies in slow memory, and that cost more than all else here.
fn way_to(o: vec2f, h: u32, row: i32, p: vec2f) -> vec2f {
    return o + vec2f(0.25 + 0.5 * f32(row & 1), 0.5) + 0.56 * (vec2f(f32(h & 0xffffu), f32(h >> 16u)) / 65536.0 - 0.5) - p;
}
const FAINT = 0.011;            // a tile that counts for less is not asked how high it is
fn tiles_near(f: Flat, bits: u32, seed: u32, soft: vec2f, bias: f32, step: f32, most: f32) -> Tiles {
    let size = f32(1u << bits) * STEP;
    let g = (vec2f(f.at & vec2i((1 << bits) - 1)) * STEP + f.rest) / size;
    let whole = floor(g);
    let home = (f.at >> vec2u(bits)) + vec2i(whole);
    let p = g - whole;
    var least = 99.0;
    var mine = home;
    var there = vec2f(0.0);
    var mine_h = 0u;
    for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
            let c = home + vec2i(x, y);
            let h = tile_hash(c, seed);
            let way = way_to(vec2f(f32(x), f32(y)), h, c.y, p);
            let d = dot(way, way);
            if (d < least) { least = d; mine = c; there = way; mine_h = h; }
        }
    }
    var r = Tiles(vec2f(0.0), 9.0, mine_h);
    var sum = vec2f(tile_height(mine, r.id, seed, bias, step, most));
    var total = vec2f(1.0);
    let cut_w = 4.51 * soft.y;
    let need_e = max(max(0.075 + soft.y, 0.040 + 2.0 * soft.y), cut_w);
    let need2 = need_e * need_e;
    for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
            let c = home + vec2i(x, y);
            if (all(c == mine)) { continue; }
            let h = tile_hash(c, seed);
            let way = way_to(vec2f(f32(x), f32(y)), h, c.y, p);
            let de = size * 0.5 * (dot(way, way) - least);
            let diff = way - there;
            let dist2 = max(dot(diff, diff), 0.0025);
            if (de * de >= need2 * dist2) { continue; }
            let e = de / sqrt(dist2);
            r.edge = min(r.edge, e);
            if (e < cut_w) {
                let w = max(exp(-e / soft) - FAINT, vec2f(0.0)) / (1.0 - FAINT);
                if (w.y > 0.0) {
                    sum += w * tile_height(c, h, seed, bias, step, most);
                    total += w;
                }
            }
        }
    }
    r.high = sum / total;
    return r;
}

// How much of a cell of size `soft` at distance e from the middle of a joint lies in it. Its sum across the joint is the
// same for every size, so a joint too narrow to show still darkens the ground as much as it did.
fn in_joint(e: f32, half_: f32, soft: vec2f) -> vec2f {
    return half_ / (half_ + soft) * (1.0 - smoothstep(vec2f(0.0), 2.0 * (half_ + soft), vec2f(e)));
}

// Where the special ground of a place shows and where the plain lies over it, about -0.8 to 0.8 in waves of 32 and 8 m. All
// kinds share it, so a brick no wider than a metre asks for it at its corners only (`gather.wgsl`, `emit.wgsl`).
const PATCH_SMOOTH = 22u;
const COVERED = -9.0;           // no special ground here, or none that shows
fn patch_at(s: Spot) -> f32 {
    if (!(WITH_COLUMNS || WITH_BLOCKS || WITH_SHINGLE || WITH_CLAY)) { return COVERED; }
    return 0.62 * noise_in(s, 13u, 901u) + 0.30 * noise_in(s, 11u, 902u);
}

// ---- Basalt columns -------------------------------------------------------------------------------------------------

const COLUMN_BITS = 7u;         // half a metre across
const COLUMN_JOINT = 0.011;     // half as wide as the gap between two, metres
const COLUMN_STEP = 0.17;
const COLUMN_MOST = 0.30;

// Where rock comes out of the black sand: metres that a column of mean height stands above it, below zero where it is buried.
fn outcrop_at(patch_: f32) -> f32 { return patch_ + 0.01; }
fn column_height(t: Tiles, soft: vec2f) -> vec2f {
    let rock = clamp(t.high / 0.04, vec2f(0.0), vec2f(1.0));
    let rim = 0.020 * (1.0 - smoothstep(vec2f(0.0), 0.075 + soft, vec2f(t.edge)));
    return max(t.high - rock * (rim + 0.075 * in_joint(t.edge, COLUMN_JOINT, soft)), vec2f(0.0));
}
// Broken rock gathers around the foot of an outcrop.
fn shingle_at(bias: f32) -> f32 {
    return smoothstep(-0.34, -0.17, bias) * (1.0 - smoothstep(-0.03, 0.09, bias));
}

// ---- Jointed rock ---------------------------------------------------------------------------------------------------

// Bare rock between the stones of high ground, with three sets of cracks through it, each a family of planes. Some have
// opened and some have healed, or it looks like paving. The directions are the world's own, so a slope cuts them at any
// angle.
const CRACKS = array<vec3i, 3>(vec3i(701, 402, -629), vec3i(-512, 835, 299), vec3i(610, 73, 819));
const CRACK_HALF = 0.012;
struct Cracks { high : vec2f, edge : f32 }
fn cracks_at(s: Spot, soft: vec2f) -> Cracks {
    var r = Cracks(vec2f(0.0), 9.0);
    let hi = s.at >> vec3u(10u);
    let lo = s.at & vec3i(1023);
    // No crack is ruled.
    let bend = vec3f(0.34, -0.27, 0.41) * noise_in(s, 10u, 921u) + vec3f(-0.10, 0.13, 0.09) * noise_in(s, 8u, 925u);
    for (var k = 0u; k < 3u; k++) {
        let axis = CRACKS[k];
        let part = f32(dot(lo, axis)) / 1024.0;
        let at = dot(hi, axis) + i32(floor(part));
        let d = (f32(at & 255) + fract(part)) * STEP + dot(s.rest, vec3f(axis)) / 1024.0 + bend[k];   // 1 m apart, more or less
        let i = (at >> 8u) + i32(floor(d));
        let here = hash2(bitcast<u32>(i), 922u + k);
        let there = hash2(bitcast<u32>(i + 1), 922u + k);
        let e = fract(d) - (0.15 + 0.70 * unit(here));
        let open = unit(hash(here + 3u));
        if (open < 0.45) { continue; }
        let step = vec2f(unit(hash(here)), unit(hash(there))) - 0.5;
        // A step wants a joint at both ends: it fades towards the next plane, open or not.
        let lift = step.x * smoothstep(0.45, 0.80, open) * (1.0 - smoothstep(0.0, 0.62, abs(e)));
        r.high += 0.20 * lift * (2.0 * smoothstep(-soft, soft, vec2f(e)) - 1.0);
        r.edge = min(r.edge, abs(e) + 0.05 * (1.0 - smoothstep(0.45, 0.75, open)));
    }
    return r;
}
fn cracks_height(c: Cracks, soft: vec2f) -> vec2f {
    return c.high - 0.022 * (1.0 - smoothstep(vec2f(0.0), 0.06 + soft, vec2f(c.edge))) - 0.07 * in_joint(c.edge, CRACK_HALF, soft);
}
// How much bare rock a place has. Not in the valleys of the lakes, which are filled, nor under sand or lava.
fn bedrock_at(patch_: f32, up: vec3f, rock: f32) -> f32 {
    if (!WITH_BLOCKS || MAPPED || rock < 0.60 || patch_ < -0.10) { return 0.0; }
    let other = max(max(basin(up), region(up, SITE_BASALT)), max(region(up, SITE_DUNES), region(up, SITE_LAGOON)));
    return (1.0 - other) * smoothstep(0.60, 0.88, rock) * smoothstep(-0.10, 0.09, patch_);
}

// ---- Clay that dried and cracked ------------------------------------------------------------------------------------

const PLATE_BITS = 6u;          // a quarter of a metre
const PLATE_JOINT = 0.0065;

// On the drying margin of a lake or a slow river, in patches. `elevation`: metres above the water.
fn clay_at(patch_: f32, up: vec3f, elevation: f32) -> f32 {
    if (!WITH_CLAY || elevation < 0.05 || elevation > 1.5 || patch_ < -0.05) { return 0.0; }
    let wet = basin(up);
    if (wet <= 0.0) { return 0.0; }
    let marsh = select(0.08, -0.05, up.y < 0.0);
    return wet * smoothstep(0.05, 0.20, elevation) * (1.0 - smoothstep(0.85, 1.45, elevation)) * smoothstep(marsh, marsh + 0.13, patch_);
}
// Plates shrink, part, and curl up at the rim.
fn plate_height(t: Tiles, soft: vec2f) -> vec2f {
    let curl = 0.008 * (1.0 - smoothstep(vec2f(0.01), 0.075 + soft, vec2f(t.edge)));
    return t.high + curl - 0.055 * in_joint(t.edge, PLATE_JOINT, soft);
}

// ---- What the wind makes --------------------------------------------------------------------------------------------

// Ridges across the wind, in two sizes that a level can hold whole. x: height at the level's own scale in its cells, y: the
// height of the small ripples, -1 to 1, for their colour. Coarse grains ride on the crests.
// They wander by sines that fit in 16 m a whole number of times, and by one noise that keeps those from repeating.
fn wind_warp(s: Spot) -> f32 { return noise_in(s, 12u, 993u); }
fn on_16(f: Flat) -> vec2f { return (vec2f(f.at & vec2i(4095)) * STEP + f.rest) * 0.39269908; }
fn ripple_phase(f: Flat, warp: f32) -> f32 {
    let p = on_16(f);                                                                // seven a metre
    return 112.0 * p.x + 9.0 * warp + 1.9 * sin(5.0 * p.y + 3.0 * p.x + 6.0 * warp) + 1.2 * sin(13.0 * p.y - 7.0 * p.x + 11.0 * warp)
        + 0.6 * sin(29.0 * p.y + 11.0 * p.x);
}
fn ridge_phase(f: Flat, warp: f32) -> f32 {
    let p = on_16(f);                                                                // ten in 16 m
    return 10.0 * p.x + 3.4 * warp + 0.9 * sin(3.0 * p.y + p.x + 4.0 * warp);
}
// Gentle on the side the wind comes from, steep on the other.
fn leaning(phase: f32) -> f32 { return sin(phase + 0.42 * sin(phase)); }
fn wind_relief(f: Flat, s: Spot, level: u32) -> f32 {
    if (level == 20u || level == 21u) {
        let phase = ridge_phase(f, wind_warp(s));
        return select(0.17 * sin(2.0 * phase + 0.4), 0.36 * leaning(phase), level == 20u);
    }
    if (level == 23u || level == 24u) {
        let warp = wind_warp(s);
        let phase = ripple_phase(f, warp);
        // Broken into patches, or it looks ruled.
        let strength = 0.45 + 0.55 * smoothstep(-0.6, 0.5, sin(7.0 * warp + 4.0 * on_16(f).y) + 0.4 * sin(5.0 * on_16(f).x));
        return strength * select(0.20 * sin(2.0 * phase + 0.4), 0.40 * leaning(phase), level == 23u);
    }
    return 0.0;
}
// Packed snow, wherever it lies thick from the tundra to the pole. `flat_at` measures it on one plane for all of it, which
// leans away from the ground by half a right angle at most.
fn polar(up: vec3f) -> f32 { return smoothstep(0.70, 0.78, abs(dot(up, SITE_SNOW))); }
fn windswept(up: vec3f, high: f32) -> f32 {
    return polar(up) * smoothstep(0.98, 1.10, snow_on(up, high));
}

// Ridges in snow that have grown too small to show took a little light, for each of the two levels that hold them.
fn ridges_lost(up: vec3f, snow: f32, drawn: u32) -> f32 {
    if (!WITH_WIND || drawn >= 21u || snow < 0.98) { return 1.0; }
    return 1.0 - 0.020 * f32(21u - max(drawn, 19u)) * polar(up) * smoothstep(0.98, 1.10, snow);
}

// ---- All of them ----------------------------------------------------------------------------------------------------

// One kind at most lies at a place, and all that is laid in tiles goes through one search: written out for each kind, the
// passes that make ground needed so much room on the card for each thread that all bricks were made more slowly.
const PLAIN = 0u; const COLUMN = 1u; const PLATE = 2u; const BLOCK = 3u; const DUNE = 4u; const PACKED = 5u;
struct Lie { kind : u32, cover : f32 }
// `elevation`: metres above the water, asked for only on the shores of lakes.
fn kind_at(up: vec3f, rock: f32, patch_: f32) -> Lie {
    let lava = region(up, SITE_BASALT);
    if (lava > 0.0) { return Lie(select(PLAIN, COLUMN, WITH_COLUMNS && outcrop_at(patch_) > -COLUMN_STEP), lava); }
    if (basin(up) > 0.0) { return Lie(select(PLAIN, PLATE, WITH_CLAY), 1.0); }
    let bare = bedrock_at(patch_, up, rock);
    if (bare > 0.0) { return Lie(BLOCK, bare); }
    if (WITH_WIND) {
        let dune = region(up, SITE_DUNES);
        if (dune > 0.0) { return Lie(DUNE, dune); }
        let cold = polar(up);
        if (cold > 0.0) { return Lie(PACKED, cold); }
    }
    return Lie(PLAIN, 0.0);
}
fn tiles_of(kind: u32, s: Spot, up: vec3f, patch_: f32, soft: vec2f) -> Tiles {
    var axes = AXES_BASALT;
    if (kind == PLATE) { axes = AXES_LAKE; if (up.y < 0.0) { axes = AXES_FEN; } }
    let column = kind == COLUMN;
    return tiles_near(flat_at(s, axes), select(PLATE_BITS, COLUMN_BITS, column), kind * 910u, soft,
        select(0.010, clamp(outcrop_at(patch_), -0.35, 0.16), column), select(0.006, COLUMN_STEP, column), select(0.02, COLUMN_MOST, column));
}

// What a level adds to the field, in its own cells, outwards; and how much of its plain waves is left. `rock` as in
// `rockiness`, `ground`: the field there, which says how far the place is from the surface.
fn ground_relief(s: Spot, level: u32, rock: f32, patch_: f32, ground: f32) -> vec2f {
    let up = normalize(metres(s));
    let lie = kind_at(up, rock, patch_);
    if (lie.kind == PLAIN) { return vec2f(0.0, 1.0); }
    let h = cell_size(level);
    let soft = vec2f(0.55 * h, 1.1 * h);
    var cover = lie.cover;
    if (lie.kind >= DUNE) {
        var axes = AXES_DUNES;
        if (lie.kind == PACKED) {
            cover = windswept(up, altitude(s) - ground * h);
            axes = AXES_SNOW;
        }
        if (cover <= 0.0) { return vec2f(0.0, 1.0); }
        return vec2f(cover * wind_relief(flat_at(s, axes), s, level), mix(1.0, 0.4, cover));
    }
    if (level > 25u) { return vec2f(0.0, select(1.0, 0.5, lie.kind == COLUMN && outcrop_at(patch_) > 0.05)); }
    var high : vec2f;
    var plain = 0.55;
    if (lie.kind == BLOCK) {
        high = cracks_height(cracks_at(s, soft), soft);
    } else {
        if (lie.kind == PLATE) {
            if (level < 21u) { return vec2f(0.0, 1.0); }
            cover = clay_at(patch_, up, altitude(s) - ground * h - lake_level(up));
            if (cover <= 0.0) { return vec2f(0.0, 1.0); }
        }
        let t = tiles_of(lie.kind, s, up, patch_, soft);
        if (lie.kind == COLUMN) {
            high = column_height(t, soft);
            plain = mix(1.0, 0.45, smoothstep(0.0, 0.05, high.x));
        } else {
            high = plate_height(t, soft);
            if (level == 21u) { high.y = 0.0; }
            plain = 0.18;
        }
    }
    if (level == FIRST_RELIEF) { high.y = 0.0; }
    return vec2f(clamp(cover * (high.x - high.y) / h, -MOST_ADDED, MOST_ADDED), mix(1.0, plain, cover));
}

// Ground whose faces point all ways is given finer cells where it is seen at a shallow angle (`slope_allows`). The sides of
// columns, shards and ripples are the finest things there are, and hide each other there: told in full, the lava took a
// tenth more bricks, and those came late on a walk. So a brick tells less of them.
const RELIEF_UNTOLD = vec2f(0.6, 0.35);     // on the lava, on the dunes
fn relief_told(corner: vec3i, level: u32) -> f32 {
    if (!(WITH_COLUMNS || WITH_SHINGLE || WITH_WIND) || level < FIRST_RELIEF) { return 1.0; }
    let up = normalize(metres(Spot(corner, vec3f(8.0 * cell_size(level)))));
    let there = vec2f(select(0.0, region(up, SITE_BASALT), WITH_COLUMNS || WITH_SHINGLE), select(0.0, region(up, SITE_DUNES), WITH_WIND));
    return 1.0 - dot(RELIEF_UNTOLD, there);
}

// What a foot meets, as a place in the list of soils.ts, or 0 for ground that does not give way.
fn soil_at(s: Spot) -> f32 {
    if (!EARTHLIKE) { return select(0.0, 6.0, rockiness(s, relief_at(s)) < 0.78); }
    let up = normalize(metres(s));
    let high = altitude(s);
    if (snow_on(up, high) > 0.95) { return 4.0; }
    if (region(up, SITE_DUNES) > 0.5) { return 2.0; }
    if (region(up, SITE_LAGOON) > 0.5) { return select(0.0, 1.0, sediment(up, high) > 0.5); }
    let patch_ = patch_at(s);
    if (region(up, SITE_BASALT) > 0.5) {
        // Black sand up to the foot of each column, not on its top.
        if (WITH_COLUMNS && tiles_of(COLUMN, s, up, patch_, vec2f(0.004)).high.x > 0.006) { return 0.0; }
        return select(0.0, 3.0, sediment(up, high) > 0.5);
    }
    if (basin(up) > 0.5 && clay_at(patch_, up, high - lake_level(up)) > 0.4) { return 5.0; }
    if (sediment(up, high) > 0.45) { return 1.0; }
    let rock = rockiness(s, relief_at(s));
    if (basin(up) == 0.0 && abs(high) < 3.5 && rock < select(0.72, 0.84, MAPPED)) { return 1.0; }
    if (arid_at(s) >= 0.5 && rock < 0.82) { return 2.0; }
    return select(0.0, 6.0, rock < select(0.78, 0.88, MAPPED));
}

// The same for the eye. Where there are two numbers, the first is for a splat's own cells, the second for its parent's.
struct Coat {
    kind  : u32,
    cover : vec2f,      // of this kind of ground
    joint : vec2f,      // dark gaps in it
    tone  : vec2f,      // each block a little lighter or darker, -1 to 1; for sand, the ripples
    iron  : f32,        // which columns are stained
    shingle : f32,
    shore : f32,        // wet by the water beside it
}
fn coat_at(s: Spot, up: vec3f, elevation: f32, h: f32, rock: f32, patch_: f32) -> Coat {
    var r : Coat;
    let lie = kind_at(up, rock, patch_);
    if (WITH_SHINGLE) { r.shingle = region(up, SITE_BASALT) * shingle_at(outcrop_at(patch_)); }
    if (WITH_PEBBLES) { r.shore = basin(up) * (1.0 - smoothstep(0.02, 0.17, elevation)); }
    let soft = 0.55 * vec2f(h, 2.0 * h);
    if (lie.kind == COLUMN || lie.kind == PLATE) {
        let column = lie.kind == COLUMN;
        var mean = lie.cover * smoothstep(-0.13, 0.10, outcrop_at(patch_));
        if (column) { r.shore = (1.0 - smoothstep(0.25, 1.25, elevation)) * lie.cover; }
        else { mean = clay_at(patch_, up, elevation); }
        if (mean <= 0.0) { return r; }
        r.kind = lie.kind;
        r.cover = vec2f(mean);
        r.joint = vec2f(0.10 * mean);
        let seen = kept(select(1.0, 2.0, column), h);
        if (seen.x > 0.0) {
            let t = tiles_of(lie.kind, s, up, patch_, soft);
            var bare = vec2f(mean);
            if (column) { bare = lie.cover * smoothstep(vec2f(0.004), vec2f(0.030), t.high); }
            var gap = in_joint(t.edge, select(0.009, 0.020, column), soft);
            r.cover = mix(r.cover, bare, seen);
            r.joint = mix(r.joint, bare * gap, seen);
            r.tone = seen * bare * (2.0 * unit(hash(t.id + 5u)) - 1.0);
            r.iron = unit(hash(t.id + 6u)) * seen.x;
        }
    } else if (lie.kind == BLOCK) {
        let seen = kept(4.0, h);
        if (seen.x > 0.0) {
            let c = cracks_at(s, soft);
            r.kind = BLOCK;
            r.cover = lie.cover * seen;
            r.joint = r.cover * in_joint(c.edge, 0.022, soft);
            r.tone = r.cover * clamp(c.high * 14.0, vec2f(-1.0), vec2f(1.0));
        }
    } else if (lie.kind == DUNE) {
        let seen = kept(0.30, h);
        if (seen.x > 0.0) {
            r.kind = DUNE;
            r.tone = seen * lie.cover * leaning(ripple_phase(flat_at(s, AXES_DUNES), wind_warp(s)));
        }
    }
    return r;
}
