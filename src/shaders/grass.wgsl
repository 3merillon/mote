//! uses meadow
// WHY: tapered blades close up, band-limited multi-blade swards across distant
// rings. Close enough to see the arc, three joined sections share their ends.
// Farther away, stratified sward strips carry vertical volume to the horizon.
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage,read> tufts: array<Tuft>;
@group(0) @binding(2) var<storage,read> visible: array<u32>;
@group(0) @binding(4) var ground: texture_2d<f32>;

struct LeafTip {
    @builtin(position) p: vec4f,
    @location(0) colour: vec3f,
    @location(1) uv: vec3f,
    @location(2) @interpolate(flat) haze: vec3f,
    @location(3) @interpolate(flat) seed: f32,
}

@vertex
fn blade(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> LeafTip {
    let lod = vertex / 8u;
    let count = LEAVES[lod];
    let key = visible[LIST_OFF[lod] + instance / count];
    let tuft = tufts[key];
    let index = instance % count;
    let share = clamp(tuft.count - f32(index), 0.0, 1.0);
    if (share <= 0.0) { return LeafTip(vec4f(2, 2, 2, 1), vec3f(0), vec3f(0), vec3f(0), 0.0); }

    let seed = hash2(tuft.identity, index);
    let a = unpack4x8unorm(seed);
    let b = unpack4x8unorm(hash(seed));
    let bend = unpack2x16float(tuft.bend);
    let slope = unpack2x16float(tuft.slope);
    let traits = unpack2x16float(tuft.traits);
    let extra = unpack2x16float(tuft.extra);
    let tuft_straw = traits.x;
    let pressed = traits.y;
    let stride = extra.y;
    let outer = stride > 1.5;

    let t = f32((vertex % 8u) / 2u) / select(1.0, 3.0, lod == 0u);
    let side = f32(vertex % 2u) * 2.0 - 1.0;
    let base_dist = length(tuft.base);
    let wetland = reed_cover(grass.altitude + dot(tuft.base, grass.up));
    let angle = 6.2831853 * a.x;
    let fan = vec2f(cos(angle), sin(angle));
    let spike = !outer && index == 0u && a.y > 0.72 - 0.33 * wetland;

    var local_xz = fan * (0.025 + 0.126 * sqrt(a.y));
    let cell_m = 0.3 * stride;
    if (outer) {
        if (lod == 2u) {
            // Four stratified quadrants fill the cell without grid regularity.
            let qx = (f32(index & 1u) - 0.5) * 0.5 + 0.38 * (a.x - 0.5);
            let qz = (f32(index >> 1u) - 0.5) * 0.5 + 0.38 * (a.y - 0.5);
            local_xz = vec2f(qx, qz) * cell_m;
        } else {
            let theta = 6.2831853 * (a.x / 3.0 + f32(index) / 3.0);
            let rad = (0.18 + 0.28 * sqrt(a.y)) * cell_m;
            local_xz = vec2f(cos(theta), sin(theta)) * rad;
        }
    }
    let root = tuft.base + grass_vector(vec3f(local_xz.x, dot(local_xz, slope), local_xz.y));

    var reach = tuft.height * select(0.68 + 0.45 * a.z, 1.19 + 0.18 * a.z, spike);
    if (outer) {
        reach = tuft.height * (0.86 + 0.28 * a.z);
        // Keep a subtle silhouette on far ridges without turning grass into spikes.
        reach = max(reach, min(0.68, base_dist * 0.00055) * smoothstep(0.05, 0.35, tuft.height));
    }
    let flutter = select(grass.wind * 0.067 * sin(5.0 * grass.time + 6.28 * b.w), 0.0, outer);
    let lean_scale = select(1.0, 0.55, outer);
    let lean = (1.0 - wetland * 0.69) * fan * (0.12 + 0.50 * a.y * a.y + flutter) * select(1.0, 0.26, spike) * lean_scale
        + bend * (0.77 + 0.42 * b.x);
    let bow = grass_vector(vec3f(lean.x, 0, lean.y));
    let straight = select(smoothstep(5.0, 12.0, base_dist), 1.0, outer);
    let curve = mix(t * (0.23 + 0.77 * t), t, straight);
    let axis = grass.up * (1.0 - 0.69 * pressed);
    let scale = reach * inverseSqrt(1.0 + dot(lean, lean));
    let p = root + scale * (t * axis + curve * bow);
    let z = dot(p, F.ahead);
    let tangent = axis + bow * mix(0.23 + 1.54 * t, 1.0, straight);
    let centre = vec2f(dot(p, F.right), dot(p, F.up));
    let dir = vec2f(dot(tangent, F.right), dot(tangent, F.up)) * z - centre * dot(tangent, F.ahead);
    let dir_len = length(dir);
    let normal = select(vec2f(-dir.y, dir.x) / max(dir_len, 0.00001), vec2f(1.0, 0.0), outer && dir_len < 0.04 * max(z, 1.0));

    var width = 0.0;
    var uv_z = 0.0;
    if (!outer) {
        let base_count = 3.0 + 9.0 * (1.0 - smoothstep(12.0, 34.0, base_dist)) + 36.0 * (1.0 - smoothstep(3.0, 12.0, base_dist));
        let bunch = pow(48.0 / base_count, 0.82);
        let leaf = (0.0031 + 0.0038 * b.y) * (1.0 - 0.96 * mix(t * t, t, straight));
        let reed = mix(0.0019, 0.013, smoothstep(0.63, 1.0, t));
        let plume = f32(spike) * (1.0 - straight);
        width = min(1.0, tuft.height * 3.5) * mix(leaf, reed, plume) * bunch * share * (1.0 + 0.74 * wetland);
        uv_z = plume;
    } else {
        // Scale sward width with cell spacing so density stays continuous across
        // every ring handoff instead of thinning out past the near plot.
        let fill = select(0.185 + 0.055 * b.y, 0.27 + 0.07 * b.y, lod == 3u);
        let taper = 1.0 - select(0.22, 0.20, lod == 3u) * t;
        width = cell_m * fill * taper * min(1.0, tuft.height * 3.0) * share * (1.0 + 0.35 * wetland);
        let px_width = 2.0 * width * F.focal / max(z, 0.5);
        uv_z = -clamp(px_width * 0.34, 1.5, 8.0);
    }

    let shift = (axis_of(F) - 0.5 * vec2f(F.width, F.height)) * vec2f(1, -1);
    let xy = 2.0 * ((centre + side * normal * width) * F.focal + shift * z) / vec2f(F.width, F.height);

    let plume_mix = max(0.0, uv_z);
    // Far off one sees the tops of blades, many to a pixel, and no single one that has ripened early.
    let many = select(0.0, smoothstep(40.0, 320.0, base_dist), outer);
    let t_col = mix(select(t, mix(t, t * t, 0.50), outer), 0.66, 0.75 * many);
    let straw = clamp(tuft_straw + 0.35 * (1.0 - 0.7 * many) * (b.z - 0.5) + 0.11 * t_col, 0.0, 1.0);
    let green = mix(vec3f(0.022, 0.059, 0.023), vec3f(0.135, 0.225, 0.071), t_col);
    var dye = mix(green, vec3f(0.52, 0.363, 0.125), straw * straw);
    dye = mix(dye, mix(vec3f(0.54, 0.39, 0.19), vec3f(0.23, 0.086, 0.03), wetland), plume_mix * smoothstep(0.63, 0.92, t));
    let incidence = dot(normalize(tangent), F.sun);
    let sheen = 1.0 - 0.46 * incidence * incidence;
    // Match triangle-weighted near blade luminance and ground contact shade
    // across the handoff, then lift calmly toward the hazed hillside far out.
    let contrast = mix(1.0, 0.42, smoothstep(90.0, 750.0, base_dist));
    let t_open = select(mix(t * t, t, straight), t_col, outer);
    let open_t = 0.56 + (t_open - 0.5) * 0.88 * contrast;
    let var_amp = mix(0.52, 0.22, smoothstep(100.0, 600.0, base_dist));
    let sward_ao = select(1.0, mix(0.92, 1.10, smoothstep(120.0, 900.0, base_dist)), outer);
    let open = open_t * (0.97 + var_amp * (b.x - 0.5)) * sheen * sward_ao;
    return LeafTip(vec4f(xy, z - 0.045, z), dye * tuft.light * open, vec3f(side, t, uv_z), tuft.haze, a.w * 25.0);
}

@fragment
fn silk(blade_: LeafTip) -> @location(0) vec4f {
    let depth = F.deep * blade_.p.w;
    let soil = textureLoad(ground, vec2i(blade_.p.xy), 0);
    if (soil.w >= depth) { discard; }
    let t = blade_.uv.y;
    let edge = abs(blade_.uv.x);
    var shade = 1.0;

    if (blade_.uv.z < 0.0) {
        // Multi-blade sward cutout, band-limited by screen pixel width.
        let teeth = -blade_.uv.z;
        let detail = smoothstep(1.5, 3.0, teeth);
        let skew = blade_.uv.x * (1.0 - 0.14 * t);
        let cell_u = (skew * 0.5 + 0.5) * teeth;
        let sub = floor(cell_u);
        let f = fract(cell_u) * 2.0 - 1.0;
        let h1 = fract(sin(sub * 12.9898 + blade_.seed) * 43758.5453);
        let h2 = fract(sin(sub * 78.233 + blade_.seed * 1.7) * 43758.5453);
        let mound = max(0.0, 1.0 - 0.78 * edge * edge);
        let tip_cut = mound * mix(1.0, 0.56 + 0.44 * h1, detail);
        let u_t = clamp(t / max(tip_cut, 0.01), 0.0, 1.0);
        let blade_half = mix(1.0 - 0.35 * u_t * u_t, 1.0 - 0.94 * pow(u_t, 0.80), detail);
        if (t > tip_cut || (detail > 0.25 && h2 < 0.14 && t > 0.12) || (detail > 0.01 && abs(f) > blade_half)) { discard; }
        let crevice = mix(1.0, mix(0.68, 1.0, smoothstep(0.0, 0.42, u_t)), detail);
        let stalk = mix(0.95 - 0.08 * edge * edge, (0.74 + 0.36 * h2) * (0.86 + 0.16 * (1.0 - abs(f)) + 0.09 * f), detail);
        shade = stalk * crevice;
    } else {
        // The seed head swells, then runs to a point. Small alternating
        // teeth break up the outline at arm's length.
        if (blade_.uv.z > 0.0 && t > 0.66) {
            let barb = 0.13 * cos(173.0 * t + 2.7 * blade_.uv.x);
            let outline = (1.0 - smoothstep(0.88, 1.0, t)) * (0.84 + barb);
            if (edge > mix(1.0, outline, blade_.uv.z)) { discard; }
        }
        let rib = 1.0 - 0.19 * edge + 0.13 * blade_.uv.x + 0.11 * exp(-60.0 * edge * edge);
        let grain = 1.0 + blade_.uv.z * smoothstep(0.72, 0.87, t) * 0.16 * sin(171.0 * t - 3.7 * edge);
        shade = rib * grain;
    }

    let lit = blade_.colour * shade + blade_.haze;
    // Merge gently into the terrain turf over the far range so distant hills
    // stay free of dark speckles while keeping silhouettes clear against the sky.
    let far = smoothstep(0.42 * grass.reach, 0.98 * grass.reach, 1.0 / blade_.p.w);
    let coverage = smoothstep(0.62, 0.98, soil.w / depth);
    let colour = mix(lit, soil.rgb, 0.78 * far * coverage);
    return vec4f(colour, select(depth, -depth, grass.moving != 0u));
}

// One soft splat for the light intercepted by a tuft. Project the tip
// along the sun onto the local slope. Test the actual ground in that
// footprint so the shadow cannot cross a skyline or climb a boulder.
struct Shade {
    @builtin(position) p: vec4f,
    @location(0) @interpolate(flat) base: vec3f,
    @location(1) @interpolate(flat) axis: vec3f,
    @location(2) @interpolate(flat) strength: vec2f,
}

@vertex
fn shadow(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Shade {
    let tuft = tufts[visible[LIST_OFF[4] + instance]];
    let bend = unpack2x16float(tuft.bend);
    let slope = unpack2x16float(tuft.slope);
    let pressed = unpack2x16float(tuft.traits).y;
    let sun_y = unpack2x16float(tuft.extra).x;
    let sun = grass_local(F.sun);
    let height = tuft.height * (1.0 - 0.7 * pressed);
    let projected = bend - sun.xz / max(0.36, sun.y - dot(sun.xz, slope));
    let path = projected * (0.57 * height * inverseSqrt(1.0 + dot(bend, bend)));
    let axis = grass_vector(vec3f(path.x, dot(path, slope), path.y));
    let centre = tuft.base + 0.06 * grass.up + 0.5 * axis;
    let radius = 0.37 + 0.5 * length(axis);
    let corner = 2.0 * vec2f(vec2u(vertex & 1u, vertex >> 1u)) - 1.0;
    let along = dot(centre, F.ahead);
    if (along < -radius) { return Shade(vec4f(2, 2, 2, 1), vec3f(0), vec3f(0), vec2f(0)); }
    let z = max(0.06, along);
    let at = vec2f(dot(centre, F.right), dot(centre, F.up));
    let shift = (axis_of(F) - 0.5 * vec2f(F.width, F.height)) * vec2f(1, -1);
    let xy = 2.0 * ((at + radius * corner) * F.focal / z + shift) / vec2f(F.width, F.height);
    let strength = smoothstep(0.0, 0.42, tuft.height) * (1.0 - smoothstep(22.0, 36.0, length(tuft.base)));
    return Shade(vec4f(xy, 1, 1), tuft.base + 0.06 * grass.up, axis, vec2f(strength, min(1.0, sun_y)));
}

@fragment
fn contact(s: Shade) -> @location(0) vec4f {
    let near = textureLoad(ground, vec2i(s.p.xy), 0).w;
    let pixel = (s.p.xy - axis_of(F)) / F.focal;
    let delta = (F.ahead + pixel.x * F.right - pixel.y * F.up) * (F.deep / max(near, 1e-6)) - s.base;
    let t = clamp(dot(s.axis, delta) / max(0.0001, dot(s.axis, s.axis)), 0.0, 1.0);
    let d = delta - s.axis * t;
    let shadow_ = 0.27 * s.strength.y * (1.0 - 0.68 * t) * exp(-41.0 * dot(d, d));
    let occlusion = 0.36 * exp(-36.0 * dot(delta, delta));
    return vec4f(0, 0, 0, s.strength.x * (shadow_ + occlusion));
}
