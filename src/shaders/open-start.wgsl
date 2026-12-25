//! uses open
// WHY: how high each wave of the open sea is before it moves: run when the wind changes, not in every frame. The shape is JONSWAP
// (Hasselmann and others, 1973): waves measured in the North Sea after the wind had blown over so many kilometres of water. How they
// spread to either side of the wind is Donelan's and Banner's. A second, narrower set comes from a storm far away.

@group(0) @binding(0) var<uniform> open : Open;
@group(0) @binding(1) var<storage, read_write> start : array<vec4f>;     // of each wave, and the one that runs against it, mirrored

const PI = 3.14159265358979;
const G = 9.81;

// Two independent draws from a normal distribution, always the same for one wave.
fn draw(n: vec2i, square: u32) -> vec2f {
    var h = (u32(n.x + 512) * 0x9E3779B1u) ^ (u32(n.y + 512) * 0x85EBCA77u) ^ ((square + 1u) * 0xC2B2AE3Du);
    h = (h ^ (h >> 15u)) * 0x2C1B3C6Du;
    h = (h ^ (h >> 12u)) * 0x297A2D39u;
    h ^= h >> 15u;
    var g = h * 0xD168AAADu + 0x4B1D9E35u;
    g = (g ^ (g >> 14u)) * 0xAF723597u;
    g ^= g >> 16u;
    let a = max(f32(h >> 8u) / 16777216.0, 1e-7);
    let b = f32(g >> 8u) / 16777216.0 * 2.0 * PI;
    return sqrt(-2.0 * log(a)) * vec2f(cos(b), sin(b));
}

fn peaked(w: f32, top: f32, peaking: f32) -> f32 {
    let s = select(0.09, 0.07, w <= top);
    let r = exp(-(w - top) * (w - top) / (2.0 * s * s * top * top));
    return exp(-1.25 * pow(top / w, 4.0)) * pow(peaking, r) / pow(w, 5.0);
}
fn sideways(angle: f32, ratio: f32) -> f32 {
    var b = 1.24;
    if (ratio < 0.95) { b = 2.61 * pow(max(ratio, 0.56), 1.3); }
    else if (ratio < 1.6) { b = 2.28 * pow(ratio, -1.3); }
    let c = 1.0 / cosh(b * angle);
    return b * c * c / (2.0 * tanh(b * PI));
}
fn apart(a: f32) -> f32 { return a - 2.0 * PI * round(a / (2.0 * PI)); }

// Energy for each square of wave numbers, m^4: over all of them it adds up to the variance of the height.
fn energy(k: vec2f) -> f32 {
    let l = length(k);
    let w = sqrt(G * l);
    let heading = atan2(k.y, k.x);
    var e = 0.0;
    if (open.wind > 0.1) {
        // A sea that has had wind enough grows no further: Pierson and Moskowitz.
        let run = min(G * open.fetch / (open.wind * open.wind), 22000.0);
        let top = 22.0 * G / open.wind * pow(run, -0.33);
        let alpha = 0.076 * pow(run, -0.22);
        e = alpha * G * G * peaked(w, top, 3.3) * sideways(apart(heading), w / top);
    }
    if (open.swell > 0.0) {
        let top = sqrt(G * 2.0 * PI / open.swell_length);
        // The integral of this shape with a peaking of 6 is 0.409 / top^4 (found by adding it up).
        let own = open.swell * open.swell / 16.0 * pow(top, 4.0) / 0.409;
        let off = apart(heading - open.turn) / 0.24;
        e += own * peaked(w, top, 6.0) * exp(-0.5 * off * off) / (0.24 * sqrt(2.0 * PI));
    }
    return e * 0.5 * sqrt(G / l) / l;
}

fn wave(n: vec2i, square: u32) -> vec2f {
    let step = 2.0 * PI / open.size[square];
    let k = vec2f(n) * step;
    let l = length(k);
    if (l < 2.0 * PI / open.longest[square] || l >= 2.0 * PI / open.shortest[square]) { return vec2f(0.0); }
    return draw(n, square) * sqrt(0.25 * energy(k)) * step;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let n = vec2i(id.xy) - vec2i(id.xy >= vec2u(OPEN_SIDE / 2u)) * i32(OPEN_SIDE);
    let back = wave(-n, id.z);
    start[(id.z * OPEN_SIDE + id.y) * OPEN_SIDE + id.x] = vec4f(wave(n, id.z), back.x, -back.y);
}
