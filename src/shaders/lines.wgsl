// WHY: thin lines in the world, drawn over the finished picture as the ball of glass of the spade is (bite.wgsl): light with a dark edge, as wide close by as far off, and faint where ground stands before them. They show
// where a stone comes from and where it goes (src/world/shower.ts).

struct Line {
    from_ : vec3f, sure : f32,      // one end, as seen from the eye, metres, and how strongly it is drawn there
    to    : vec3f, sure_to : f32,
    tint  : vec3f, wide : f32,      // as the screen has it, and pixels
}
struct Shown { size : vec2f }                       // the picture as it is shown, pixels

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> lines : array<Line>;
@group(0) @binding(2) var picture : texture_2d<f32>;        // the frame, filtered: nearness times F.deep in the fourth
@group(0) @binding(3) var<uniform> shown : Shown;

struct Corner {
    @builtin(position) at : vec4f,
    @location(0) across : f32,      // pixels off the line
    @location(1) near : f32,        // one through how far it is along the view, which is even on the screen
    @location(2) sure : f32,
    @location(3) @interpolate(flat) k : u32,
}
const EDGE = 4.0;           // pixels to either side that a line needs, with its dark edge
const NEAREST = 0.05;       // metres: nothing nearer than that is drawn

fn turned_to_eye(p: vec3f) -> vec3f { return vec3f(dot(p, F.right), dot(p, F.up), dot(p, F.ahead)); }
fn on_screen(p: vec3f) -> vec2f { return (0.5 * vec2f(F.width, F.height) + F.focal * vec2f(p.x, -p.y) / p.z) * shown.size / vec2f(F.width, F.height); }

@vertex
fn corner(@builtin(vertex_index) v: u32, @builtin(instance_index) k: u32) -> Corner {
    let line = lines[k];
    var a = turned_to_eye(line.from_);
    var b = turned_to_eye(line.to);
    var sure = vec2f(line.sure, line.sure_to);
    if (max(a.z, b.z) <= NEAREST) { return Corner(vec4f(2.0, 2.0, 0.0, 1.0), 0.0, 1.0, 0.0, k); }
    // What lies behind the eye is left out.
    if (a.z < NEAREST) { let t = (NEAREST - a.z) / (b.z - a.z); a = mix(a, b, t); sure.x = mix(sure.x, sure.y, t); }
    if (b.z < NEAREST) { let t = (NEAREST - b.z) / (a.z - b.z); b = mix(b, a, t); sure.y = mix(sure.y, sure.x, t); }
    let p = on_screen(a);
    let q = on_screen(b);
    let way = select(vec2f(1.0, 0.0), normalize(q - p), length(q - p) > 1e-3);
    let far = v == 1u || v == 2u || v == 4u;
    let across = select(-EDGE, EDGE, v == 2u || v >= 4u);
    let at = select(p, q, far) + vec2f(-way.y, way.x) * across;
    return Corner(vec4f(at.x / shown.size.x * 2.0 - 1.0, 1.0 - at.y / shown.size.y * 2.0, 0.0, 1.0), across, 1.0 / select(a.z, b.z, far), select(sure.x, sure.y, far), k);
}

fn over(under: vec4f, colour: vec3f, part: f32) -> vec4f { return vec4f(colour * part, part) + under * (1.0 - part); }
fn band(x: f32, wide: f32) -> f32 { return 1.0 - smoothstep(0.5 * wide - 0.5, 0.5 * wide + 0.5, abs(x)); }

const BEHIND = 0.25;        // of a line is seen through ground
@fragment
fn show(in: Corner) -> @location(0) vec4f {
    let line = lines[in.k];
    // The four pixels round it, each by its part: a line that goes behind a rock ends as softly as the rock.
    let from_ = in.at.xy / shown.size * vec2f(F.width, F.height) - 0.5 + F.shift;
    let base = vec2i(floor(from_));
    let f = from_ - floor(from_);
    let own = in.near * F.deep;
    var seen = 0.0;
    for (var k = 0u; k < 4u; k++) {
        let o = vec2u(k & 1u, k >> 1u);
        let near = textureLoad(picture, clamp(base + vec2i(o), vec2i(0), vec2i(i32(F.width), i32(F.height)) - 1), 0).w;
        let part = select(1.0 - f, f, o == vec2u(1u));
        seen += part.x * part.y * select(1.0, BEHIND, near > 1.002 * own);
    }
    let sure = in.sure * seen;
    let dark = over(vec4f(0.0), vec3f(0.0), 0.35 * sure * band(abs(in.across) - 0.5 * line.wide - 0.75, 1.5));
    return over(dark, line.tint, 0.9 * sure * band(in.across, line.wide));
}
