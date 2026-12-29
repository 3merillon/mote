// WHY: what rain does to the look of ground. Light that comes back out of a wet surface meets the film of water from below, and part of it is thrown back at
// the ground, which takes its share once more: so wet ground is darker and stronger in colour, most of all what is neither black nor white. After Lekner and
// Dorf, "Why some things are darker when wet" (1988). And the film is smooth, so it shines. Snow is not wetted here: it would melt.
// `F.wet`: how wet the open ground is, 0 to 1 (src/world/weather.ts).

const THROWN_BACK = 0.55;       // of the light that comes from below, for a surface that is wet through

fn wet_colour(colour: vec3f, wet: f32) -> vec3f {
    let back = THROWN_BACK * wet;
    return colour * (1.0 - back) / (1.0 - back * colour);
}

// No smoother than this: the film follows every grain. At 0.62 the sky it mirrored gave back, along the ground, all that the wet colour had taken away.
fn wet_rough(rough: f32, wet: f32) -> f32 { return min(rough, mix(rough, 0.74, 0.7 * wet)); }

// How much of the rain comes to a place: little under an overhang, less on a steep face. `sky`: the share of the sky it sees.
fn rained_on(n: vec3f, up: vec3f, sky: f32) -> f32 { return F.wet * smoothstep(0.04, 0.3, sky) * mix(0.55, 1.0, smoothstep(-0.1, 0.6, dot(n, up))); }
