// WHY: fresh snow sparkles on sunlit ground. Each facet belongs to the splat, so it stays put as the eye moves.

// Snow near by is crystals, and now and then the flat of one throws the sun right into the eye. Each splat has one facet of its own, so a glint lies as fast in the world as the splat does, and
// goes out as the eye walks past it, not as the picture is smoothed. Most are faint and a few are bright: all of one strength they were specks of dust. What all of them add is taken off again, so snow is
// as light with them as without. Further away than some twenty metres there are so many in a pixel that they are its colour.
const GLINT_WIDE = vec2f(0.9990, 0.9945);       // the cosines from facet to mirror, from where it is whole to where it is gone: 3 and 6 degrees
const GLINT_MEAN = 0.00055;                     // the share of all splats, so weighed, times the mean of their strengths
const GLINT_LIGHT = 14.0;                       // the brightest, times what white snow throws back
fn glints(splat: u32, n: vec3f, view: vec3f, pixel: f32) -> f32 {
    let near_by = smoothstep(0.030, 0.006, pixel);
    if (near_by <= 0.0) { return 0.0; }
    let a = hash(splat);
    let b = hash(a);
    // They lie every way, though more of them flat than on edge.
    let z = 2.0 * unit(a) - 1.0;
    let turn = 6.2831853 * unit(b);
    let facet = normalize(vec3f(sqrt(max(1.0 - z * z, 0.0)) * vec2f(cos(turn), sin(turn)), z) + 0.35 * n);
    let shines = smoothstep(GLINT_WIDE.y, GLINT_WIDE.x, abs(dot(facet, normalize(F.sun - view))));
    let strong = unit(hash(b));
    let faint = strong * strong;
    return near_by * F.snow_glints * GLINT_LIGHT * (shines * faint * faint * strong - GLINT_MEAN);
}
