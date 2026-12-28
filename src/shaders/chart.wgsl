// WHY: which places the sun and the sky reach. The world is drawn a second time as it looks from straight above and very far away. Such
// a picture keeps only how high the ground stands, and is called a chart. Charts are nested around the eye, each twice as wide as the
// one before.
//
// There are two kinds. The charts of the land have one axis pointing the level way to the sun, and say for each place how high the
// shade reaches over it (chart-land.wgsl, sun.wgsl). The others say what stands around a place, and so how much of the sky it sees
// (chart-top.wgsl, dome.wgsl). Of those a brick goes into one only, the smallest that holds it: its splats are then about as large as the texels, and the
// next larger chart takes the middle it left out from the smaller one. On the land's every chart holds all in its reach, so that it can answer alone.
//
// A chart stays where it was drawn until it is drawn anew, some frames later, and its texels lie on a grid fixed
// to the world. So no shadow moves because the eye does. The host decides when: src/gpu/charts.ts. A chart drawn
// anew comes in over a few frames from the one before it: it is drawn into another layer, and the one before keeps its own.

const SUN_CHARTS = 20u;
const TOP_CHARTS = 18u;
const ALL_CHARTS = 38u;             // the land's, whose shade the sun throws, then the sky's
const ON_HAND    = 76u;             // and after them all again, as they were before they were last drawn: a new one
                                    // comes in over a few frames, or every shadow and every sky it changes jumps
const SUN_KEPT   = 8u;              // more layers than charts, for the ones going out, of the land's
const TOP_KEPT   = 14u;             // and of the sky's: no flight, fall or walk replayed used more. When none is
                                    // free a new one shows at once
const SUN_SIZE   = 2048u;           // texels along an edge
const TOP_SIZE   = 1024u;
const CHART_SUN_ROOMS = 6u;         // charts drawn in one frame, at most: `ROOMS`, charts.ts
const CHART_TOP_ROOMS = 4u;
const LAND_HALF  = SUN_SIZE / 2u;   // texels along an edge of `lands`, and of the view along the light
const BEAM_FROM = CHART_SUN_ROOMS * SUN_SIZE * SUN_SIZE;
// At this scale one chart can see a whole cliff and still separate ledges a few metres apart.
const CAVE_LEVEL = 11u;
const CAVE_ONLY = ALL_CHARTS;     // batch number outside the charts, still fits in six bits
const CAVE_FROM = BEAM_FROM + CHART_SUN_ROOMS * LAND_HALF * LAND_HALF;
const CAVE_SIDE = TOP_SIZE / 2u;
const CAVE_LAYERS = 2u * (TOP_CHARTS + TOP_KEPT);
const TOP_PLANE  = CHART_TOP_ROOMS * TOP_SIZE * TOP_SIZE;
const BATCH_PAGE = 0x3ffffffu;
const CHART_LANES = 256u;
const SHORT_BATCH = 8u;             // splats or fewer: draw several batches in one group
const HIGHEST_CHART = 30u;          // of the land's. Level 26 holds the whole world, and the last four an eye that sees it from far out: beyond 20,800 km from it
                                    // no chart reached the ground any more, and all shadows went out at once
const FIRST_HALF = 0.5;             // metres: half the edge of the chart of level 0. Level 1 is twice that
const OVERLAP    = 0.55;            // a chart also takes bricks this far inside the next smaller one's edge, so
                                    // none is missing while one of the two is newer than the other
const SUN_WIDTH  = 0.00465;         // the sun's radius, seen from a distance of 1. Shadows go by `sun_wide` (common.wgsl)
const LAND_SOFT  = 2.0;             // and those of the land have it so many times as broad, for the bright air around it: a mountain's shadow ends softly, and beside a stone
                                    // nobody sees a difference.

// What the charts of the land hold. `shades`: how much of the sun's disc stands over all that lies towards it, as one number that goes on
// below 0 and above 1 for a little, so that an edge between two texels falls where it should. `lands`, with half the texels: the
// height of the ground over the plane of the chart, in two parts, then how high the shade reaches over that ground, for the sun's
// upper edge (below it all is dark) and for its lower (above it all is lit). All in halves of the chart's edge.
// Its paired layer looks from the sun. In chart widths it holds local depth,
// the fraction blocked beyond the rim, its first depth moment, and the
// nearest depth in a 3 by 3 neighbourhood for sizing the filter.
const NONE_FREE = -1.5;
const ALL_FREE  = 2.5;
const NONE_THERE = -2.0e4;          // no ground was drawn there. Far lower than any can lie: ground four halves down was taken for none
const NONE_NEAR  = -800.0;          // and once blended: none was drawn at one of the four texels
const WIDEST = 48.0;               // texels: no wider is a splat drawn on a chart
const NOISE = 0.3;                  // texels: ground lies about so far off its own heights, and what lies close by must not shade it for that

// How far off the cause of a shade lies, from how high it reaches for the two edges of the sun and how much of the sun is free.
// `wide`: the sun from edge to edge, seen from a distance of 1.
fn how_far(reach: vec2f, free: f32, wide: f32, least: f32) -> f32 {
    return max((reach.y - max(reach.x, 0.0)) / (wide * max(1.0 - max(free, 0.0), 0.1)), least);
}

struct Chart {
    right  : vec3f,
    half_  : f32,                   // half its edge, metres. 0: there is none yet
    up     : vec3f,
    texel  : f32,                   // metres
    towards : vec3f,                // the one who looks
    room   : u32,                   // where it is being drawn, in words, and in the lowest 8 bits the number of this drawing
                                    // there (`height_in`). NOT_DUE: not in this frame
    offset : vec3f,                 // from the middle of the chart to the eye
    lies   : u32,                   // its level in the lowest 8 bits, and above them the layer its pictures lie in. Beside
                                    // `offset`, which all who look anything up read anyway
    shown  : f32,                   // how far this one has come in, 0 to 1. The rest is the one before, at ALL_CHARTS + its index
    hole   : f32,                   // sky: bit 0 for a middle left to a smaller chart, bit 1 for the ceiling mask slot at CAVE_LEVEL
                                    // land: bit n if the chart n levels coarser is present when this one is drawn
    // A chart of the sky is looked up with these alone (dome.wgsl): where the eye is on it, metres from its middle along its own
    // axes, and in one word its level (NO_TOP: there is none), its layer, and how it leans against the axes all of them share.
    eye_on : vec3f,                 // of the land's, the tangents of the sun's upper edge, lower edge and centre over its plane
    top    : u32,                   // sky: 5 bits, 5 bits and twice 11 bits with a sign. Land: shift along beam x in 256ths of a texel
}
const NOT_DUE = 0xffffffffu;
const NO_TOP = 31u;
const MOST_LEAN = 0.25;             // radians, the most those 11 bits say: 1600 km of flight. Only the two widest charts serve for
                                    // longer, and on them all that is ever looked up lies within three texels of the eye
fn level_of(c: Chart) -> u32 { return c.lies & 0xffu; }

// What the charts of the land are looked up with (sun.wgsl): each level axis over the chart's edge, and beside it what to add, so a place
// on the chart is one sum. The third axis follows from the other two. These lie in a small picture, a row of three texels for each
// chart and then for each of those before them: three loads cost a third of what ten numbers do that are read from an array by an
// index, and where every thread asks another chart far less than that.
struct SunRow {
    right  : vec4f,
    up     : vec4f,
    steep  : f32,                   // the tangent of how high the sun stands over its plane
    shown  : f32,                   // how far it has come in, 0 to 1
    high   : f32,                   // what to add to the height
    layer  : u32,                   // in the lowest 8 bits, a sub-texel shift in the next 8, and in the highest 16 with a sign how much higher the sun stands now
                                    // than when it was drawn, in 8192nds of the sun's own width
}
fn layer_of(r: SunRow) -> u32 { return r.layer & 0xffu; }
fn climbed(r: SunRow) -> f32 { return f32(bitcast<i32>(r.layer) >> 16u) / 8192.0; }
fn half_of(level: u32) -> f32 { return bitcast<f32>((level + 126u) << 23u); }       // half a chart's edge: FIRST_HALF times 2 to the level
const NO_ROOF = -0.5;       // on a chart from above, a height below all others

// On a chart: to the right and up, 0 to 1 over its edge, and height, 0 to 1 over the same length.
fn on_chart(c: Chart, rel: vec3f) -> vec3f {
    let p = rel + c.offset;
    return vec3f(dot(p, c.right), dot(p, c.up), dot(p, c.towards)) / (2.0 * c.half_) + 0.5;
}
// While it is drawn, a chart's heights lie in a store of 32-bit words, the highest wins. The store is not wiped before each
// drawing: that took 0.07 ms a frame in flight, and twice that in the slowest. Above the 24 bits of a height stands the number
// of the drawing. All that is left from earlier drawings in the same place has a lower one: it loses to anything new, and
// whoever reads tells it by that.
const FULL_HEIGHT = 16777215.0;
fn pack_height(z: f32, room: u32) -> u32 { return (room << 24u) | u32(clamp(z, 0.0001, 0.99999) * FULL_HEIGHT); }
// 0: nothing was drawn there.
fn height_in(word: u32, room: u32) -> u32 { return select(0u, word & 0xffffffu, (word >> 24u) == (room & 0xffu)); }
// For a cave floor the lowest height must win atomicMax. Only the height bits were inverted.
fn low_height_in(word: u32, room: u32) -> u32 {
    return select(0u, 0xffffffu - (word & 0xffffffu), (word >> 24u) == (room & 0xffu) && (word & 0xffffffu) != 0u);
}
fn first_of(room: u32) -> u32 { return room & 0xffffff00u; }
// The upright plane across the sunlight. In the land chart x points along the level way to
// the sun. In this plane x is height across the ray, z is distance along it, y is unchanged.
fn beam_of(p: vec3f, slope: f32) -> vec3f {
    let d = normalize(vec2f(1.0, slope));
    return vec3f(dot(p.xz, vec2f(-d.y, d.x)), p.y, dot(p.xz, d));
}
fn beam_start(room: u32) -> u32 { return BEAM_FROM + first_of(room) / 4u; }
// Beyond this the land has no overhangs large enough to show. Keep the curved limb and low sun on the row sweep.
const BEAM_LAST = 16u;
