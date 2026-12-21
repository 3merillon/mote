//! uses field forest stored sea swell breaker current volume
// WHY: kelp and sediment must begin on real rock, even on a submerged arch.
// Locate the first bed and share one wave and current sample per column.
@group(0) @binding(4) var level_ : sampler;
@group(0) @binding(5) var<storage, read_write> plants : array<Column>;

const BED_LIMIT = 36.0;

// Small groups spread this sparse grid of long, independent searches
// over more of the card. The comparison pipeline uses the old group size.
override ROOT_GROUP: u32 = 16u;
override FULL_SEARCH: bool = false;

@compute @workgroup_size(ROOT_GROUP)
fn main(@builtin(global_invocation_id) id: vec3u) {
    plants[id.x] = Column();
    let up = normalize(-F.middle);
    let a = abs(up);
    let axis = select(select(2u, 1u, a.y > a.z), 0u, a.x > max(a.y, a.z));
    let i = (axis + 1u) % 3u;
    let j = (axis + 2u) % 3u;
    // Two metre grid fixed to the world. Orthogonally project the eye
    // to the sea before choosing cells so a dive doesn't shift the edges.
    let origin = vec2i(F.eye_at[i], F.eye_at[j]);
    let rest = vec2f(F.eye_rest[i], F.eye_rest[j]);
    let top = rest - sea.height * vec2f(up[i], up[j]);
    let centre = (origin >> vec2u(9u)) + vec2i(floor(0.5 * (top + vec2f(origin & vec2i(511)) * STEP)));
    let cell = centre + vec2i(i32(id.x % 64u), i32(id.x / 64u)) - 32;
    let seed = hash2(u32(cell.x), u32(cell.y));
    let offset = vec2f(cell * 512 - origin) * STEP + 0.15
               + 1.7 * vec2f(unit(hash(seed)), unit(hash(seed + 1u)));
    var p = vec3f(0.0);
    p[i] = offset.x - rest.x;
    p[j] = offset.y - rest.y;
    p[axis] = (-sea.height - dot(p, up)) / up[axis];
    let range = length(p + sea.height * up);
    let plant = unit(seed) < 0.26 && range < sea.kelpRange && sea.kelp > 0.0;
    let near = sea.height < -sea.peak - 0.85 && range < 18.0 && (sea.silt > 0.0 || sea.bubbles > 0.0);
    if (!plant && !near) { return; }
    let top_node = tree_root(p);
    let end = p - BED_LIMIT * up;
    let shared_path = !FULL_SEARCH && top_node.node != NONE && top_node.node == tree_root(end).node;
    var branch = top_node;
    if (shared_path) { branch = descend(top_node, p, DEEPEST, true, end); }
    var depth = 0.0;
    for (var step = 0; step < 36; step++) {
        let here = p - depth * up;
        var start = branch;
        if (!shared_path) { start = tree_root(here); }
        let leaf = descend(start, here, DEEPEST, false, here);
        if (leaf.source == NONE) { return; }
        let field_at = coarse(leaf, here);
        let distance = field_at.w * leaf.edge / 16.0;
        if (distance < 0.035) {
            if (depth < 0.42) { return; }
            let facing = dot(field_at.xyz, up);
            let grow = plant && depth > 2.0 && facing > 0.28;
            if (!grow && !near) { return; }
            let front = breaker(p, up, sea.swell);
            let wave = surface(p, up, sea.swell, front);
            // Orbital motion decays with depth. Rebound and white water
            // mark the parts of the shallows where the bed is stirred most.
            let back = front.back;
            // Aeration lingers after the breaking front has passed.
            let prior = heights(past(p, 0u), 0.68, 0.0);
            let crest = max(wave.height, 0.79 * sea.swell * prior);
            let air = max(back.w, sea.breakers * smoothstep(0.08, 0.34, crest)
                    * smoothstep(0.028, 0.17, length(wave.gradient) + 0.28 * abs(wave.speed)));
            let orbital = (0.32 * sea.swell + abs(wave.speed) + length(wave.drift)) * exp(-0.235 * depth);
            let travel = length(here - sea.wake);
            let kick = sea.agitation * (1.0 - smoothstep(0.5, 3.2, travel));
            let stir = smoothstep(0.01, 0.40, orbital + abs(back.y) + air * exp(-0.29 * depth) + kick)
                     * smoothstep(0.08, 0.72, facing);
            let tip = here + up * min(depth, 0.7 * (depth + 0.18));
            let incident = incident_flow(p, up, max(0.0, -sea.height - dot(tip,up)), 0.0).xyz;
            let delta = current_at(tip, up, incident) - incident;
            let drift = 0.55 * sea.current * (delta - up * dot(delta,up)) + sea.current * (wave.drift * exp(-0.13 * depth) + approach(up) * (0.22 * sea.swell + back.y));
            // Both stems stay between the buried root and sea level along up.
            // Their lateral bend is bounded by hypot(0.306, 0.105) times
            // length, plus drift. Even the longest tilted blade adds < 2.9 m.
            // launch rejects a section if either endpoint is behind the eye.
            let root = here - up * 0.18;
            let far = max(dot(root, F.ahead), dot(p, F.ahead));
            let bound = 0.325 * (depth + 0.18) + length(drift) + 2.9;
            let visible = FULL_SEARCH || far + bound >= 0.0;
            // The absolute seed still supplies bubbles and sediment.
            let tag = (unit(hash(seed + 2u)) + 0.01) * select(-1.0, 1.0, grow && visible);
            plants[id.x] = Column(here, tag, drift, stir, wave.height, air);
            return;
        }
        depth += clamp(0.86 * distance, 0.04, 2.0);
        if (depth > BED_LIMIT) { return; }
    }
}
