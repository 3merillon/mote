//! uses field edits layers ruins wood firm
// WHY: what the spade would take, shown before it does: a ball of glass where the bite would be, as large as it would be, a line where the glass meets the ground, and the ground in it painted. The size goes by how far
// off the ground is, so a flat ring in the middle of the picture says little: at the foot of a hill and at its top the same ring means something else.
//
// The line is that of the ball alone. It was the edge of the hole to come, with its lumps and all that hard ground keeps, and on broken rock that was a tangle of spikes and dashes. What will stay is told by the paint:
// it asks the shape itself (`dug_from`, firm.wgsl) and fades where the ground is too hard, without an edge.
//
// It goes over the finished picture at the size shown, so it is sharp, takes no light and leaves no trail in what is smoothed over time. While nobody holds the spade none of it runs.

struct Bite {
    off    : vec3f,     // from its middle to the eye, metres
    radius : f32,       // metres
    shown  : vec2f,     // the picture as it is shown, pixels
    kind   : u32,       // of the shape: Edit.kind
    seed   : u32,
    tint   : vec3f,     // as the screen has it
    fill   : f32,       // how strongly the ground is painted
    at     : vec3i,     // its middle, steps
    first  : u32,       // Edit.first
}

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> bite : Bite;
@group(0) @binding(2) var picture : texture_2d<f32>;        // the frame, filtered: nearness times F.deep in the fourth

struct Corner { @builtin(position) at : vec4f }
@vertex
fn corner(@builtin(vertex_index) i: u32) -> Corner {
    return Corner(vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, 1.0 - f32(i & 2u) * 2.0, 0.0, 1.0));
}

// Towards a place in the picture drawn, one long along the view's axis.
fn towards(at: vec2f) -> vec3f { return F.ahead + (F.right * (at.x - 0.5 * F.width) + F.up * (0.5 * F.height - at.y)) / F.focal; }

// How near the ground is that a drawn pixel shows. 0: there is none.
fn near_at(p: vec2i) -> f32 { return textureLoad(picture, clamp(p, vec2i(0), vec2i(i32(F.width), i32(F.height)) - 1), 0).w; }
// And ground so near there: from the middle of the ball to it, metres.
fn ground_at(at: vec2f, near: f32) -> vec3f { return towards(at) * F.deep / near + bite.off; }
// How much of the paint is on it: all, down to none where it is too hard to go. It comes and goes over a part of the radius, or knobs and thin beds would be specks.
const FADES = 0.12;
const LEFT = 0.3;           // of the paint, on ground that stays
fn painted(off: vec3f) -> f32 {
    let shape = Edit(bite.at, bite.radius, vec3f(0.0), bite.radius, bite.kind, bite.first, 0u, bite.seed);
    let d = dug_from(shape, bite.at + vec3i(round(off / STEP)), off, done_at(shape));
    return mix(1.0, LEFT, smoothstep(-FADES, FADES, d / bite.radius));
}
// How many pixels of the picture shown a place is from the line, below zero inside the ball. One pixel by itself says little: the ground is broken, and splats end somewhere else in every frame. So a plane is laid through what the
// ones round it say, each counted by how close it is, and not at all if it belongs to something that stands before or behind.
const ALIKE = 0.10;         // of the radius
const NEARLY = 0.35;        // of the radius: further from the glass there is no line
fn from_line(from_: vec2f, own: f32) -> f32 {
    if (abs(own) > NEARLY * bite.radius) { return sign(own) * 1e3; }
    let base = vec2i(floor(from_));
    var one = 0.0;
    var at = vec2f(0.0);
    var spread = vec3f(0.0);
    var far = 0.0;
    var turn = vec2f(0.0);
    for (var k = 0; k < 36; k++) {
        let p = base + vec2i(k % 6, k / 6) - 2;
        let near = near_at(p);
        if (near <= 0.0) { continue; }
        let d = vec2f(p) - from_;
        let g = length(ground_at(vec2f(p) + 0.5 - F.shift, near)) - bite.radius;
        let other = (g - own) / (ALIKE * bite.radius);
        let edge = max(1.0 - d * d / 9.0, vec2f(0.0));
        let w = edge.x * edge.x * edge.y * edge.y * max(1.0 - other * other, 0.0);
        one += w; at += w * d; far += w * g; turn += w * g * d;
        spread += w * vec3f(d.x * d.x, d.y * d.y, d.x * d.y);
    }
    if (one < 1e-4) { return sign(own) * 1e3; }
    at /= one; far /= one;
    let s = spread / one - vec3f(at * at, at.x * at.y) + vec3f(1e-3, 1e-3, 0.0);
    let t = turn / one - far * at;
    let slope = vec2f(s.y * t.x - s.z * t.y, s.x * t.y - s.z * t.x) / max(s.x * s.y - s.z * s.z, 1e-6);       // metres a pixel drawn
    let least = 0.3 * length(bite.off) / F.focal;       // where the glass only touches the ground there is no line but a patch
    return (far - dot(slope, at)) / max(length(slope), least) * bite.shown.y / F.height;
}

fn over(under: vec4f, colour: vec3f, part: f32) -> vec4f { return vec4f(colour * part, part) + under * (1.0 - part); }
// A line so many pixels wide where `x`, in pixels, is nought.
fn line(x: f32, wide: f32) -> f32 { return 1.0 - smoothstep(0.5 * wide - 0.5, 0.5 * wide + 0.5, abs(x)); }

const RING = 0.5235988;     // radians between the rings on the glass

@fragment
fn show(in: Corner) -> @location(0) vec4f {
    let at = in.at.xy / bite.shown * vec2f(F.width, F.height);
    let from_ = at - 0.5 + F.shift;     // `at` as the frame has it, that was drawn a part of a pixel aside
    // The four pixels round it, each by its part: paint that ends where a rock ends does so as softly as the rock.
    let base = vec2i(floor(from_));
    let f = from_ - floor(from_);
    let parts = vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
    var far = vec4f(1e30);
    var inside_ = vec4f(0.0);
    var most = 0.0;
    var off = vec3f(0.0);
    for (var k = 0u; k < 4u; k++) {
        let near = near_at(base + vec2i(vec2u(k & 1u, k >> 1u)));
        // Where there is no ground there is nothing to paint.
        if (near <= 0.0) { continue; }
        let there = ground_at(at, near);
        far[k] = length(there - bite.off);
        inside_[k] = f32(length(there) < bite.radius);
        if (parts[k] * inside_[k] > most) { most = parts[k]; off = there; }
    }
    let near = near_at(vec2i(round(from_)));
    let pixel = F.height / (F.focal * bite.shown.y);        // radians
    var out = vec4f(0.0);
    if (most > 0.0) { out = over(out, bite.tint, bite.fill * dot(inside_, parts) * painted(off)); }
    if (near > 0.0) {
        let steps = from_line(from_, length(ground_at(at, near)) - bite.radius);
        out = over(out, vec3f(0.0), 0.35 * line(steps - 1.6, 1.5));
        out = over(out, bite.tint, 0.9 * line(steps, 1.7));
    }

    // The glass. The line of sight comes this near to its middle, so far off.
    let ray = normalize(towards(at));
    let away = -dot(bite.off, ray);
    let beside = length(cross(bite.off, ray));
    let within = (bite.radius - beside) / (pixel * max(away, 1e-3));      // pixels from its outline
    let half_ = sqrt(max(bite.radius * bite.radius - beside * beside, 0.0));
    let up = normalize(-bite.off - F.middle);
    let on = bite.off + ray * (away - half_);
    let rings = asin(clamp(dot(on, up) / bite.radius, -1.0, 1.0)) / RING;
    let ringed = line((fract(rings + 0.5) - 0.5) / max(fwidth(rings), 1e-6), 1.2);
    if (away + half_ <= 0.0 || within < -2.5) { return out; }
    let rim = pow(clamp(beside / bite.radius, 0.0, 1.0), 5.0);
    let inside = clamp(within + 0.5, 0.0, 1.0);
    // What of it lies behind ground is seen through the ground, faintly.
    let back = dot(select(vec4f(0.25), vec4f(1.0), vec4f(away + half_) < far), parts);
    let front = dot(select(vec4f(0.25), vec4f(1.0), vec4f(away - half_) < far), parts);
    out = over(out, bite.tint, 0.10 * rim * back * inside);
    if (away - half_ > 0.0) {
        out = over(out, bite.tint, (0.035 + 0.22 * rim + 0.16 * ringed * (1.0 - rim)) * front * inside);
        let edge = dot(select(vec4f(0.4), vec4f(1.0), vec4f(away) < far), parts);
        out = over(out, vec3f(0.0), 0.30 * edge * line(within + 1.4, 1.5));
        out = over(out, bite.tint, 0.75 * edge * line(within, 1.5));
    }
    return out;
}
