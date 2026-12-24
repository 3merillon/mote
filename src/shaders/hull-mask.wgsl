// WHY: the cut and the depth draw must agree on which triangles a solid
// neighbour hides. A single word holds the page, cube and three face flags.

// A cube can be left out if another solid cube hides each of its three front faces.
// Shift the 4 x 4 x 4 mask one step towards the back along each axis. A shift must
// stop at the end of a row or a layer. The two words meet halfway along z.
fn neighbours(solid: vec2u, centre: vec3f) -> array<vec2u, 3> {
    let x = select((solid << vec2u(1u)) & vec2u(0xeeeeeeeeu), (solid >> vec2u(1u)) & vec2u(0x77777777u), centre.x < 0.0);
    let y = select((solid << vec2u(4u)) & vec2u(0xfff0fff0u), (solid >> vec2u(4u)) & vec2u(0x0fff0fffu), centre.y < 0.0);
    let z = select((solid << vec2u(16u)) | vec2u(0u, solid.x >> 16u),
                   (solid >> vec2u(16u)) | vec2u(solid.y << 16u, 0u), centre.z < 0.0);
    return array<vec2u, 3>(x, y, z);
}

fn exposed(mask: vec2u, hidden: array<vec2u, 3>) -> vec2u {
    return mask & ~(hidden[0] & hidden[1] & hidden[2]);
}

// As in 3merillon/mote #5, join only complete octants. Each half holds
// two z layers. Reduce pairs in x, y and z onto the eight low corners.
fn full_octants(mask: vec2u) -> vec2u {
    let rows = mask & (mask >> vec2u(1u));
    let squares = rows & (rows >> vec2u(4u));
    return squares & (squares >> vec2u(16u)) & vec2u(0x505u);
}

// At most 65,535 groups of 64 pages fit in one dispatch. Bit 22 marks
// an octant at its even low corner, or the whole brick at code 1.
const JOINED = 1u << 22u;
const WHOLE_BRICK = JOINED | (1u << 23u);

fn hull_entry(page: u32, block: u32, hidden: array<vec2u, 3>) -> u32 {
    let half_ = block >> 5u;
    let sides = vec3u(hidden[0][half_], hidden[1][half_], hidden[2][half_]);
    let faces = (sides >> vec3u(block & 31u)) & vec3u(1u);
    let omit = faces.x | (faces.y << 1u) | (faces.z << 2u);
    return page | (block << 23u) | (omit << 29u);
}

fn hull_corner(entry: u32, v: u32) -> u32 {
    let hidden = entry >> 29u;
    // Relative to the nearest corner, bits 0, 1, 2 cross the cube in x, y, z.
    // Two triangles each for z, x and y, with one flat triangle (0,6,0) for the turn.
    // Fold each hidden face onto its shared edge. The two end faces lose
    // their outer pair of corners. The middle face loses just its tip (6).
    // The remaining triangles keep their exact edges, diagonals and winding.
    // Bits packed 3 per corner: (3, 1, 2, 0, 6, 0, 4, 1, 5) = 0x0530608bu.
    var corner_bits = (0x0530608bu >> (v * 3u)) & 7u;
    if ((hidden & 4u) != 0u && v < 2u) { corner_bits = 2u; }
    if ((hidden & 1u) != 0u && v == 4u) { corner_bits = 0u; }
    if ((hidden & 2u) != 0u && v > 6u) { corner_bits = 4u; }
    return corner_bits;
}
