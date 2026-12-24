//! uses open
// WHY: the open sea at this moment. Turn every wave by its age, then add them all up by Fourier transform: rows, then columns. Two
// sums go together, for the four numbers they give: the height, and how far the water is carried to the side, which pinches the
// crests. WebGPU has no 64-bit numbers for the clock, so each wave turns a whole number of times in OPEN_ROUND seconds and its
// angle is counted in whole numbers that run over: exact, however long the sea has been running.

@group(0) @binding(0) var<uniform> open : Open;
@group(0) @binding(1) var<storage, read> start : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> sums : array<vec4f>;
@group(0) @binding(3) var moved : texture_storage_2d_array<rgba16float, write>;

const TURN = 6.28318530717959;
const QUARTER = OPEN_SIDE / 4u;
var<workgroup> line : array<vec4f, OPEN_SIDE>;      // two complex numbers to a place

fn turned(v: vec4f, angle: f32) -> vec4f {
    let c = cos(angle);
    let s = sin(angle);
    return vec4f(v.x * c - v.y * s, v.x * s + v.y * c, v.z * c - v.w * s, v.z * s + v.w * c);
}
fn by_i(v: vec4f) -> vec4f { return vec4f(-v.y, v.x, -v.w, v.z); }

// One of the 64 that share a line: takes four places, four times over.
fn transform(j: u32) {
    for (var p = 1u; p < OPEN_SIDE; p *= 4u) {
        let k = j & (p - 1u);
        let angle = TURN * f32(k) / f32(4u * p);
        let a = line[j];
        let b = turned(line[j + QUARTER], angle);
        let c = turned(line[j + 2u * QUARTER], 2.0 * angle);
        let d = turned(line[j + 3u * QUARTER], 3.0 * angle);
        workgroupBarrier();
        let e = a + c;
        let f = a - c;
        let g = b + d;
        let h = by_i(b - d);
        let to = (j - k) * 4u + k;
        line[to] = e + g;
        line[to + p] = f + h;
        line[to + 2u * p] = e - g;
        line[to + 3u * p] = f - h;
        workgroupBarrier();
    }
}

fn now(at: vec2u, square: u32) -> vec4f {
    let place = (square * OPEN_SIDE + at.y) * OPEN_SIDE + at.x;
    let s = start[place];
    if (all(s == vec4f(0.0))) { return s; }
    let n = vec2i(at) - vec2i(at >= vec2u(OPEN_SIDE / 2u)) * i32(OPEN_SIDE);
    let k = vec2f(n) * TURN / open.size[square];
    let turns = u32(round(sqrt(9.81 * length(k)) * OPEN_ROUND / TURN));
    let angle = f32(turns * open.beat) * (TURN / 4294967296.0);
    let c = cos(angle);
    let i = sin(angle);
    let h = open.gain[square] * vec2f(s.x * c + s.y * i + s.z * c - s.w * i, s.y * c - s.x * i + s.w * c + s.z * i);
    // The sideways parts are i k / |k| times the height. The first goes in as the height's own imaginary part.
    let side = normalize(vec2f(k)) * open.chop;
    return vec4f(h * (1.0 - side.x), -h.y * side.y, h.x * side.y);
}

@compute @workgroup_size(QUARTER)
fn rows(@builtin(local_invocation_id) l: vec3u, @builtin(workgroup_id) g: vec3u) {
    for (var i = l.x; i < OPEN_SIDE; i += QUARTER) { line[i] = now(vec2u(i, g.x), g.y); }
    workgroupBarrier();
    transform(l.x);
    for (var i = l.x; i < OPEN_SIDE; i += QUARTER) { sums[(g.y * OPEN_SIDE + g.x) * OPEN_SIDE + i] = line[i]; }
}

@compute @workgroup_size(QUARTER)
fn columns(@builtin(local_invocation_id) l: vec3u, @builtin(workgroup_id) g: vec3u) {
    for (var i = l.x; i < OPEN_SIDE; i += QUARTER) { line[i] = sums[(g.y * OPEN_SIDE + i) * OPEN_SIDE + g.x]; }
    workgroupBarrier();
    transform(l.x);
    // Sideways along the wind, across it, and up.
    for (var i = l.x; i < OPEN_SIDE; i += QUARTER) { textureStore(moved, vec2u(g.x, i), g.y, vec4f(line[i].y, line[i].z, line[i].x, 0.0)); }
}
