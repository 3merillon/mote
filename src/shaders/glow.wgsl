// WHY: ground that somebody has bitten into, aglow until the new ground is there and a moment longer. It lies over the finished picture, on whatever ground the eye sees within the bite: brightest along its edge, as something that
// burns from the rim inwards. Once the hole is there what was within the bite is gone, and its walls glow instead, and cool.

struct Ember {
    off    : vec3f, radius : f32,       // one end, as seen from the eye, metres
    to     : vec3f, end : f32,          // from there to the other end, and how wide it is there
    tint   : vec3f, heat : f32,         // as the screen has it, and how strongly
    there  : f32,                       // 1: its ground is in the picture
}
const MOST = 12u;
const REACH = 1.45;                     // of the radius: so far out its light goes at most
struct Shown { size : vec2f, count : u32 }

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> shown : Shown;
@group(0) @binding(2) var picture : texture_2d<f32>;        // the frame, filtered: nearness times F.deep in the fourth
@group(0) @binding(3) var<uniform> embers : array<Ember, MOST>;

struct Corner { @builtin(position) at : vec4f }
@vertex
fn corner(@builtin(vertex_index) i: u32) -> Corner {
    return Corner(vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, 1.0 - f32(i & 2u) * 2.0, 0.0, 1.0));
}

// How bright a place is that lies so far from the middle of the bite, in its radius.
fn within(d: f32) -> f32 {
    let rim = (d - 0.97) / select(0.13, 0.035, d > 0.97);
    return select(0.0, 0.42, d < 1.0) * smoothstep(1.0, 0.94, d) + 0.75 * exp(-rim * rim);
}
fn walls(d: f32) -> f32 {
    let off = (d - 1.0) / select(0.22, 0.17, d > 1.0);
    return 0.62 * exp(-off * off);
}

@fragment
fn show(in: Corner) -> @location(0) vec4f {
    let at = in.at.xy / shown.size * vec2f(F.width, F.height);
    let from_ = at - 0.5 + F.shift;
    let ray = F.ahead + (F.right * (at.x - 0.5 * F.width) + F.up * (0.5 * F.height - at.y)) / F.focal;
    // The four pixels round it, each by its part: light that ends where a rock ends does so as softly as the rock.
    let base = vec2i(floor(from_));
    let f = from_ - floor(from_);
    var out = vec4f(0.0);
    for (var k = 0u; k < 4u; k++) {
        let c = vec2u(k & 1u, k >> 1u);
        let near = textureLoad(picture, clamp(base + vec2i(c), vec2i(0), vec2i(i32(F.width), i32(F.height)) - 1), 0).w;
        if (near <= 0.0) { continue; }
        let place = ray * F.deep / near;
        // Of several that lie in one another the brightest counts, or a stroke would be a string of beads.
        var most = 0.0;
        var tint = vec3f(0.0);
        for (var i = 0u; i < min(shown.count, MOST); i++) {
            let e = embers[i];
            let t = clamp(dot(place - e.off, e.to) / max(dot(e.to, e.to), 1e-9), 0.0, 1.0);
            let d = length(place - e.off - t * e.to) / mix(e.radius, e.end, t);
            if (d > REACH) { continue; }
            let light = e.heat * select(within(d), walls(d), e.there > 0.5);
            if (light > most) { most = light; tint = e.tint; }
        }
        let part = select(1.0 - f.x, f.x, c.x == 1u) * select(1.0 - f.y, f.y, c.y == 1u);
        out += part * vec4f(tint * most, 0.85 * most);
    }
    return out;
}
