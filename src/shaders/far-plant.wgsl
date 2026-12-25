//! uses field forest stored chart sun air sky stand overhead woodland far
// WHY: finds the trees of the far forest, by the rule and from the numbers plant.wgsl uses, so a tree that goes from one to the other
// stays where it is and what it is. Ten kilometres hold four million places for a tree: whole blocks that lie out of
// sight, behind a hill or in water go first.
@group(0) @binding(4) var<storage,read_write> blocks: array<u32>;
@group(0) @binding(5) var<storage,read_write> asked: array<atomic<u32>,4>;
@group(0) @binding(6) var<storage,read_write> trees: array<FarTree>;
@group(0) @binding(7) var<storage,read_write> drawn: TreeDraw;
@group(0) @binding(8) var<uniform> charts: array<Chart, ON_HAND>;
@group(0) @binding(9) var depths: texture_depth_2d_array;
@group(0) @binding(10) var tiles: texture_2d_array<f32>;
@group(0) @binding(11) var tops: texture_2d_array<f32>;
@group(0) @binding(12) var level_: sampler;
@group(0) @binding(13) var nearer: sampler_comparison;
@group(0) @binding(14) var through: texture_2d<f32>;
@group(0) @binding(15) var whole: texture_2d_array<f32>;
@group(0) @binding(16) var many: texture_2d<f32>;
@group(0) @binding(17) var ground: texture_2d<f32>;
@group(0) @binding(18) var sun_rows : texture_2d<u32>;      // sun.wgsl

// The first tree of a block, counted from the eye's own place in the grid. Blocks lie fixed to the world.
fn first_tree(block: vec2u) -> vec2i {
    let eye = vec2i(wood.cell);
    return ((eye >> vec2u(3u)) + vec2i(block) - i32(FIELD / 2u)) * i32(PATCH) - eye;
}
fn plane_of(shift: vec2f) -> vec3f { return shift.x * wood.dx + shift.y * wood.dz; }

@compute @workgroup_size(8,8)
fn find(@builtin(global_invocation_id) id: vec3u) {
    let first = vec2f(first_tree(id.xy)) - wood.rest;
    let middle = plane_of(first + 0.5 * f32(PATCH));
    let range = length(middle);
    let half_ = 58.0;
    if (range - half_ > wood.far) { return; }
    var step = ground_height(middle, range);
    if (step == -1e6) {
        let bl = stored_to(middle, 14u);
        if (bl.source == NONE) { return; }
        let bb = coarse(bl, middle);
        step = -(bb.w * (bl.edge / 16.0)) / max(0.55, dot(bb.xyz, wood.up));
    }
    let dist_mid = length(middle + wood.up * step);
    if (dist_mid + 110.0 < 0.58 * wood.crowns) { return; }
    let mid_spot = Spot(F.eye_at, F.eye_rest + middle + wood.up * step);
    let mid_up = normalize(middle + wood.up * step - F.middle);
    let y = altitude(mid_spot) - lake_level(mid_up);
    if (y < -200.0 || y > 3050.0) { return; }
    let rel = middle + wood.up * (step + 8.0);
    if (!in_view(F, rel, half_ + 56.0)) { return; }
    // Hidden only if bare terrain stands before every corner, with room for a rise inside the block.
    let z = dot(rel, F.ahead);
    if (z > 300.0) {
        let front = F.deep / (z - 120.0);
        var hidden = true;
        for (var i = 0u; i < 4u && hidden; i++) {
            let p = plane_of(first + f32(PATCH) * vec2f(f32(i & 1u), f32(i >> 1u)));
            let h = ground_height(p, range);
            hidden = h != -1e6 && point_hidden(ground, p + wood.up * (h + 42.0), front);
        }
        if (hidden && point_hidden(ground, rel + wood.up * 38.0, front)) { return; }
    }
    let slot = atomicAdd(&asked[0], 1u);
    if (slot >= FIELD * FIELD / 2u) { return; }
    blocks[slot] = id.x + FIELD * id.y;
}

@compute @workgroup_size(8,8)
fn main(@builtin(workgroup_id) which: vec3u, @builtin(local_invocation_id) id: vec3u) {
    let block = blocks[which.x];
    let off = first_tree(vec2u(block % FIELD, block / FIELD)) + vec2i(id.xy);
    let cell = vec2u(vec2i(wood.cell) + off);
    let identity = hash2(cell.x, cell.y ^ wood.seed);
    let a = unpack4x8unorm(identity);
    if (a.z >= 0.96 * wood.density) { return; }
    let c = unpack4x8unorm(hash(identity + 409u));
    let b = unpack4x8unorm(hash(identity));
    let plane = plane_of(vec2f(off) + 0.5 + 0.79 * (a.xy - 0.5) - wood.rest);
    let range = length(plane);
    let share = far_share(range);
    if (c.x >= 1.2 * share || range > wood.far) { return; }

    let step = ground_height(plane, range);
    var hill = plane + wood.up * select(0.0, step, step != -1e6);
    var hill_bed = vec4f(0.0);
    var base_h = 32.0;
    let hill_iters = select(5, 2, step != -1e6);
    for (var i = 0; i < hill_iters; i++) {
        let base_leaf = stored_to(hill, 14u);
        if (base_leaf.source == NONE) { return; }
        hill_bed = coarse(base_leaf, hill);
        base_h = base_leaf.edge / 16.0;
        let v_rise = (hill_bed.w * base_h) / max(0.55, dot(hill_bed.xyz, wood.up));
        hill -= wood.up * clamp(v_rise, -240.0, 240.0);
    }
    if (abs(hill_bed.w * base_h) > 36.0) { return; }

    let land_hill = Spot(F.eye_at, F.eye_rest + hill);
    let up = normalize(hill - F.middle);
    let y = altitude(land_hill) - lake_level(up);
    if (y < 1.25 || y > 2850.0) { return; }
    let stand = stand_at(land_hill, up, y, 0.0);
    let beach = max(sand_cover(bay_local(land_hill)), sediment(up, y));
    let raw_cover = stand.cover * (1.0 - smoothstep(0.08, 0.62, beach));
    let slope_ok = smoothstep(0.66, 0.76, dot(normalize(hill_bed.xyz), up));
    if (a.z >= wood.density * raw_cover * slope_ok) { return; }

    let hill_step = dot(hill - plane, wood.up);
    var root = select(hill, plane + wood.up * step, step != -1e6 && abs(step - hill_step) < 20.0);
    for (var i = 0; i < 2; i++) {
        let seat_leaf = stored_to(root, 19u);
        if (seat_leaf.source == NONE) { break; }
        let seat_bed = coarse(seat_leaf, root);
        let seat_h = seat_leaf.edge / 16.0;
        let seat_v = (seat_bed.w * seat_h) / max(0.55, dot(seat_bed.xyz, wood.up));
        root -= wood.up * clamp(seat_v, -6.0, 6.0);
    }
    let root_off = clamp(dot(root - hill, wood.up), -14.0, 14.0);
    root = hill + wood.up * (root_off - 0.22);

    let size = (0.53 + 0.74 * a.w) * (0.85 + 0.23 * stand.soil);
    let dist = length(root);
    // plant.wgsl draws what is left of it.
    let was = left_at(dist, wood.crowns, b.w);
    // Towards the end they go one by one, over half the way: gone together, they left a line across the land.
    let last = mix(0.33, 0.95, c.w);
    let here = min(clamp((1.2 * share - c.x) / (0.2 * share), 0.0, 1.0), 1.0 - smoothstep(last, last + 0.05, dist / wood.far));
    if (was >= 1.0 || here <= 0.0 || !in_view(F, root + wood.up * 10.0, 22.0)) { return; }
    let z = dot(root, F.ahead);
    let front_tree = F.deep / max(1.0, z - 28.0 - 0.025 * z);
    let crown_top = root + wood.up * (22.0 * size + 8.0);
    let crown_side = F.right * (6.0 * size + 2.0);
    if (z < 15.0 || (point_hidden(ground, crown_top, front_tree)
        && point_hidden(ground, crown_top - crown_side, front_tree)
        && point_hidden(ground, crown_top + crown_side, front_tree))) { return; }

    let mu = dot(F.sun, up);
    let high = max(0.0, y + lake_level(up)) * 0.001;
    var sun = SUN_POWER * sun_through(high, mu);
    if (sun.x > 0.0 && (F.flags & NO_SHADOWS) == 0u) { sun *= sun_free(root + wood.up * size * 7.0, up, max(0.15, 0.0008 * dist), 1u); }
    sun *= cloud_free(root);
    let at = inset(vec2f((mu + 0.3) / 1.3, sqrt(high / AIR)), vec2f(128, 16));
    let sky = sky_upon(whole, level_, at);

    let slot = atomicAdd(&drawn.instances, 1u);
    if (slot >= MOST_FAR) { atomicSub(&drawn.instances, 1u); return; }
    let model = tree_kind(stand, up, b.x) * 4u + (hash(identity + 88u) & 3u);
    trees[slot] = FarTree(root, size,
        vec2u(pack2x16float(sun.xy), pack2x16float(vec2f(sun.z, stand.cover))),
        vec2u(pack2x16float(sky.xy), pack2x16float(vec2f(sky.z, b.z))),
        pack4x8unorm(vec4f(was, here, 0.0, 0.0)) | (model << 16u),
        min(WIDEST, inverseSqrt(share)));
}
