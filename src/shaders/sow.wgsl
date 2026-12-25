//! uses field forest stored chart sun air sky stand overhead meadow
// WHY: sample the local terrain once per visible tuft across nested rings.
// Early annulus, frustum and screen-depth culling skip hidden valleys and
// off-screen cells before touching the stored field or shadow charts.
@group(0) @binding(4) var<storage, read_write> tufts: array<Tuft>;
@group(0) @binding(5) var<storage, read_write> visible: array<u32>;
@group(0) @binding(6) var<storage, read_write> draws: array<TuftDraw,6>;
@group(0) @binding(7) var<storage, read_write> trail: array<vec4u>;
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

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    // Nested power-of-two rings share one world-anchored cell grid so jitter,
    // cover and wind stay fixed to the ground while the camera moves.
    let ring = select(0u, id.z, EARTHLIKE);
    let stride = 1i << ring;
    let side = select(PLOT, RING, EARTHLIKE);
    let anchor = vec2i(grass.cell);
    let origin = (anchor - select(vec2i(0), vec2i(stride - 1), anchor < vec2i(0))) / stride;
    let cell = vec2u(origin) + id.xy - side / 2u;
    let identity = select(id.x + id.y * PLOT, identity_of(cell) ^ hash(ring * 193u + 17u), EARTHLIKE);
    let seed = unpack4x8unorm(hash(identity + 177u));
    let jitter = select(0.86, 0.94, ring > 0u);
    let offset = vec2f(id.xy) + 0.5 + jitter * (seed.xy - 0.5) - f32(side) / 2.0;
    let shift = offset * f32(stride) - vec2f(anchor - origin * stride) - grass.rest;
    var plane = shift.x * grass.dx + shift.y * grass.dz;
    let radial = length(shift);
    let s_f = f32(stride);
    let cell_m = 0.3 * s_f;

    var ring_w = 1.0;
    var plot_fade = 1.0;
    var eye_height = grass.altitude;
    if (EARTHLIKE) {
        let w_in = select(1.0, smoothstep(46.0 * s_f, 62.0 * s_f, radial), ring > 0u);
        let w_out = 1.0 - smoothstep(92.0 * s_f, 124.0 * s_f, radial);
        ring_w = w_in * w_out;
    } else {
        let base_origin = bank_point(F, vec3f(0));
        plane = bank_vector(vec3f(offset.x * 0.25 + 16.0 - base_origin.x, 0, offset.y * 0.25 - 14.0 - base_origin.z));
        plot_fade = 1.0 - smoothstep(46.0, 63.5, length(offset) * 0.25);
        eye_height = base_origin.y;
    }
    let range = length(plane);
    if (ring_w <= 0.0 || plot_fade <= 0.0 || range >= grass.reach) { return; }

    let half_view = (0.5 * vec2f(F.width, F.height) + 1.0) / F.focal;
    let margin = 2.0 + 0.55 * cell_m;
    // Pre-cull columns completely behind or outside the horizontal frustum
    // before sampling the overhead height charts. Keep close cells for footsteps.
    if (range > 1.5) {
        let step_lo = max(-eye_height - 16.0, -range * 1.25 - 140.0);
        let step_hi = min(3220.0 - eye_height, range * 1.25 + 140.0);
        let uz = dot(grass.up, F.ahead);
        let ux = dot(grass.up, F.right);
        let pz = dot(plane, F.ahead);
        let px = dot(plane, F.right);
        let z_max = pz + max(uz * step_lo, uz * step_hi);
        if (z_max < -margin) { return; }
        let x_min = max(0.0, abs(px) - abs(ux) * max(abs(step_lo), abs(step_hi)));
        if (x_min > half_view.x * (max(z_max, 0.0) + margin) + margin) { return; }
    }

    let step = ground_height(plane, range);
    if (step == -1e6) { return; }
    let rel = plane + grass.up * step;
    let dist = length(rel);
    let z = dot(rel, F.ahead);
    let across = abs(vec2f(dot(rel, F.right), dot(rel, F.up)));
    // Leave room for tall seed heads, wide outer swards and footsteps behind the eye.
    if (dist >= grass.reach || z < -margin || any(across > half_view * (max(z, 0.0) + margin) + margin)) { return; }

    let land = Spot(F.eye_at, F.eye_rest + rel);
    let up_here = select(grass.up, normalize(rel - F.middle), EARTHLIKE);
    let y = select(step + eye_height, altitude(land) - lake_level(up_here), EARTHLIKE);
    let shore = mix(1.55, 0.08, grass.lake);
    if (y < shore || y > 3200.0) { return; }

    let beach = max(sand_cover(bay_local(land)), sediment(up_here, y));
    let rocky = noise_in(land, 12u, 91u) + 0.4 * noise_in(land, 11u, 92u);
    let tuft = noise_in(land, 9u, 45u);
    let soil = smoothstep(shore, mix(3.65, 0.74, grass.lake), y + 0.48 * tuft) * (1.0 - smoothstep(0.16, 0.78, beach));
    let shelter = 1.0 - smoothstep(0.07, 0.53, rocky + 0.24 * tuft);
    let dryland = select(0.0, arid_at(land), EARTHLIKE);
    let drybelt = smoothstep(0.22, 0.84, dryland);
    let live = (1.0 - smoothstep(0.77, 0.98, snow_on(up_here, y))) * (1.0 - region(up_here, SITE_BASALT) * 0.93);
    let growth = 1.0 - 0.61 * drybelt - 0.25 * grass.cold;
    let reeds = reed_cover(y);
    let gaps = 1.0 - reeds * 0.69 * smoothstep(-0.18, 0.17, tuft + 0.4 * rocky);
    let cover = gaps * soil * (0.20 + 0.80 * shelter) * live * growth * select(1.0 - smoothstep(0.68, 0.94, dryland), grass_by(climate_of(up_here, y, dryland), up_here), EARTHLIKE);
    if (cover * grass.density <= 0.54 * seed.z) { return; }
    if (WITH_CLAY && EARTHLIKE && basin(up_here) > 0.0 && clay_at(patch_at(land), up_here, y) > 0.35 + 0.5 * seed.x) { return; }      // only the odd tuft roots in dried mud

    // Skip tufts completely hidden behind foreground hills before walking the
    // stored field or shadow charts. Sample three points across wide cells so
    // tufts peeking past a boulder or over a ridge crest are never culled.
    if (range > 4.0 && z > 2.0) {
        let top = rel + grass.up * 1.45;
        let front_z = max(0.1, z - 0.85 * cell_m - 1.8);
        let front_near = F.deep / front_z;
        if (point_hidden(ground, top, front_near)) {
            if (ring == 0u) {
                if (point_hidden(ground, rel + grass.up * 0.4, front_near)) { return; }
            } else {
                let side_off = F.right * (0.55 * cell_m);
                if (point_hidden(ground, top - side_off, front_near) && point_hidden(ground, top + side_off, front_near)) { return; }
            }
        }
    }

    // Level 19 is the last field before any boulder is swallowed. Keep exact
    // near-field boulder exclusion; relax height tolerance on coarse distant
    // bricks where chart texels and parent splines naturally differ on slopes.
    let leaf = stored_to(rel, 20u);
    if (leaf.source == NONE) { return; }
    let bed = coarse(leaf, rel);
    let h_cell = leaf.edge / 16.0;
    let h_src = h_cell * f32(1u << (leaf.level - leaf.of_));
    let rise = bed.w * h_cell;
    var slope_n = normalize(bed.xyz);
    if (EARTHLIKE && range > 20.0) {
        let base_leaf = stored_to(rel, 17u);
        if (base_leaf.source != NONE) {
            slope_n = normalize(mix(slope_n, normalize(coarse(base_leaf, rel).xyz), smoothstep(20.0, 48.0, range)));
        }
    }
    let slope = -grass_local(bed.xyz).xz / max(0.3, dot(bed.xyz, grass.up));
    let extra = max(0.0, h_src - 0.5) + 0.45 * (0.028 * range);
    let tol_lo = 0.065 + 0.40 * extra;
    let tol_hi = 0.21 + min(0.21, 0.25 * h_src) + 1.25 * extra;
    let rise_err = select(-rise * 0.55, rise, rise >= 0.0);
    let firm = (1.0 - smoothstep(tol_lo, tol_hi, rise_err)) * smoothstep(0.73, 0.94, dot(slope_n, up_here));
    let fade = (1.0 - smoothstep(0.68 * grass.reach, grass.reach, dist)) * plot_fade;
    let vigour = smoothstep(0.0, 0.7, grass.density * cover - 0.54 * seed.z) * firm * fade;
    if (vigour < 0.035) { return; }

    // A moving foot parts the blades on both sides. Each cell remembers the
    // last push, so the trail recovers even if the walker is looking away.
    var old = vec4u(0);
    let trail_idx = select((id.x & (TRAIL - 1u)) + (id.y & (TRAIL - 1u)) * TRAIL,
        (cell.x & (TRAIL - 1u)) + (cell.y & (TRAIL - 1u)) * TRAIL, EARTHLIKE);
    if (ring == 0u) { old = trail[trail_idx]; }
    var mark = vec4f(unpack2x16float(old.x), bitcast<f32>(old.y), bitcast<f32>(old.z));
    if (old.w != identity) { mark = vec4f(0); }
    if (ring == 0u && grass.foot > 0.0 && range < 0.46 && abs(step + grass.foot) < 0.38) {
        let push = grass_local(plane).xz / max(range, 0.02);
        let weight = 1.0 - smoothstep(0.09, 0.46, range);
        if (weight >= mark.z * exp(-0.84 * (grass.time - mark.w))) {
            mark = vec4f(push, weight, grass.time);
            trail[trail_idx] = vec4u(pack2x16float(push), bitcast<u32>(weight), bitcast<u32>(grass.time), identity);
        }
    }
    let pressed = mark.z * exp(-0.84 * (grass.time - mark.w));

    // Travel with the offshore band in wind.wgsl. The short gust lags
    // behind the broad one and rustles each seed head independently.
    let drift = vec3f(-0.36, 0.83, 0.41);
    let time = grass.time;
    let front = noise_in(Spot(land.at, land.rest - drift * time * 5.0), 12u, 113u);
    let curl = noise_in(Spot(land.at, land.rest - drift * time * 2.5), 10u, 184u);
    let breeze = normalize(grass_local(drift).xz);
    let crosswind = vec2f(-breeze.y, breeze.x);
    let wetland = reeds;
    let bend = (1.0 - 0.72 * wetland - 0.43 * grass.cold) * grass.wind
        * (breeze * (0.53 + 0.99 * front + 0.32 * curl) + crosswind * (0.33 * curl + 0.11 * tuft));
    let dry = clamp(grass.season + 0.96 * drybelt + 0.23 * grass.cold - 0.13 * grass.lake
        + 0.42 * noise_in(land, 11u, 65u) + 0.19 * tuft + 0.095 * seed.w + 0.21 * beach + select(0.0, ripe_at(land, 0.0), EARTHLIKE), 0.0, 1.0);
    let sink_pad = select(0.0, min(0.24, 0.012 * cell_m), ring > 0u);
    let height = grass.height * (1.0 + 0.95 * wetland + 0.47 * drybelt - 0.49 * grass.cold)
        * (0.43 + 0.31 * vigour + 0.08 * tuft) * (0.81 + 0.28 * seed.w) * sqrt(vigour);
    let base = rel - grass.up * (0.053 + 0.62 * max(0.0, rise) + sink_pad);

    let mu = dot(F.sun, up_here);
    let high = max(0.0, y + lake_level(up_here)) * 0.001;
    var sun = SUN_POWER * sun_through(high, mu);
    if (sun.x > 0.0 && (F.flags & NO_SHADOWS) == 0u) {
        let shadow_cell = select(0.012, max(0.012, 0.35 * h_cell), ring > 0u);
        let taps = select(3u, 1u, ring > 0u);
        sun *= sun_free(rel + grass.up * height * 0.65, up_here, shadow_cell, taps);
    }
    sun *= cloud_free(rel);
    let at = inset(vec2f((mu + 0.3) / 1.3, sqrt(clamp(high / AIR, 0.0, 1.0))), vec2f(128, 16));
    let ambient = sky_upon(whole, level_, at);
    let back = pow(clamp(dot(rel / max(dist, 0.01), F.sun), 0.0, 1.0), 4.0);
    // A high sun falls on the tops of the blades, and farther off those are what one sees.
    let tops = select(0.0, 0.20 * smoothstep(30.0, 200.0, dist), EARTHLIKE);
    var light = ambient + sun * (0.10 + (0.14 + tops) * max(0.0, mu) + 0.24 * back * THROUGH);

    // Match the terrain's atmospheric haze beyond close range so distant
    // hillsides take on the same aerial perspective as the rocks around them.
    var haze_add = vec3f(0.0);
    if (dist >= 20.0 && z > F.near && F.haze_far > F.haze_near) {
        let away = dist * 0.001;
        let s = sqrt(clamp((away - F.haze_near) / (F.haze_far - F.haze_near), 0.0, 1.0)) * 32.0;
        let uv = (axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * F.focal / max(z, F.near)) / vec2f(F.width, F.height);
        let w = vec3f(clamp(uv, vec2f(0.0), vec2f(1.0)), (max(s, 1.0) - 0.5) / 32.0);
        let first = min(s, 1.0);
        let h_left = mix(vec3f(1.0), textureSampleLevel(left_, level_, w, 0.0).rgb, first);
        haze_add = textureSampleLevel(added, level_, w, 0.0).rgb * first;
        light *= h_left;
    }

    // Ring 0 thins smoothly from 48 curved blades to 12 straight blades to 3
    // bundles, then hands off seamlessly to nested multi-blade sward rings.
    var lod = 0u;
    var count = 0.0;
    if (ring == 0u) {
        let base_count = 3.0 + 9.0 * (1.0 - smoothstep(12.0, 34.0, dist)) + 36.0 * (1.0 - smoothstep(3.0, 12.0, dist));
        count = base_count * ring_w;
        lod = select(select(1u, 2u, count <= f32(LEAVES[2])), 0u, dist < 12.0);
    } else if (ring <= 2u) {
        lod = 2u;
        count = f32(LEAVES[2]) * ring_w;
    } else {
        lod = 3u;
        count = f32(LEAVES[3]) * ring_w;
    }
    if (count < 0.02) { return; }

    let key = atomicAdd(&draws[5].instances, 1u);
    if (key >= MAX_TUFTS) { return; }
    let blades = LEAVES[lod];
    let slot = atomicAdd(&draws[lod].instances, blades) / blades;
    if (slot >= LIST_CAP[lod]) {
        atomicSub(&draws[lod].instances, blades);
        return;
    }
    visible[LIST_OFF[lod] + slot] = key;
    tufts[key] = Tuft(
        base, height + sink_pad,
        light, count,
        haze_add, identity,
        pack2x16float(mix(bend, mark.xy * 1.5, pressed)),
        pack2x16float(slope),
        pack2x16float(vec2f(dry, pressed)),
        pack2x16float(vec2f(sun.y, s_f)),
    );
    if (ring == 0u && dist < 36.0 && (F.flags & NO_SHADOWS) == 0u) {
        let i = atomicAdd(&draws[4].instances, 1u);
        if (i < LIST_CAP[4]) { visible[LIST_OFF[4] + i] = key; }
        else { atomicSub(&draws[4].instances, 1u); }
    }
}
