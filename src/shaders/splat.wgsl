//! uses sand
// WHY: the heart of the engine. Each splat writes the pixels it covers, and the nearest one wins in a
// single 64-bit write: nearness in the high word, the splat's number in the low word.
//
// The atomics have no load and return nothing, so nothing here can wait for, or depend on, another
// splat. The buffer is cleared to zero, which is infinitely far away.

struct Wide { corners : u32, count : atomic<u32>, first : u32, base : u32, ids : array<u32> }     // an indirect draw, and its list

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> pages : array<Page>;
@group(0) @binding(2) var<storage, read> drawing : DrawingRead;      // also the dispatch of this pass
@group(0) @binding(3) var<storage, read> place : array<Splat>;
@group(0) @binding(4) var<storage, read> look : array<u32>;
@group(0) @binding(5) var<storage, read_write> seen : array<atomic<vec2u>>;
@group(0) @binding(6) var hull : texture_depth_2d;      // near / depth of the hidden solid
@group(0) @binding(7) var<storage, read_write> wide : Wide;             // splats left to wide.wgsl

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) i: u32) {
    let batch = group.y * 256u + group.x;
    if (batch >= drawing.work.batches) { return; }
    let entry = drawing.list[F.pages + batch];
    if (i > (entry.y >> 24u)) { return; }
    let index = entry.x;
    let draw = drawing.list[index];
    let id = (entry.y & 0xffffffu) * CHUNK + i;
    let disc = place[id];
    let word = disc.at;
    var rel = from_eye(F, pages[index].origin) + pages[index].size * unpack_place(word);
    // On its way from its parent's surface to its own.
    let slide = bitcast<f32>(draw.y);
    var normal = unpack_normal(disc.facing);
    if (slide < 1.0) {
        // It turns as it goes. Discs that already lean like the new stone stand on the ground like little walls.
        let way = elder_normal(look[elder_from(F) + id], normal);
        rel += way * (unpack_slide(word) * pages[index].spacing * (1.0 - slide));
        normal = normalize(mix(way, normal, slide));
    }
    var extra = 1.0;
    if (F.breaks>0u) {
        let chip = quarry(rel,normal,look[id]);
        rel += chip.shift;
        normal = chip.n;
        extra += 0.53*chip.fresh;
    }
    var sand = vec4f(0);
    if (F.edits.z>F.edits.x) { sand = loose_at(rel,look[id]); }
    if (sand.w>0.0 || any(sand.yz!=vec2f(0))) {
        rel += BANK_UP*sand.x;
        normal = sand_normal(normal,sand);
    }
    let z = dot(rel, F.ahead);
    let footprint = bitcast<f32>(draw.x) * stretch_sand(sand)*extra;
    // Ground that is still coarse may lie close: splats wider than the screen, or with their middle behind the
    // eye. A loop over their pixels would hold up everything, and leaving them out left holes at your feet.
    if (z < footprint || footprint * F.focal > F.widest * z) {
        if (z + footprint > F.near) {
            let w = atomicAdd(&wide.count, 1u);
            if (w < arrayLength(&wide.ids)) { wide.ids[w] = id; }
        }
        return;
    }
    let scale = F.focal / z;
    let at = axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * scale;
    let r = footprint * scale;
    let size = vec2i(i32(F.width), i32(F.height));
    let row = u32(size.x);

    let home = vec2i(floor(at));
    let on_screen = all(home >= vec2i(0)) && all(home < size);
    // Behind something solid: nothing it could write would be seen.
    if (on_screen && textureLoad(hull, home, 0) * z > F.near) { return; }

    // Smaller than a pixel's corner: exactly one pixel, the one it falls in.
    if (r < 0.7072) {
        if (on_screen) { atomicStoreMax(&seen[u32(home.y) * row + u32(home.x)], vec2u(id, bitcast<u32>(1.0 / z))); }
        return;
    }

    let lo = max(vec2i(ceil(at - r - 0.5)), vec2i(0));
    let hi = min(vec2i(floor(at + r - 0.5)), size - 1);

    // Wider: a disc lying on the surface, bent if that is. Each pixel's ray meets it, which gives the true
    // outline and the true depth at that pixel. There is no second, rounder shape for small splats:
    // one stood further out at the edge of a marble, and the marble shrank where the two met.
    // One that faces away is not seen, unless it is bent and lies just over the edge: then its near side is.
    let bend = unpack_bend(disc.facing, slide) / pages[index].spacing;
    if (dot(normal, rel) >= min(bend * footprint, 1.0) * length(rel)) { return; }
    for (var y = lo.y; y <= hi.y; y++) {
        for (var x = lo.x; x <= hi.x; x++) {
            let ray = F.ahead + (F.right * (f32(x) + 0.5 - axis_of(F).x) + F.up * (axis_of(F).y - f32(y) - 0.5)) / F.focal;
            // No splat may take a pixel whose middle it misses, not even the one its own middle is in: that put
            // teeth on every outline, and they jumped whenever detail changed.
            let t = meet_splat(rel, normal, bend, footprint, ray);
            if (t > 0.0) { atomicStoreMax(&seen[u32(y) * row + u32(x)], vec2u(id, bitcast<u32>(1.0 / t))); }
        }
    }
}
