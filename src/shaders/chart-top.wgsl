//! uses field snow-waves snow snow-far chart sun
// WHY: makes a finished chart from above ready to be looked up. First its middle is filled from the next smaller
// chart, halved, so each knows the mean height of the ground at its own size. Then the skyline around each of its
// texels is worked out: a few looks nearby, and the rest is taken over from the next larger chart, which has done
// the same. So every place knows what rises around it from a step away to the far mountains, for a few looks.
//
// A rock high over a place is too far from it to lie in the same chart. So each chart is also told by the next larger
// one where there is a roof.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(2) var<storage, read> top_hits : array<vec2u>;                   // x: 24-bit sqrt colour, y: gen-stamped height
@group(0) @binding(3) var<uniform> which : vec4u;                                   // the level being made
@group(0) @binding(4) var finer : texture_2d_array<f32>;                            // two layers: mean heights one level down, then overhang void
@group(0) @binding(5) var made : texture_storage_2d_array<rgba16float, write>;      // the height as the way from the middle: 16 bits are finest there
@group(0) @binding(6) var own : texture_2d_array<f32>;                              // the same, when it is done
@group(0) @binding(7) var coarser : texture_2d_array<f32>;                          // two layers: the skyline one level up
@group(0) @binding(8) var above_ : texture_2d_array<f32>;                           // two layers: the mean heights one level up
@group(0) @binding(9) var out : texture_storage_2d_array<rgba8unorm, write>;
@group(0) @binding(10) var level_ : sampler;
@group(0) @binding(11) var shades : texture_2d_array<f32>;                          // of the land: chart-land.wgsl
@group(0) @binding(12) var lands : texture_2d_array<f32>;
@group(0) @binding(13) var<storage, read> ceilings : array<u32>;
@group(0) @binding(18) var masks : texture_storage_2d_array<rgba8unorm, write>;
@group(0) @binding(14) var<uniform> before : array<Chart, ON_HAND>;                 // as they stood before this frame drew any
@group(0) @binding(15) var sun_rows : texture_2d<u32>;                              // SunRow of each chart of the land, then of those before them
@group(0) @binding(16) var finer_tint : texture_2d_array<f32>;                      // two layers: top & under-overhang sqrt ground albedo (256x256)
@group(0) @binding(17) var made_tint : texture_storage_2d_array<rgba8unorm, write>;

var<workgroup> col_tile : array<vec4f, 256>;
var<workgroup> own_tile : array<vec4f, 256>;     // of what this chart saw itself: the way it faces, and how high it lies on the chart. 0, 0, 0: from a finer one
var<workgroup> floor_tile : array<vec4f, 256>;
var<workgroup> floor_own : array<u32, 256>;

// The same place on another chart, its height as well.
fn across(from_: Chart, to: Chart, p: vec3f) -> vec3f {
    let q = (p - 0.5) * 2.0 * from_.half_;
    return on_chart(to, from_.right * q.x + from_.up * q.y + from_.towards * q.z - from_.offset);
}
fn inside(p: vec3f) -> bool { return all(p.xy > vec2f(0.002)) && all(p.xy < vec2f(0.998)); }
// How far from its middle, in halves, a chart surely drew everything there is: a brick goes in only if all of it lies
// within one half (chart-cut.wgsl), so near that edge a large one may be left to the next chart.
const SEEN = 0.75;

@compute @workgroup_size(16, 16)
fn fill(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_id) lid: vec3u) {
    let c = charts[SUN_CHARTS + which.x % TOP_CHARTS];
    let base_idx = first_of(c.room) + id.y * TOP_SIZE + id.x;
    let hit = top_hits[base_idx];
    let h = height_in(hit.y, c.room);
    let ceil_base = 2u * TOP_PLANE + first_of(c.room);
    let ceiling = ceil_base + id.y * TOP_SIZE + id.x;
    var hc = height_in(top_hits[ceiling].y, c.room);
    if (hc == 0u) {
        // A pinhole needs three neighbours. With neither side covered there can be only two.
        let a = height_in(top_hits[ceiling - min(id.x, 1u)].y, c.room);
        let b = height_in(top_hits[ceiling + min(TOP_SIZE - 1u - id.x, 1u)].y, c.room);
        if ((a | b) != 0u) {
            let d = height_in(top_hits[ceiling - min(id.y, 1u) * TOP_SIZE].y, c.room);
            let e = height_in(top_hits[ceiling + min(TOP_SIZE - 1u - id.y, 1u) * TOP_SIZE].y, c.room);
            if (u32(a != 0u) + u32(b != 0u) + u32(d != 0u) + u32(e != 0u) >= 3u) {
                hc = max(max(a, b), max(d, e));
            }
        }
    }
    let uv = (vec2f(id.xy) + 0.5) / f32(TOP_SIZE);
    var r = vec4f(0.0);
    var under_r = vec4f(0.0);
    var albedo = vec3f(0.0);
    var has_col = 0.0;
    var floor_albedo = vec3f(0.0);
    var has_floor_col = 0.0;
    if (which.x > F.charts_from) {
        let f = charts[SUN_CHARTS + (which.x - 1u) % TOP_CHARTS];
        if (f.half_ > 0.0 && level_of(f) == which.x - 1u) {
            let q = across(c, f, vec3f(uv, 0.5));
            if (inside(q)) {
                let ft = q.xy * f32(TOP_SIZE) - 0.5;
                let base = vec2i(floor(ft));
                let frac_ = ft - vec2f(base);
                let last_ = vec2i(i32(TOP_SIZE) - 1);
                var s_cache : array<vec4f, 4>;
                var highest = -1e9;
                var sum_zc = 0.0;
                var sum_zf = 0.0;
                var sum_gf = 0.0;
                var w_u = 0.0;
                for (var k = 0; k < 4; k++) {
                    let c2 = vec2i(k & 1, k >> 1);
                    let pt = clamp(base + c2, vec2i(0), last_);
                    let bw = select(1.0 - frac_.x, frac_.x, c2.x == 1) * select(1.0 - frac_.y, frac_.y, c2.y == 1);
                    let s = textureLoad(finer, pt, 0, 0);
                    s_cache[k] = s;
                    if (s.y > 0.5) { highest = max(highest, s.x / s.y); }
                    let u = textureLoad(finer, pt, 1, 0);
                    // An empty chart can pass a ceiling down. It has no
                    // floor to send back up in place of this chart's ground.
                    if (s.y > 0.5 && u.w > 0.04) {
                        let uw = bw * clamp(u.w, 0.0, 1.0);
                        let zc = clamp((u.x / u.w + 0.5 - q.z) * f.half_ / c.half_, -16.0, 16.0);
                        let zf = clamp((u.y / u.w + 0.5 - q.z) * f.half_ / c.half_, -16.0, 16.0);
                        sum_zc += uw * zc;
                        sum_zf += uw * zf;
                        sum_gf += uw * (u.z / u.w);
                        w_u += uw;
                    }
                }
                if (w_u > 0.04) {
                    let w_clamped = min(w_u, 1.0);
                    let scale_u = w_clamped / w_u;
                    under_r = vec4f(sum_zc * scale_u, sum_zf * scale_u, sum_gf * scale_u, w_clamped);
                    let ft_f = textureSampleLevel(finer_tint, level_, q.xy, 1, 0.0);
                    if (ft_f.a > 0.05) {
                        let f_col = ft_f.rgb / ft_f.a;
                        floor_albedo = f_col * f_col;
                        has_floor_col = 1.0;
                    }
                }
                if (highest > -1e8) {
                    var sum_z = 0.0;
                    var sum_g = 0.0;
                    var w_all = 0.0;
                    for (var k = 0; k < 4; k++) {
                        let c2 = vec2i(k & 1, k >> 1);
                        let s = s_cache[k];
                        let bw = select(1.0 - frac_.x, frac_.x, c2.x == 1) * select(1.0 - frac_.y, frac_.y, c2.y == 1);
                        // Across a cliff or an overhang's rim, keep the upper surface rather than hanging a false sunlit
                        // shelf halfway down the wall in mid-air.
                        if (s.y > 0.5 && s.x / s.y >= highest - 6.0 / f32(TOP_SIZE)) {
                            sum_z += bw * (s.x / s.y);
                            sum_g += bw * (s.z / s.y);
                            w_all += bw;
                        }
                    }
                    if (w_all > 0.25) {
                        let z = (sum_z / w_all + 0.5 - q.z) * f.half_ / c.half_;
                        r = vec4f(z, 1.0, sum_g / w_all, 0.0);
                        let ft_c = textureSampleLevel(finer_tint, level_, q.xy, 0, 0.0);
                        if (ft_c.a > 0.05) {
                            let s_col = ft_c.rgb / ft_c.a;
                            albedo = s_col * s_col;
                            has_col = 1.0;
                        }
                    }
                }
            }
        }
    }
    // What this chart saw itself may stand over what the finer one saw: then its own light belongs to that top, not to
    // the ground below it. Where a downward ceiling (`hc != 0`) stands below that top, evaluate the overhang floor (`surf == 1`)
    // from the same single `sun_free` loop site so `lengths.ts` keeps one inlined copy.
    let z = f32(h) / FULL_HEIGHT;
    let zc = f32(hc) / FULL_HEIGHT;
    let topmost = h != 0u && (r.y == 0.0 || z - 0.5 > r.x + 6.0 / f32(TOP_SIZE));
    let top_ref = select(r.x + 0.5, select(z, max(z, r.x + 0.5), r.y > 0.0), h != 0u);
    let min_slab = max(0.28, 0.35 * c.texel) / (2.0 * c.half_);
    let min_void = max(0.45, 0.50 * c.texel) / (2.0 * c.half_);
    let own_void = hc != 0u && (h != 0u || r.y > 0.0) && zc < top_ref - min_slab;
    // Only a ceiling with a gap below can use this chart's second height and colour.
    var floor_hit = vec2u(0u);
    if (own_void) { floor_hit = top_hits[TOP_PLANE + base_idx]; }
    let hf = low_height_in(floor_hit.y, c.room);
    let zf = f32(hf) / FULL_HEIGHT;
    let has_own_floor = hf != 0u && zf < zc - min_void;
    // The floor can fit in the finer chart while the ledge first fits in
    // this one. Save that floor before its place is taken by the sunlit top.
    if (own_void && topmost && !has_own_floor && under_r.w <= 0.08 && r.y > 0.0 && r.x + 0.5 < zc - min_void) {
        under_r = vec4f(zc - 0.5, r.xyz);
        floor_albedo = albedo;
        has_floor_col = has_col;
    }
    // Only the cave survey takes every brick on both sides of the gap.
    // Use that pair even as the finer charts gain or lose a storey.
    let eval_floor = has_own_floor && (which.x == CAVE_LEVEL || under_r.w < 0.5);
    var n = vec3f(0.0);
    var glow_floor = 0.0;
    for (var surf = 0u; surf < 2u; surf++) {
        let due_surf = select(topmost, eval_floor, surf == 1u);
        if (!due_surf) { continue; }
        let hs = select(h, hf, surf == 1u);
        let zs = select(z, zf, surf == 1u);
        let a = around(c.room, surf, vec2i(id.xy), vec2i(1, 0), hs) / FULL_HEIGHT * f32(TOP_SIZE);
        let b = around(c.room, surf, vec2i(id.xy), vec2i(0, 1), hs) / FULL_HEIGHT * f32(TOP_SIZE);
        let ns = normalize(c.towards - c.right * a - c.up * b);
        var glow = max(dot(ns, F.sun), 0.0);
        if (glow > 0.0) {
            let q = (vec3f(uv, zs) - 0.5) * 2.0 * c.half_;
            glow *= sun_free(c.right * q.x + c.up * q.y + c.towards * q.z - c.offset, ns, 1u);
        }
        if (surf == 0u) {
            n = ns;
            r = vec4f(z - 0.5, 1.0, glow, 0.0);
            albedo = unpack_colour(hit.x);
            has_col = 1.0;
        } else {
            glow_floor = glow;
            floor_albedo = unpack_colour(floor_hit.x);
            has_floor_col = 1.0;
        }
    }
    if (eval_floor) {
        under_r = vec4f(zc - 0.5, zf - 0.5, glow_floor, 1.0);
    } else if (own_void && under_r.w < 0.5 && under_r.w > 0.08 && under_r.y / under_r.w < zc - 0.5 - min_void) {
        // A better ceiling height adds no new samples of the floor.
        under_r.x = (zc - 0.5) * under_r.w;
    }
    r.w = NO_ROOF;
    // Of the next coarser this is what it held before this frame: it is filled after this one. A high arch may leave an
    // intermediate chart with no ground at all, so the roof is passed down whether this chart has ground of its own or not,
    // without blending `NO_ROOF` into a real roof height or spreading a fake roof beyond its rim.
    //
    // Only what this chart cannot have seen for itself comes down: what stands outside the ball of bricks it draws
    // (`holds` in chart-cut.wgsl), or over ground it has none of. Inside, the larger chart's top is this one's own, halved,
    // and it keeps a boulder's top across every texel the boulder touches. Passed back down as a roof, it roofed the open
    // ground beside every boulder in the larger chart's squares, the next chart down took those squares on again, and
    // the boulder's shade had a band of other sky light that ended in steps.
    let g = before[SUN_CHARTS + (which.x + 1u) % TOP_CHARTS];
    if (g.half_ > 0.0 && level_of(g) == which.x + 1u) {
        let base_z = select(0.5, r.x + 0.5, r.y > 0.0);
        let q = across(c, g, vec3f(uv, base_z));
        if (inside(q)) {
            let gt = q.xy * f32(TOP_SIZE) - 0.5;
            let base = vec2i(floor(gt));
            let frac_ = gt - vec2f(base);
            let last_ = vec2i(i32(TOP_SIZE) - 1);
            var sum_h = 0.0;
            var w_h = 0.0;
            var sum_c = 0.0;
            var w_c = 0.0;
            for (var k = 0; k < 4; k++) {
                let c2 = vec2i(k & 1, k >> 1);
                let pt = clamp(base + c2, vec2i(0), last_);
                let s = textureLoad(above_, pt, 0, 0);
                let bw = select(1.0 - frac_.x, frac_.x, c2.x == 1) * select(1.0 - frac_.y, frac_.y, c2.y == 1);
                let has_roof = s.w > NO_ROOF + 0.05;
                let has_top = s.y > 0.5 && (r.y == 0.0 || s.x / s.y + 0.5 > q.z + 3.0 / f32(TOP_SIZE));
                if (has_roof || has_top) {
                    let th = select(s.w, select(s.x / s.y, max(s.x / s.y, s.w), has_roof), has_top);
                    let high_over = (th + 0.5 - q.z) * (g.half_ / c.half_);
                    let here = vec3f(uv, base_z + high_over);
                    let seen = r.y > 0.0 && length(here - 0.5) * 2.0 < SEEN;
                    let true_roof = has_roof || high_over > 0.16;
                    if (r.y == 0.0 || (th + 0.5 > q.z + 3.0 / f32(TOP_SIZE) && !seen && true_roof)) {
                        sum_h += bw * th;
                        w_h += bw;
                        let u_ab = textureLoad(above_, pt, 1, 0);
                        if (u_ab.w > 0.05) {
                            sum_c += bw * u_ab.w * (u_ab.x / u_ab.w);
                            w_c += bw * u_ab.w;
                        }
                    }
                }
            }
            if (w_h >= 0.5) {
                r.w = clamp(base_z - 0.5 + (sum_h / w_h + 0.5 - q.z) * (g.half_ / c.half_), NO_ROOF, 32.0);
                if (under_r.w < 0.15 && w_c >= 0.25) {
                    let zc_down = clamp(base_z - 0.5 + (sum_c / w_c + 0.5 - q.z) * (g.half_ / c.half_), -16.0, 32.0);
                    // With no ground (r.y == 0) only the ceiling is known.
                    // Keep it for roof_at, with both floor channels clear.
                    if (r.y == 0.0 || zc_down > r.x + min_slab) {
                        under_r = vec4f(zc_down, r.x, r.z, 1.0);
                        if (has_floor_col == 0.0 && has_col > 0.0) {
                            floor_albedo = albedo;
                            has_floor_col = 1.0;
                        }
                    }
                }
            }
        }
    }
    textureStore(made, id.xy, 0, r);
    textureStore(made, id.xy, 1, under_r);
    // The mean of 4 x 4 texels, stored as roots of the light thrown back: layer 0 for the top surface, layer 1 for any
    // floor beneath an overhang. Keep missing floor clear so a snowy top cannot stand in for it at a lip.
    // Keep the sixteen readers of the 4 by 4 tiles together. The snow calculation
    // that follows then occupies one wave on a desktop card.
    let tile = (lid.y >> 2u) * 4u + (lid.x >> 2u);
    let slot = tile + 16u * ((lid.x & 3u) + (lid.y & 3u) * 4u);
    col_tile[slot] = vec4f(albedo * has_col, has_col);
    own_tile[slot] = vec4f(n, z);
    floor_tile[slot] = vec4f(floor_albedo, 1.0) * (has_floor_col * under_r.w);
    floor_own[slot] = u32(eval_floor);
    workgroupBarrier();
    if (lid.y == 0u) {
        let corner = id.xy - lid.xy + 4u * vec2u(lid.x & 3u, lid.x >> 2u);
        var sum = vec4f(0.0);
        var own_col = vec4f(0.0);
        var faces = vec4f(0.0);
        var f_sum = vec4f(0.0);
        var own_floor = vec4f(0.0);
        for (var dy = 0u; dy < 4u; dy++) {
            for (var dx = 0u; dx < 4u; dx++) {
                let k = lid.x + 16u * (dy * 4u + dx);
                let own_t = own_tile[k];
                if (any(own_t.xyz != vec3f(0.0))) { own_col += col_tile[k]; faces += own_t; } else { sum += col_tile[k]; }
                let f_col = floor_tile[k];
                if (f_col.a > 0.0) {
                    if (floor_own[k] != 0u) { own_floor += f_col; } else { f_sum += f_col; }
                }
            }
        }
        // Snow is no part of a splat's colour, so it is laid on here, once: what comes from a finer chart has it.
        if (own_col.a > 0.0) {
            let q = (vec3f((vec2f(corner) + 2.0) / f32(TOP_SIZE), faces.w / own_col.a) - 0.5) * 2.0 * c.half_;
            let white = white_over(c.right * q.x + c.up * q.y + c.towards * q.z - c.offset, normalize(faces.xyz), 4.0 * c.texel);
            sum += vec4f(mix(own_col.rgb, SNOW * own_col.a, white), own_col.a);
        }
        let known = select(0.0, 1.0, sum.a > 0.0);
        let mean_col = select(vec3f(0.0), sqrt(clamp(sum.rgb / sum.a, vec3f(0.0), vec3f(1.0))), sum.a > 0.0);
        let top_out = vec4f(mean_col * known, known);
        textureStore(made_tint, corner >> vec2u(2u), 0, top_out);

        // Paint only the open top. Keep the floor under a ledge in its own colours.
        f_sum += own_floor;
        var floor_out = vec4f(0.0);
        if (f_sum.a > 0.0) {
            let f_mean = sqrt(clamp(f_sum.rgb / f_sum.a, vec3f(0.0), vec3f(1.0)));
            floor_out = vec4f(f_mean, 1.0) * (f_sum.a / 16.0);
        }
        textureStore(made_tint, corner >> vec2u(2u), 1, floor_out);
    }
}
// Half the difference between the two neighbours along an axis, as far as there are any, on Plane 0 (`plane == 0`) or Plane 1.
fn around(room: u32, plane: u32, p: vec2i, step: vec2i, own_: u32) -> f32 {
    let last = vec2i(i32(TOP_SIZE) - 1);
    let a = clamp(p - step, vec2i(0), last);
    let b = clamp(p + step, vec2i(0), last);
    let base = select(0u, TOP_PLANE, plane == 1u) + first_of(room);
    let wa = top_hits[base + u32(a.y) * TOP_SIZE + u32(a.x)].y;
    let wb = top_hits[base + u32(b.y) * TOP_SIZE + u32(b.x)].y;
    let ha = select(height_in(wa, room), low_height_in(wa, room), plane == 1u);
    let hb = select(height_in(wb, room), low_height_in(wb, room), plane == 1u);
    return 0.5 * (f32(select(hb, own_, hb == 0u)) - f32(select(ha, own_, ha == 0u)));
}

@compute @workgroup_size(8, 8)
fn skyline(@builtin(global_invocation_id) id: vec3u) {
    let c = charts[SUN_CHARTS + which.x % TOP_CHARTS];
    if (which.x == CAVE_LEVEL) {
        let word = ceilings[CAVE_FROM + id.y * TOP_SIZE + id.x];
        textureStore(masks, id.xy, i32(c.hole) >> 1u, unpack4x8unorm(word));
    }
    let up_level = which.x + 1u;
    let g = charts[SUN_CHARTS + up_level % TOP_CHARTS];
    let uv = (vec2f(id.xy) + 0.5) / f32(TOP_SIZE);
    let here = textureLoad(own, id.xy, 0, 0);
    var rise : array<f32, 8>;           // tangents
    if (here.y > 0.0) {
        let z = here.x / here.y + 0.5;
        if (g.half_ > 0.0 && level_of(g) == up_level && up_level < F.charts_from + TOP_CHARTS) {
            let q = across(c, g, vec3f(uv, z));
            if (inside(q)) {
                let a = textureSampleLevel(coarser, level_, q.xy, 0, 0.0);
                let b = textureSampleLevel(coarser, level_, q.xy, 1, 0.0);
                let there = textureSampleLevel(above_, level_, q.xy, 0, 0.0);
                // That was seen from the height kept there. From higher up less is in the way; where the coarser
                // chart kept a boulder's top or a mote overhead instead, `there` stands above `q.z` and must not
                // raise every horizon into a wall.
                let lift = select(0.0, max(0.0, q.z - 0.5 - there.x / max(there.y, 0.01)) * f32(TOP_SIZE) / 4.0, there.y > 0.5);
                for (var i = 0u; i < 8u; i++) {
                    let s = select(b[i >> 1u], a[i >> 1u], (i & 1u) == 0u);
                    if (s > 0.0) { rise[i] = max(0.0, tan(min(s, 0.99) * 0.25 * TAU) - lift); }
                }
            }
        }
        for (var i = 0u; i < 8u; i++) {
            let way = way_of(i);
            for (var j = 0u; j < 3u; j++) {
                let far = array<f32, 3>(1.5, 2.3, 3.4)[j];
                let s = textureSampleLevel(own, level_, uv + way * (far / f32(TOP_SIZE)), 0, 0.0);
                if (s.y > 0.5) { rise[i] = max(rise[i], (s.x / s.y + 0.5 - z) * f32(TOP_SIZE) / far); }
            }
        }
    }
    var a = vec4f(0.0);
    var b = vec4f(0.0);
    for (var i = 0u; i < 8u; i++) {
        let s = atan(rise[i]) * 4.0 / TAU;
        if ((i & 1u) == 0u) { a[i >> 1u] = s; } else { b[i >> 1u] = s; }
    }
    textureStore(out, id.xy, 0, a);
    textureStore(out, id.xy, 1, b);
}
