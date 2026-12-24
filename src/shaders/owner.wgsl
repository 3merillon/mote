// WHY: the tool must recover the same buried centre, axes and owner
// cell as the terrain builder even after a stone has joined the field.
// The finest field in the store, up to the level before the class's own, over a grid cell of the class. The
// cell lies wholly within one brick of each of those levels.
struct Below { field : u32, level : u32, at : vec3i }
fn below(c: vec3i, size: u32) -> Below {
    var at = c >> vec3u(1u + size);
    let r = at - ROOT_LOW;
    var found = Below(NONE, 0u, at);
    if (any(r < vec3i(0)) || any(r >= ROOTS)) { return found; }
    var node = u32(r.x + ROOTS.x * (r.y + ROOTS.y * r.z));
    for (var level = 0u; level < size; level++) {
        let n = nodes[node];
        if (n.kids == NONE) { break; }
        // Split in this very frame: its field is not made yet when the splits look for their stones.
        if (FOR_SPLITS && nodes[n.kids * 8u].born >= F.time) { break; }
        found = Below(n.field, level, at);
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
            let a0 = unpack2x16float(field[word]);
            let a1 = unpack2x16float(field[word + 1u]);
            var row : vec4f;
            if ((o & 1u) == 0u) { row = vec4f(a0, a1); }
            else { row = vec4f(a0.y, a1, unpack2x16float(field[word + 2u]).x); }
            let s = dot(row, x);
            r += vec4f(dot(row, dx) * y[v] * z[w], s * dy[v] * z[w], s * y[v] * dz[w], s * y[v] * z[w]);
        }
    }
    r.w *= times;
    // Where the ground has not been made that fine yet, its missing waves come from the recipe.
    let need_relief = EARTHLIKE && b.level + 1u < size && size > FIRST_RELIEF && b.level < LAST_RELIEF;
    var relief_spot = Spot(vec3i(0), vec3f(0.0));
    var relief_patch = 0.0;
    if (need_relief) {
        relief_spot = Spot(c << vec3u(ROOT_BITS - 1u - size), q * cell_size(size));
        relief_patch = patch_at(relief_spot);
    }
    for (var level = b.level + 1u; level < size; level++) {
        let h = f32(1u << (size - level));
        let finer = size - level;
        let g = (vec3f((c & vec3i((1 << finer) - 1)) * APART) + q) / (8.0 * h);
        let f = floor(g);
        var fine = octave(0.9 * noise((c >> vec3u(finer)) + vec3i(f), g - f, 200u + level), steepness(level, relief, rock, 0.0));
        if (level >= 20u) {
            let spot = Spot(c << vec3u(ROOT_BITS - 1u - size), q * cell_size(size));
            let p_ = bay_local(spot);
            let cover = sand_cover(p_);
            if (cover > 0.0) { fine = sand_detail(p_,level,fine,cover); }
        }
        var shape = 0.0;
        if (EARTHLIKE && level >= FIRST_RELIEF && level <= LAST_RELIEF) {
            let made = ground_relief(relief_spot, level, rock, relief_patch, 0.0);
            shape = made.x;
            fine *= made.y;
        }
        r.w += h*(fine - shape);
    }
    return r;
}

struct Candidate {
    alive  : bool,
    d      : u32,
    start  : vec3f,
    up     : vec3f,
    relief : f32,
    rock   : f32,
    sand   : f32,
    cover  : f32,
    high   : f32,
    loose  : vec2f,
}

fn candidate_seed(size: u32, c: vec3i, corner: vec3i, times: f32, level: u32, clip: bool) -> Candidate {
    var empty : Candidate;
    for (var j=0u;j<F.destroyed;j++) {
        if (all(removed(F,j)==vec4f(vec3f(c),f32(size)))) { return empty; }
    }
    let h = cell_size(size);
    let seed = corner_hash(c, 700u + size);
    let chance = unit(seed);
    let a = hash(seed); let b = hash(a); let d = hash(b);
    let start = vec3f(unit(a), unit(b), unit(d)) * f32(APART);         // in cells of the class, from the grid cell's corner
    let spot = Spot(c << vec3u(ROOT_BITS - 1u - size), start * h);
    let up = normalize(metres(spot));
    if (clip) {
        // Every surviving stone lands on `start + t * up` inside [0, APART]^3, shifted by at most 0.36 * r.
        // Skip grid cells whose closest point on that segment cannot reach the brick's margin.
        let e = hash(d); let f = hash(e);
        let r_max = mix(LEAST_R, MOST_R, unit(e) * unit(f));
        let ok = abs(up) > vec3f(1e-5);
        let inv = 1.0 / select(vec3f(1.0), up, ok);
        let t0 = select(vec3f(-1e6), -start * inv, ok);
        let t1 = select(vec3f(1e6), (f32(APART) - start) * inv, ok);
        let t_lo = max(min(t0.x, t1.x), max(min(t0.y, t1.y), min(t0.z, t1.z)));
        let t_hi = min(max(t0.x, t1.x), min(max(t0.y, t1.y), max(t0.z, t1.z)));
        let q0 = start + t_lo * up;
        let q1 = start + t_hi * up;
        let base_p = vec3f(c * APART * i32(times) - corner);
        let lo_p = base_p + min(q0, q1) * times;
        let hi_p = base_p + max(q0, q1) * times;
        let gap = max(max(lo_p - vec3f(17.0), vec3f(-1.0) - hi_p), vec3f(0.0));
        let most = 1.61 * r_max * times + 2.0 + 2.0 * times * select(0.0, 1.0, size < level) + 0.02;
        if (dot(gap, gap) > most * most) { return empty; }
    }
    // Places are as many as grid cells, which lie closer where the grid stands askew.
    let askew = abs(up.x) + abs(up.y) + abs(up.z);
    let sp = stone_patch(spot, size);
    if (chance > 0.75 * sp * askew) { return empty; }
    let relief = relief_at(spot);
    let rock = rockiness(spot, relief);
    let sand = arid_at(spot) * (1.0 - 0.8 * relief);
    let high = altitude(spot);
    // Nothing lies on an ice sheet: the rock is kilometres down.
    if (MAPPED && relief < 0.16 && high > 500.0 && snow_on(up, high) > 1.15) { return empty; }
    let cover = max(sand_cover(bay_local(spot)),sediment(up,high));
    var loose = vec2f(0.0);
    let lava = region(up, SITE_BASALT);
    var patch_ = 0.0;
    if (EARTHLIKE && (lava > 0.0 || rock > 0.6 || basin(up) > 0.0)) { patch_ = patch_at(spot); }
    if (WITH_SHINGLE && lava > 0.0) { loose.x = lava * shingle_at(outcrop_at(patch_)); }
    if (WITH_BLOCKS) { loose.y = 0.8 * bedrock_at(patch_, up, rock); }
    if (WITH_CLAY && basin(up) > 0.0) { loose.y = clay_at(patch_, up, high - lake_level(up)); }
    if (chance > stone_share(size, rock, sand, snow_on(up, high), cover, loose) * sp * askew) { return empty; }
    return Candidate(true, d, start, up, relief, rock, sand, cover, high, loose);
}

fn candidate_finish(size: u32, c: vec3i, corner: vec3i, times: f32, cand: Candidate, ground: Below) -> Stone {
    if (ground.field == NONE || size - ground.level > 8u) { return Stone(); }
    let up = cand.up;
    var q = cand.start;
    var g = vec4f(0.0);
    for (var step = 0u; step < 3u; step++) {
        g = ground_at(ground, c, size, q, cand.relief, cand.rock);
        if (abs(g.w) > 2.5 * f32(APART)) { return Stone(); }
        q -= up * (g.w / max(dot(g.xyz, up), 0.4));
        if (step == 0u && (any(q < vec3f(-4.0)) || any(q > vec3f(f32(APART) + 4.0)))) { return Stone(); }
        if (step == 1u && (any(q < vec3f(-1.5)) || any(q > vec3f(f32(APART) + 1.5)))) { return Stone(); }
    }
    // Near the end of its grid cell, and on steep ground, a stone shrinks to nothing. So if two bricks see the
    // ground a hair differently, they never disagree on whether there is a stone.
    let rise = select((q - f32(APART)) / min(up, vec3f(-1e-4)), q / max(up, vec3f(1e-4)), up > vec3f(0.0));
    let fall = select(q / -min(up, vec3f(-1e-4)), (f32(APART) - q) / max(up, vec3f(1e-4)), up > vec3f(0.0));
    let spare = min(min(min(rise.x, rise.y), rise.z), min(min(fall.x, fall.y), fall.z));
    var n = normalize(g.xyz);
    let full = smoothstep(0.0, 0.6, spare) * smoothstep(0.60, 0.74, dot(n, up));

    let e = hash(cand.d); let f = hash(e); let i = hash(f); let j = hash(i); let k = hash(j); let m = hash(k);
    let r = full * mix(LEAST_R, MOST_R, unit(e) * unit(f));        // more small ones than large
    if (r < 0.5) { return Stone(); }
    let mineral = minerals(up,cand.sand,cand.high);
    let thin = mix(0.50, 0.80, unit(i))*(1.0-0.26*mineral.x-0.12*mineral.w);
    let broad = mix(0.68, 0.98, unit(j));
    let side = beside(n);
    n = normalize(n + side * (vec2f(unit(k), unit(m)) - 0.5) * 0.7);
    let frame = beside(n);
    let angle = unit(hash(m)) * 6.2831853;
    let along_ = frame[0] * cos(angle) + frame[1] * sin(angle);
    let across = cross(n, along_);
    let lean = (unit(hash(m + 1u)) - 0.5) * 0.7;
    let blocky = unit(hash(m + 2u));
    // Half sunk, more or less, and never so high that it would stand out of the bricks above the ground.
    let sunk = min(mix(-0.45, 0.1, unit(hash(m + 3u))), 1.7 / (r * thin) - 1.0);

    var s : Stone;
    let scale = 1.0 / (r * times);
    s.at = vec3f(c * APART * i32(times) - corner) + (q + n * (r * thin * sunk)) * times;
    s.bound = r * times * 1.25;
    s.x = (along_ + n * lean) * scale;
    s.y = across * scale / broad;
    s.z = (n + along_ * (0.3 * lean)) * scale / thin;
    s.power = mix(2.0, 3.6, blocky * blocky * mix(0.5, 1.0, cand.rock) * (1.0 - 0.84*cand.cover));
    s.tint = unit(hash(m + 4u));
    // A negative power marks stones with old fracture faces. Set it from
    // the owner cell alone, including for bricks that only refine the field.
    s.power = mix(s.power,2.0+0.24*blocky,mineral.z);
    let weather = OUTCROPS*max(cand.cover*(1.0-mineral.z),mineral.y)*(1.0-smoothstep(20.0,24.0,f32(size)));
    if (weather>0.0) {
        s.power = -mix(s.power,2.25+1.22*blocky,weather);
    }
    if (cand.loose.x * full > 0.35 + 0.5 * fract(blocky * 7.3) && blocky > 0.12) { s.power = -(4.6 + 2.2 * blocky); }
    s.size = size;
    return s;
}

fn candidate(size:u32, c:vec3i, corner:vec3i, times:f32) -> Stone {
    let cand = candidate_seed(size, c, corner, times, size, false);
    if (!cand.alive) { return Stone(); }
    return candidate_finish(size, c, corner, times, cand, below(c, size));
}
