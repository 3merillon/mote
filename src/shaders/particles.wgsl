//! uses field sea volume
// WHY: sediment, bubbles and flecks drift in the water around a submerged eye.
// sea.wgsl also declares the shore flow. These entry points never read its trains.
@group(0) @binding(5) var<uniform> waves : array<Wave, 8>;
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> plants : array<Column>;
@group(0) @binding(2) var rock : texture_2d<f32>;

@group(0) @binding(6) var level_: sampler;
@group(0) @binding(4) var canopy : texture_2d<f32>;

struct Blade {
    @builtin(position) position : vec4f,
    @location(0) local : vec2f,
    @location(1) colour : vec4f,
    @location(2) depth : f32,
    @location(3) twist : f32,
    @location(4) @interpolate(flat) kind : u32,
}

// The water pass has already drawn the haze behind these translucent
// splats. Fade their contrast with blue transmission and account for
// the extra loss of red and green in their colour.
fn suspended_light(tint: vec3f, depth: f32, distance: f32) -> vec4f {
    let through = exp(-water_loss() * distance);
    return vec4f(tint * downlight(depth) * through / max(through.b, 1e-8), through.b);
}

fn submerged_share() -> f32 {
    return sea.lagoon * smoothstep(0.12, 0.95, -sea.height - sea.peak) * smoothstep(-40.0, -22.0, sea.height);
}

// One small drifting splat in each metre cube around the eye. Draw only
// below the lowest possible trough, so no speck shines across the surface.
fn grain(corner: u32, id: u32, none: Blade) -> Blade {
    if (sea.flecks <= 0.0) { return none; }
    let up = normalize(-F.middle);
    let time = sea.clock * min(1.0, sea.waves);
    let flow = vec3f(-0.039, 0.074, 0.032) * time * sea.current;
    let rest = vec3f(F.eye_at & vec3i(255)) * STEP + F.eye_rest - flow;
    let cell = vec3i(i32(id & 15u), i32((id >> 4u) & 15u), i32(id >> 8u)) - 8 + vec3i(floor(rest));
    let at = (F.eye_at >> vec3u(8u)) + cell;
    let seed = unpack4x8unorm(hash2(hash2(u32(at.x), u32(at.y)), u32(at.z)));
    var point = vec3f(cell) - rest + 0.1 + seed.xyz * 0.8 + 0.14 * up * sin(0.82 * time + seed.y * 15.0);
    let wake = sea.agitation * (1.0 - smoothstep(0.2, 2.0, length(point - sea.wake)));
    point += sea.current * (0.35 * sea.wake * wake + up * (wake * sin(time * 2.7 + 9.0 * seed.z)));
    point += 0.48 * current_at(point, up, vec3f(0));
    let z = dot(point, F.ahead);
    let distance = length(point);
    let depth = -sea.height - dot(point, up);
    if (z < 0.12 || distance >= 7.0 || depth <= sea.peak) { return none; }
    let uv = vec2f(vec2u(corner & 1u, corner >> 1u)) * 2.0 - 1.0;
    // Heavier pieces tumble edge-on as they drift through the light.
    let organic = seed.y > 0.83;
    let angle = 6.28 * seed.x + time * (0.39 + 0.5 * seed.z) + wake * 2.1;
    let radius = (0.002 + 0.005 * seed.w) * F.focal / z * select(1.0, 2.5, organic);
    let area = radius * radius + 0.55;
    let centre = axis_of(F) + F.focal * vec2f(dot(point, F.right), -dot(point, F.up)) / z;
    var local = uv;
    if (organic) {
        let axis = vec2f(cos(angle), sin(angle));
        let width = 0.15 + 0.29 * abs(sin(angle * 1.8));
        local = uv.x * axis + width * uv.y * vec2f(-axis.y, axis.x);
    }
    let pixel = centre + 2.5 * local * sqrt(area);
    let ndc = pixel / vec2f(F.width, F.height) * 2.0 - 1.0;
    let fade = smoothstep(0.35, 1.3, distance) * (1.0 - smoothstep(3.0, 7.0, distance));
    let sun = 0.003 + smoothstep(-0.05, 0.62, dot(F.sun, up));
    let tint = select(vec3f(0.31, 0.82, 0.93), vec3f(0.12, 0.23, 0.09), organic);
    let colour = suspended_light(sun * tint, depth, distance);
    let alpha = sea.flecks * seed.w * fade * submerged_share() * smoothstep(0.0, 0.5, depth - sea.peak);
    return Blade(vec4f(ndc.x, -ndc.y, 0, 1), uv, vec4f(colour.rgb, colour.a * alpha * radius * radius / area), z, 0.0, 2u);
}

// Clouds lift from the first bed hit. A breaking crest injects air from
// above. Bubble rise approaches a terminal speed as drag balances buoyancy.
fn suspended(corner: u32, id: u32, none: Blade) -> Blade {
    let col = plants[id / 20u];
    if (col.seed == 0.0) { return none; }
    let up = normalize(-F.middle);
    let water = -sea.height - dot(col.bed, up);
    let range = length(col.bed + up * (water + sea.height));
    if (range > 17.0) { return none; }
    let i = id % 20u;
    let air = i >= 10u;
    let cloud = i < 4u;
    let seed = unpack4x8unorm(hash2(u32(abs(col.seed) * 1e6), i));
    let turn = seed.x * 6.283185;
    let side = normalize(cross(up, select(vec3f(0,1,0), vec3f(1,0,0), abs(up.y) > 0.9)));
    let across = cross(side, up);
    let time = sea.clock * min(sea.waves, 1.0);
    let t = fract(time * (0.12 + 0.11 * seed.y) + seed.z);
    let eddy = turn + sea.current * 0.85 * sin(1.3 * time + seed.w * 11.0);
    let outward = side * cos(eddy) + across * sin(eddy);
    let fade = smoothstep(0.0, 0.16, t) * (1.0 - smoothstep(0.66, 1.0, t))
             * (1.0 - smoothstep(11.0, 17.0, range));
    var p = col.bed + col.drift * (0.32 + 1.6 * t) + outward * (0.12 + t * seed.y);
    var radius = 0.0;
    var alpha = 0.0;
    var tint = vec3f(0.0);
    var kind = 3u;
    if (air) {
        let wake = sea.agitation * (1.0 - smoothstep(0.25, 2.8, length(p - sea.wake + up * (water + sea.height))));
        let source = max(col.air, wake);
        if (source <= 0.0 || sea.bubbles <= 0.0) { return none; }
        let reach = min(water, 0.72 + 2.1 * seed.y + wake * max(0.0, -sea.height));
        let rise = t - 0.08 * (1.0 - exp(-t / 0.08));
        p += up * (water + col.crest - reach * (1.0 - rise));
        radius = 0.004 + 0.015 * seed.w;
        alpha = sea.bubbles * source * 0.78;
        tint = vec3f(0.47, 0.85, 1.0);
        kind = 4u;
    } else {
        if (sea.silt <= 0.0 || col.stir <= 0.0) { return none; }
        let lift = (0.05 + 1.32 * t * (0.4 + seed.w)) * col.stir;
        p += up * lift;
        radius = select(0.002 + 0.005 * seed.w, 0.28 + 0.94 * t, cloud);
        alpha = sea.silt * col.stir * select(0.62, 0.138, cloud);
        tint = select(vec3f(0.30, 0.40, 0.33), vec3f(0.106, 0.156, 0.148), cloud);
        kind = select(2u, 3u, cloud);
    }
    p += (0.12 + 0.44 * t) * current_at(p, up, vec3f(0));
    let depth = -sea.height - dot(p, up);
    let z = dot(p, F.ahead);
    if (z < 0.15 || depth < 0.02) { return none; }
    let dist = length(p);
    let sun = 0.003 + smoothstep(-0.05, 0.62, dot(F.sun, up));
    let colour = suspended_light(sun * tint, depth, dist);
    let uv = vec2f(vec2u(corner & 1u, corner >> 1u)) * 2.0 - 1.0;
    let width = F.focal * radius / z;
    let centre = axis_of(F) + F.focal * vec2f(dot(p, F.right), -dot(p, F.up)) / z;
    let size = max(1.55, width) * select(1.0, 1.8, kind == 2u);
    let pixel = centre + uv * size;
    let ndc = pixel / vec2f(F.width, F.height) * 2.0 - 1.0;
    alpha *= submerged_share() * fade * smoothstep(0.15, 0.58 + radius, z)
           * smoothstep(0.02, 0.32 + radius, depth) * min(1.0, width * width);
    return Blade(vec4f(ndc.x, -ndc.y, 0, 1), uv, vec4f(colour.rgb, colour.a * alpha), z, turn, kind);
}

// Draw only the central square of the two metre holdfast grid. Projecting
// a bed point back along up cancels its depth, so a column outside this
// square cannot pass the 17 m test, even on a slope. Restore the original
// column numbers in row order for the random seeds and alpha blending.
override PARTICLE_SIDE: u32;

@vertex
fn launch(@builtin(vertex_index) corner: u32, @builtin(instance_index) id: u32) -> Blade {
    let none = Blade(vec4f(2,2,2,1), vec2f(0.0), vec4f(0.0), 0.0, 0.0, 0u);
    if (sea.near_particles != 0u) {
        let drops = PARTICLE_SIDE * PARTICLE_SIDE * 20u;
        if (id >= drops) { return grain(corner, id - drops, none); }
        let first = 32u - PARTICLE_SIDE / 2u;
        let slot = id / 20u;
        let column = (first + slot / PARTICLE_SIDE) * 64u + first + slot % PARTICLE_SIDE;
        return suspended(corner, column * 20u + id % 20u, none);
    }
    let drops = arrayLength(&plants) * 20u;
    if (id < drops) { return suspended(corner, id, none); }
    return grain(corner, id - drops, none);
}

@fragment
fn mist(b: Blade) -> @location(0) vec4f {
    let bed = abs(textureLoad(rock, vec2i(b.position.xy), 0).w);
    // Keep distant plumes behind the nearest leaf.
    var alpha = b.colour.a;
    if (sea.kelp > 0.0) {
        let plant = textureLoad(canopy, vec2i(b.position.xy), 0);
        if (plant.w * b.depth > plant.z) { alpha *= 1.0 - plant.w; }
    }
    if (b.kind == 3u) {
        // Soft intersection with the first opaque rock. Break up the
        // contour as the cloud spreads, without an animated screen texture.
        let p = b.local;
        let swirl = sin(8.0 * p.x + b.twist + 2.8 * sin(5.0 * p.y + b.twist));
        let folds = sin(14.0 * p.y + 3.1 * swirl + b.twist);
        let edge = exp(-3.8 * dot(p, p)) * (0.89 + 0.28 * swirl + 0.10 * folds);
        let near = smoothstep(-0.32, 0.52, F.deep / max(1e-8, bed) - b.depth);
        return vec4f(b.colour.rgb, min(1.0, alpha * edge * near));
    }
    if (bed * b.depth > F.deep) { discard; }
    if (b.kind == 4u) {
        let r = length(b.local);
        let glint = b.local - vec2f(-0.27, -0.38);
        let shell = 0.52 * exp(-55.0 * (r - 0.69) * (r - 0.69)) + exp(-22.0 * dot(glint, glint));
        return vec4f(b.colour.rgb, min(1.0, alpha * shell));
    }
    return vec4f(b.colour.rgb, min(1.0, alpha * exp(-6.25 * dot(b.local, b.local))));
}
