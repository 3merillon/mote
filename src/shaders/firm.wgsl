// WHY: how hard the ground is, place by place, and so how far a spade gets into it. A ball taken out of rock and out of a meadow alike looks like a ball. Dug as hard as the ground is, a hole says what it was dug
// in: soft beds are washed out and hard ones stand as ledges, and rock without beds comes out in knobs. The beds are those that the colours show (`bed`, field.wgsl), so a ledge is a light stripe all the way round.
//
// Ground is made of layers of every size, from a hand to a continent, each size three and a half times the next. A hole shows two of them: those about as thick as it is deep, which give it its steps, and the next thinner ones,
// which are the ledges on those. How hard ground is goes by the place and by the size of its layers alone, and never by the hole. So what one bite has left the next one finds, and two bricks side by side agree.

// The place and the layers last asked for: many shapes ask the same one after the other.
var<private> firm_asked : vec4i = vec4i(0x7fffffff);
var<private> firm_there : vec2f;
const KNOB = 0.27;              // how far the two waves of the knobs scatter
const THINNEST = -4;            // there are no thinner beds
// 0 soft to 1 hard: x by the layers of size `j`, y by the next thinner ones.
fn firm_at(at: vec3i, j: i32) -> vec2f {
    if (all(firm_asked == vec4i(at, j))) { return firm_there; }
    let s = Spot(at, vec3f(0.0));
    let sizes = vec2i(j, max(j - 1, THINNEST));
    let wide = vec2f(layer_size(sizes.x), layer_size(sizes.y));
    var tree = vec2f(0.0);
//! tree-begin
    // In wood the layers are its years, round every limb.
    tree = wood_in(at).xy;
    let years = vec2f(ring_at(tree.y / wide.x, sizes.x), ring_at(tree.y / wide.y, sizes.y));
    if (tree.x >= 1.0) { firm_there = years; firm_asked = vec4i(at, j); return years; }
//! tree-end
    let bits = vec2u(round(log2(wide / STEP)));         // of a wave as long as a layer is thick
    // Through one loop, for `noise_in` is long: the kind of rock and its folds, those of the great layers of either size, and the knobs.
    var kind = vec4f(0.0);
    var fold = 0.0;
    var great : array<vec3f, 2>;
    var knobs = vec2f(0.0);
    for (var k = 0u; k < 18u; k++) {
        let which = k & 1u;
        let i = (k - 8u) >> 1u;
        var wave : vec2u;
        if (k < 8u) { if (sizes.y > 0) { continue; } wave = WIDE[select(k + 7u, k + 5u, k < 4u)]; }
        else if (k < 14u) { if (sizes[which] <= 0) { continue; } wave = great_wave(sizes[which], i); }
        else { wave = vec2u(min(bits[which] + 4u - i, 30u), 8842u + k); }
        let n = noise_in(s, wave.x, wave.y);
        if (k < 4u) { kind[k] = n; }
        else if (k < 8u) { fold += FOLDS[k - 4u].y * n; }
        else if (k < 14u) { great[which][i] = n; }
        else { knobs[which] += select(1.0, 0.5, i == 4u) * n; }
    }
    // Where the ground has slipped its beds go up or down over some metres, and not from one weight to the next.
    let rock = kind_of(kind);
    fold += dot(SLIPS, smoothstep(vec2f(-0.02), vec2f(0.02), rock.yz));
    let high = altitude(s);
    for (var i = 0u; i < 2u; i++) {
        let thick = sizes[i] > 0;
        let tone = layer_at(select((high + fold) / wide[i], high / wide[i] + great_bend(great[i], sizes[i], -high), thick), sizes[i], 0.12).x;
        let knob = smoothstep(-0.25 * KNOB, 0.6 * KNOB, knobs[i]);
        firm_there[i] = mix(0.40 + 0.60 * knob, 0.82 * smoothstep(-0.35, 0.35, tone) + 0.18 * knob, select(rock.x, 0.85, thick));
    }
//! tree-begin
    firm_there = mix(firm_there, years, tree.x);
//! tree-end
    firm_asked = vec4i(at, j);
    return firm_there;
}
//! tree-begin
fn ring_at(age: f32, j: i32) -> f32 { return smoothstep(-0.35, 0.35, layer_at(age, j, 0.12).x); }
//! tree-end

// How far a shape's face lies from a place at a level, metres, as `worked_from` has it, but that hard ground gives way less. A layer comes in over two levels, as the lumps do, and until then all of it counts as hard:
// no level may take what the next one wants to keep.
const LAYER_SHOWS = 0.5;        // from cells half as thick as a layer and a third more, by powers of two,
const LAYER_WHOLE = 2.0;        // to a quarter of it
const LEDGES_OF = vec2f(0.75, 0.25);    // what each of the two sizes has of it all
const LOOSE_SOIL = 0.55;        // metres of it lie over the rock, and it is soft whatever lies below
fn dug_from(s: Edit, at: vec3i, off: vec3f, level: u32) -> f32 {
    let d = worked_from(s, off, level);
    if (is_solid(s)) { return max(d, past_end(at)); }
    return d + kept_back(s, at, off, d, cell_size(level));
}
// So far the ground there keeps the face back, metres, seen in cells of `h`. `d`: how far off it were if it did not. Where that is far from the face it is only good for saying so.
fn kept_back(s: Edit, at: vec3i, off: vec3f, d: f32, h: f32) -> f32 {
    if (hold_of(s) <= 0.0 || d >= 4.0 * h) { return 0.0; }
    var kept = 0.0;
    if (!is_ruin(s)) { kept = by_ground(s, at, off, d, h); }
//! tree-begin
    if (is_ruin(s) || spares_halls(s)) { kept = max(kept, hall_left(s, at, h) - d); }
//! tree-end
    return kept;
}
fn by_ground(s: Edit, at: vec3i, off: vec3f, d: f32, h: f32) -> f32 {
    let most = hold_of(s) * axis_from(s, off).w;
    if (d + most <= -4.0 * h) { return most; }
    let j = layers_of(s);
    let shows = clamp((log2(vec2f(layer_size(j), layer_size(max(j - 1, THINNEST))) / h) - LAYER_SHOWS) / (LAYER_WHOLE - LAYER_SHOWS), vec2f(0.0), vec2f(1.0));
    var firm = 1.0;
    if (shows.x > 0.0) { firm = dot(LEDGES_OF, mix(vec2f(1.0), firm_at(at, j), shows)); }
    var tree = 0.0;
//! tree-begin
    let wood = wood_in(at);
    tree = wood.x;
//! tree-end
    let deep = under_ground(s, off);
    if (deep < 2.0 && tree < 0.5) { firm *= mix(1.0, smoothstep(0.6, 1.4, deep / LOOSE_SOIL), clamp(log2(2.5 * LOOSE_SOIL / h) / 1.35, 0.0, 1.0)); }
//! tree-begin
    // Bark comes off with whatever was under it, or flakes of it stood round the hole in the air.
    firm *= mix(1.0, WOOD_HOLDS * (1.0 - smoothstep(BARK_FROM, BARK_FROM + 150.0, wood.y)), tree);
//! tree-end
    return most * firm;
}
