//! uses field forest stored chart sun air sky stand overhead meadow flora
// WHY: roots each plant in a permanent place. Rings lie around the eye, each with a quarter as many as the one before, and those are
// among the ones before, so a bush seen far off is the bush one walks up to. Where most of one kind stands is a matter of stretches a
// dozen metres wide with ragged edges: a real meadow is not sown evenly.
@group(0) @binding(4) var<storage, read_write> herbs: array<Herb>;
@group(0) @binding(5) var<storage, read_write> lists: array<u32>;
@group(0) @binding(6) var<storage, read_write> draws: array<HerbDraw, 7>;
@group(0) @binding(7) var<uniform> kinds: array<Kind, KINDS>;
@group(0) @binding(8) var<uniform> charts: array<Chart, ON_HAND>;
@group(0) @binding(9) var depths: texture_depth_2d_array;
@group(0) @binding(10) var tiles: texture_2d_array<f32>;
@group(0) @binding(11) var tops: texture_2d_array<f32>;
@group(0) @binding(12) var level_: sampler;
@group(0) @binding(13) var nearer: sampler_comparison;
@group(0) @binding(14) var through: texture_2d<f32>;
@group(0) @binding(15) var whole: texture_2d_array<f32>;
@group(0) @binding(16) var many: texture_2d<f32>;
@group(0) @binding(17) var added: texture_3d<f32>;
@group(0) @binding(18) var left_: texture_3d<f32>;
@group(0) @binding(19) var ground: texture_2d<f32>;
@group(0) @binding(20) var sun_rows : texture_2d<u32>;      // sun.wgsl

fn within(x: f32, span: vec2f, soft: f32) -> f32 {
    return smoothstep(span.x - soft, span.x + soft, x) * (1.0 - smoothstep(span.y - soft, span.y + soft, x));
}
fn likes(k: Kind, c: Climate, shade: f32, wet: f32) -> f32 {
    let dampness = mix(1.0 - wet * (1.0 - k.wet), wet, smoothstep(0.75, 1.0, k.wet));
    return k.share * within(c.warm, k.warm, 1.0) * within(c.rain, k.rain, 60.0) * within(shade, k.shade + vec2f(-0.06, 0.06), 0.06) * dampness;
}

// Which of its four a place passes on to the next ring.
fn heir(place: vec2i, ring: u32) -> vec2i {
    let h = hash2(bitcast<u32>(place.x) ^ (ring * 7919u), bitcast<u32>(place.y) ^ grass.seed);
    return place * 2 + vec2i(i32(h & 1u), i32((h >> 1u) & 1u));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let ring = id.z;
    let across = i32(WIDTH << ring);
    let anchor = vec2i(grass.cell);
    let middle = anchor >> vec2u(ring + 1u);
    let own = middle + vec2i(id.xy) - i32(SQUARE / 2u);
    var place = own;
    for (var r = ring; r > 0u; r--) { place = heir(place, r); }
    // How far up it is passed on: to the next ring, and at least to the third, where bushes stand.
    let next = own >> vec2u(1u);
    let stays = all(heir(next, ring + 1u) == own);
    var lasting = ring >= 2u;
    if (ring == 1u) { lasting = stays; }
    if (ring == 0u && stays) { lasting = all(heir(next >> vec2u(1u), 2u) == next); }

    let identity = hash2(bitcast<u32>(place.x) + 41u, bitcast<u32>(place.y) ^ grass.seed);
    let a = unpack4x8unorm(identity);
    let b = unpack4x8unorm(hash(identity));
    let shift = (vec2f(place * i32(WIDTH) - anchor) - grass.rest) + f32(WIDTH) * (0.5 + 0.92 * (a.xy - 0.5));
    let plane = shift.x * grass.dx + shift.y * grass.dz;
    let range = length(plane);
    let rim = 0.3 * f32(across) * f32(SQUARE / 2u) * 0.94;
    let farthest = select(grass.reach, max(grass.reach, grass.brush), lasting);
    if (range >= min(rim, farthest) || (ring > 0u && range < 0.5 * rim)) { return; }
    var fade = select(1.0 - smoothstep(0.62 * rim, 0.97 * rim, range), 1.0, stays && ring + 1u < RINGS);
    if (fade <= 0.01) { return; }
    // Neither a herb nor a bush would come up here in the best of soils.
    if (b.w >= 0.9 * grass.flowers && !(lasting && a.z < 0.55 * grass.flowers)) { return; }

    let step = ground_height(plane, range);
    if (!lasting && step == -1e6) { return; }
    var hill = plane + grass.up * select(0.0, step, step != -1e6);
    var hill_bed = vec4f(0.0);
    if (lasting) {
        var base_h = 32.0;
        let hill_iters = select(5, 2, step != -1e6);
        for (var i = 0; i < hill_iters; i++) {
            let base_leaf = stored_to(hill, 14u);
            if (base_leaf.source == NONE) { return; }
            hill_bed = coarse(base_leaf, hill);
            base_h = base_leaf.edge / 16.0;
            let v_rise = (hill_bed.w * base_h) / max(0.55, dot(hill_bed.xyz, grass.up));
            hill -= grass.up * clamp(v_rise, -240.0, 240.0);
        }
        if (abs(hill_bed.w * base_h) > 36.0) { return; }
    } else {
        let base_leaf = stored_to(hill, 14u);
        if (base_leaf.source == NONE) { return; }
        hill_bed = coarse(base_leaf, hill);
    }
    let hill_step = dot(hill - plane, grass.up);
    var rel = select(hill, plane + grass.up * step, step != -1e6 && (!lasting || abs(step - hill_step) < 20.0));
    if (lasting) {
        for (var i = 0; i < 2; i++) {
            let seat_leaf = stored_to(rel, 19u);
            if (seat_leaf.source == NONE) { break; }
            let seat_bed = coarse(seat_leaf, rel);
            let seat_h = seat_leaf.edge / 16.0;
            let seat_v = (seat_bed.w * seat_h) / max(0.55, dot(seat_bed.xyz, grass.up));
            rel -= grass.up * clamp(seat_v, -4.0, 4.0);
        }
        let rel_off = clamp(dot(rel - hill, grass.up), -14.0, 14.0);
        rel = hill + grass.up * (rel_off - 0.03);
    }
    let check_pos = select(rel, hill, lasting);
    let land = Spot(F.eye_at, F.eye_rest + check_pos);
    let up = normalize(check_pos - F.middle);
    let seat_land = Spot(F.eye_at, F.eye_rest + rel);
    let seat_up = normalize(rel - F.middle);
    let y = select(altitude(land) - lake_level(up), min(altitude(land) - lake_level(up), altitude(seat_land) - lake_level(seat_up)), lasting);
    let shore = mix(1.55, 0.08, grass.lake);
    if (y < shore || y > 3200.0) { return; }
    let slope_ok = smoothstep(0.69, 0.79, dot(normalize(hill_bed.xyz), up));
    if (slope_ok <= 0.01) { return; }

    // From high up what lies right below is far off too.
    let straight = length(rel);
    if (straight >= farthest) { return; }
    // A bush beside the picture may throw its shadow into it.
    if (!in_view(F, rel + grass.up * 0.7, select(2.0, 7.0, lasting && range < 80.0))) { return; }

    // The soil the grass wants, too: sow.wgsl.
    let beach = max(sand_cover(bay_local(land)), sediment(up, y));
    let rocky = noise_in(land, 12u, 91u) + 0.4 * noise_in(land, 11u, 92u);
    let dry = arid_at(land);
    let soil = smoothstep(shore, mix(3.4, 0.7, grass.lake), y) * (1.0 - smoothstep(0.16, 0.7, beach)) * (1.0 - smoothstep(0.1, 0.5, rocky))
        * (1.0 - smoothstep(0.77, 0.98, snow_on(up, y))) * (1.0 - 0.93 * region(up, SITE_BASALT)) * (1.0 - smoothstep(0.80, 0.98, dry));
    if (soil <= 0.05) { return; }
    if (WITH_CLAY && basin(up) > 0.0 && clay_at(patch_at(land), up, y) > 0.3) { return; }
    let stand = stand_at(land, up, y, 0.0);
    let wet = grass.lake * (1.0 - smoothstep(0.9, 2.6, y));
    let here = climate_of(up, y, dry);

    // Bushes come first, where one can stand; then the herbs. Most plants of a stretch take after it, some go their own way.
    let field = noise_in(land, 15u, 911u) + 0.55 * noise_in(land, 12u, 912u);
    let blown = (place + vec2i((b.xy - 0.5) * 13.0)) >> vec2u(4u);
    let stretch = hash2(bitcast<u32>(blown.x) + 77u, bitcast<u32>(blown.y) ^ grass.seed);
    let lots = select(stretch, identity, a.w > 0.72);
    var sums = vec2f(0.0);          // of herbs, of bushes
    var picks = vec2u(KINDS);
    var least = vec2f(1e9);
    // One kind of each, by its weight. Every kind draws a lot of its own here, so a weight that shifts a little as the eye moves changes
    // the choice only where two were all but even. One lot shared out among them turned eleven plants in 456 into others within five metres.
    for (var i = 0u; i < KINDS; i++) {
        let w = likes(kinds[i], here, stand.cover, wet);
        if (w <= 0.0) { continue; }
        let which = u32(kinds[i].form == SHRUB);
        let lot = -log(max(unit(hash2(lots, i)), 1e-6)) / w;
        if (lot < least[which]) { least[which] = lot; picks[which] = i; }
        sums[which] += w;
    }
    let scrub = noise_in(land, 14u, 915u) + 0.5 * noise_in(land, 11u, 916u);
    let bush = lasting && a.z < 0.55 * grass.flowers * min(1.0, sums.y) * soil * slope_ok * smoothstep(0.02, 0.36, scrub);
    if (!bush && b.w >= grass.flowers * min(1.0, sums.x) * soil * slope_ok * (0.05 + 0.85 * smoothstep(-0.10, 0.34, field))) { return; }
    let kind = select(picks.x, picks.y, bush);
    if (kind == KINDS) { return; }
    let k = kinds[kind];
    let reach = select(grass.reach, grass.brush, bush);
    let seen_from = 1.0 - smoothstep(0.7 * reach, reach, straight);
    if (seen_from <= 0.0) { return; }
    // Bracken stands in clumps, thinner and lower towards their edges.
    let clump = smoothstep(-0.16, 0.40, noise_in(land, 11u, 921u) + 0.4 * noise_in(land, 9u, 922u));
    if (k.form == FERN && b.y > 0.10 + 0.75 * clump) { return; }

    var h_cell = 0.25;
    if (!bush) {
        let leaf = stored_to(rel, 20u);
        if (leaf.source == NONE) { return; }
        let bed = coarse(leaf, rel);
        h_cell = leaf.edge / 16.0;
        let h_src = h_cell * f32(1u << (leaf.level - leaf.of_));
        let rise = bed.w * h_cell;
        let chart_m = 0.028 * range;
        let pos_tol = 0.17 + 0.30 * h_src + 0.45 * chart_m;
        let neg_tol = 0.35 + 0.60 * h_src + 0.65 * chart_m;
        let rise_ok = (1.0 - smoothstep(pos_tol, pos_tol + 0.22 + 0.25 * h_src, rise))
            * (1.0 - smoothstep(neg_tol, neg_tol + 0.35 + 0.35 * h_src, -rise));
        fade *= rise_ok;
        if (fade <= 0.01) { return; }
        if (!lasting) { rel -= grass.up * (clamp(rise, 0.0, 0.28) + 0.03); }
    }
    let z = dot(rel, F.ahead);
    if (z > 6.0) {
        let front_h = F.deep / (z - 2.0 - 0.02 * z);
        let top_h = rel + grass.up * (k.high + 0.55);
        var hid = point_hidden(ground, top_h, front_h);
        if (hid && k.form >= FERN) {
            let span_h = F.right * (0.75 * k.wide * max(0.5, k.high));
            hid = point_hidden(ground, top_h - span_h, front_h) && point_hidden(ground, top_h + span_h, front_h);
        }
        if (hid) { return; }
    }
    let dist = length(rel);

    // Among tall grass a flower grows until it sees the sky.
    let sward = grass.height * (0.60 - 0.30 * grass.cold) * smoothstep(0.1, 0.6, soil);
    var high = k.high * (0.78 + 0.44 * a.w);
    if (k.form < FERN) { high = max(high, sward * (0.86 + 0.40 * a.w)); }
    if (k.form == FERN) { high *= 0.62 + 0.45 * clump; }
    let size = select(0.42, max(0.42, high), bush);
    let d = dist * 0.42 / size;
    let count = 4.0 + 8.0 * (1.0 - smoothstep(17.0, 34.0, d)) + 16.0 * (1.0 - smoothstep(6.0, 12.0, d));
    let lod = select(select(0u, 1u, count <= 12.0), 2u, count <= 4.0);
    // Far off each stands for those that are left out, but not for so many that single dots would shine: beyond, they pale.
    // A bush far off spreads a little for those that are gone: three in four go from one ring to the next.
    let spreads = select(1.0, pow(max(1.0, range / 170.0), 0.42), bush);
    if (bush) { high *= pow(spreads, 0.45); }
    let stands = select(clamp(range / 27.0, 1.0, 10.0), spreads, k.form >= FERN);
    let px = high * F.focal / max(z, 0.1);
    if (k.form >= FERN) {
        fade *= smoothstep(0.82, 1.40, px);
        if (fade <= 0.01) { return; }
    }

    let drift = vec3f(-0.36, 0.83, 0.41);
    let front = noise_in(Spot(land.at, land.rest - drift * grass.time * 5.0), 12u, 113u);
    let curl = noise_in(Spot(land.at, land.rest - drift * grass.time * 2.5), 10u, 184u);
    let breeze = normalize(grass_local(drift).xz);
    let bend = grass.wind * (breeze * (0.40 + 0.80 * front + 0.30 * curl) + vec2f(-breeze.y, breeze.x) * 0.3 * curl) * select(select(0.42, 0.20, k.form == SPIKE), 0.14, bush);

    let mu = dot(F.sun, up);
    let above = max(0.0, y + lake_level(up)) * 0.001;
    var sun = SUN_POWER * sun_through(above, mu);
    if (sun.x > 0.0 && (F.flags & NO_SHADOWS) == 0u) { sun *= sun_free(rel + grass.up * high * 0.7, up, max(0.02, 0.35 * h_cell), 2u); }
    sun *= cloud_free(rel);
    let at = inset(vec2f((mu + 0.3) / 1.3, sqrt(clamp(above / AIR, 0.0, 1.0))), vec2f(128, 16));
    var sky = sky_upon(whole, level_, at);
    var haze = vec3f(0.0);
    if (dist >= 20.0 && z > F.near) {
        let s = sqrt(clamp((dist * 0.001 - F.haze_near) / (F.haze_far - F.haze_near), 0.0, 1.0)) * 32.0;
        let uv = (axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * F.focal / z) / vec2f(F.width, F.height);
        let w = vec3f(clamp(uv, vec2f(0.0), vec2f(1.0)), (max(s, 1.0) - 0.5) / 32.0);
        let first = min(s, 1.0);
        let air = mix(vec3f(1.0), textureSampleLevel(left_, level_, w, 0.0).rgb, first);
        haze = textureSampleLevel(added, level_, w, 0.0).rgb * first;
        sun *= air; sky *= air;
    }

    let key = atomicAdd(&draws[4].instances, 1u);
    if (key >= MAX_HERBS) { return; }
    let parts = PARTS[lod];
    let slot = atomicAdd(&draws[lod].instances, parts) / parts;
    if (slot >= ROOM[lod]) { atomicSub(&draws[lod].instances, parts); return; }
    lists[list_of(lod) + slot] = key;
    herbs[key] = Herb(rel, high * sqrt(fade * seen_from), sun, count, sky, stands, haze, identity, pack2x16float(bend), kind, vec2u(0u));
    if ((bush && dist < 310.0) || (k.form == FERN && dist < 90.0)) {
        let i = atomicAdd(&draws[3].instances, 1u);
        if (i < ROOM.w) {
            lists[list_of(3u) + i] = key;
            atomicAdd(&draws[5].instances, 1u);
            atomicAdd(&draws[6].instances, 1u);
        } else { atomicSub(&draws[3].instances, 1u); }
    }
}
