//! uses field curve forest march
// WHY: a crack one pixel wide in ground that is whole. Two bricks side by side may be at different points of their slide, and then their splats do not quite meet along the border: a line of some pixels through which one sees on to
// whatever lies behind. `settle` (shade.wgsl) fills a lone pixel, for that is a gap whatever else there is. A line might as well be a slit between two rocks, and of those there are far more: by its neighbours alone nobody
// can tell. The field can. So a pixel that lies between two nearer ones asks it, and if its ray goes into the ground there it gets the splat beside it.
//
// Some forty pixels of a picture ask at all. The rest is one look at how near each pixel is. Ground that nobody has touched has a hull right behind it, and once that was thought to be enough. But a limb of the World Tree some
// fifty kilometres off is a few cells thick, with no whole block of rock in it: there too one saw through.

@group(0) @binding(3) var<storage, read_write> seen : array<vec2u>;
@group(0) @binding(4) var<storage, read_write> mends : Mends;
@group(0) @binding(5) var hull : texture_depth_2d;

const MOST_MENDS = 4096u;       // src/gpu/mend.ts makes room for as many
struct Mends { count : atomic<u32>, list : array<array<u32, 3>> }       // pixel, and what it gets

const TRUSTS = false;
const TALLEST = 0.0;
const PATIENCE = 1u;
fn exact(leaf: Leaf, p: vec3f) -> vec4f { return coarse(leaf, p); }

const NEARER = 1.02;            // so many times as near is another surface: as in `settle`
const SOLID = 1.0;              // cells under the surface that the field has. What is drawn may lie that much aside of it, on its way from one level to the next
const OPEN_AIR = 4.0;           // and so far over it this is no crack but a true slit, as most are
const TRIES = 10u;              // places on the ray, each further from the last. One that grazes the surface takes ten cells and more until it is that deep

const ACROSS = 10u;               // a group's 8 x 8 pixels and those round them
var<workgroup> near : array<f32, 100>;

// Does the ray of pixel `p` go into the ground, not before `from_` and not beyond `to`? Both in metres along the view's axis.
fn goes_into(p: vec2i, from_: f32, to: f32) -> bool {
    let at = (vec2f(p) + 0.5 - axis_of(F)) / F.focal;
    let ray = F.ahead + F.right * at.x - F.up * at.y;
    let speed = length(ray);
    var t = from_;
    var leaf = leaf_at(ray * t);
    for (var k = 0u; k < TRIES && t < to; k++) {
        if (!holds(leaf, ray * t)) { leaf = leaf_at(ray * t); }
        if (leaf.edge == 0.0 || leaf.source == NONE) { return false; }
        // Where a shape begins at a brick that has no field yet, the one above knows nothing of it.
        if ((nodes[leaf.node].state & BEGUN) != 0u && nodes[leaf.node].field == NONE) { return false; }
        let off = surface_off(coarse(leaf, ray * t));
        if (off < -SOLID) { return true; }
        if (off > OPEN_AIR) { return false; }
        t += max(abs(off), f32(k + 1u)) * 0.5 * leaf.edge / (16.0 * speed);
    }
    return false;
}

@compute @workgroup_size(8, 8)
fn find(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_id) id: vec3u, @builtin(local_invocation_index) i: u32) {
    let size = vec2i(i32(F.width), i32(F.height));
    let first = vec2i(group.xy * 8u) - 1;
    // The 100 pixels shared out among 64 threads. Outside the picture nothing is near.
    for (var k = i; k < ACROSS * ACROSS; k += 64u) {
        let q = first + vec2i(vec2u(k % ACROSS, k / ACROSS));
        var n = 0.0;
        if (all(q >= vec2i(0)) && all(q < size)) { n = bitcast<f32>(seen[u32(q.y * size.x + q.x)].y); }
        near[k] = n;
    }
    workgroupBarrier();
    let o = (id.y + 1u) * ACROSS + id.x + 1u;
    let p = first + 1 + vec2i(id.xy);
    let limit = near[o] * NEARER;
    // Each two that lie across from each other: beside it, above and below, and at the corners.
    var gets = 0u;
    var least = 1e9;
    for (var k = 0u; k < 4u; k++) {
        let step = array<u32, 4>(1u, ACROSS, ACROSS + 1u, ACROSS - 1u)[k];
        let a = near[o - step];
        let b = near[o + step];
        if (a <= limit || b <= limit) { continue; }
        // The further one of the two nearest to the gap: what is there is no nearer than that.
        if (min(a, b) < least) { least = min(a, b); gets = select(o + step, o - step, a < b); }
    }
    if (gets == 0u || any(p >= size)) { return; }
    // Where the hull is nearer it is known already, and `settle` fills it.
    if (near[o] < textureLoad(hull, p, 0) / F.near || (F.flags & NO_CLOSING) != 0u) { return; }
    if (!goes_into(p, 1.0 / least, select(1e9, 1.0 / near[o], near[o] > 0.0))) { return; }
    let from_ = first + vec2i(vec2u(gets % ACROSS, gets / ACROSS));
    let hit = seen[u32(from_.y * size.x + from_.x)];
    let m = atomicAdd(&mends.count, 1u);
    if (m < MOST_MENDS) { mends.list[m] = array<u32, 3>(u32(p.y * size.x + p.x), hit.x, hit.y); }
}

// Only once all have asked. A pixel that was given something already would count as near for the one beside it, and who comes first is chance.
@compute @workgroup_size(64)
fn lay(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= min(atomicLoad(&mends.count), MOST_MENDS)) { return; }
    let mend = mends.list[id.x];
    seen[mend[0]] = vec2u(mend[1], mend[2]);
}
