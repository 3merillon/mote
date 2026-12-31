// A fixed grid in planet coordinates, recentered in whole probe steps.
// A layer has 36 cubed density samples and 16 cubed light samples. A
// density step ranges from 1/16 m to 65536 m. Use the integer origin
// even at the last centimetres, as the ground does.
// The finest grid used has distance / step < 32/2.75. Adding the
// snapped origin [0,2) puts all interpolating probes in [-6,7].
// The two cone tests reach another 3.1 density cells, so [-16,18]
// suffices for trilinear filtering. Leave a whole number of workgroups.
const SKY_DENSITY = 36u;
const SKY_PROBES = 16u;
const SKY_ZERO = 17;
const SKY_SCALES = 23u;
// Two more than any land needs: they take in half a world, for holes as large. Without one nobody fills them, and nobody may ask them.
fn sky_scales() -> u32 { return select(SKY_SCALES - 2u, SKY_SCALES, F.great_count > 0u); }
fn sky_step(i: u32) -> f32 { return f32(1u << i) * 0.0625; }
fn grid_shift(i: u32) -> vec3f {
    let edge = 32i << i;
    return vec3f(F.eye_at & vec3i(edge-1))*F.unit + F.eye_rest;
}

// Three elevations, staggered around local vertical. The basis belongs
// to the surface, independent of gaze and the time of day.
fn sky_frame(z: vec3f) -> mat3x3f {
    // Use one continuous rotation across the tree and both hemispheres.
    // Near the antipode the equivalent expression avoids cancellation.
    let xy2 = dot(z.xy,z.xy);
    if (z.z<0.0 && xy2<1e-16) { return mat3x3f(vec3f(1,0,0),vec3f(0,-1,0),z); }
    let a = select(-1.0/max(1.0+z.z,1e-8),(z.z-1.0)/max(xy2,1e-16),z.z<0.0);
    let b = z.x*z.y*a;
    return mat3x3f(vec3f(1.0+z.x*z.x*a,b,-z.x),vec3f(b,1.0+z.y*z.y*a,-z.y),z);
}
const CONES = array<vec3f,12>(
    vec3f(0.9934,0,0.115),vec3f(0,0.9934,0.115),vec3f(-0.9934,0,0.115),vec3f(0,-0.9934,0.115),
    vec3f(0.6278,0.6278,0.46),vec3f(-0.6278,0.6278,0.46),vec3f(-0.6278,-0.6278,0.46),vec3f(0.6278,-0.6278,0.46),
    vec3f(0.531,0.220,0.818),vec3f(-0.220,0.531,0.818),vec3f(-0.531,-0.220,0.818),vec3f(0.220,-0.531,0.818));
