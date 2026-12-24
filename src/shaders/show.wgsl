//! uses field forest hull-mask
// WHY: the cut of the ground. A brick is drawn when its family is open and its own children are not. Like
// the choice itself this needs no walk down a tree: every brick looks at itself and its parent.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> pages : array<Page>;
@group(0) @binding(2) var<storage, read_write> drawing : Drawing;      // footprint in metres and slide of each page, then the batches
@group(0) @binding(3) var<storage, read_write> blocks : array<u32>;     // 22 bits of page, 1 for joining, 6 of block, 3 hidden faces
@group(0) @binding(4) var<storage, read> nodes : array<Node>;
@group(0) @binding(5) var<storage, read> table : array<u32>;            // the chunks of each page, and its solid blocks
@group(0) @binding(6) var<storage, read_write> control : Control;
@group(0) @binding(7) var<storage, read_write> hull_draws : array<atomic<u32>, 16>;

// A brick's solid blocks go into four depth buckets so near hills populate the
// hull depth before far slopes, letting hardware early depth reject overdraw.
fn hang_hull(index: u32, page: Page) {
    let mask = vec2u(table[hull_from(F) + 2u * index], table[hull_from(F) + 2u * index + 1u]);
    let centre = from_eye(F, page.origin) + page.size * 0.5;
    if (all(mask == vec2u(0u)) || !in_view(F, centre, page.size * 0.8661)) { return; }
    // The original solid can be above a cut. Leave the edited patch to
    // the overlapping discs, otherwise the hull rejects the hole itself.
    if (near_edits(F, centre, page.size * 0.8661)) { return; }
    let stride = arrayLength(&blocks) >> 2u;
    let front = dot(centre, F.ahead) - page.size * 0.5;
    let bucket = select(select(0u, 1u, front >= 16.0), select(2u, 3u, front >= 1024.0), front >= 128.0);
    let base = bucket * stride;
    // Keep every cube where clipping can take a front face away or the eye is between
    // a pair of sides, so the direction towards the eye can differ from cube to cube.
    var hidden: array<vec2u, 3>;
    var joined = vec2u(0u);
    if (dot(centre, F.ahead) > F.near + page.size * 0.8661 && all(abs(centre) > vec3f(page.size * 0.5))) {
        if (all(mask == vec2u(0xffffffffu))) {
            let at = atomicAdd(&hull_draws[bucket * 4u + 1u], 1u);
            if (at < stride) { blocks[base + at] = index | WHOLE_BRICK; }
            return;
        }
        joined = full_octants(mask);
        hidden = neighbours(mask, centre);
    }
    // Spreading each low corner to its eight cells never overlaps. Keep
    // the original mask for neighbour tests on the surrounding singles.
    let solid = exposed(mask, hidden) & ~(joined * vec2u(0x00330033u));
    // All inner faces of a complete octant are hidden. An outer face
    // can fold away only if all four of its neighbours are solid too.
    let covered = array<vec2u, 3>(full_octants(hidden[0]), full_octants(hidden[1]), full_octants(hidden[2]));
    let visible = exposed(joined, covered);
    let octants = visible.x | (visible.y << 16u);
    let count = countOneBits(solid.x) + countOneBits(solid.y) + countOneBits(octants);
    if (count == 0u) { return; }
    var at = atomicAdd(&hull_draws[bucket * 4u + 1u], count);
    for (var bits = octants; bits != 0u; bits &= bits - 1u) {
        let b = firstTrailingBit(bits);
        let block = b + (b & 16u);
        if (at < stride) { blocks[base + at] = hull_entry(index, block, covered) | JOINED; }
        at++;
    }
    for (var half_ = 0u; half_ < 2u; half_++) {
        for (var bits = solid[half_]; bits != 0u; bits &= bits - 1u) {
            let block = firstTrailingBit(bits) + 32u * half_;
            if (at < stride) { blocks[base + at] = hull_entry(index, block, hidden); }
            at++;
        }
    }
}

fn pick_page(index: u32) -> vec2u {
    if (index >= F.pages) { return vec2u(0u); }
    let n = nodes[index];
    if ((n.state & BUILT) == 0u) { return vec2u(0u); }
    if (n.parent != NONE && (nodes[n.parent].state & OPEN) == 0u) { return vec2u(0u); }
    let page = pages[index];
    if ((n.state & OPEN) != 0u) {
        // The hull hangs on the parents of what is drawn: coarse enough to be few, close enough to be useful.
        for (var o = 0u; o < 8u; o++) {
            if ((nodes[n.kids * 8u + o].state & OPEN) == 0u) { hang_hull(index, page); break; }
        }
        return vec2u(0u);
    }
    if (n.parent == NONE) { hang_hull(index, page); }
    if (page.count == 0u) { return vec2u(0u); }

    let rel = from_eye(F, page.origin) + page.centre;
    let away = length(rel);
    if ((F.flags & DRAW_EVERY_PAGE) == 0u) {
        let edited = near_edits(F, rel, page.reach);
        if (!in_view(F, rel, page.reach + select(0.0, 0.5, edited))) { return vec2u(0u); }
        // Every normal in the page points away from every place the page could be seen from. While it slides
        // its normals are still on their way, so it is not judged by them.
        if (!edited && n.slide >= 1.0 && dot(rel, page.axis) > page.spread * away + page.reach) { return vec2u(0u); }
    }

    let large = too_large(n.at, n.level, vec3f(0.0), control.strain) * slope_allows(page, vec3f(0.0));
    // Not late while it still slides in for its distance: then its children are not due yet.
    let due = n.slide >= 1.0 || F.time - n.born < 0.2;
    if (large > 1.1 && due && (n.state & HIDDEN) == 0u && in_sight(rel, page.reach, F.ahead) && n.level < DEEPEST && (n.state >> 8u) != 0u) {
        atomicAdd(&drawing.work.late, 1u);
        atomicMax(&drawing.work.worst, u32(large * 100.0));
    }

    var share = 1.0;
    if ((F.flags & DRAW_EVERY_SPLAT) == 0u) {
        let pixels = page.spacing * F.focal / max(away - page.reach, F.near);
        share = clamp((pixels / F.spacing) * (pixels / F.spacing), 0.0, 1.0);
    }
    let count = clamp(u32(ceil(share * f32(page.count))), 1u, page.count);
    let footprint = F.radius * page.spacing * sqrt(f32(page.count) / f32(count));
    drawing.list[index] = vec2u(bitcast<u32>(footprint), bitcast<u32>(n.slide));
    return vec2u((count + CHUNK - 1u) / CHUNK, count);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let index = id.x;
    let picked = pick_page(index);
    let groups = picked.x;
    let count = picked.y;
    // Even lanes with no drawn page take part. The first active lane reserves batches and adds counts for the subgroup.
    let offset = subgroupExclusiveAdd(groups);
    let total = subgroupAdd(groups);
    let splats = subgroupAdd(count);
    let drawn = subgroupAdd(select(0u, 1u, groups > 0u));
    var base = 0u;
    if (subgroupElect() && total > 0u) {
        base = atomicAdd(&drawing.work.batches, total);
        atomicAdd(&drawing.work.splats, splats);
        atomicAdd(&drawing.work.pages, drawn);
    }
    let first = F.pages + subgroupBroadcastFirst(base) + offset;
    if (groups > 0u && first + groups <= arrayLength(&drawing.list)) {
        for (var k = 0u; k < groups; k++) {
            drawing.list[first + k] = pack_batch(index, table[chunks_from(F) + index * 8u + k], min(CHUNK, count - k * CHUNK));
        }
    }
}
