// WHY: finds where a ray meets the ground. Used for a walker's feet, and by the checks. The finest bricks keep
// no field, so here is only their parent's, or the finest one kept round there; whoever uses this file says in `exact` what to make of it, in `TALLEST` how many cells it may stand out, and in
// `PATIENCE` how many steps a ray may take.

struct Hit { t : f32, n : vec3f, cell : f32, slide : f32 }
const SKY = Hit(-1.0, vec3f(0.0), 0.0, 1.0);

// Is p still in this leaf? Then the way down from the root need not be gone again: it is some twenty records, one read after the
// other, and a ray takes most of its steps, and all of the last ones, inside one brick.
fn holds(leaf: Leaf, p: vec3f) -> bool {
    let q = p - leaf.low;
    return all(q >= vec3f(0.0)) && all(q < vec3f(leaf.edge));
}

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
    var leaf = Leaf(NONE, 0u, 0u, 1.0, vec3i(0), vec3f(0.0), 0.0, NONE);
    for (var step = 0u; step < PATIENCE && t < end; step++) {
        let p = from_ + ray * t;
        if (!holds(leaf, p)) { leaf = leaf_at(p); }
        if (leaf.edge == 0.0) { break; }
        let h = leaf.edge / 16.0;
        // Far from the surface the parent's field is enough: no detail reaches in, no stone stands out so far.
        let rough = coarse(leaf, p).w;
        var d = select(-rough - DETAIL_REACH, rough - TALLEST, side > 0.0);
        if (rough < TALLEST + 0.5 && (rough > -DETAIL_REACH - 0.5 || (F.breaks>0u && rough*h > -0.26))) { d = exact(leaf, p).w * side; }
        if (d <= 0.0) {
            var lo = old; var hi = t;
            for (var k = 0u; k < 9u; k++) {
                let mid = 0.5 * (lo + hi);
                let m = from_ + ray * mid;
                if (!holds(leaf, m)) { leaf = leaf_at(m); }
                if (exact(leaf, m).w * side <= 0.0) { hi = mid; } else { lo = mid; }
            }
            let m = from_ + ray * hi;
            if (!holds(leaf, m)) { leaf = leaf_at(m); }
            return Hit(hi, normalize(exact(leaf, m).xyz + vec3f(0.0, 1e-5, 0.0)), leaf.edge / 16.0, leaf.slide);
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

