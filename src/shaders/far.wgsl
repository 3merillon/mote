// WHY: past a kilometre a tree is some twenty pixels high, and a hundred leaves and boughs for it are wasted. From there each
// of the same trees, in the same place, is one splat that wears a small picture of itself. Farther out still, where trees
// are a few pixels high, fewer are drawn and each is wider, so the wood stays as closed as it was.
struct FarTree {
    root: vec3f, size: f32,
    sun: vec2u,             // light of the sun and what of the tree has come in, in halves
    sky: vec2u,             // light of the sky and its tint
    look: u32,              // which tree, and its part of the dither
    wide: f32,
}
const PATCH = 8u;           // trees along the edge of a block: they are looked for a block at a time
const FIELD = 256u;         // blocks along the edge of the field, 80 m each: just over 10 km to every side
const ALL_FROM = 2400.0;    // metres: up to here every tree is drawn
const WIDEST = 2.5;
const MOST_FAR = 196608u;
const ANGLES = 4u;          // each tree has its picture from this many heights
const ANGLE = array(0.0,0.36,0.72,0.96);    // sines of them
fn far_share(d: f32) -> f32 { return pow(min(1.0,ALL_FROM/max(d,1.0)),1.5); }
