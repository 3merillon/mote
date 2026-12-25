// WHY: takes the small pictures the far forest wears, once, from the very boughs and sprays the near forest is drawn with.
// Kept in them: how light a leaf is, whether it is one, how far it stands out towards the eye, and what is covered.
struct Shot { right: vec4f, top: vec4f, eye: vec4f, frame: vec4f, layers: vec4u }
struct Limb { a: vec4f, b: vec4f, variation: vec4f }
@group(0) @binding(0) var<uniform> shot: Shot;
@group(0) @binding(1) var<storage,read> limbs: array<Limb>;
@group(0) @binding(2) var sprays: texture_2d_array<f32>;
@group(0) @binding(3) var linear_: sampler;
struct Tip {
    @builtin(position) p: vec4f,
    @location(0) uv: vec2f,
    @location(1) @interpolate(flat) look: vec4f,
}
@vertex fn pose(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Tip {
    let part = limbs[i];
    if (part.b.w < -1.5) { return Tip(vec4f(2, 2, 2, 1), vec2f(0), vec4f(0)); }       // a leaf that falls
    let leaf = part.b.w < 0.0;
    let t = f32(v >> 1u);
    let edge = 2.0 * f32(v & 1u) - 1.0;
    let axis = normalize(part.b.xyz - part.a.xyz);
    let side = normalize(cross(shot.eye.xyz, axis) + 1e-6 * shot.right.xyz);
    let r = select(mix(part.a.w, part.b.w, t), part.a.w, leaf);
    let p = mix(part.a.xyz, part.b.xyz, t) + side * r * edge - vec3f(0, shot.frame.z, 0);
    let out = dot(p, shot.eye.xyz) / shot.frame.y;
    return Tip(vec4f(dot(p, shot.right.xyz) / shot.frame.x, dot(p, shot.top.xyz) / shot.frame.y, 0.5 - 0.45 * out, 1.0),
        vec2f(edge, t), vec4f(part.variation.xz, f32(leaf), 0.5 + 0.5 * out));
}
@fragment fn print(t: Tip) -> @location(0) vec4f {
    let spray = textureSample(sprays, linear_, vec2f(0.5 + 0.5 * t.uv.x, 1.0 - t.uv.y), shot.layers.x);
    if (t.look.z > 0.5) {
        if (spray.a < 0.32) { discard; }
        return vec4f(0.5 * t.look.x * (0.44 + spray.r) * (0.72 + 0.39 * t.uv.y + 0.17 * t.look.y), 1.0, t.look.w, 1.0);
    }
    return vec4f(0.45 * sqrt(1.0 - 0.9 * t.uv.x * t.uv.x), 0.0, t.look.w, 1.0);
}

@group(0) @binding(4) var finer: texture_2d<f32>;
@vertex fn screen(@builtin(vertex_index) v: u32) -> @builtin(position) vec4f {
    return vec4f(4.0 * vec2f(vec2u(v & 1u, v >> 1u)) - 1.0, 0, 1);
}
// Four texels into one. What is not covered is black in all four numbers, so the mean of each is times the covered share.
@fragment fn halve(@builtin(position) p: vec4f) -> @location(0) vec4f {
    let c = 2 * vec2i(p.xy);
    return 0.25 * (textureLoad(finer, c, 0) + textureLoad(finer, c + vec2i(1, 0), 0) + textureLoad(finer, c + vec2i(0, 1), 0) + textureLoad(finer, c + vec2i(1, 1), 0));
}
