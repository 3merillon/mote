//! uses woodland leaves treeshade far
// WHY: draws the far forest, one splat a tree, coloured by the same rule as its leaves close by.
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage,read> trees: array<FarTree>;
@group(0) @binding(2) var<uniform> frames: array<vec4f,12>;     // of each model: half its width, half its height, its middle
@group(0) @binding(4) var prints: texture_2d_array<f32>;
@group(0) @binding(5) var linear_: sampler;
@group(0) @binding(7) var added: texture_3d<f32>;
@group(0) @binding(8) var left_: texture_3d<f32>;
@group(0) @binding(9) var shadows: texture_depth_2d_array;
@group(0) @binding(10) var compare_: sampler_comparison;

struct Tip {
    @builtin(position) p: vec4f,
    @location(0) uv: vec2f,
    @location(1) @interpolate(flat) key: u32,
    @location(2) @interpolate(flat) lean: f32,      // between which two of the pictures the view lies
    @location(3) @interpolate(flat) left: vec3f,
    @location(4) @interpolate(flat) haze: vec3f,
    @location(5) rel: vec3f,
}

@vertex fn crown(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Tip {
    let tree = trees[i];
    let frame = frames[(tree.look >> 16u) & 15u];
    let corner = 2.0 * vec2f(vec2u(v & 1u, v >> 1u)) - 1.0;
    let middle = tree.root + wood.up * tree.size * frame.z;
    let away = length(middle);
    let to_eye = -middle / away;
    let side = normalize(cross(wood.up, to_eye) + 1e-5 * wood.side);
    let top = cross(to_eye, side);
    let p = middle + tree.size * (side * corner.x * frame.x * tree.wide + top * corner.y * frame.y);
    let z = dot(p, F.ahead);
    let xy = (vec2f(dot(p, F.right), dot(p, F.up)) * F.focal + F.shift * vec2f(1, -1) * z) * 2.0 / vec2f(F.width, F.height);
    var out: Tip;
    out.p = vec4f(xy, 0.035, z);
    out.uv = 0.5 + 0.5 * corner * vec2f(1, -1);
    out.key = i;
    let rise = clamp(dot(to_eye, wood.up), 0.0, 0.959);
    out.lean = select(select(2.0 + (rise - ANGLE[2]) / (ANGLE[3] - ANGLE[2]), rise / ANGLE[1], rise < ANGLE[1]),
        1.0 + (rise - ANGLE[1]) / (ANGLE[2] - ANGLE[1]), rise >= ANGLE[1] && rise < ANGLE[2]);
    let s = sqrt(clamp((away * 0.001 - F.haze_near) / (F.haze_far - F.haze_near), 0.0, 1.0)) * 32.0;
    let at = vec2f(dot(middle, F.right), -dot(middle, F.up)) * F.focal / max(dot(middle, F.ahead), 0.1) / vec2f(F.width, F.height) + 0.5;
    let uvw = vec3f(clamp(at, vec2f(0), vec2f(1)), (max(s, 1.0) - 0.5) / 32.0);
    out.left = mix(vec3f(1), textureSampleLevel(left_, linear_, uvw, 0.0).rgb, min(s, 1.0));
    out.haze = textureSampleLevel(added, linear_, uvw, 0.0).rgb * min(s, 1.0);
    out.rel = p;
    return out;
}

fn grain_at(p: vec2f) -> f32 { return fract(52.982 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }

@fragment fn surface(t: Tip) -> @location(0) vec4f {
    let tree = trees[t.key];
    let model = (tree.look >> 16u) & 15u;
    let at = t.p.xy + F.shift * 13.0;
    // Go from one picture to the next over a short way: in between a tree is made of grains of both, which blurs it.
    let next = smoothstep(0.32, 0.68, fract(t.lean)) > grain_at(at.yx + 31.0);
    let print = textureSampleBias(prints, linear_, t.uv, model * ANGLES + min(ANGLES - 1u, u32(t.lean) + u32(next)), -0.7);
    let part = unpack4x8unorm(tree.look);
    // The near forest keeps the grains below `was`: take the others.
    let grain = grain_at(at);
    if (grain < part.x || grain >= part.y) { discard; }
    let kind = model / 4u;
    // Thin needles fill a small picture more than they fill the air: held to the models' own cover (check "far forest").
    // Farther out their mean is all there is.
    let full = select(0.31, mix(0.55, 0.32, smoothstep(900.0, 2600.0, length(t.rel))), kind == 1u);
    if (print.a < full + 0.16 * grain_at(at + 57.0)) { discard; }
    let depth = F.deep * t.p.w;
    let one = print / print.a;
    let ray = normalize(t.rel);
    let p = t.rel - tree.root - ray * (one.b * 2.0 - 1.0) * frames[model].y * tree.size;
    let sun_ = vec4f(unpack2x16float(tree.sun.x), unpack2x16float(tree.sun.y));
    let sky_ = vec4f(unpack2x16float(tree.sky.x), unpack2x16float(tree.sky.y));
    // The map of the trees' shadows ends just past where the first pictures stand. Beyond it: in a closed wood the
    // neighbours stand before the lower boughs.
    let high = dot(p, wood.up) / tree.size;
    let sunk = 1.0 - 0.62 * sun_.w * (1.0 - smoothstep(0.35, 1.05, high / crown_middle(kind)));
    let at_leaf = tree.root + p;
    let mapped = detail(light_space(at_leaf, 2u), length(t.rel) / 16.0);
    var open = sunk;
    if (mapped > 0.0) { open = mix(sunk, 1.0 - 0.87 * dark(at_leaf) / max(mapped, 0.05), mapped); }
    let sky = sky_.rgb * mix(sunk, 1.0, mapped);
    let sun = sun_.rgb * max(open, 0.0);
    let colour = mix(vec3f(0.12, 0.09, 0.065) * (sky + 0.2 * sun),
        leaf_colour(kind, leaf_dye(kind, sky_.w, 0.5, 0.5), p, tree.size, ray, 100.0, sky, sun, vec3f(0.5)), one.g) * (2.0 * one.r);
    return vec4f(colour * t.left + t.haze, depth);
}
