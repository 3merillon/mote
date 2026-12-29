// Sun shadow charts. Each level covers twice as much ground and
// records both terrain height and depth toward the sun.
// A chart stays where it was drawn until it is drawn anew, some frames later, and its texels lie on a grid fixed
// to the world. So no shadow moves because the eye does. The host decides when: src/gpu/charts.ts. A chart drawn
// anew comes in over a few frames from the one before it: it is drawn into another layer, and the one before keeps its own.

const SUN_CHARTS = 20u;
const ALL_CHARTS = 20u;
const ON_HAND = 40u; // current and fading sun rows
const SUN_KEPT   = 8u;              // more layers than charts, for the ones going out, of the land's
const SUN_SIZE   = 2048u;           // texels along an edge
const CHART_SUN_ROOMS = 6u;         // charts drawn in one frame, at most: `ROOMS`, charts.ts
const LAND_HALF  = SUN_SIZE / 2u;   // texels along an edge of `lands`, and of the view along the light
const BEAM_FROM = CHART_SUN_ROOMS * SUN_SIZE * SUN_SIZE;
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
    hole   : f32,                   // bit n if the chart n levels coarser is present
    eye_on : vec3f,                 // of the land's, the tangents of the sun's upper edge, lower edge and centre over its plane
    top    : u32,                   // shift along beam x in 256ths of a texel
}
const NOT_DUE = 0xffffffffu;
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
    layer  : u32,                   // in the lowest 7 bits, bit 7 for the crown, a sub-texel shift in the next 8, and in the highest 16 with a sign how much higher the sun stands now
                                    // than when it was drawn, in 8192nds of the sun's own width
}
fn layer_of(r: SunRow) -> u32 { return r.layer & 0x7fu; }
fn climbed(r: SunRow) -> f32 { return f32(bitcast<i32>(r.layer) >> 16u) / 8192.0; }
fn half_of(level: u32) -> f32 { return bitcast<f32>((level + 126u) << 23u); }       // half a chart's edge: FIRST_HALF times 2 to the level

// On a chart: to the right and up, 0 to 1 over its edge, and height, 0 to 1 over the same length.
fn on_chart(c: Chart, rel: vec3f) -> vec3f {
    let p = rel + c.offset;
    return vec3f(dot(p, c.right), dot(p, c.up), dot(p, c.towards)) / (2.0 * c.half_) + 0.5;
}
// Each word holds an 8-bit generation and a 24-bit height. Atomic max favours
// the current drawing, then the highest surface. Reject stale generations on
// read and clear on wrap. Clearing every frame cost 0.07 ms in flight.
const FULL_HEIGHT = 16777215.0;
fn pack_height(z: f32, room: u32) -> u32 { return (room << 24u) | u32(clamp(z, 0.0001, 0.99999) * FULL_HEIGHT); }
// 0: nothing was drawn there.
fn height_in(word: u32, room: u32) -> u32 { return select(0u, word & 0xffffffu, (word >> 24u) == (room & 0xffu)); }
fn first_of(room: u32) -> u32 { return room & 0xffffff00u; }
// The upright plane across the sunlight. In the land chart x points along the level way to
// the sun. In this plane x is height across the ray, z is distance along it, y is unchanged.
fn beam_of(p: vec3f, slope: f32) -> vec3f {
    let d = normalize(vec2f(1.0, slope));
    return vec3f(dot(p.xz, vec2f(-d.y, d.x)), p.y, dot(p.xz, d));
}
fn beam_start(room: u32) -> u32 { return BEAM_FROM + first_of(room) / 4u; }
// Over the tree, the view along the light needs to include even a far branch.
const BEAM_LAST = 16u;
const CROWN_LAST = 23u;
// The otherwise unused beam layer of this one planetary chart is centred
// on the tree, never on the viewer. 256 m per texel at every altitude.
const CROWN_ONLY = SUN_CHARTS;
const CROWN_EDGE = 262144.0;
const HEART = 6439000.0*TREE_UP;
fn has_beam(c: Chart) -> bool {
    if (!WORLD_TREE) { return level_of(c)<=BEAM_LAST; }
    if (level_of(c)==CROWN_LAST) { return dot(c.towards,TREE_UP) > -0.30; }
    return level_of(c) <= select(BEAM_LAST, CROWN_LAST, dot(c.towards,TREE_UP) > 0.92);
}
