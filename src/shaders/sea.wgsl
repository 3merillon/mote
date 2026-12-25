// WHY: one wave clock and local grid for the surface and the shore solver.
override FAST_HILIMIT: bool = true;
override FAST_WIND: bool = true;
override FAST_WAVENORM: bool = true;

struct Sea {
    grade : vec3f, stream : f32,
    fall : f32, rough : f32,
    west : vec3f, north : vec3f, reach : vec2f,
    radius : f32, height : f32, waves : f32, clarity : f32,
    reflection : f32, moving : u32, refraction : f32, glint : f32,
    tint : vec3f, swell : f32,
    damp : f32, wind : f32, clock : f32, caustics : f32,
    peak : f32, power : f32, shape : f32, foam : f32,
    across : vec3f, cell : f32,
    along : vec3f, dt : f32,
    offset : vec2f, scroll : vec2f, surf : f32, spray : f32, origin : vec2u,
    breakers : f32, port : f32, rim : f32, offshore : f32,
    streak_at : vec3i, rollers : f32,
    streak_rest : vec3f, stretch : f32,
    lagoon : f32, flecks : f32, kelp : f32, kelpRange : f32,
    silt : f32, bubbles : f32, lens : f32, current : f32,
    wake : vec3f, agitation : f32,
    patch_at : vec3f, feedback : f32,
    patch_x : vec3f, patch_z : vec3f, pools : u32,
    grid : vec4f, flow : vec4f,
    volume : vec4f,            // horizontal offset, top layer and local strength
    transport_step : vec4f,    // scroll in voxels, reset
    liquid_dt : f32, near_particles : u32, cull_spray : u32, solid_contact : u32,
}
// One column of water, located by its first solid bed. Negative seeds
// identify bare ground, which can still release sediment.
struct Column {
    bed : vec3f, seed : f32,
    drift : vec3f, stir : f32,
    crest : f32, air : f32,
}
struct Wave { vector : vec3f, phase : f32, amplitude : f32, omega : f32 }
@group(0) @binding(3) var<uniform> sea : Sea;

// Per-metre extinction along a ray in the water. Blue travels furthest.
// Use the same medium for everything in the bay, including suspended splats.
fn water_loss() -> vec3f {
    return mix(vec3f(0.33, 0.108, 0.071), vec3f(0.41, 0.132, 0.096), sea.lagoon) / sea.clarity;
}

// Diffuse light reaching a submerged surface from above.
fn downlight(below: f32) -> vec3f {
    return exp(-water_loss() * (0.54 * below));
}

// A scrolling window has exactly one writer per slot, including newly exposed cells.
fn slot_of(cell: vec2u, size: vec2u) -> u32 {
    let at = (cell + sea.origin) % size;
    return at.y * size.x + at.x;
}

fn approach(up: vec3f) -> vec3f {
    let travel = waves[0].vector + waves[1].vector + waves[2].vector;
    let flat = travel - up * dot(travel, up);
    return flat * inverseSqrt(max(0.001, dot(flat, flat)));
}

fn shallow(depth: f32, scale: f32) -> f32 {
    return 1.0 - smoothstep(0.52, 2.22, depth / max(0.7, min(scale, 1.1)));
}
