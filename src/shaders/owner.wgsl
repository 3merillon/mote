// WHY: which stone a grid cell owns, and where it stands. The passes that make the ground ask this, and so does the tool, which must
// find the same buried middle, axes and owner even after a stone has become part of the field.

// The finest field in the store, up to the level before the class's own, over a grid cell of the class. The
// cell lies wholly within one brick of each of those levels. And the family of the finest split brick there, of level `last`:
// it may have let its own field go.
struct Below { field : u32, level : u32, at : vec3i, family : u32, last : u32 }
fn below(c: vec3i, size: u32) -> Below {
    var at = c >> vec3u(1u + size);
    let r = at - ROOT_LOW;
    var found = Below(NONE, 0u, at, NONE, 0u);
    if (any(r < vec3i(0)) || any(r >= ROOTS)) { return found; }
    var node = u32(r.x + ROOTS.x * (r.y + ROOTS.y * r.z));
    for (var level = 0u; level < size; level++) {
        let n = nodes[node];
        if (n.kids == NONE) { break; }
        // Split in this very frame: its field is not made yet when the splits look for their stones.
        if (FOR_SPLITS && nodes[n.kids * 8u].born >= F.time) { break; }
        if (n.field != NONE) { found.field = n.field; found.level = level; found.at = at; }
        found.family = n.kids;
        found.last = level;
        let o = (c >> vec3u(size - level)) & vec3i(1);
        node = n.kids * 8u + u32(o.x | (o.y << 1u) | (o.z << 2u));
        at = at * 2 + o;
    }
    return found;
}

// Slope and height at q, in cells of the class from the corner of its grid cell.
fn ground_at(b: Below, c: vec3i, size: u32, q: vec3f, relief: f32, rock: f32) -> vec4f {
    let times = f32(1u << (size - b.level));
    let p = clamp((vec3f(c * APART - b.at * (CELLS << (size - b.level))) + q) / times, vec3f(0.0), vec3f(16.0));
    let k = min(vec3u(p), vec3u(15u));
    let t = p - vec3f(k);
    let x = spline(t.x); let y = spline(t.y); let z = spline(t.z);
    let dx = spline_slope(t.x); let dy = spline_slope(t.y); let dz = spline_slope(t.z);
    var r = vec4f(0.0);
    for (var w = 0u; w < 4u; w++) {
        for (var v = 0u; v < 4u; v++) {
            let o = b.field * STRIDE + k.x + SIDE * (k.y + v + SIDE * (k.z + w));
            let word = o >> 1u;
            let row = four_at(field[word], field[word + 1u], field[word + 2u], o);
            let s = dot(row, x);
            r += vec4f(dot(row, dx) * y[v] * z[w], s * dy[v] * z[w], s * y[v] * dz[w], s * y[v] * z[w]);
        }
    }
    r.w *= times;
    // Where the ground has not been made that fine yet, its missing waves come from the recipe.
    var patch_ = 0.0;
    if (EARTHLIKE && b.level + 1u < size && size > FIRST_RELIEF && b.level < LAST_RELIEF) { patch_ = patch_at(Spot(c << vec3u(ROOT_BITS - 1u - size), q * cell_size(size))); }
    for (var level = b.level + 1u; level < size; level++) {
        let h = f32(1u << (size - level));
        let finer = size - level;
        let g = (vec3f((c & vec3i((1 << finer) - 1)) * APART) + q) / (8.0 * h);
        let f = floor(g);
        var fine = octave(0.9 * noise((c >> vec3u(finer)) + vec3i(f), g - f, 200u + level), steepness(level, relief, rock, 0.0));
        if (level >= FIRST_RELIEF) {        // as in refine.wgsl
            let spot = Spot(c << vec3u(ROOT_BITS - 1u - size), q * cell_size(size));
            if (level >= 20u) {
                let bay = bay_local(spot);
                let cover = sand_cover(bay);
                if (cover > 0.0) { fine = sand_detail(bay, level, fine, cover); }
            }
            if (EARTHLIKE && level <= LAST_RELIEF) {
                let shape = ground_relief(spot, level, rock, patch_, 0.0);
                fine = fine * shape.y - shape.x;
            }
        }
        r.w += h * fine;
        // And the ledges cut at that level (HYowshi, pull request 5). Without them a stone on bedded rock stood up to a
        // cell and a half from where the brick next to it, whose ground was made that fine, had it.
        let k = ledge_level(level);
        if (k >= 0 && abs(r.w) < 4.0 * h) {
            let spot = Spot(c << vec3u(ROOT_BITS - 1u - size), q * cell_size(size));
            let kind = rock_kind(spot);
            if (kind.x > 0.0) {
                r.w -= h * ledge(spot, altitude(spot) - r.w * cell_size(size), folds(spot, 0u, 99u), kind, u32(k)) * mix(0.15, 1.0, relief);
            }
        }
        if (level == b.last && b.family != NONE) { r = with_grown(b.family, level, c, size, q, r); }
    }
    return r;
}

// A split brick lets its field go while none of its children is split, and the ground there is guessed from one level further down. The
// boulders that its field had taken in are written down with its family. Without them twice as many stones as on main, 8 in a
// hundred, were not where the bricks next to them had them once the ground there was split; with them 5.3, main has 4.3.
fn with_grown(family: u32, level: u32, c: vec3i, size: u32, q: vec3f, ground: vec4f) -> vec4f {
    var r = ground;
    let times = f32(1u << (size - level));
    let at = c >> vec3u(1u + size - level);
    let p = (vec3f(c * APART - at * (CELLS << (size - level))) + q) / times;
    for (var k = 0u; k < stock[family].grown; k++) {
        if (stock[family].stones[k].size + SWALLOWED != level) { continue; }
        let off = p - stock[family].stones[k].at;
        let most = stone_within(stock[family].stones[k].bound, r.w / times);
        if (most <= 0.0 || dot(off, off) > most * most) { continue; }
        let d = stone_at(stock[family].stones[k], p);
        if (d.w * times < r.w) { r = vec4f(d.xyz, d.w * times); }
    }
    return r;
}

fn before_in(there: vec2u, i: u32) -> u32 {
    if (i < 32u) { return countOneBits(there.x & ((1u << i) - 1u)); }
    return countOneBits(there.x) + countOneBits(there.y & ((1u << (i - 32u)) - 1u));
}

// The stone of one grid cell of a class starts at a place in it, and is let down onto the ground, or up, in three steps. The
// first look: how far that is from the start, if there is a stone at all; how mountainous and how rocky it is there; and what kind of
// stone it is (`shape`, stones.wgsl).
const NO_STONE = 1e9;
struct Start { at : vec3f, up : vec3f, seed : u32, last : u32 }     // in cells of the class, from the grid cell's corner. And its first and last random number
fn start_in(c: vec3i, size: u32) -> Start {
    let seed = corner_hash(c, 700u + size);
    let a = hash(seed); let b = hash(a); let d = hash(b);
    let start = vec3f(unit(a), unit(b), unit(d)) * f32(APART);
    return Start(start, normalize(metres(Spot(c << vec3u(ROOT_BITS - 1u - size), start * cell_size(size)))), seed, d);
}
struct Look { far : f32, relief : f32, rock : f32, shape : u32 }
fn is_broken(c: vec3i, size: u32) -> bool {        // to pieces, by the visitor
    for (var j = 0u; j < F.destroyed; j++) { if (all(removed(F, j) == vec4f(vec3f(c), f32(size)))) { return true; } }
    return false;
}
fn first_look(ground: Below, c: vec3i, size: u32) -> Look {
    let none = Look(NO_STONE, 0.0, 0.0, 0u);
    if (is_broken(c, size)) { return none; }
    let s = start_in(c, size);
    let chance = unit(s.seed);
    let spot = Spot(c << vec3u(ROOT_BITS - 1u - size), s.at * cell_size(size));
    // Places are as many as grid cells, which lie closer where the grid stands askew.
    let askew = abs(s.up.x) + abs(s.up.y) + abs(s.up.z);
    // Most places stay empty, and it is cheapest to know that first: the kind of ground costs seven waves of noise, a
    // patch one, and this nothing. No ground takes more than `most_share`, and no patch more than twice that.
    let at_most = most_share(size) * askew;
    if (chance > 2.0 * at_most) { return none; }
    let in_patch = stone_patch(spot, size);
    if (chance > in_patch * at_most) { return none; }
    let relief = relief_at(spot);
    let rock = rockiness(spot, relief);
    let sand = arid_at(spot) * (1.0 - 0.8 * relief);
    let high = altitude(spot);
    let white = snow_on(s.up, high);
    // Nothing lies on an ice sheet: the rock is kilometres down.
    if (MAPPED && relief < 0.16 && high > 500.0 && white > 1.15) { return none; }
    let cover = max(sand_cover(bay_local(spot)), sediment(s.up, high));
    var loose = vec2f(0.0);
    let lava = region(s.up, SITE_BASALT);
    var patch_ = 0.0;
    if (EARTHLIKE && (lava > 0.0 || rock > 0.6 || basin(s.up) > 0.0)) { patch_ = patch_at(spot); }
    if (WITH_SHINGLE && lava > 0.0) { loose.x = lava * shingle_at(outcrop_at(patch_)); }
    if (WITH_BLOCKS) { loose.y = 0.8 * bedrock_at(patch_, s.up, rock); }
    if (WITH_CLAY && basin(s.up) > 0.0) { loose.y = clay_at(patch_, s.up, high - lake_level(s.up)); }
    if (chance > stone_share(size, rock, sand, white, cover, loose) * in_patch * askew) { return none; }
    let g = ground_at(ground, c, size, s.at, relief, rock);
    if (abs(g.w) > 2.5 * f32(APART)) { return none; }
    return Look(g.w / max(dot(g.xyz, s.up), 0.4), relief, rock, shape_of(s, size, rock, sand, high, cover, loose.x));
}
// Round or a block, whole or broken, thick or flat: from its grid cell and the kind of ground alone.
fn shape_of(s: Start, size: u32, rock: f32, sand: f32, high: f32, cover: f32, shingle: f32) -> u32 {
    let mineral = minerals(s.up, sand, high);
    let blocky = unit(hash(hash(hash(hash(hash(hash(hash(s.last)))))) + 2u));       // `m` in `stone_of`
    var power = mix(2.0, 3.6, blocky * blocky * mix(0.5, 1.0, rock) * (1.0 - 0.84 * cover));
    power = mix(power, 2.0 + 0.24 * blocky, mineral.z);
    // A negative power marks stones with old fracture faces.
    let weather = OUTCROPS * max(cover * (1.0 - mineral.z), mineral.y) * (1.0 - smoothstep(20.0, 24.0, f32(size)));
    if (weather > 0.0) { power = -mix(power, 2.25 + 1.22 * blocky, weather); }
    if (shingle > 0.35 + 0.5 * fract(blocky * 7.3) && blocky > 0.12) { power = -(4.6 + 2.2 * blocky); }
    return pack2x16float(vec2f(power, 1.0 - 0.26 * mineral.x - 0.12 * mineral.w));
}
// Then where it stands. None: a radius of 0.
fn stand_at(ground: Below, c: vec3i, size: u32, look: Look) -> Stand {
    let none = Stand(vec3f(0.0), 0.0, vec3f(0.0), 0u);
    let s = start_in(c, size);
    let up = s.up;
    // It must land in its own grid cell, so every stone has one owner.
    var q = s.at - up * look.far;
    var g = vec4f(0.0);
    for (var step = 0u; step < 2u; step++) {
        g = ground_at(ground, c, size, q, look.relief, look.rock);
        if (abs(g.w) > 2.5 * f32(APART)) { return none; }
        q -= up * (g.w / max(dot(g.xyz, up), 0.4));
    }
    // Near the end of its grid cell, and on steep ground, a stone shrinks to nothing. So if two bricks see the
    // ground a hair differently, they never disagree on whether there is a stone.
    let rise = select((q - f32(APART)) / min(up, vec3f(-1e-4)), q / max(up, vec3f(1e-4)), up > vec3f(0.0));
    let fall = select(q / -min(up, vec3f(-1e-4)), (f32(APART) - q) / max(up, vec3f(1e-4)), up > vec3f(0.0));
    let spare = min(min(min(rise.x, rise.y), rise.z), min(min(fall.x, fall.y), fall.z));
    let n = normalize(g.xyz);
    let full = smoothstep(0.0, 0.6, spare) * smoothstep(0.60, 0.74, dot(n, up));
    let e = hash(s.last); let f = hash(e);
    let r = full * mix(LEAST_R, MOST_R, unit(e) * unit(f));        // more small ones than large
    if (r < 0.5) { return none; }
    return Stand(q, r, n, look.shape);
}

// The stone itself, as a brick `times` finer sees it, its place from the corner of its grid cell: all but that and its size follow
// from the cell's numbers.
fn stone_of(on: Stand, c: vec3i, size: u32, times: f32) -> Stone {
    let r = on.r;
    let f = hash(hash(hash(hash(hash(corner_hash(c, 700u + size))))));
    let i = hash(f); let j = hash(i); let k = hash(j); let m = hash(k);
    var n = on.n;
    let shape = unpack2x16float(on.shape);
    let thin = mix(0.50, 0.80, unit(i)) * shape.y;
    let broad = mix(0.68, 0.98, unit(j));
    let side = beside(n);
    n = normalize(n + side * (vec2f(unit(k), unit(m)) - 0.5) * 0.7);
    let frame = beside(n);
    let angle = unit(hash(m)) * 6.2831853;
    let along_ = frame[0] * cos(angle) + frame[1] * sin(angle);
    let across = cross(n, along_);
    let lean = (unit(hash(m + 1u)) - 0.5) * 0.7;
    // Half sunk, more or less, and never so high that it would stand out of the bricks above the ground.
    let sunk = min(mix(-0.45, 0.1, unit(hash(m + 3u))), 1.7 / (r * thin) - 1.0);

    var s : Stone;
    let scale = 1.0 / (r * times);
    s.at = (on.at + n * (r * thin * sunk)) * times;
    s.bound = r * times * 1.25;
    s.x = (along_ + n * lean) * scale;
    s.y = across * scale / broad;
    s.z = (n + along_ * (0.3 * lean)) * scale / thin;
    s.power = shape.x;
    s.tint = unit(hash(m + 4u));
    s.size = size;
    return s;
}

// The stone of a grid cell by itself, in cells of its own class, measured from the cell's corner. None: a size of 0.
fn candidate(size: u32, c: vec3i) -> Stone {
    let ground = below(c, size);
    var stands : Stand;
    if (ground.family != NONE && ground.last + 1u == size) {
        let i = dot(vec3u(c & vec3i(3)), vec3u(1u, 4u, 16u));
        let there = stock[ground.family].there;
        let k = before_in(there, i);
        if ((there[i >> 5u] & (1u << (i & 31u))) == 0u || k >= ON_IT || is_broken(c, size)) { return Stone(); }
        stands = stock[ground.family].stands[k];
    } else {
        if (ground.field == NONE || size - ground.level > 8u) { return Stone(); }
        let look = first_look(ground, c, size);
        if (look.far == NO_STONE) { return Stone(); }
        stands = stand_at(ground, c, size, look);
    }
    if (stands.r == 0.0) { return Stone(); }
    return stone_of(stands, c, size, 1.0);
}
