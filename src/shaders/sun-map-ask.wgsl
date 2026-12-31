//! uses sun-map
// WHY: which tiles of the sun's view this picture needs. Every other pixel says so, for the level that is as fine as itself and for all coarser ones, since what throws a shadow may be as far off as the
// other end of the world. Neighbours need the same tiles, so nearly all of them find that it has been said. It also says how high it lies there, towards the sun: the roof of a tile comes from that.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> seen : array<vec2u>;
@group(0) @binding(2) var<uniform> levels : array<SunLevel, SUN_MAPS>;
@group(0) @binding(3) var<storage, read_write> tiles : array<SunTile>;

// Is one of them new, or this place higher or lower than any before? A pixel close to a tile's edge asks for the one beyond too: the pixels between those that ask lie there.
fn ask(level: u32, rel: vec3f, wide: f32) -> bool {
    let m = levels[level];
    let place = on_sun(m, rel);
    let on = place.xy;
    let high = asks(F.turn, ceil(place.z / SUN_ROW));
    let low = asks(F.turn, -floor(place.z / SUN_ROW));
    var fresh = false;
    let lo = sun_tile(on - wide);
    let hi = sun_tile(on + wide);
    for (var y = lo.y; y <= hi.y; y++) {
        for (var x = lo.x; x <= hi.x; x++) {
            let off = vec2i(x, y);
            if (!in_window(off)) { continue; }
            let e = sun_entry(level, m.tile + off);
            if (atomicLoad(&tiles[e].asked) < high) { atomicMax(&tiles[e].asked, high); fresh = true; }
            if (atomicLoad(&tiles[e].low) < low) { atomicMax(&tiles[e].low, low); fresh = true; }
        }
    }
    return fresh;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let at = vec2u(2u * id.x + (id.y & 1u), 2u * id.y);
    if (at.x >= u32(F.width) || at.y >= u32(F.height)) { return; }
    let near = bitcast<f32>(seen[at.y * u32(F.width) + at.x].y);
    if (near <= 0.0) { return; }
    let tan_ = (vec2f(at) + 0.5 - axis_of(F)) / F.focal;
    let rel = (F.ahead + F.right * tan_.x - F.up * tan_.y) / near;
    if (in_the_night(rel - F.middle, F.sun, F.great_count)) { return; }
    let first = u32(ceil(sun_level(length(rel), levels[0], F.focal)));
    for (var side = 0u; side < SUN_MAPS; side += SUN_LEVELS) {
        var known = 0u;
        for (var level = first; level < SUN_LEVELS && known < 2u; level++) {
            if (levels[side + level].used == 0u) { continue; }
            known = select(known + 1u, 0u, ask(side + level, rel, select(1.0, 4.0, level <= first + 1u)));
        }
    }
}
