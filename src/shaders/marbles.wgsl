// WHY: the first things made of splats. Each marble is a sphere cut into patches, each patch is a
// page, and its colour is worked out here once. Nothing later evaluates a material again.

const UNIT = 1.0 / 65536.0;     // of this scene's places, metres. src/scene/marbles.ts says the same

struct Marble {
    centre : vec3f,
    radius : f32,
    base   : vec3f,
    rough  : f32,
    vein   : vec3f,
    seed   : f32,
}

@group(0) @binding(0) var<storage, read> marbles : array<Marble>;
@group(0) @binding(1) var<storage, read> patches : array<vec2u>;    // marble, face | x << 4 | y << 12 | edge << 20
@group(0) @binding(2) var<storage, read_write> pages : array<Page>;
@group(0) @binding(3) var<storage, read_write> place : array<Splat>;
@group(0) @binding(4) var<storage, read_write> look : array<u32>;

fn face_direction(face: u32, at: vec2f) -> vec3f {
    let t = tan(at * 0.78539816);   // equal angles, so patches have nearly equal areas
    switch face {
        case 0u: { return normalize(vec3f(1.0, t.y, -t.x)); }
        case 1u: { return normalize(vec3f(-1.0, t.y, t.x)); }
        case 2u: { return normalize(vec3f(t.x, 1.0, -t.y)); }
        case 3u: { return normalize(vec3f(t.x, -1.0, t.y)); }
        case 4u: { return normalize(vec3f(t.x, t.y, 1.0)); }
        default: { return normalize(vec3f(-t.x, t.y, -1.0)); }
    }
}

// The cell of splat i in a 16 x 16 patch. Each pair of bits picks a quarter, coarsest first, so the
// first 4 splats take the four quarters, the first 16 the sixteenths, and so on. Which quarter comes
// first is scrambled by the path taken so far, so thinned pages show no pattern.
fn cell_of(i: u32, seed: u32) -> vec2u {
    var cell = vec2u(0u);
    var path = seed;
    for (var level = 0u; level < 4u; level++) {
        let d = ((i >> (2u * level)) & 3u) ^ (hash(path) >> 30u);
        cell = cell * 2u + vec2u((d & 1u) ^ (d >> 1u), d & 1u);
        path = hash2(path, d + 1u);
    }
    return cell;
}

fn lattice(c: vec3i, seed: f32) -> f32 {
    return unit(hash((u32(c.x) * 73856093u) ^ (u32(c.y) * 19349663u) ^ (u32(c.z) * 83492791u) ^ u32(seed * 65536.0)));
}
fn noise(p: vec3f, seed: f32) -> f32 {
    let c = vec3i(floor(p));
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let o = vec2i(0, 1);
    let x00 = mix(lattice(c, seed), lattice(c + o.yxx, seed), u.x);
    let x10 = mix(lattice(c + o.xyx, seed), lattice(c + o.yyx, seed), u.x);
    let x01 = mix(lattice(c + o.xxy, seed), lattice(c + o.yxy, seed), u.x);
    let x11 = mix(lattice(c + o.xyy, seed), lattice(c + o.yyy, seed), u.x);
    return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
}
fn swirl(d: vec3f, seed: f32) -> f32 {
    let warp = vec3f(noise(d * 2.1 + 3.7, seed), noise(d * 2.1 + 11.3, seed), noise(d * 2.1 + 23.9, seed)) - 0.5;
    let p = d + warp * 0.9;
    let band = sin(p.y * 7.0 + (noise(p * 4.3, seed) - 0.5) * 5.0);
    return smoothstep(-0.25, 0.25, band) * 0.75 + 0.25 * noise(p * 19.0, seed);
}

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) i: u32) {
    let page = group.y * 256u + group.x;
    if (page >= arrayLength(&patches)) { return; }
    let patch_ = patches[page];
    let m = marbles[patch_.x];
    let face = patch_.y & 15u;
    let corner = vec2f(f32((patch_.y >> 4u) & 255u), f32((patch_.y >> 12u) & 255u));
    let edge = f32(patch_.y >> 20u);

    // The cube that holds the page: centred on the patch, as wide as its furthest corner.
    let middle = face_direction(face, (corner + 0.5) / edge * 2.0 - 1.0);
    var away = 0.0;
    var least = 1.0;
    for (var k = 0u; k < 4u; k++) {
        let c = face_direction(face, (corner + vec2f(f32(k & 1u), f32(k >> 1u))) / edge * 2.0 - 1.0);
        away = max(away, distance(c, middle));
        least = min(least, dot(c, middle));
    }
    let half = m.radius * away * 1.01;
    let whole = round((m.centre + middle * m.radius - half) / UNIT);
    let origin = whole * UNIT - m.centre;       // relative to the marble, which keeps the digits

    let cell = cell_of(i, page);
    let h = hash2(page, i);
    let jitter = vec2f(unit(h), unit(hash(h)));
    let at = corner + (vec2f(cell) + jitter) / 16.0;
    let d = face_direction(face, at / edge * 2.0 - 1.0);

    // Four samples across the splat's own cell, so the colour is already filtered.
    var tone = 0.0;
    for (var k = 0u; k < 4u; k++) {
        let inside = corner + (vec2f(cell) + vec2f(f32(k & 1u), f32(k >> 1u)) * 0.5 + 0.25) / 16.0;
        tone += swirl(face_direction(face, inside / edge * 2.0 - 1.0), m.seed) * 0.25;
    }
    let id = page * 256u + i;
    place[id] = Splat(pack_place((d * m.radius - origin) / (2.0 * half), 0.0), pack_normal(d));
    look[id] = pack_colour(mix(m.base, m.vein, tone)) | pack_rough(m.rough, m.rough);

    if (i == 0u) {
        pages[page] = Page(
            vec3i(whole), 2.0 * half,
            middle * m.radius - origin, half,
            middle, sqrt(max(0.0, 1.0 - least * least)),
            m.radius * 1.5707963 / (16.0 * edge), 256u, patch_.x, 0.0,
        );
    }
}
