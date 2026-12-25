//! uses woodland bark leaves treeshade
// WHY: tapered wood and cut-out sprays share a centreline in both views.
// Wood writes exact cylinder depth while leaves use reverse-Z hardware depth
// seeded from the ground picture, keeping early depth testing active for foliage.
struct Limb { a: vec4f, b: vec4f, variation: vec4f }
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage,read> trees: array<Tree>;
@group(0) @binding(2) var<storage,read> order: array<u32>;
@group(0) @binding(4) var<storage,read> limbs: array<Limb>;
@group(0) @binding(5) var<storage,read> offsets: array<vec4u>;
@group(0) @binding(6) var atlas: texture_2d_array<f32>;
@group(0) @binding(7) var linear_: sampler;
@group(0) @binding(8) var soil: texture_2d<f32>;
@group(0) @binding(9) var shadows: texture_depth_2d_array;
@group(0) @binding(10) var compare_: sampler_comparison;
@group(0) @binding(11) var added: texture_3d<f32>;
@group(0) @binding(12) var left_: texture_3d<f32>;
@group(0) @binding(13) var<storage,read> springs: array<Spring>;

// Rotate about the fork, leaving the stem and the join exactly where they
// were. Every child of a bough inherits its parent's elastic displacement.
fn flex(p: vec3f, joint: Spring, amount: f32) -> vec3f {
    let d = p - joint.pivot;
    let t = clamp(length(d) * joint.reach, 0.0, 1.0);
    let moved = d + joint.shift * (amount * t * t);
    return joint.pivot + moved * sqrt(dot(d, d) / max(1e-9, dot(moved, moved)));
}

fn grain_at(p: vec2f) -> f32 {
    return fract(52.982 * fract(dot(p, vec2f(0.06711056, 0.00583715))));
}

struct Hit { @location(0) colour: vec4f, @builtin(frag_depth) z: f32 }

struct CastTip {
    @builtin(position) p: vec4f,
    @location(0) uv: vec2f,
    @location(1) cap: vec3f,
    @location(2) @interpolate(flat) layer: i32,
    @location(3) @interpolate(flat) fade: vec2f,
}

@vertex fn caster(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> CastTip {
    let index = v / 4u;
    let lod = index % 3u;
    let count = wood.counts[lod];
    let key = order[index * GROVE * GROVE + i / count];
    let tree = trees[key];
    let span = offsets[tree.model * 3u + lod];
    var out: CastTip;
    out.p = vec4f(2, 2, 2, 1);
    let local = i % count;
    if (local >= span.y) { return out; }
    let part = limbs[span.x + local];
    if (part.b.w < -1.5) { return out; }
    let leaf = part.b.w < 0.0;
    let t = f32((v >> 1u) & 1u);
    let edge = 2.0 * f32(v & 1u) - 1.0;
    var a = bend(tree, part.a.xyz);
    var b = bend(tree, part.b.xyz);
    let hinge = u32(part.variation.w);
    if (hinge > 0u && dot(tree.root, tree.root) < 22.0 * 22.0) {
        let joint = springs[slot_for(key) + hinge - 1u];
        let amount = (1.0 - smoothstep(14.0, 22.0, length(tree.root))) * wood.response;
        a = flex(a, joint, amount);
        b = flex(b, joint, amount);
    }
    // Sub-texel leaf-tip flutter belongs on the visible crown (`crown_leaf`), not in the 5.5 cm shadow map where
    // single cutout texels would blink on and off every frame; bough sway (`bend`, `flex`) still moves shadows gently.
    let axis = normalize(b - a);
    let side = normalize(cross(F.sun, axis) + 0.000001 * wood.side);
    let r = tree.size * select(mix(part.a.w, part.b.w, t), part.a.w, leaf);
    var p = mix(a, b, t) + side * (r * edge);
    let tangent = normalize(cross(side, F.sun));
    let projected = dot(b - a, tangent);
    if (!leaf) { p += tangent * ((2.0 * t - 1.0) * r); }
    out.cap = vec3f(t * projected + (2.0 * t - 1.0) * r, (1.0 - t) * projected - (2.0 * t - 1.0) * r, r);
    out.p = vec4f(light_space(p, select(0u, index - 6u, index > 6u)), 1.0);
    out.uv = vec2f(edge, t);
    out.layer = select(-1, i32(tree.model / 4u * 3u + lod), leaf);
    let blend = min(crown_lod(length(tree.root) / tree.size), 1.0);
    out.fade = vec2f(unpack2x16unorm(tree.fades).x, select(blend - f32(lod), 0.0, index > 6u));
    return out;
}

@fragment fn canopy(t: CastTip) {
    let grain = grain_at(t.p.xy);
    let spray = textureSample(atlas, linear_, vec2f(0.5 + 0.5 * t.uv.x, 1.0 - t.uv.y), max(t.layer, 0));
    if (grain >= t.fade.x || grain < t.fade.y || grain >= 1.0 + t.fade.y) { discard; }
    if (t.layer >= 0 && spray.a < 0.34) { discard; }
    if (t.layer < 0 && length(vec2f(t.uv.x, min(0.0, min(t.cap.x, t.cap.y)) / t.cap.z)) > 1.0) { discard; }
}

struct WoodTip {
    @builtin(position) p: vec4f,
    @location(0) rel: vec3f,
    @location(1) @interpolate(flat) key: u32,
    @location(2) @interpolate(flat) shade: vec4f,
    @location(3) @interpolate(flat) a: vec4f,
    @location(4) @interpolate(flat) b: vec4f,
    @location(5) @interpolate(flat) fade: f32,
}

@vertex fn crown_wood(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> WoodTip {
    let index = v / 4u;
    let lod = index % 3u;
    let count = wood.woodCounts[lod];
    let key = order[index * GROVE * GROVE + i / count];
    let tree = trees[key];
    let span = offsets[36u + tree.model * 3u + lod];
    var out: WoodTip;
    out.p = vec4f(2, 2, 2, 1);
    let local = i % count;
    if (local >= span.y) { return out; }
    let part = limbs[span.x + local];
    let t = f32((v >> 1u) & 1u);
    let edge = 2.0 * f32(v & 1u) - 1.0;
    var a = bend(tree, part.a.xyz);
    var b = bend(tree, part.b.xyz);
    let hinge = u32(part.variation.w);
    if (hinge > 0u && dot(tree.root, tree.root) < 22.0 * 22.0) {
        let joint = springs[slot_for(key) + hinge - 1u];
        let amount = (1.0 - smoothstep(14.0, 22.0, length(tree.root))) * wood.response;
        a = flex(a, joint, amount);
        b = flex(b, joint, amount);
    }
    let axis = normalize(b - a);
    let view = normalize(-a - b);
    let side = normalize(cross(view, axis) + 0.000001 * wood.side);
    let r = tree.size * mix(part.a.w, part.b.w, t);
    let pad = select(1.0, 1.10, dot(tree.root, tree.root) < 40.0 * 40.0);
    let tangent = normalize(cross(side, view));
    let p = mix(a, b, t) + side * (r * edge * pad) + tangent * ((2.0 * t - 1.0) * r * pad);
    let z = dot(p, F.ahead);
    let xy = (vec2f(dot(p, F.right), dot(p, F.up)) * F.focal + F.shift * vec2f(1, -1) * z) * 2.0 / vec2f(F.width, F.height);
    out.p = vec4f(xy, 0.035, z);
    out.rel = p;
    out.key = key;
    let blend = min(crown_lod(length(tree.root) / tree.size), 2.0);
    out.shade = vec4f(part.variation.x, blend - f32(lod), part.variation.zy);
    out.a = vec4f(a, tree.size * part.a.w);
    out.b = vec4f(b, tree.size * part.b.w);
    out.fade = unpack2x16unorm(tree.fades).y;
    return out;
}

@fragment fn surface_wood(t: WoodTip) -> Hit {
    let grain = grain_at(t.p.xy + F.shift * 13.0);
    if (grain >= t.fade || grain < t.shade.y || grain >= 1.0 + t.shade.y) { discard; }
    let ray = normalize(t.rel);
    let hit = wood_hit(ray, t.a, t.b);
    if (hit.w >= 1e6) { discard; }
    let at = ray * hit.w;
    let depth = F.deep / max(0.035, dot(at, F.ahead));
    let tree = trees[t.key];
    let p = at - tree.root;
    let shadow = dark(at);
    let sun = tree.sun * (1.0 - 0.87 * shadow);
    let colour = rind(p, hit.xyz, t.shade.wz, tree, hit.w, sun) * t.shade.x;
    let s = sqrt(clamp((length(t.rel) * 0.001 - F.haze_near) / (F.haze_far - F.haze_near), 0.0, 1.0)) * 32.0;
    let uvw = vec3f(t.p.xy / vec2f(F.width, F.height), (max(s, 1.0) - 0.5) / 32.0);
    let haze = colour * textureSampleLevel(left_, linear_, uvw, 0.0).rgb + textureSampleLevel(added, linear_, uvw, 0.0).rgb;
    return Hit(vec4f(mix(colour, haze, min(s, 1.0)), depth), clamp(0.035 * depth / F.deep, 0.0, 1.0));
}

struct LeafTip {
    @builtin(position) p: vec4f,
    @location(0) rel: vec3f,
    @location(1) uv: vec2f,
    @location(2) @interpolate(flat) key: u32,
    @location(3) @interpolate(flat) layer: i32,
    @location(4) @interpolate(flat) shade: vec4f,
}

@vertex fn crown_leaf(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> LeafTip {
    let index = v / 4u;
    let lod = index % 3u;
    let count = wood.leafCounts[lod];
    let key = order[index * GROVE * GROVE + i / count];
    let tree = trees[key];
    let span = offsets[36u + tree.model * 3u + lod];
    var out: LeafTip;
    out.p = vec4f(2, 2, 2, 1);
    let local = i % count;
    if (local >= span.w) { return out; }
    let part = limbs[span.z + local];
    let t = f32((v >> 1u) & 1u);
    let edge = 2.0 * f32(v & 1u) - 1.0;
    var a = bend(tree, part.a.xyz);
    var b = bend(tree, part.b.xyz);
    let loose = part.b.w < -1.5;
    let hinge = u32(part.variation.w);
    if (!loose && hinge > 0u && dot(tree.root, tree.root) < 22.0 * 22.0) {
        let joint = springs[slot_for(key) + hinge - 1u];
        let amount = (1.0 - smoothstep(14.0, 22.0, length(tree.root))) * wood.response;
        a = flex(a, joint, amount);
        b = flex(b, joint, amount);
    }
    if (loose) {
        if (wood.autumn + 0.05 < part.variation.z || wood.wind == 0.0) { return out; }
        let age = fract(wood.time * (0.082 + part.variation.z * 0.044) + part.variation.y);
        let beat = age * 39.0 + tree.tint * 11.0;
        a += breeze() * (wood.wind * age * 3.4 + 0.38 * sin(beat))
           - wood.up * tree.size * ((part.a.y + 1.5) * age + 0.14 * sin(beat * 2.0));
        b = a + 0.13 * (wood.up * cos(beat) + wood.side * sin(beat) + wood.forward * 0.39);
    } else {
        let flutter = sin(wood.time * (2.7 + part.variation.y) + part.variation.z * 31.0);
        b += wood.up * (part.a.w * tree.size * wood.wind * flutter * 0.065);
    }
    let axis = normalize(b - a);
    let view = normalize(-a - b);
    let side = normalize(cross(view, axis) + 0.000001 * wood.side);
    let r = tree.size * part.a.w;
    let p = mix(a, b, t) + side * (r * edge);
    let z = dot(p, F.ahead);
    let xy = (vec2f(dot(p, F.right), dot(p, F.up)) * F.focal + F.shift * vec2f(1, -1) * z) * 2.0 / vec2f(F.width, F.height);
    out.p = vec4f(xy, 0.035, z);
    out.rel = p;
    out.uv = vec2f(edge, t);
    out.key = key;
    out.layer = select(i32(tree.model / 4u * 3u + lod), 9, loose);
    let blend = min(crown_lod(length(tree.root) / tree.size), 2.0);
    out.shade = vec4f(part.variation.x, blend - f32(lod), part.variation.z, unpack2x16unorm(tree.fades).y);
    return out;
}

@fragment fn surface_leaf(t: LeafTip) -> @location(0) vec4f {
    let uv = vec2f(0.5 + 0.5 * t.uv.x, 1.0 - t.uv.y);
    var spray = textureSample(atlas, linear_, uv, clamp(t.layer, 0, 8));
    if (t.layer == 9) {
        let p = vec2f(t.uv.x, 2.0 * t.uv.y - 1.0);
        spray = vec4f(0.9, 0.6, 0.1, f32(length(p) < 0.74 + 0.23 * cos(5.0 * atan2(p.x, p.y))));
    }
    let grain = grain_at(t.p.xy + F.shift * 13.0);
    if (grain >= t.shade.w || grain < t.shade.y || grain >= 1.0 + t.shade.y || spray.a < 0.27 + 0.10 * grain) { discard; }
    let depth = F.deep * t.p.w;
    let tree = trees[t.key];
    let p = t.rel - tree.root;
    let kind = tree.model / 4u;
    let shadow = dark(t.rel);
    let sun = tree.sun * (1.0 - 0.87 * shadow);
    let dye = leaf_dye(kind, tree.tint, t.shade.z, spray.r);
    let variation = t.shade.x * (0.44 + spray.r) * (0.72 + 0.39 * t.uv.y + 0.17 * t.shade.z);
    let own = fract(vec3f(t.shade.z, 7.3 * t.shade.z + 2.1 * spray.r, 5.1 * t.shade.x + 3.7 * spray.r));
    let dist = length(t.rel);
    let colour = leaf_colour(kind, dye, p, tree.size, t.rel / max(dist, 1e-6), dist, tree.sky, sun, own) * variation;
    let s = sqrt(clamp((dist * 0.001 - F.haze_near) / (F.haze_far - F.haze_near), 0.0, 1.0)) * 32.0;
    let uvw = vec3f(t.p.xy / vec2f(F.width, F.height), (max(s, 1.0) - 0.5) / 32.0);
    let haze = colour * textureSampleLevel(left_, linear_, uvw, 0.0).rgb + textureSampleLevel(added, linear_, uvw, 0.0).rgb;
    let signed = select(depth, -depth, wood.moving != 0u && dist < 32.0);
    return vec4f(mix(colour, haze, min(s, 1.0)), signed);
}

@vertex fn screen(@builtin(vertex_index) v: u32) -> @builtin(position) vec4f {
    return vec4f(4.0 * vec2f(vec2u(v & 1u, v >> 1u)) - 1.0, 0, 1);
}
@fragment fn shade(@builtin(position) p: vec4f) -> Hit {
    let s = textureLoad(soil, vec2i(p.xy), 0);
    let depth = abs(s.w);
    let lift = smoothstep(0.0, 0.15, dot(F.sun, wood.up));
    var alpha = 0.0;
    if (depth > F.deep / 1216.0 && lift > 0.0) {
        let offset = (p.xy - axis_of(F)) / F.focal;
        let rel = (F.ahead + offset.x * F.right - offset.y * F.up) * (F.deep / depth);
        alpha = dark(rel) * 0.72 * lift;
    }
    return Hit(vec4f(s.rgb * (1.0 - alpha), s.w), clamp(0.035 * depth / F.deep, 0.0, 1.0));
}

// Outside the light map, average the crown into one soft splat. Measure
// against the actual ground so the shade follows a bank and stops at a ridge.
struct Cover {
    @builtin(position) p: vec4f,
    @location(0) @interpolate(flat) root: vec3f,
    @location(1) @interpolate(flat) centre: vec3f,
    @location(2) @interpolate(flat) shape: vec3f,
}
@vertex fn footprint(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Cover {
    let tree = trees[order[5u * GROVE * GROVE + i]];
    let pine = tree.model / 4u == 1u;
    let radius = select(5.8, 3.95, pine) * tree.size;
    let height = select(6.2, 7.8, pine) * tree.size;
    let centre = tree.root + wood.up * height;
    let ground = centre - F.sun * height / max(0.42, dot(F.sun, wood.up));
    let corner = 2.0 * vec2f(vec2u(v & 1u, (v >> 1u) & 1u)) - 1.0;
    let mid = mix(tree.root, ground, 0.5);
    let z = max(0.01, dot(mid, F.ahead));
    let extent = radius * 1.45 + 0.63 * length(ground - tree.root);
    let xy = (vec2f(dot(mid, F.right), dot(mid, F.up)) + extent * corner) * F.focal / z + F.shift * vec2f(1, -1);
    return Cover(vec4f(xy * 2.0 / vec2f(F.width, F.height), 0, 1), tree.root, centre,
        vec3f(radius, unpack2x16unorm(tree.fades).x, min(1.0, tree.sun.y)));
}
@fragment fn shelter(c: Cover) -> @location(0) vec4f {
    let depth = abs(textureLoad(soil, vec2i(c.p.xy), 0).w);
    if (depth <= 0.0) { discard; }
    let offset = (c.p.xy - axis_of(F)) / F.focal;
    let p = (F.ahead + offset.x * F.right - offset.y * F.up) * (F.deep / depth);
    let delta = (c.centre - p) / c.shape.x;
    let along = dot(delta, F.sun);
    let distance_ = length(delta - F.sun * along);
    let root = length(c.root - p) / c.shape.x;
    let weight = wood.shade * c.shape.y * (1.0 - detail(light_space(p, 2u), length(p) / 16.0));
    let shade_ = 0.54 * c.shape.z * (1.0 - smoothstep(0.14, 1.0, distance_)) * smoothstep(0.0, 0.5, along)
        * (1.0 - smoothstep(2.0, 3.8, root));
    return vec4f(0, 0, 0, weight * (shade_ + 0.26 * exp(-4.0 * root * root)));
}
