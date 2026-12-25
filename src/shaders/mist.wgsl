// WHY: what the two passes of the fog share: the record, and the square of land it is known for.
struct Mist {
    x : vec3f, half_ : f32,         // the map's axes, and half its edge in metres
    z : vec3f, amount : f32,        // how much fog there is at this hour, 0 to 1 and a little more
    up : vec3f, base : f32,         // the tops are kept from this height over the sea, metres: 16 bits are too few otherwise
    off : vec3f, fresh : f32,       // from the middle of the map to the eye, metres; 1: nothing kept is of any use
    drift : vec3f, row : u32,       // the way the wind has carried it, metres; the first row asked in this frame
    wet : u32,                      // 1: skip pixels whose ray begins below the wave on the lens
}
const MIST_SIDE = 256u;
