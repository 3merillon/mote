//! uses field forest stones
// WHY: the drainage experiment (docs/drainage.md) routes water over the ground the engine has stored, never over a
// formula. This marches columns straight down through the stored field and says where each meets the ground, how
// coarse the field was where it landed, and whether rock lies under rock. For src/check/drainage only: no frame runs it.
//
// One site must be read from one level of the field. Read wherever each view had reached, neighbouring tiles of one
// raster came from different levels and stood up to hundreds of metres apart, and the steps made pits. So the part
// below, down to `main`, follows stored.wgsl and march.wgsl, with one change: `leaf_at` goes no finer than MOST. Keep the two alike.

override MOST : u32 = 29u;      // the finest level read, set per site so that its parent's cells are the spacing

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read> field : array<u32>;      // halves, two to a word

struct Leaf { source : u32, of_ : u32, level : u32, slide : f32, at : vec3i, low : vec3f, edge : f32, node : u32 }

// All places here are metres as seen from the eye, or they would be good to half a metre only.
//
// The brick that is drawn at p, but never finer than level MOST: past it the descent stops, as if the brick had no
// children. An edge of 0 means outside the world.
fn leaf_at(p: vec3f) -> Leaf {
    var edge = ROOT_CELL * 16.0;
    let world = p - F.middle;
    let r = vec3i(floor(world / edge)) - ROOT_LOW;
    if (any(r < vec3i(0)) || any(r >= ROOTS)) { return Leaf(NONE, 0u, 0u, 1.0, r, p, 0.0, NONE); }
    var node = u32(r.x + ROOTS.x * (r.y + ROOTS.y * r.z));
    var at = r + ROOT_LOW;
    var source = NONE;
    var of_ = 0u;
    for (var level = 0u; level < min(DEEPEST, MOST); level++) {
        let n = nodes[node];
        if ((n.state & OPEN) == 0u) { break; }
        edge *= 0.5;
        at *= 2;
        let o = vec3i(select(vec3f(0.0), vec3f(1.0), p >= from_eye(F, corner_of(at + 1, level + 1u))));
        at += o;
        if (n.field != NONE) { source = n.field; of_ = level; }
        node = n.kids * 8u + u32(o.x | (o.y << 1u) | (o.z << 2u));
    }
    let level = nodes[node].level;
    return Leaf(source, of_, level, nodes[node].slide, at, from_eye(F, corner_of(at, level)), edge, node);
}

// The parent's field at p, as slope and value in cells of the leaf.
fn coarse(leaf: Leaf, p: vec3f) -> vec4f {
    let h = leaf.edge / 16.0;
    if (leaf.source == NONE) {
        let world = p - F.middle;
        return vec4f(normalize(world), base_height(world) / h);
    }
    let up = leaf.level - leaf.of_;
    let times = f32(1u << up);
    let part = vec3f(leaf.at & vec3i((1 << up) - 1)) * 16.0 / times;
    let q = clamp(part + (p - leaf.low) / (times * h), vec3f(0.0), vec3f(16.0));
    let c = min(vec3u(q), vec3u(15u));
    let t = q - vec3f(c);
    let x = spline(t.x); let y = spline(t.y); let z = spline(t.z);
    let dx = spline_slope(t.x); let dy = spline_slope(t.y); let dz = spline_slope(t.z);
    let base = leaf.source * STRIDE;
    var r = vec4f(0.0);
    for (var k = 0u; k < 4u; k++) {
        for (var j = 0u; j < 4u; j++) {
            let o = base + c.x + SIDE * (c.y + j + SIDE * (c.z + k));
            let word = o >> 1u;
            let row = four_at(field[word], field[word + 1u], field[word + 2u], o);
            let s = dot(row, x);
            r += vec4f(dot(row, dx) * y[j] * z[k], s * dy[j] * z[k], s * y[j] * dz[k], s * y[j] * z[k]);
        }
    }
    return vec4f(r.xyz, r.w * times);     // the slope is the same in either unit
}

struct Hit { t : f32, n : vec3f, cell : f32, slide : f32 }
const SKY = Hit(-1.0, vec3f(0.0), 0.0, 1.0);

// `side` is 1 to march through air to the ground, and -1 to march through the ground to the air.
fn march(from_: vec3f, ray: vec3f, first: f32, last: f32, side: f32) -> Hit {
    let speed = length(ray);
    let inverse = 1.0 / select(ray, vec3f(1e-9), abs(ray) < vec3f(1e-9));
    // Nothing is solid outside the world's cube: start where the ray enters it.
    let a = (vec3f(ROOT_LOW) * ROOT_CELL * 16.0 + F.middle - from_) * inverse;
    let b = (vec3f(ROOT_LOW + ROOTS) * ROOT_CELL * 16.0 + F.middle - from_) * inverse;
    let enter = max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z));
    let leave = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
    if (enter > leave) { return SKY; }
    var t = max(first, enter + 1e-3);
    let end = min(last, leave);
    var old = t;
    for (var step = 0u; step < PATIENCE && t < end; step++) {
        let p = from_ + ray * t;
        let leaf = leaf_at(p);
        if (leaf.edge == 0.0) { break; }
        let h = leaf.edge / 16.0;
        // Far from the surface the parent's field is enough: no detail reaches in, no stone stands out so far.
        let rough = coarse(leaf, p).w;
        var d = select(-rough - DETAIL_REACH, rough - TALLEST, side > 0.0);
        if (rough < TALLEST + 0.5 && rough > -DETAIL_REACH - 0.5) { d = exact(leaf, p).w * side; }
        if (d <= 0.0) {
            var lo = old; var hi = t;
            for (var k = 0u; k < 9u; k++) {
                let mid = 0.5 * (lo + hi);
                let m = from_ + ray * mid;
                if (exact(leaf_at(m), m).w * side <= 0.0) { hi = mid; } else { lo = mid; }
            }
            let m = from_ + ray * hi;
            let at = leaf_at(m);
            return Hit(hi, normalize(exact(at, m).xyz + vec3f(0.0, 1e-5, 0.0)), at.edge / 16.0, at.slide);
        }
        old = t;
        // Never further than the brick's far side plus a little, where the ground may be finer.
        let x = (leaf.low - from_) * inverse;
        let y = (leaf.low + leaf.edge - from_) * inverse;
        let out = min(min(max(x.x, y.x), max(x.y, y.y)), max(x.z, y.z));
        let stride = max(d * 0.42, 0.05) * h / speed;
        t = min(t + stride, max(out, t) + 0.02 * h / speed);
    }
    return SKY;
}

@group(0) @binding(3) var<storage, read> columns : array<vec4f>;              // two to a column: start and length, way down and depth for layers
@group(0) @binding(4) var<storage, read_write> answers : array<vec4f>;        // two to a column, see `main`

// Only what is stored: the parent's field, with no stones and no detail drawn on top. Where nothing is stored the
// march would fall back on the plain ball of the world, and that is flagged so that the host never uses it.
const TALLEST = 0.0;
const PATIENCE = 4000u;         // a column falls kilometres through coarse bricks before it reaches fine ones
fn exact(leaf: Leaf, p: vec3f) -> vec4f { return coarse(leaf, p); }

const SKY_FLAG = 1.0;           // the column found no ground
const FORMULA_FLAG = 2.0;       // what it found was the ball of the world, not a stored field
const INSIDE_FLAG = 4.0;        // it started in rock, so knows nothing
const OUTSIDE_FLAG = 8.0;       // it left the world's cube

// Height above the sea, the leaf's cell and whether a stored field was read there. Heights come from `altitude`,
// which squares whole numbers: the place is a corner in whole steps and a small rest.
fn ground_at(p: vec3f) -> vec3f {
    let leaf = leaf_at(p);
    if (leaf.edge == 0.0) { return vec3f(0.0, 0.0, OUTSIDE_FLAG); }
    let spot = Spot(corner_of(leaf.at, leaf.level), p - leaf.low);
    return vec3f(altitude(spot), leaf.edge / 16.0, select(0.0, FORMULA_FLAG, leaf.source == NONE));
}

// answers[2i]:     height of the first ground, the leaf's cell there (the field read has cells twice as large), flags, distance along
// answers[2i + 1]: dryness there, layers of rock met within the depth, height of the first layer's underside, height of the next top
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let i = id.x;
    if (i >= arrayLength(&columns) / 2u) { return; }
    let a = columns[2u * i];
    let b = columns[2u * i + 1u];
    let start = a.xyz;
    let down = b.xyz;
    answers[2u * i + 1u] = vec4f(0.0);
    let at = leaf_at(start);
    if (at.edge == 0.0) { answers[2u * i] = vec4f(0.0, 0.0, OUTSIDE_FLAG, 0.0); return; }
    if (exact(at, start).w <= 0.0) { answers[2u * i] = vec4f(0.0, 0.0, INSIDE_FLAG, 0.0); return; }
    let hit = march(start, down, 0.0, a.w, 1.0);
    if (hit.t < 0.0) { answers[2u * i] = vec4f(0.0, 0.0, SKY_FLAG, 0.0); return; }
    let p = start + down * hit.t;
    let top = ground_at(p);
    let leaf = leaf_at(p);
    let dry = select(0.0, arid_at(Spot(corner_of(leaf.at, leaf.level), p - leaf.low)), leaf.edge > 0.0);

    // Through the rock to the air under it, then on to the next ground: an arch or an overhang has more than one.
    var layers = 1.0;
    var underside = 0.0;
    var next = 0.0;
    var t = hit.t;
    var formula = top.z;
    let last = hit.t + b.w;
    for (var k = 0u; k < 3u; k++) {
        let out = march(start, down, t + 1e-3 * hit.cell, last, -1.0);
        if (out.t < 0.0) { break; }
        let again = march(start, down, out.t + 1e-3 * out.cell, last, 1.0);
        if (again.t < 0.0) { break; }
        if (k == 0u) {
            let u = ground_at(start + down * out.t);
            let n = ground_at(start + down * again.t);
            underside = u.x;
            next = n.x;
            formula = max(formula, max(u.z, n.z));
        }
        layers += 1.0;
        t = again.t;
    }
    answers[2u * i] = vec4f(top.x, hit.cell, formula, hit.t);
    answers[2u * i + 1u] = vec4f(dry, layers, underside, next);
}
