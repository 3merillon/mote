// WHY: how much of the sun a place in the gas has, from the cells of gas-shade.wgsl. Whoever uses this declares `sunlit`, those cells, and `level_`.

// `p`: kilometres from the middle of the world. First what comes straight from the sun, then what a wide piece round the place has of it.
fn sun_reaches(p: vec3f) -> vec2f {
    if ((F.flags & NO_SHADOWS) != 0u) { return vec2f(1.0); }
    let q = vec4f(1000.0 * p, 1.0);
    let cell = textureSampleLevel(sunlit, level_, vec3f(dot(q, F.gas_sides[0]), dot(q, F.gas_sides[1]), dot(q, F.gas_sides[2])), 0.0);
    return mix(cell.zw, cell.xy, F.air_turn) * F.air_shade;
}
