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
    if (range + half_ < 0.58 * wood.crowns || range - half_ > wood.far) { return; }
    let step = ground_height(middle, range);
    if (step == -1e6) { return; }
    let y = wood.altitude + step + range * range / 12742000.0;
    if (y < -60.0 || y > 2950.0) { return; }
    let rel = middle + wood.up * (step + 8.0);
    if (!in_view(F, rel, half_ + 40.0)) { return; }
    // Hidden only if a hill stands before every corner, with room for a rise inside the block.
    let z = dot(rel, F.ahead);
    if (z > 300.0) {
        let front = F.deep / (z - 90.0);
        var hidden = true;
        for (var i = 0u; i < 4u && hidden; i++) {
            let p = plane_of(first + f32(PATCH) * vec2f(f32(i & 1u), f32(i >> 1u)));
            let h = ground_height(p, range);
            hidden = h != -1e6 && point_hidden(ground, p + wood.up * (h + 34.0), front);
        }
        if (hidden && point_hidden(ground, rel + wood.up * 30.0, front)) { return; }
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
    if (step == -1e6) { return; }
    var rel = plane + wood.up * step;
    let dist = length(rel);
    // plant.wgsl draws what is left of it.
    let was = left_at(dist, wood.crowns, b.w);
    // Towards the end they go one by one, over half the way: gone together, they left a line across the land.
    let last = mix(0.33, 0.95, c.w);
    let here = min(clamp((1.2 * share - c.x) / (0.2 * share), 0.0, 1.0), 1.0 - smoothstep(last, last + 0.05, dist / wood.far));
    if (was >= 1.0 || here <= 0.0 || !in_view(F, rel + wood.up * 8.0, 14.0)) { return; }
    let z = dot(rel, F.ahead);
    if (z < 40.0 || point_hidden(ground, rel + wood.up * 22.0, F.deep / (z - 12.0 - 0.01 * z))) { return; }

    let land = Spot(F.eye_at, F.eye_rest + rel);
    let up = normalize(rel - F.middle);
    let y = altitude(land) - lake_level(up);
    if (y < 1.25 || y > 2850.0) { return; }
    let stand = stand_at(land, up, y, 0.0);
    if (a.z >= wood.density * stand.cover * (1.0 - smoothstep(0.08, 0.62, sediment(up, y)))) { return; }

    // A chart is coarse out here. Ask the stored ground, and again from where it says.
    var rise = 0.0;
    var h = 0.0;
    var bed = vec4f(0.0);
    for (var i = 0; i < 2; i++) {
        let leaf = stored_to(rel, 20u);
        if (leaf.source == NONE) { return; }
        bed = coarse(leaf, rel);
        h = leaf.edge / 16.0;
        rise = bed.w * h;
        if (abs(rise) < 0.4) { break; }
        rel -= wood.up * clamp(rise, -4.0 * h, 4.0 * h);
    }
    if (abs(rise) > 0.43 + 0.7 * h || dot(normalize(bed.xyz), wood.up) < 0.73) { return; }

    let mu = dot(F.sun, up);
    let high = max(0.0, y + lake_level(up)) * 0.001;
    let size = (0.53 + 0.74 * a.w) * (0.85 + 0.23 * stand.soil);
    var sun = SUN_POWER * sun_through(high, mu);
    if (sun.x > 0.0 && (F.flags & NO_SHADOWS) == 0u) { sun *= sun_free(rel + wood.up * size * 7.0, up, 0.3 * h, 1u); }
    sun *= cloud_free(rel);
    let at = inset(vec2f((mu + 0.3) / 1.3, sqrt(high / AIR)), vec2f(128, 16));
    let sky = textureSampleLevel(whole, level_, at, 0, 0.0).rgb + NIGHT;

    let slot = atomicAdd(&drawn.instances, 1u);
    if (slot >= MOST_FAR) { atomicSub(&drawn.instances, 1u); return; }
    let model = tree_kind(stand, up, b.x) * 4u + (hash(identity + 88u) & 3u);
    trees[slot] = FarTree(rel, size,
        vec2u(pack2x16float(sun.xy), pack2x16float(vec2f(sun.z, stand.cover))),
        vec2u(pack2x16float(sky.xy), pack2x16float(vec2f(sky.z, b.z))),
        pack4x8unorm(vec4f(was, here, 0.0, 0.0)) | (model << 16u),
        min(WIDEST, inverseSqrt(share)));
}
