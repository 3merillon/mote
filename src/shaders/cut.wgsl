// WHY: decides what to draw. Every page decides for itself, all at once: is it in view, does it face
// the eye, and how many of its splats can the pixels use. The rest of the frame costs only that much.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> pages : array<Page>;
@group(0) @binding(2) var<storage, read_write> draws : array<vec2u>;    // footprint in metres, slide
@group(0) @binding(3) var<storage, read_write> batches : array<vec2u>;
@group(0) @binding(4) var<storage, read_write> work : Work;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let index = id.x;
    if (index >= F.pages) { return; }
    let page = pages[index];
    let rel = from_eye(F, page.origin) + page.centre;
    let away = length(rel);

    if ((F.flags & DRAW_EVERY_PAGE) == 0u) {
        if (!in_view(F, rel, page.reach)) { return; }
        // Every normal in the page points away from every place the page could be seen from.
        if (dot(rel, page.axis) > page.spread * away + page.reach) { return; }
    }

    var share = 1.0;
    if ((F.flags & DRAW_EVERY_SPLAT) == 0u) {
        let pixels = page.spacing * F.focal / max(away - page.reach, F.near);
        share = clamp((pixels / F.spacing) * (pixels / F.spacing), 0.0, 1.0);
    }
    let count = clamp(u32(ceil(share * f32(page.count))), 1u, page.count);
    let footprint = F.radius * page.spacing * sqrt(f32(page.count) / f32(count));
    draws[index] = vec2u(bitcast<u32>(footprint), bitcast<u32>(1.0));

    let groups = (count + CHUNK - 1u) / CHUNK;
    let first = atomicAdd(&work.batches, groups);
    for (var k = 0u; k < groups; k++) { batches[first + k] = pack_batch(index, index * 4u + k, min(CHUNK, count - k * CHUNK)); }
    atomicAdd(&work.splats, count);
    atomicAdd(&work.pages, 1u);
}

// One dimension of a dispatch stops at 65,535 groups, so the batches are laid out in rows of 256.
@compute @workgroup_size(1)
fn finish() {
    work.x = 256u;
    work.y = (atomicLoad(&work.batches) + 255u) / 256u;
    work.z = 1u;
    work.hull_corners = 18u;
}
