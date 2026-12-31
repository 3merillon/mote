//! uses sun-map
// WHY: for whoever wants to know about the sun where there is no ground, in the air above all: where on the line through a place towards the sun the first thing stands. Once a world is no whole ball any more, one level of
// the sun's view is always kept with all of the world on it (sun-map-tiles.wgsl), so this has an answer everywhere, whatever is in the picture. Whoever uses it declares `levels`, `sun_table` and `sun_store`.

const NOTHING = -1e9;

// Metres from the place towards the sun; less than 0 where it lies behind, and `NOTHING` where the line meets nothing at all.
fn first_to_sun(rel: vec3f) -> f32 {
    // Of the two sides the one that the picture has more of.
    let level = select(SUN_WHOLE, SUN_WHOLE + SUN_LEVELS, levels[SUN_LEVELS].share > 0.5);
    let m = levels[level];
    let on = on_sun(m, rel);
    let off = sun_tile(on.xy);
    if (!in_window(off)) { return NOTHING; }
    let word = textureLoad(sun_table, in_table(m.tile + off), level, 0).x;
    if (word == 0u) { return NOTHING; }
    let slot = word & SUN_SLOT;
    let at = vec2i(vec2u(slot % SUN_ACROSS, (slot / SUN_ACROSS) % SUN_ACROSS)) * SUN_ROOM + SUN_RIM + vec2i(floor(on.xy)) - off * SUN_TILE;
    let high = textureLoad(sun_store, at, slot / (SUN_ACROSS * SUN_ACROSS), 0).x;
    if (high == 0u) { return NOTHING; }
    return ((f32(high) - SUN_MIDDLE) / SUN_FINE + steps_over(word, m.step) * SUN_STEP - on.z) * m.texel;
}
