//! uses field sea
// WHY: two flexible stems per holdfast. Each section and its turning blade
// are elongated splats. A travelling bend leaves the root fixed to the bed.
// sea.wgsl also declares the shore flow. These entry points never read its trains.
@group(0) @binding(5) var<uniform> waves : array<Wave, 8>;
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> plants : array<Column>;
@group(0) @binding(2) var rock : texture_2d<f32>;

struct Blade {
    @builtin(position) position : vec4f,
    @location(0) local : vec2f,
    @location(1) colour : vec4f,
    @location(2) depth : f32,
    @location(3) twist : f32,
    @location(4) @interpolate(flat) kind : u32,
    @location(5) @interpolate(flat) identity : u32,
}

@group(0) @binding(4) var<storage, read> live : array<u32>;

fn stem(t: f32, length_: f32, phase: f32, along: vec3f, side: vec3f, up: vec3f) -> vec3f {
    let bend = 0.14 + 0.12 * sin(phase - 4.3 * t) + 0.046 * sin(phase + 8.5 * t);
    return (t * length_) * (up + bend * along + 0.105 * cos(phase - t * 5.3) * side);
}

@vertex
fn launch(@builtin(vertex_index) corner: u32, @builtin(instance_index) id: u32) -> Blade {
    let none = Blade(vec4f(2,2,2,1), vec2f(0.0), vec4f(0.0), 0.0, 0.0, 0u, 0u);
    let part = id % 96u;
    let patch_ = plants[live[id / 96u]];
    let up = normalize(-F.middle);
    let root = vec4f(patch_.bed - 0.18 * up, patch_.seed);
    if (root.w <= 0.0) { return none; }
    let side = normalize(cross(up, select(vec3f(0,1,0), vec3f(1,0,0), abs(up.y) > 0.9)));
    let along = cross(side, up);
    let height = -sea.height - dot(root.xyz, up);
    let stalk = f32((part / 48u) % 2u);
    // Tall kelp reaches the canopy even where the floor drops away.
    let tall = smoothstep(0.43, 0.89, root.w);
    let reach_ = mix(1.55 + 4.5 * root.w, height * 0.94, tall);
    let length_ = min(height - sea.peak - 0.42, reach_) * (1.0 - 0.29 * stalk);
    if (length_ < 0.4) { return none; }
    let t = f32((part / 2u) % 24u) / 24.0;
    let growth = smoothstep(3.0, 13.0, length_);
    let phase = 13.0 * root.w + 2.0 * stalk + sea.clock * 0.83 * min(1.0, sea.waves);
    let seed = unpack4x8unorm(hash2(u32(root.w * 1e6), part % 48u + u32(stalk) * 71u));
    let blade = part % 2u == 1u;
    let joint = t + select(0.0, 0.035 * seed.z, blade);
    let start = root.xyz + patch_.drift * joint * joint + stem(joint, length_, phase, along, side, up);
    let next = t + 1.0/24.0;
    var end = root.xyz + patch_.drift * next * next + stem(next, length_, phase, along, side, up);
    let twist = phase + 52.0 * t + 2.1 * seed.x;
    var width = 0.022 + 0.036 * growth;
    if (blade) {
        let angle = 58.0 * t + root.w * 8.0 + 2.7 * stalk + 2.0 * seed.w;
        let spread = side * cos(angle) + along * sin(angle);
        let reach = (0.37 + 0.39 * sin(3.14159265 * t)) * (1.0 + 0.54 * growth) * (0.51 + 0.88 * seed.y) * min(1.0, length_ * 0.65);
        end = start + reach * (spread + along * 0.48 + up * (0.29 + 0.64 * sin(twist)));
        width = reach * (0.096 + 0.17 * abs(cos(twist)));
    }
    let z = vec2f(dot(start, F.ahead), dot(end, F.ahead));
    if (min(z.x, z.y) < 0.12) { return none; }
    let a = F.focal * vec2f(dot(start, F.right), -dot(start, F.up)) / z.x;
    let b = F.focal * vec2f(dot(end, F.right), -dot(end, F.up)) / z.y;
    let axis = (b - a) / max(length(b - a), 0.0001);
    let uv = vec2f(vec2u(corner & 1u, corner >> 1u)) * 2.0 - 1.0;
    let u = 0.5 + uv.x * select(0.58, 0.5, blade);
    let depth = mix(z.x, z.y, u);
    let radius = F.focal * width / depth;
    let pixel = axis_of(F) + mix(a, b, u) + vec2f(-axis.y, axis.x) * uv.y * max(0.8, radius);
    let ndc = pixel / vec2f(F.width, F.height) * 2.0 - 1.0;
    // Store light, depth below sea level and forward depth under the alpha mask. The
    // water shader knows how much of the path to a leaf is actually wet.
    let light = (0.24 + 0.76 * t) * (0.52 + 0.48 * abs(sin(twist)));
    let range = length(root.xyz - up * dot(up, root.xyz));
    let fade = (1.0 - smoothstep(0.76 * sea.kelpRange, sea.kelpRange, range))
             * smoothstep(0.12, 0.65, min(z.x, z.y));
    let alpha = fade * sea.kelp * min(1.0, radius);
    let below = max(0.0, -sea.height - dot(mix(start, end, u), up));
    return Blade(vec4f(ndc.x, -ndc.y, depth / 256.0, 1), uv, vec4f(light, below, depth, alpha), depth, twist, u32(blade), bitcast<u32>(root.w) ^ part);
}

fn leaf(b: Blade) -> vec4f {
    let bed = abs(textureLoad(rock, vec2i(b.position.xy), 0).w);
    let x = b.local.x;
    let y = b.local.y;
    var edge = abs(y);
    var rib = 1.0;
    if (b.kind == 1u) {
        let mid = 0.43 * (1.0 - x*x) * sin(3.5*x + b.twist);
        edge = x*x + 2.1 * (y - mid) * (y - mid) + 0.065 * sin(19.0*x + b.twist);
        rib += 0.23 * exp(-140.0 * (y - mid) * (y - mid)) - 0.26 * y;
    }
    // Keep the soft margin within a pixel. A wide transparent border
    // lets blue haze leak through where two close leaves overlap.
    let footprint = fwidth(edge);
    let margin = min(0.19, 0.45 * footprint) * smoothstep(0.12, 0.38, footprint);
    let coverage = b.colour.a * (1.0 - smoothstep(0.81 - margin, 0.81 + margin + 1e-5, edge));
    // Empty corners of a splat must leave the depth buffer untouched.
    if (bed * b.depth > F.deep || coverage < 0.001) { discard; }
    return vec4f(b.colour.r * rib, b.colour.gb, coverage);
}

@fragment
fn mist(b: Blade) -> @location(0) vec4f {
    let v = leaf(b);
    return vec4f(v.rgb, 1.0) * v.a;
}

struct Samples {
    @location(0) value: vec4f,
    @builtin(sample_mask) mask: u32,
}

// Each occupied sample stores one whole leaf. The hardware resolve
// averages against the clear samples, weighting the fields by coverage.
// Stable blade and pixel keys keep a paused view still. Choose the count
// by stochastic rounding and permute the four slots independently per leaf.
@fragment
fn layered(b: Blade) -> Samples {
    let v = leaf(b);
    let xy = vec2u(b.position.xy);
    let bits = hash2(b.identity, xy.x | (xy.y << 16u));
    let n = min(4u, u32(4.0 * min(v.a, sea.kelp) + unit(bits)));
    let first = bits & 3u;
    let second = (first + 1u + ((bits >> 2u) % 3u)) & 3u;
    let pair = (1u << first) | (1u << second);
    let masks = array<u32, 5>(0u, 1u << first, pair, 15u ^ (1u << first), 15u);
    return Samples(vec4f(v.rgb, 1.0), masks[n]);
}
