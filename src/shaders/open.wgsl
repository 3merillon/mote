// WHY: what the open sea is made of. Out where the bottom is too deep to feel, waves of every length and heading cross each other,
// and no few of them say what it looks like. So a whole spectrum is summed by Fourier transform on squares that repeat, four of them,
// each for its own span of lengths: the largest carries the swell, the smallest a hand's breadth. This file is the record the host
// fills, the sizes, and where a place lies on the squares. The waves are made by open-wave.wgsl, open-foam.wgsl and open-lay.wgsl,
// the depth of the water by open-depth.wgsl, and drawn by open-draw.wgsl.

const OPEN_SIDE = 256u;         // places along a square's edge
const OPEN_SQUARES = 4u;
const OPEN_ROUND = 4096.0;      // seconds after which the sea begins again. Every wave turns a whole number of times in it
const NEAR_HALF = 512.0;        // metres from the middle of each depth map to its rim
const FAR_HALF = 8192.0;

struct Open {
    x : vec3f, amount : f32,            // along the wind, level at the eye. How much of the open sea there is at all
    y : vec3f, peak : f32,              // across it. No crest is higher and no trough deeper, metres
    size : vec4f,                       // metres along the edge of each square
    at_x : vec4f, at_y : vec4f,         // where the eye stands on each, in edges
    longest : vec4f, shortest : vec4f,  // the wavelengths each square is for
    gain : vec4f,                       // times the height of its waves
    wind : f32, fetch : f32,            // metres a second, and the metres of water it has blown over
    swell : f32, swell_length : f32,    // significant height and wavelength of the waves that come from far away
    turn : f32,                         // their heading against the wind's
    chop : f32,                         // how far crests are pinched. 0: rounded, 1: as water does
    beat : u32,                         // the clock, in 2^32 parts of OPEN_ROUND
    dt : f32,                           // seconds since the last frame
    folds : vec4f,                      // how far the surface must be squeezed before it turns white, on each square
    whiten : vec4f,                     // and how fast it does then, per second
    last : f32,                         // seconds until that has faded
    fine : f32,                         // variance of the slope of waves too short for the smallest square
    all_ : f32,                         // and of all of them
    height : f32, radius : f32,         // the eye over the water, and the water over the world's middle
    row : u32, fresh : u32,             // which rows of the depth maps are asked in this frame
    map_x : vec3f, map_y : vec3f,       // the depth maps' axes, and from their middles to the eye
    near_off : vec2f, far_off : vec2f,
    shoal : f32, deep : f32,            // the depths between which shore waves give way to these
}

// Where a place lies on square i, in edges. A texel's middle is the place its number says.
fn open_uv(p: vec2f, i: u32, o: Open) -> vec2f {
    return vec2f(o.at_x[i], o.at_y[i]) + p / o.size[i] + 0.5 / f32(OPEN_SIDE);
}
