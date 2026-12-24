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
    let slide = bitcast<f32>(draw.y);
    let page = pages[index];
    let origin = from_eye(F, page.origin);
    // Most pages lie far from any footprint or quarry cut: test the page sphere once so untouched
    // pages skip reading look[id] and sampling the tread map.
    let page_edited = (F.breaks > 0u || F.edits.z > F.edits.x)
        && near_edits(F, origin + page.centre, page.reach + SLIDE * page.spacing + 0.5);
    var rel = origin + page.size * unpack_place(word);
    // On its way from its parent's surface to its own. Defer unpacking the normal for steady pages
    // until after the hull and sub-pixel exits.
    let has_normal = slide < 1.0 || (page_edited && F.breaks > 0u);
    var normal = vec3f(0.0);
    if (has_normal) {
        normal = unpack_normal(disc.facing);
        if (slide < 1.0) {
            // It turns as it goes. Discs that already lean like the new stone stand on the ground like little walls.
            let way = elder_normal(look[elder_from(F) + id], normal);
            rel += way * (unpack_slide(word) * page.spacing * (1.0 - slide));
            normal = normalize(mix(way, normal, slide));
        }
    }
    var extra = 1.0;
    var sand = vec4f(0.0);
    var sand_changed = false;
    if (page_edited) {
        if (F.breaks > 0u) {
            let chip = quarry(rel, normal, look[id]);
            rel += chip.shift;
            normal = chip.n;
            extra += 0.53 * chip.fresh;
        }
        if (F.edits.z > F.edits.x) {
            let s = sand_at(rel);
            if ((s.w > 0.0 || any(s.yz != vec2f(0.0)) || s.x != 0.0) && (look[id] & STONE_BIT) == 0u) {
                sand = s;
                sand_changed = sand.w > 0.0 || any(sand.yz != vec2f(0.0));
                if (sand_changed) {
                    rel += F.tread_up * sand.x;
                    extra *= stretch_sand(sand);
                }
            }
        }
    }
    let z = dot(rel, F.ahead);
    let footprint = bitcast<f32>(draw.x) * extra;
    // Ground that is still coarse may lie close: splats wider than the screen, or with their middle behind the
    // eye. A loop over their pixels would hold up everything, and leaving them out left holes at your feet.
    if (z < footprint || footprint * F.focal > F.widest * z) {
        if (z + footprint > F.near) {
            let w = atomicAdd(&wide.count, 1u);
            if (w < arrayLength(&wide.ids)) { wide.ids[w] = id; }
        }
        return;
    }
    let rel_x = dot(rel, F.right);
    let rel_y = dot(rel, F.up);
    let scale = F.focal / z;
    let axis = axis_of(F);
    let at = axis + vec2f(rel_x, -rel_y) * scale;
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

    var lo = max(vec2i(ceil(at - r - 0.5)), vec2i(0));
    var hi = min(vec2i(floor(at + r - 0.5)), size - 1);
    if (lo.x > hi.x || lo.y > hi.y) { return; }

    // Wider: a disc lying on the surface, bent if that is. Work in view coordinates so the pixel loop
    // avoids rebuilding world rays, and tighten flat discs to their exact projected ellipse bounds.
    if (!has_normal) { normal = unpack_normal(disc.facing); }
    if (sand_changed) { normal = sand_normal(normal, sand); }
    let bend = unpack_bend(disc.facing, slide) / page.spacing;
    let n_c = vec3f(dot(normal, F.right), dot(normal, F.up), dot(normal, F.ahead));
    let rel_c = vec3f(rel_x, rel_y, z);
    let nr = dot(n_c, rel_c);
    let R2 = footprint * footprint;
    let inv_f = 1.0 / F.focal;

    if (bend <= 0.0) {
        if (nr >= 0.0) { return; }
        let A = z * z - R2 * (1.0 - n_c.z * n_c.z);
        if (A > 1e-6) {
            let invA = F.focal / A;
            let bx = rel_x * z + R2 * n_c.x * n_c.z;
            let xz_n = rel_x * n_c.x + z * n_c.z;
            let dx_ = footprint * sqrt(xz_n * xz_n + max(0.0, rel_x * rel_x + z * z - R2) * (n_c.y * n_c.y));
            let by = rel_y * z + R2 * n_c.y * n_c.z;
            let yz_n = rel_y * n_c.y + z * n_c.z;
            let dy_ = footprint * sqrt(yz_n * yz_n + max(0.0, rel_y * rel_y + z * z - R2) * (n_c.x * n_c.x));
            lo.x = max(lo.x, i32(ceil(axis.x + (bx - dx_) * invA - 0.501)));
            hi.x = min(hi.x, i32(floor(axis.x + (bx + dx_) * invA - 0.499)));
            lo.y = max(lo.y, i32(ceil(axis.y - (by + dy_) * invA - 0.501)));
            hi.y = min(hi.y, i32(floor(axis.y - (by - dy_) * invA - 0.499)));
        }
        for (var y = lo.y; y <= hi.y; y++) {
            let ty = (axis.y - f32(y) - 0.5) * inv_f;
            let slope_y = n_c.z + ty * n_c.y;
            let row_y = u32(y) * row;
            for (var x = lo.x; x <= hi.x; x++) {
                let tx = (f32(x) + 0.5 - axis.x) * inv_f;
                let slope = slope_y + tx * n_c.x;
                if (slope <= -1e-5) {
                    let t = nr / slope;
                    let ox = tx * t - rel_x;
                    let oy = ty * t - rel_y;
                    let oz = t - z;
                    if (ox * ox + oy * oy + oz * oz <= R2) {
                        atomicStoreMax(&seen[row_y + u32(x)], vec2u(id, bitcast<u32>(1.0 / t)));
                    }
                }
            }
        }
    } else {
        if (nr >= min(bend * footprint, 1.0) * length(rel_c)) { return; }
        let radius = 1.0 / bend;
        let rad2 = radius * radius;
        let mid = rel_c - n_c * radius;
        for (var y = lo.y; y <= hi.y; y++) {
            let ty = (axis.y - f32(y) - 0.5) * inv_f;
            let row_y = u32(y) * row;
            for (var x = lo.x; x <= hi.x; x++) {
                let tx = (f32(x) + 0.5 - axis.x) * inv_f;
                let rr = tx * tx + ty * ty + 1.0;
                let along = (tx * mid.x + ty * mid.y + mid.z) / rr;
                let px = mid.x - tx * along;
                let py = mid.y - ty * along;
                let pz = mid.z - along;
                let inside = rad2 - (px * px + py * py + pz * pz);
                if (inside >= 0.0) {
                    let t = along - sqrt(inside / rr);
                    if (t > 0.0) {
                        let ox = tx * t - rel_x;
                        let oy = ty * t - rel_y;
                        let oz = t - z;
                        if (ox * ox + oy * oy + oz * oz <= R2) {
                            atomicStoreMax(&seen[row_y + u32(x)], vec2u(id, bitcast<u32>(1.0 / t)));
                        }
                    }
                }
            }
        }
    }
}
