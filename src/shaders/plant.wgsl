//! uses field forest stored chart sun air sky stand overhead woodland
// WHY: root each tree in a permanent cell. Check the surface against the
// underlying field so that neither a pebble nor a cliff becomes a nursery.
@group(0) @binding(4) var<storage,read_write> trees: array<Tree>;
@group(0) @binding(5) var<storage,read_write> order: array<u32>;
@group(0) @binding(6) var<storage,read_write> draws: array<TreeDraw,12>;
@group(0) @binding(8) var<uniform> charts: array<Chart, ON_HAND>;
@group(0) @binding(9) var depths: texture_depth_2d_array;
@group(0) @binding(10) var tiles: texture_2d_array<f32>;
@group(0) @binding(11) var tops: texture_2d_array<f32>;
@group(0) @binding(12) var level_: sampler;
@group(0) @binding(13) var nearer: sampler_comparison;
@group(0) @binding(14) var through: texture_2d<f32>;
@group(0) @binding(15) var whole: texture_2d_array<f32>;
@group(0) @binding(16) var many: texture_2d<f32>;
@group(0) @binding(17) var sun_rows : texture_2d<u32>;      // sun.wgsl

fn enqueue_crown(lod: u32, key: u32) {
    let wood_count = wood.woodCounts[lod];
    let slot = atomicAdd(&draws[lod].instances, wood_count) / wood_count;
    order[lod * GROVE * GROVE + slot] = key;
    atomicAdd(&draws[9u + lod].instances, wood.leafCounts[lod]);
}

fn enqueue(index: u32, key: u32) {
    let count = wood.counts[index % 3u];
    let slot = atomicAdd(&draws[index].instances, count) / count;
    order[index * GROVE * GROVE + slot] = key;
}

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let cell = wood.cell+id.xy-GROVE/2u;
    let key = id.x+GROVE*id.y;
    // The nearby contact pass also asks about cells behind the eye.
    if (all(abs(vec2i(id.xy)-i32(GROVE/2u))<=vec2i(12))) { trees[key].size=0.0; }
    let identity = hash2(cell.x,cell.y^wood.seed);
    let a = unpack4x8unorm(identity);
    let b = unpack4x8unorm(hash(identity));
    let shift = vec2f(id.xy)-f32(GROVE)/2.0+0.5+0.79*(a.xy-0.5)-wood.rest;
    let plane = shift.x*wood.dx+shift.y*wood.dz;
    let range = length(plane);
    if (range > wood.reach + 40.0) { return; }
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

    // Seat the trunk root on the local 0.5 m ground field without ever changing existence.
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

    let dist = length(root);
    let seen = in_view(F, root + wood.up * 10.0, 22.0);
    let mu = dot(F.sun, wood.up);
    // Include off-screen trees that can throw shade into the view.
    let casts = mu > 0.0 && wood.shade > 0.0 && (F.flags & NO_SHADOWS) == 0u &&
        (dist < 114.0 || in_view(F, root, 85.0));
    if ((!seen && !casts && dist > 85.0) || dist > wood.reach) { return; }

    let kind = tree_kind(stand, up, b.x);
    let model = kind * 4u + (hash(identity + 88u) & 3u);
    let size = (0.53 + 0.74 * a.w) * (0.85 + 0.23 * stand.soil);
    let angle = b.y * 6.2831853;
    let land = Spot(F.eye_at, F.eye_rest + root);
    // Same gust as the grass, with the slower response of a heavy crown.
    let gust = noise_in(Spot(land.at, land.rest - DRIFT * (wood.time - 0.32) * 5.0), 12u, 113u);
    let sway = wood.wind * (0.11 + 0.22 * gust + 0.055 * sin(wood.time * 1.8 + angle));

    let high = max(0.0, y + lake_level(up)) * 0.001;
    var sun = SUN_POWER * sun_through(high, mu);
    if (sun.x > 0.0 && (F.flags & NO_SHADOWS) == 0u) {
        sun *= sun_free(root + wood.up * size * 7.0, wood.up, 0.055, 3u);
    }
    sun *= cloud_free(root);
    let at = inset(vec2f((mu + 0.3) / 1.3, sqrt(high / AIR)), vec2f(128, 16));
    let sky = sky_upon(whole, level_, at);
    let fade = left_at(dist, wood.reach, b.w);
    let crown = min(fade, left_at(dist, wood.crowns, b.w));
    if (fade <= 0.0) { return; }
    trees[key] = Tree(root,size,vec2f(cos(angle),sin(angle)),sway,model,sky,b.z,sun,pack2x16unorm(vec2f(fade,crown)));
    let d = dist/size;
    // Cross-fade the same forks through a band of projected sizes.
    let t = crown_lod(d);
    let lod = u32(t);
    if (seen) {
        // The last list holds a single soft footprint per distant crown.
        if (dist>520.0 && sun.y>0.0 && casts) {
            let slot = atomicAdd(&draws[5].instances,1u);
            order[5u*GROVE*GROVE+slot] = key;
        }
        if (crown>0.0) {
            enqueue_crown(lod,key);
            if (fract(t)>0.0) { enqueue_crown(lod+1u,key); }
        }
    }
    if (casts) {
        let uv = abs(light_xy(root+wood.up*size*6.0));
        let extent = max(uv.x,uv.y);
        if (extent<SPAN+16.0 && dist<114.0) {
            enqueue(3u+min(1u,lod),key);
            if (t>0.0 && t<1.0) { enqueue(4u,key); }
        }
        if (extent<4.0*SPAN+16.0 && dist<475.0) { enqueue(7u,key); }
        if (extent<16.0*SPAN+16.0) { enqueue(8u,key); }
    }
}
