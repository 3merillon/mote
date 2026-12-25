//! uses air sky light
// WHY: the night sky: every star one can see without a glass, where it truly stands (src/world/stars.bin), and the Milky Way.
// Laid over the pixels that show sky, before trees, grass and water go over them. By day nothing here is run.

struct Night {
    x : vec4f, y : vec4f, z : vec4f,        // the way to 0 h, to 6 h and to the north of the sky, in the world's axes
    strength : f32, tall : f32, way : f32, spare : f32,
}
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var through : texture_2d<f32>;
@group(0) @binding(2) var many : texture_2d<f32>;
@group(0) @binding(3) var level_ : sampler;
@group(0) @binding(4) var<uniform> night : Night;
@group(0) @binding(5) var<storage, read> stars : array<vec2u>;
@group(0) @binding(6) var clouds_ : texture_2d<f32>;
@group(0) @binding(7) var depth_ : texture_2d<f32>;

fn hashed(p: vec3i) -> f32 {
    let q = bitcast<vec3u>(p);
    return unit(hash2(q.x, hash2(q.y, q.z)));
}
fn lumps(p: vec3f) -> f32 {
    let c = vec3i(floor(p));
    let f = fract(p);
    let t = f * f * (3.0 - 2.0 * f);
    let s0 = mix(mix(hashed(c), hashed(c + vec3i(1, 0, 0)), t.x),
                 mix(hashed(c + vec3i(0, 1, 0)), hashed(c + vec3i(1, 1, 0)), t.x), t.y);
    let s1 = mix(mix(hashed(c + vec3i(0, 0, 1)), hashed(c + vec3i(1, 0, 1)), t.x),
                 mix(hashed(c + vec3i(0, 1, 1)), hashed(c + vec3i(1, 1, 1)), t.x), t.y);
    return mix(s0, s1, t.z);
}
// What the clouds and the air leave of light from beyond them.
fn left_of(at: vec2f, view: vec3f) -> vec3f {
    if (textureLoad(depth_, vec2i(at), 0).a != 0.0) { return vec3f(0.0); }
    var free = 1.0;
    if (F.clouds.y > 0.0 && F.high <= F.clouds.y) { free = textureSampleLevel(clouds_, level_, (at - F.shift) / vec2f(F.width, F.height), 0.0).a; }
    return free * sun_through(F.high, dot(view, normalize(-F.middle)));
}

struct Star { @builtin(position) at : vec4f, @location(0) off : vec2f, @location(1) @interpolate(flat) light : vec3f }
@vertex
fn star(@builtin(vertex_index) k: u32, @builtin(instance_index) i: u32) -> Star {
    let s = stars[i];
    let ra = f32(s.x & 65535u) / 65536.0 * 2.0 * PI;
    let de = (f32(s.x >> 16u) / 65535.0 - 0.5) * PI;
    let to = cos(de) * (cos(ra) * night.x.xyz + sin(ra) * night.y.xyz) + sin(de) * night.z.xyz;
    var r : Star;
    r.at = vec4f(0.0, 0.0, 2.0, 1.0);
    let z = dot(to, F.ahead);
    if (z < 0.05) { return r; }
    let p = axis_of(F) + vec2f(dot(to, F.right), -dot(to, F.up)) * F.focal / z;
    if (any(p < vec2f(-9.0)) || any(p > vec2f(F.width, F.height) + 9.0)) { return r; }
    // Five magnitudes are a hundred times the light, more than a screen can show: the brightest are drawn larger as well, as film
    // and the eye have them. A star is never narrower than a pixel and a half, or it would come and go as the head turns.
    let faint = f32(s.y & 255u) / 28.0 - 2.0;
    let pixel = F.height / 1080.0;
    let wide = max(0.62, 0.55 * pixel) * (1.0 + 0.20 * max(0.0, 2.6 - faint));
    let power = exp2(-1.329 * (faint - 5.0) * 0.72);
    let tint = f32(s.y >> 8u) / 100.0 - 0.5;
    let warm = clamp(tint / 1.6, -0.2, 1.0);
    let colour = mix(vec3f(0.72, 0.84, 1.20), vec3f(1.25, 0.92, 0.58), clamp(warm + 0.2, 0.0, 1.0));
    r.light = colour * power * 0.0115 * night.strength * max(1.0, pixel * pixel) / (wide * wide);
    let corner = vec2f(f32(k & 1u), f32(k >> 1u)) * 2.0 - 1.0;
    r.off = corner * 3.2;
    let q = (p + corner * 3.2 * wide) / vec2f(F.width, F.height) * 2.0 - 1.0;
    r.at = vec4f(q.x, -q.y, 0.0, 1.0);
    return r;
}
@fragment
fn shine(s: Star) -> @location(0) vec4f {
    let much = exp(-dot(s.off, s.off)) - 0.00004;
    if (much <= 0.0) { discard; }
    return vec4f(s.light * much * left_of(s.at.xy, normalize(ray_of(s.at.xy))), 0.0);
}

@vertex
fn corner(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}
// The Milky Way: our own galaxy seen from inside, brightest and widest towards its middle in the Archer, and split along its length by
// clouds of dust that lie before it.
@fragment
fn way(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let view = normalize(ray_of(at.xy));
    let left = left_of(at.xy, view);
    if (left.g <= 0.0) { discard; }
    let e = vec3f(dot(view, night.x.xyz), dot(view, night.y.xyz), dot(view, night.z.xyz));
    let g = vec3f(dot(e, vec3f(-0.0548756, -0.8734371, -0.4838350)), dot(e, vec3f(0.4941094, -0.4448296, 0.7469823)), dot(e, vec3f(-0.8676661, -0.1980764, 0.4559838)));
    let b = g.z;
    if (abs(b) > 0.62) { discard; }
    let core = 0.5 + 0.5 * g.x;            // 1 towards the middle
    let bulge = pow(core, 5.0);
    // From wide swells down to grains a few pixels across: stars too many and too faint to tell apart.
    let a = lumps(g * 6.0 + 3.0) - 0.5;
    let c = lumps(g * 19.0 + 1.7 * a) - 0.5;
    let d = lumps(g * 47.0 + 9.0 + 2.0 * c) - 0.5;
    let e2 = lumps(g * 118.0 + 4.0) - 0.5;
    let width = 0.080 + 0.12 * bulge;
    let off = (b + 0.022 * a + 0.014 * c + 0.006 * d) / width;
    let clouds = 1.0 + 0.55 * a + 0.6 * c + 0.55 * d + 0.45 * e2;
    var glow = exp(-off * off) * max(clouds, 0.12) * (0.30 + 0.95 * bulge + 0.25 * core);
    glow += 0.06 * exp(-abs(b) * 5.0) * (0.4 + bulge) * (1.0 - smoothstep(0.30, 0.62, abs(b)));
    if (glow < 0.0015) { discard; }
    let fine = lumps(g * 290.0) - 0.5;
    // Dust: a ragged dark lane a little north of the middle line, with arms that reach out of it.
    let lane = (b - 0.012 - 0.050 * a - 0.028 * c - 0.016 * d - 0.007 * e2) / (0.020 + 0.034 * bulge + 0.02 * max(a, 0.0));
    let dust = exp(-lane * lane) * smoothstep(-0.30, 0.10, a + 0.7 * c + 0.5 * d + 0.35 * e2 + 0.35 * bulge);
    glow *= 1.0 - 0.86 * dust * smoothstep(0.30, 0.75, core);
    glow *= 1.0 + 1.1 * fine;
    let colour = mix(vec3f(0.74, 0.86, 1.12), vec3f(1.16, 0.98, 0.80), clamp(bulge * 1.3 + 0.5 * dust, 0.0, 1.0));
    // Red patches where young stars light the gas around them.
    let nests = smoothstep(0.36, 0.50, lumps(g * 31.0 + 5.0 + d) - 0.42 + 0.2 * e2) * exp(-off * off * 3.0);
    return vec4f((colour * max(glow, 0.0) + vec3f(0.20, 0.03, 0.06) * nests) * 0.0050 * night.way * left, 0.0);
}
