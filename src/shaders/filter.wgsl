// WHY: a pixel shows the colour of a splat whose middle may lie a pixel away. Here each pixel looks at its
// neighbours' splats where they truly are, lays a small plane through their colours, and reads it at its own
// middle. A plain mean is wrong wherever the splats happen to lie more to one side, and it changes when finer
// splats take over; the plane does neither. Splats of other surfaces are left out, so edges stay sharp: those
// at another distance, and those that face another way. Distance alone is not enough: from afar a pebble's
// edge is as far away as the ground behind it, and the two ran together.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var picture : texture_2d<f32>;
@group(0) @binding(2) var offsets : texture_2d<u32>;
@group(0) @binding(3) var smoothed : texture_storage_2d<rgba16float, write>;

var<workgroup> wg_pic : array<vec4f, 144>;
var<workgroup> wg_off : array<vec2u, 144>;
var<workgroup> wg_flags : atomic<u32>;

fn load_halo(origin: vec2i, last: vec2i, tx: u32, ty: u32) {
    let gp = clamp(origin + vec2i(i32(tx), i32(ty)), vec2i(0), last);
    let c = textureLoad(picture, gp, 0);
    let sidx = ty * 12u + tx;
    wg_pic[sidx] = c;
    if (c.w != 0.0) { wg_off[sidx] = textureLoad(offsets, gp, 0).xy; }
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_id) lid: vec3u) {
    let lidx = lid.y * 8u + lid.x;
    if (lidx == 0u) { atomicStore(&wg_flags, 0u); }
    workgroupBarrier();

    let last = vec2i(i32(F.width), i32(F.height)) - 1;
    let in_bounds = id.x < u32(F.width) && id.y < u32(F.height);
    let cp = clamp(vec2i(id.xy), vec2i(0), last);
    let own = textureLoad(picture, cp, 0);
    let cidx = (lid.y + 2u) * 12u + (lid.x + 2u);
    wg_pic[cidx] = own;
    var here = vec2u(0u);
    var live = false;
    var apart = 0.0;
    var wide = 1;
    // Splats more than a pixel apart must reach further to meet. Otherwise each paints a flat patch, and the
    // picture changes when finer ones take over, though surface and colour are the same.
    if (own.w != 0.0 && (F.flags & NO_FILTER) == 0u) {
        here = textureLoad(offsets, cp, 0).xy;
        wg_off[cidx] = here;
        if (in_bounds) {
            live = true;
            apart = f32(here.x >> 24u) / 16.0;
            wide = select(1, 2, apart > 1.15);
            atomicOr(&wg_flags, select(1u, 3u, wide == 2));
        }
    }
    workgroupBarrier();

    let flags = atomicLoad(&wg_flags);
    if (flags != 0u) {
        let origin = vec2i(wg.xy * 8u) - vec2i(2);
        if ((flags & 2u) == 0u) {
            if (lidx < 36u) {
                var tx : u32;
                var ty : u32;
                if (lidx < 10u) { tx = 1u + lidx; ty = 1u; }
                else if (lidx < 20u) { tx = 1u + (lidx - 10u); ty = 10u; }
                else if (lidx < 28u) { tx = 1u; ty = 2u + (lidx - 20u); }
                else { tx = 10u; ty = 2u + (lidx - 28u); }
                load_halo(origin, last, tx, ty);
            }
        } else {
            for (var step_ = 0u; step_ < 2u; step_++) {
                let t = lidx + step_ * 64u;
                if (t >= 80u) { break; }
                var tx : u32;
                var ty : u32;
                if (t < 24u) { ty = t / 12u; tx = t % 12u; }
                else if (t < 48u) { let k = t - 24u; ty = 10u + k / 12u; tx = k % 12u; }
                else if (t < 64u) { let k = t - 48u; ty = 2u + (k >> 1u); tx = k & 1u; }
                else { let k = t - 64u; ty = 2u + (k >> 1u); tx = 10u + (k & 1u); }
                load_halo(origin, last, tx, ty);
            }
        }
    }
    workgroupBarrier();

    if (!in_bounds) { return; }
    if (!live) { textureStore(smoothed, id.xy, own); return; }

    var sum = vec3f(0.0);
    var weights = 0.0;
    var lean = vec2f(0.0);          // where the splats lie on the whole
    var spread = vec3f(0.0);        // xx, xy, yy
    var along_x = vec3f(0.0);
    var along_y = vec3f(0.0);
    var lowest = own.rgb;
    var highest = own.rgb;
    let facing = unpack4x8snorm(here.y).xyz;
    let reach = max(F.blend, 0.42 * min(apart, 2.2));
    let inv_r2 = -0.5 / (reach * reach);
    let base_x = i32(lid.x) + 2;
    let base_y = i32(lid.y) + 2;
    for (var y = -wide; y <= wide; y++) {
        let row = u32(base_y + y) * 12u;
        for (var x = -wide; x <= wide; x++) {
            let sidx = row + u32(base_x + x);
            let c = wg_pic[sidx];
            if (abs(c.w - own.w) > 0.04 * own.w) { continue; }
            let there = wg_off[sidx];
            let alike = clamp((dot(facing, unpack4x8snorm(there.y).xyz) - 0.35) * 3.0, 0.0, 1.0);
            if (alike <= 0.0) { continue; }
            let word = there.x;
            let off = (vec2f(f32(word & 4095u), f32((word >> 12u) & 4095u)) / 4095.0 - 0.5) * 16.0 + vec2f(f32(x), f32(y));
            let w = (exp(dot(off, off) * inv_r2) + 1e-4) * alike;
            sum += c.rgb * w;
            weights += w;
            lean += off * w;
            spread += vec3f(off.x * off.x, off.x * off.y, off.y * off.y) * w;
            along_x += c.rgb * (off.x * w);
            along_y += c.rgb * (off.y * w);
            lowest = min(lowest, c.rgb);
            highest = max(highest, c.rgb);
        }
    }
    let mean = sum / weights;
    let m = lean / weights;
    let v = spread / weights - vec3f(m.x * m.x, m.x * m.y, m.y * m.y) + vec3f(0.03, 0.0, 0.03);
    let cx = along_x / weights - mean * m.x;
    let cy = along_y / weights - mean * m.y;
    let d = 1.0 / (v.x * v.z - v.y * v.y);
    let plane = mean - (cx * v.z - cy * v.y) * d * m.x - (cy * v.x - cx * v.y) * d * m.y;
    textureStore(smoothed, id.xy, vec4f(clamp(plane, lowest, highest), own.w));
}
