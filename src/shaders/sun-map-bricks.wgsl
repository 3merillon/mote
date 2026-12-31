// WHY: which bricks stand for the ground on which level of the sun's view. Whoever uses this file declares `nodes`, `pages` and `levels`.
//
// Where a brick's splats are a texel apart or a little less it is drawn, whether it has split or not, and those below it are not. Where the ground has not split so far, the finest there is stands in. So what a level shows
// hangs on the size of its texels and on nothing else as long as the ground is fine enough, and nothing must be drawn anew because the eye comes closer.

// Is it part of the ground in the picture, or of what that was split from?
fn stands(index: u32) -> bool {
    if ((nodes[index].state & BUILT) == 0u || (nodes[index].spare & PENDING) != 0u) { return false; }
    let parent = nodes[index].parent;
    return parent == NONE || (nodes[parent].state & OPEN) != 0u;
}
// The first level whose texels are as wide as a brick's cells. It may lie beyond the last there is: the largest bricks of all are only drawn where they have not split. It goes by the cells and not by `spacing`: a brick with
// more cells in its walls than it has room for says there that its splats lie further apart. By that it would go one level up when it has split, and on its own level a hole would be left with the sun in it.
fn own_level(index: u32) -> i32 { return max(i32(ceil(log2(cell_size(nodes[index].level) / SUN_FINEST) - 0.01)), 0); }

// Has it something that its parent knows nothing of? A shape begins at the first level whose cells are small enough for it, and above that it is not there at all. But the sun still sees a rock that is only a texel or two
// across, and the shadow far behind it, which is as broad as the sun's disc makes it, is looked up on those levels. So there such a brick is drawn as well, on so many levels as it takes to make the rock too small to matter.
const SMALLER = 3;
fn begins(index: u32) -> bool {
    let parent = nodes[index].parent;
    return (nodes[index].state & BEGUN) != 0u || (parent != NONE && pages[parent].count == 0u);
}

// The tiles that a ball touches on a level, from the one the eye is in: x and y of the first and of the last.
fn tiles_under(m: SunLevel, rel: vec3f, reach: f32) -> vec4i {
    let on = on_sun(m, rel);
    let r = reach / m.texel;
    if (on.z - r > SUN_TOP + SUN_STEP || on.z + r < -4096.0 - SUN_STEP) { return vec4i(0, 0, -1, -1); }
    let far = f32(SUN_TILE * SUN_WINDOW);
    let lo = sun_tile(clamp(on.xy - r - f32(SUN_RIM), vec2f(-far), vec2f(far)));
    let hi = sun_tile(clamp(on.xy + r + f32(SUN_RIM), vec2f(-far), vec2f(far)));
    return vec4i(max(lo, vec2i(-SUN_WINDOW / 2)), min(hi, vec2i(SUN_WINDOW / 2 - 1)));
}
