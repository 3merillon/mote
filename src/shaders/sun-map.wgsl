// WHY: the sun's own view of the world, for shadows. It holds for a world of any shape, since it knows nothing of up and down: what the sun sees first is lit, and all behind it is not.
//
// It is drawn in 27 levels, each with texels twice as wide as the one before, from half a millimetre to 33 km. No level is ever drawn whole. It is cut into tiles, and those that a pixel in the
// picture needs are drawn in the very frame that needs them (sun-map-ask.wgsl), from the bricks that are in that picture. They are kept until something in them changes. So nothing in it is late
// or left over from before, from however far one looks, and a picture that stands still draws none.
//
// A level is about as fine as a pixel is wide where it is looked up, and finer in a small picture, for which the store has room: a texel of two pixels is a tooth in the edge of a shadow.
//
// As far as a thing is from its shadow the shadow is soft: over 100 m the sun, with the bright air round it, makes a border two metres wide. So each level only answers for what throws its shadow
// from about so far that the border is a few of its texels wide. Further off the next one does: sun.wgsl.
//
// A tile keeps one depth for a texel, the nearest to the sun. So what flies high above hides what stands close by, and the sharp shadow of a trunk would be missing under the soft one of its crown: where that one
// ends there would be a line of light. Two things see to it. A tile has a roof: as far over the highest place that is looked up in it as the level counts for anything, and what is higher is only drawn on the coarser
// levels. And where something still hangs high over a place in it the tile is drawn a second time, without what was nearest to the sun: that is the layer under it, and it has a slot of its own. In the World Tree room
// stands over room, and the next one down may hang too high as well. So this layer first takes what lies within the reach that the level counts for in full, and only where nothing does what is higher.

const SUN_LEVELS  = 27u;
const SUN_MAPS    = 54u;               // each of them twice, for while the sun moves: one side is looked up, and the other is drawn for where the sun will be (src/gpu/sun-pace.ts). On the second they go on from 27
const SUN_FINEST  = 0.00048828125;     // metres: a texel of level 0
const SUN_WINDOW  = 64;                // tiles along an edge of what there can be of a level, round the eye. A tile's place in the table is its number, over and over
const SUN_ENTRIES = 4096u;             // of each level: SUN_WINDOW x SUN_WINDOW
const SUN_TILE    = 120;               // texels of a tile that are its own,
const SUN_RIM     = 4;                 // and so many of its neighbours' all round it, so that whoever asks round a place never has to look for a second tile
const SUN_ROOM    = 128;
const SUN_ACROSS  = 16u;               // tiles along an edge of a layer of the store
const SUN_SLOTS   = 2048u;             // in all of it
const SUN_JOBS    = 1024u;             // drawn in one frame, at most. The others wait for the next, and until then a coarser level answers
const SUN_WHOLE   = 25u;               // the level that has all of a broken world on it at all times: texels of 16 km. For the air (sun-first.wgsl)
// Depth is kept in 16 bits, in eighths of a texel towards the sun, from a step of 1024 texels that the eye was close to when the tile was drawn.
const SUN_STEP    = 1024.0;
const SUN_FINE    = 8.0;
const SUN_MIDDLE  = 32768.0;
const SUN_TOP     = 3000.0;            // texels: nothing further towards the sun than this is ever drawn on a level
const SUN_ROW     = 128.0;             // texels: in such steps a tile is told how high the places lie that are looked up in it
const SUN_WIDEST  = 48.0;              // texels: no wider is a splat drawn
const SUN_WITHIN  = 0x10000u;          // while the layer under a tile is drawn: this lies no further off than the level counts for in full, and goes before all that does. The store never sees it

const SUN_WIDTH   = 0.00465;           // the sun's radius, seen from a distance of 1. Shadows go by `sun_wide` (common.wgsl)
const LAND_SOFT   = 2.0;               // and they have it so many times as broad, for the bright air around it: a mountain's shadow ends softly, and beside a stone nobody sees a difference
const BROAD       = 2.68;              // texels: the radius of an even disc that blurs as much as the look-up does. So wide is the sun where a level counts for all
// Texels to what a level counts for in full. It counts for less and less of what is nearer or further, down to nothing at twice as far.
fn sun_far(wide: f32) -> f32 { return min(BROAD / (LAND_SOFT * max(wide, 1e-4)), 1200.0); }

// One level, as src/gpu/sun-map.ts lays it.
struct SunLevel {
    right   : vec3f,                   // the axes of the picture: across, up, and towards the sun
    texel   : f32,                     // metres
    up      : vec3f,
    old     : u32,                     // 1: it has come to stand in this frame, and nothing that was drawn before counts any more
    towards : vec3f,
    depth   : f32,                     // how far the eye lies over its step of depth, texels
    tile    : vec2i,                   // the tile the eye is in,
    rest    : vec2f,                   // and where in it, texels
    step    : u32,                     // the number of its step of depth, the lowest 8 bits
    grain   : f32,                     // pixels to a texel, at the least: up to 1 in all but very large pictures, and as little as the store holds the tiles for
    used    : u32,                     // 0: there is nothing on this side of it now
    share   : f32,                     // how much of the picture comes from its side
}
// A place in the table.
struct SunTile {
    at    : vec2i,                     // which tile of the level it is now
    asked : atomic<u32>,               // the frame in which a pixel last needed it, and in the lowest 8 bits how high it lay: `asks`
    low   : atomic<u32>,               // the same with the lowest place that is looked up in it
    stale : atomic<u32>,               // something in it has changed: WAITS or PRESSES
    word  : u32,                       // what sun-table has of it
    job   : u32,                       // where it is being drawn in this frame, or NO_JOB
    roof  : i32,                       // texels from the step it was drawn from: it has nothing that lies higher
    under : u32,                       // the slot of the layer under it, whether it has one and whether that is to be looked up, as in `word`, and SUN_SOUGHT
}
struct SunTileRead { at : vec2i, asked : u32, low : u32, stale : u32, word : u32, job : u32, roof : i32, under : u32 }
struct SunJob { at : vec2i, level : u32, step : u32, entry : u32, slot : u32, top : atomic<u32>, roof : i32, low : i32, over : u32, high : i32 }      // `low`, `high`: the rows of the places that are looked up. `over`: while the layer under it is drawn, the slot of the tile itself
struct SunJobRead { at : vec2i, level : u32, step : u32, entry : u32, slot : u32, top : u32, roof : i32, low : i32, over : u32, high : i32 }
struct SunWork {
    jobs : atomic<u32>, drawn : atomic<u32>,       // levels that are drawn in this frame, on whichever side, a bit for each
    batches : atomic<u32>, held : atomic<u32>,     // levels of which there is anything, a bit for each: of the frame before while the stale ones are looked for
    free : atomic<i32>, patience : u32, kept : atomic<u32>, lost : atomic<u32>,
    under : atomic<u32>,          // tiles that are drawn a second time
}
// Balls, seen from the eye, in which something moves that stands by itself: a piece that has come loose, where it is and where it was. Radius 0: none.
struct SunStirred { balls : array<vec4f, 6> }
struct SunSizes { wipe : vec4u, cut : vec4u, splat : vec4u, lay : vec4u }                    // of dispatches
const NO_JOB = 0xffffffffu;
const WAITS   = 1u;                    // it is drawn anew when its turn comes, one frame in TURNS,
const PRESSES = 2u;                    // or in this very frame
const TURNS   = 4u;
// The word of a tile: its slot in 11 bits, whether it has one, whether it can be looked up, the step of its depth in 8, and in 11 more how high it reaches, in 2048ths of all there is room for.
const SUN_SLOT  = 0x7ffu;
const SUN_HAS   = 0x800u;
const SUN_SHOWN = 0x1000u;
const SUN_SOUGHT = 0x2000u;            // of the layer under a tile: it was drawn, whether there was anything or not,
const SUN_LOWEST = 0xff0000u;          // for places from this row on, plus 128,
const SUN_HIGHEST = 0xff000000u;       // up to this one

// A frame, and in SUN_ROWs from the eye's step of depth how high a place lies. The larger one of two such numbers is that of the later frame, and in one frame that of the higher place. So one look says both whether anybody has
// asked for a tile and whether from as high up, and nothing has to be wiped between two frames.
fn asks(turn: u32, row: f32) -> u32 { return (turn << 8u) | u32(clamp(row, -128.0, 127.0) + 128.0); }
fn row_of(asked: u32) -> i32 { return i32(asked & 255u) - 128; }
// Where a place lies on a level: texels from the corner of the tile the eye is in, and texels towards the sun from the eye's step of depth.
fn on_sun(m: SunLevel, rel: vec3f) -> vec3f { return vec3f(dot(rel, m.right), dot(rel, m.up), dot(rel, m.towards)) / m.texel + vec3f(m.rest, m.depth); }
fn sun_tile(on: vec2f) -> vec2i { return vec2i(floor(on / f32(SUN_TILE))); }
fn in_window(off: vec2i) -> bool { return all(off >= vec2i(-SUN_WINDOW / 2)) && all(off < vec2i(SUN_WINDOW / 2)); }
fn in_table(tile: vec2i) -> vec2u { return vec2u(tile & vec2i(SUN_WINDOW - 1)); }
fn sun_entry(level: u32, tile: vec2i) -> u32 { let s = in_table(tile); return level * SUN_ENTRIES + s.y * u32(SUN_WINDOW) + s.x; }
// How many steps of depth a tile was drawn over where the eye is now.
fn steps_over(word: u32, now: u32) -> f32 { return f32(bitcast<i32>((((word >> 13u) & 255u) - now) << 24u) >> 24u); }

// The level whose texels are as wide as `grain` pixels, for a place at that distance, as a number that goes on evenly: the next whole one is taken.
fn sun_level(away: f32, m: SunLevel, focal: f32) -> f32 { return clamp(log2(max(away, 1e-3) * m.grain / (focal * SUN_FINEST)), 0.0, f32(SUN_LEVELS - 2u)); }

// Deep in the night of a whole world nothing needs to be asked: its own heart stands before the sun, and is wide enough for all of it. Not once somebody has dug a great hole.
const HEART = 6.29e6;                  // metres: no valley is so deep, by far
fn in_the_night(rel_middle: vec3f, sun: vec3f, greats: u32) -> bool {
    let along = dot(rel_middle, sun);
    return greats == 0u && along < 0.0 && length(rel_middle - sun * along) < HEART;
}
