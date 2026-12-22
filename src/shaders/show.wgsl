//! uses field forest
// WHY: the cut of the ground. A brick is drawn when its family is open and its own children are not. Like
// the choice itself this needs no walk down a tree: every brick looks at itself and its parent.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> pages : array<Page>;
@group(0) @binding(2) var<storage, read_write> drawing : Drawing;      // footprint in metres and slide of each page, then the batches
@group(0) @binding(3) var<storage, read_write> blocks : array<u32>;     // page | block << 24
@group(0) @binding(4) var<storage, read> nodes : array<Node>;
@group(0) @binding(5) var<storage, read> table : array<u32>;            // the chunks of each page, and its solid blocks
@group(0) @binding(6) var<storage, read_write> control : Control;

// Maps a non-empty 1D interval [start, start + len) inside 0..3 to 0..9 (10^3 = 1000 < 2^10 boxes in 4x4x4).
fn pack_span(start: u32, len: u32) -> u32 { return ((start * (9u - start)) >> 1u) + len - 1u; }

// A brick's solid blocks go on a list of their own. They are drawn first, as depth nobody sees.
// Bits 22..31 of each entry hold a 10-bit mixed-radix box code (ix + 10*iy + 100*iz, 0..999), leaving 22 bits for
// the page index (up to 4,194,304 pages, 0 extra VRAM). Greedy 3D merging uses branchless SWAR across X, Y and Z.
fn hang_hull(index: u32, page: Page, keep: vec2u) {
    var rem = vec2u(table[hull_from(F) + 2u * index], table[hull_from(F) + 2u * index + 1u]) & keep;
    if ((rem.x | rem.y) == 0u || !in_view(F, from_eye(F, page.origin) + page.size * 0.5, page.size * 0.8661)) { return; }
    if (rem.x == 0xffffffffu && rem.y == 0xffffffffu) {
        let at = atomicAdd(&drawing.work.hull_blocks, 1u);
        if (at < arrayLength(&blocks)) { blocks[at] = index | (333u << 22u); }
        return;
    }
    var packed : array<u32, 11>;
    var count = 0u;
    while ((rem.x | rem.y) != 0u) {
        let h = select(1u, 0u, rem.x != 0u);
        let w = select(rem.y, rem.x, h == 0u);
        let bit = firstTrailingBit(w);
        let x0 = bit & 3u;
        let y0 = (bit >> 2u) & 3u;
        let z0 = (bit >> 4u) + 2u * h;
        let row = (w >> (bit & 28u)) & 0xfu;
        let sx = firstTrailingBit(~(row >> x0));
        let mx = ((1u << sx) - 1u) << x0;
        let slice0 = (w >> ((z0 & 1u) * 16u)) & 0xffffu;
        let miss = (mx * 0x1111u) & (~slice0 & 0xffffu);
        let bad_y = (miss | (miss >> 1u) | (miss >> 2u) | (miss >> 3u)) & 0x1111u;
        let sy = firstTrailingBit((bad_y | 0x10000u) >> (y0 * 4u)) >> 2u;
        let mxy = (mx * (0x1111u >> ((4u - sy) * 4u))) << (y0 * 4u);
        let b0 = select(1u, 0u, (rem.x & mxy) == mxy);
        let b1 = select(2u, 0u, ((rem.x >> 16u) & mxy) == mxy);
        let b2 = select(4u, 0u, (rem.y & mxy) == mxy);
        let b3 = select(8u, 0u, ((rem.y >> 16u) & mxy) == mxy);
        let sz = firstTrailingBit((b0 | b1 | b2 | b3 | 16u) >> z0);
        let z_bits = ((1u << sz) - 1u) << z0;
        let mask_lo = select(0u, mxy, (z_bits & 1u) != 0u) | select(0u, mxy << 16u, (z_bits & 2u) != 0u);
        let mask_hi = select(0u, mxy, (z_bits & 4u) != 0u) | select(0u, mxy << 16u, (z_bits & 8u) != 0u);
        rem.x &= ~mask_lo;
        rem.y &= ~mask_hi;
        let code = pack_span(x0, sx) + pack_span(y0, sy) * 10u + pack_span(z0, sz) * 100u;
        if (count == 0u && (rem.x | rem.y) == 0u) {
            let at = atomicAdd(&drawing.work.hull_blocks, 1u);
            if (at < arrayLength(&blocks)) { blocks[at] = index | (code << 22u); }
            return;
        }
        let slot = count / 3u;
        let shift = (count - slot * 3u) * 10u;
        if (shift == 0u) { packed[slot] = code; } else { packed[slot] |= code << shift; }
        count++;
    }
    var at = atomicAdd(&drawing.work.hull_blocks, count);
    for (var k = 0u; k < count; k++) {
        let slot = k / 3u;
        let code = (packed[slot] >> ((k - slot * 3u) * 10u)) & 1023u;
        if (at < arrayLength(&blocks)) { blocks[at] = index | (code << 22u); }
        at++;
    }
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let index = id.x;
    if (index >= F.pages) { return; }
    let n = nodes[index];
    if ((n.state & BUILT) == 0u) { return; }
    if (n.parent != NONE && (nodes[n.parent].state & OPEN) == 0u) { return; }
    let page = pages[index];
    if ((n.state & OPEN) != 0u) {
        // The hull hangs on the parents of what is drawn: coarse enough to be few, close enough to be useful.
        // Only for the eighths whose child is not open itself: an open child hangs its own, finer hull.
        var keep = vec2u(0u);
        for (var o = 0u; o < 8u; o++) {
            if ((nodes[n.kids * 8u + o].state & OPEN) == 0u) {
                let m = 0x00330033u << (((o & 1u) * 2u) + (((o >> 1u) & 1u) * 8u));
                if ((o & 4u) == 0u) { keep.x |= m; } else { keep.y |= m; }
            }
        }
        if ((keep.x | keep.y) != 0u) { hang_hull(index, page, keep); }
        return;
    }
    if (n.parent == NONE) { hang_hull(index, page, vec2u(0xffffffffu)); }
    if (page.count == 0u) { return; }

    let rel = from_eye(F, page.origin) + page.centre;
    let away = length(rel);
    if ((F.flags & DRAW_EVERY_PAGE) == 0u) {
        if (!in_view(F, rel, page.reach)) { return; }
        // Every normal in the page points away from every place the page could be seen from. While it slides
        // its normals are still on their way, so it is not judged by them.
        if (n.slide >= 1.0 && dot(rel, page.axis) > page.spread * away + page.reach) { return; }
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

    let groups = (count + CHUNK - 1u) / CHUNK;
    let first = F.pages + atomicAdd(&drawing.work.batches, groups);
    for (var k = 0u; k < groups; k++) {
        drawing.list[first + k] = pack_batch(index, table[chunks_from(F) + index * 8u + k], min(CHUNK, count - k * CHUNK));
    }
    atomicAdd(&drawing.work.splats, count);
    atomicAdd(&drawing.work.pages, 1u);
}
