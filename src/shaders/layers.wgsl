// WHY: the layers that only great holes cut through. Those that the colours of open rock show are 46 m thick at most (`thickness`, field.wgsl), and a wall ten kilometres high was one grey with stripes as fine as
// hair. So the ladder goes on upwards: each size three and a half times the one before, up to a thousand kilometres. Digging goes by these (firm.wgsl) and so do the colours (strata.wgsl), so what stands out as a
// ledge has a colour of its own.
//
// They are not the skins of an onion. In the crust they are folded and broken by faults, along which one side has slipped, and below it, where rock flows, they are stirred into each other like dough.

// Metres, of a mean layer: 0 is the thickest bed of open rock, below 0 the thinner ones, above 0 those here.
fn layer_size(j: i32) -> f32 { return select(thickness(u32(-min(j, 0))), thickness(0u) * pow(LAYERS_BY, f32(j)), j > 0); }
// Three waves bend each size, the longest eight times as long as a layer is thick: how long they are, in bits, and their seeds. The second is half as long, the third a quarter.
const GREAT_WAVES = array<u32, 9>(0u, 18u, 20u, 22u, 24u, 26u, 27u, 29u, 30u);
fn great_wave(j: i32, k: u32) -> vec2u { return vec2u(GREAT_WAVES[u32(clamp(j, 1, 8))] - k, u32(8860 + 3 * j) + k); }
// How far they carry a layer from where it was laid down, in its own thickness.
const FOLDS_BY = vec3f(1.6, 0.9, 0.5);
const SLIPPED = 0.8;            // where the second wave changes its sign in the crust there is a fault, and the layers have slipped by so much on either side,
const FAULT = 0.012;            // within so much of that wave
const FLOWS_FROM = 30.0e3;      // metres down. There are no faults below, and all three waves bend
const STIRRED = 2.6;            // times more than in the crust
fn flows_at(deep: f32, wide: f32) -> f32 { return smoothstep(0.0, 1.0, (deep - FLOWS_FROM) / (6.0e4 + 2.0 * wide)); }
fn great_bend(n: vec3f, j: i32, deep: f32) -> f32 {
    let flows = flows_at(deep, layer_size(j));
    return mix(dot(vec3f(FOLDS_BY.x, 0.0, FOLDS_BY.z), n) + SLIPPED * clamp(n.y / FAULT, -1.0, 1.0), STIRRED * dot(FOLDS_BY, n), flows);
}
// Which bed a place lies in, for a depth in layers. As `bed`, field.wgsl.
fn layer_seed(j: i32) -> u32 { return select(u32(70 - min(j, 0)), u32(7300 + j), j > 0); }
fn layer_at(deep: f32, j: i32, soft: f32) -> vec2f { return bed(deep, layer_seed(j), soft); }
