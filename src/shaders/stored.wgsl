// WHY: read the stored field under a point without marching a ray. The walker searches along
// a path. From orbit, water asks only once, where the sight line crosses sea level.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read> field : array<u32>;      // halves, two to a word

struct Leaf { source : u32, of_ : u32, level : u32, slide : f32, at : vec3i, low : vec3f, edge : f32, node : u32 }

// All places here are metres as seen from the eye, or they would be good to half a metre only.
//
// `source` is the field of its parent, or the finest one kept round there, of level `of_`: bricks whose children are not split let
// theirs go (choose.wgsl).
// The brick that is drawn at p: the same choice the splats follow. An edge of 0 means outside the world.
fn leaf_at(p: vec3f) -> Leaf { return stored_to(p,DEEPEST); }

fn stored_to(p:vec3f,limit:u32) -> Leaf {
    return descend(tree_root(p), p, limit, false, p);
}

fn tree_root(p: vec3f) -> Leaf {
    let edge = ROOT_CELL * 16.0;
    let world = p - F.middle;
    let r = vec3i(floor(world / edge)) - ROOT_LOW;
    if (any(r < vec3i(0)) || any(r >= ROOTS)) { return Leaf(NONE, 0u, 0u, 1.0, r, p, 0.0, NONE); }
    let node = u32(r.x + ROOTS.x * (r.y + ROOTS.y * r.z));
    return Leaf(NONE, 0u, 0u, 1.0, r + ROOT_LOW, p, edge, node);
}

// For a segment in one root, stop at the first split its ends disagree
// on. Every point between them can resume here, with the same parent
// field. Ordinary point queries compile away the second comparison.
fn descend(start: Leaf, p: vec3f, limit: u32, segment: bool, end: vec3f) -> Leaf {
    if (start.node == NONE) { return start; }
    var node = start.node;
    var edge = start.edge;
    var at = start.at;
    var source = start.source;
    var of_ = start.of_;
    for (var level = start.level; level < limit; level++) {
        let n = nodes[node];
        if ((n.state & OPEN) == 0u) { break; }
        let mid = from_eye(F, corner_of(2 * at + 1, level + 1u));
        let high = p >= mid;
        if (segment && any(high != (end >= mid))) { break; }
        let o = select(vec3i(0), vec3i(1), high);
        edge *= 0.5;
        at = 2 * at + o;
        if (n.field != NONE) { source = n.field; of_ = level; }
        node = n.kids * 8u + u32(o.x | (o.y << 1u) | (o.z << 2u));
    }
    let level = nodes[node].level;
    return Leaf(source, of_, level, nodes[node].slide, at, from_eye(F, corner_of(at, level)), edge, node);
}

// The field at p of the brick `of_` levels down, the leaf's parent or one further up, as slope and value in cells of the leaf.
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

// Scalar B-spline evaluation: identical to coarse(leaf, p).w without derivatives.
fn coarse_value(leaf: Leaf, p: vec3f) -> f32 {
    let h = leaf.edge / 16.0;
    if (leaf.source == NONE) {
        return base_height(p - F.middle) / h;
    }
    let up = leaf.level - leaf.of_;
    let times = f32(1u << up);
    let part = vec3f(leaf.at & vec3i((1 << up) - 1)) * 16.0 / times;
    let q = clamp(part + (p - leaf.low) / (times * h), vec3f(0.0), vec3f(16.0));
    let c = min(vec3u(q), vec3u(15u));
    let t = q - vec3f(c);
    let x = spline(t.x); let y = spline(t.y); let z = spline(t.z);
    let base = leaf.source * STRIDE;
    var r = 0.0;
    for (var k = 0u; k < 4u; k++) {
        for (var j = 0u; j < 4u; j++) {
            let o = base + c.x + SIDE * (c.y + j + SIDE * (c.z + k));
            let word = o >> 1u;
            let row = four_at(field[word], field[word + 1u], field[word + 2u], o);
            r += dot(row, x) * y[j] * z[k];
        }
    }
    return r * times;
}

// Signed distance to the coast at `p` in metres, sliding smoothly between the parent's field and the
// grandparent's field by the leaf's own `slide` so opening or closing an orbital brick never steps the shoreline.
fn water_wet(p: vec3f) -> vec2f {
    let start = tree_root(p);
    if (start.node == NONE) { return vec2f(0.0, 0.0); }
    var node = start.node;
    var edge = start.edge;
    var at = start.at;
    var source = NONE;
    var of_ = 0u;
    var elder = NONE;
    var elder_of = 0u;
    for (var level = start.level; level < DEEPEST; level++) {
        let n = nodes[node];
        if ((n.state & OPEN) == 0u) { break; }
        let mid = from_eye(F, corner_of(2 * at + 1, level + 1u));
        let o = select(vec3i(0), vec3i(1), p >= mid);
        edge *= 0.5;
        at = 2 * at + o;
        if (n.field != NONE) {
            elder = source;
            elder_of = of_;
            source = n.field;
            of_ = level;
        }
        node = n.kids * 8u + u32(o.x | (o.y << 1u) | (o.z << 2u));
    }
    if (source == NONE) { return vec2f(0.0, 0.0); }
    let leaf = nodes[node];
    let low = from_eye(F, corner_of(at, leaf.level));
    let cell = edge / 16.0;
    var wet = coarse_value(Leaf(source, of_, leaf.level, leaf.slide, at, low, edge, node), p) * cell;
    if (of_ + 1u == leaf.level && leaf.slide < 0.999 && elder != NONE) {
        let before = coarse_value(Leaf(elder, elder_of, leaf.level, 1.0, at, low, edge, node), p) * cell;
        wet = mix(before, wet, leaf.slide);
    }
    return vec2f(wet, 1.0);
}
