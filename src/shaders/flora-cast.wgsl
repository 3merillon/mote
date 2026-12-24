//! uses woodland flora sprig
// WHY: bushes and ferns throw their shadow into the maps the trees throw theirs into, so grass, ground, stones and each other go dark
// behind them with nothing more to read. The same boughs as in the light, fewer of them, turned to the sun and pushed a little way
// down its rays: what a bush does to its own leaves is worked out leaf by leaf (`within_bush`), and twice would be too dark.
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> herbs: array<Herb>;
@group(0) @binding(2) var<storage, read> lists: array<u32>;
@group(0) @binding(4) var<uniform> kinds: array<Kind, KINDS>;

override LAYER : u32 = 0u;
struct Tip {
    @builtin(position) p: vec4f,
    @location(0) at: vec2f,
    @location(1) @interpolate(flat) size: vec4f,        // half its width, its length, what of it is bare, chance
    @location(2) @interpolate(flat) kind: u32,
}

@vertex
fn throw_(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Tip {
    var out = Tip(vec4f(2, 2, 2, 1), vec2f(0), vec4f(0), 0u);
    var herb = herbs[lists[list_of(3u) + instance]];
    let k = kinds[herb.kind];
    let i = vertex / 12u;
    let away = length(herb.root);
    if (away > select(80.0, 310.0, LAYER == 1u) || (LAYER == 1u && away < 34.0)) { return out; }
    // Two squares to a card, each two triangles.
    let corner = vec2u(0x32u >> (vertex % 6u), 0x2cu >> (vertex % 6u)) & vec2u(1u);
    let row = 0.5 * f32(corner.y + (vertex % 12u) / 6u);
    let side = f32(corner.x) * 2.0 - 1.0;
    herb.count = min(herb.count, f32(CASTS[LAYER]));
    let turf = mat3x3f(wood.side, wood.up, wood.forward);
    let wind = unpack2x16float(herb.bend);
    let sway = turf * vec3f(wind.x, 0.0, wind.y);
    var c: Card;
    if (k.form == FERN) { c = frond(herb, k, i, row, F.sun, turf, sway, f32(PARTS.x)); }
    else { c = spray(herb, k, i, row, F.sun, turf, sway, f32(PARTS.x)); }
    if (c.shown == 0.0) { return out; }
    let p = c.middle + side * c.half_ - F.sun * 0.35 * herb.high;
    out.p = vec4f(light_space(p, LAYER), 1.0);
    out.at = vec2f(side, row);
    out.size = vec4f(length(c.half_), c.long, c.bare, unit(hash2(herb.identity, i + 300u)));
    out.kind = herb.kind;
    return out;
}

@fragment
fn holes(t: Tip) {
    let k = kinds[t.kind];
    let texel = 2.0 * SPAN * f32(1u << (2u * LAYER)) / 2048.0;
    if (k.form == FERN) {
        let x = abs(t.at.x);
        if (x > 1.9 * (1.0 - t.at.y) * smoothstep(0.02, 0.24, t.at.y)) { discard; }
    } else if (leafage(t.at, t.size.xy, t.size.z, k.blade, 0.5 * texel, t.size.w).x == 0.0) { discard; }
}
