// WHY: what a brick may need that refine-plain.wgsl does not know. Whether it does shows only once its parent's surface and the wide waves are at hand, and those
// refine-plain.wgsl has first. So it asks here, and a brick that needs more it gives back: that goes into the queue of refine.wgsl, which runs after it and makes the brick anew.
// Both must answer for every weight that refine.wgsl would treat otherwise. A brick given back for nothing costs time; one kept wrongly no longer meets its neighbour.
//
// Most of that can be told beforehand, from the middle of the brick alone, and where it can (`more_around`), the brick goes to refine.wgsl at once: among rocks and on sand every one of them was made twice.
//
// Uses blocks.wgsl, pans.wgsl and gravel.wgsl. The bounds lie a little further out than those of `broken_there` and of `corner`, refine.wgsl: two programs may round one sum differently.

// Under deep soil nothing is broken and nothing lies loose (`soil_holds`, blocks.wgsl). If that is so at all eight corners it is so within: the land is reckoned between them, and `tilt`, how the parent's ground lies there, as well.
fn closed(relief: f32, dry: f32, tilt: f32) -> bool { return RULE.meadows >= 1.0 && relief < 0.41 && dry < -0.12 && tilt < HOLDS_TO - 0.02; }
// Before any weight is made, at each corner of the brick. `land`: mountains, and how rocky it is, the second from level `ROCK_SMOOTH` on only. `dry`: `arid_of`, field.wgsl.
fn more_at(level: u32, land: vec2f, dry: f32) -> bool {
    if (RULE.breaks > 0.0 && block_level(level) >= 0 && (land.x > LOW_FROM - 0.01 || (level >= ROCK_SMOOTH && land.y > 0.0))) { return true; }
    // Mud and sand lie on dry ground only: `flat_` and `sand` of `corner`, as long as they come to anything there.
    let sand = sand_from(dry);
    if (level >= CLAY_FROM && max(RULE.pans * pans_in(sand, land.x) - 0.09, sand * (1.0 - 0.8 * land.x) - 0.34) > 0.0) { return true; }
    return RULE.gravel > 0.0 && land.x > 0.04 && level >= GRAVEL_FROM && level <= GRAVEL_TO;
}
// The same before anything is known of the brick, by its middle. Wrong at the rim of what it asks for, and that costs time only: a brick sent on for nothing is made as well there, one kept for nothing is given back.
fn more_around(job: Job) -> bool {
    let s = Spot(middle_of(job), vec3f(0.0));
    let relief = relief_at(s);
    let dry = arid_of(s, vec2f(noise_in(s, 28u, 13u), noise_in(s, 24u, 14u)));
    if (closed(relief, dry, 0.0)) { return false; }
    // In a brick wider than half a wave of what makes ground rocky, 8 m, some of it is; in the next ones where their middle nearly is.
    let near = select(0.02, select(0.10, 0.20, job.level < 21u), job.level < ROCK_SMOOTH);
    let rock = select(noise_in(s, 12u, 91u) + 0.4 * noise_in(s, 11u, 92u) + 0.4 * (relief - 0.4) + 0.05 + near, 1.0, job.level < 20u);
    if (job.level < ROCK_SMOOTH && rock > 0.0 && RULE.breaks > 0.0 && block_level(job.level) >= 0) { return true; }
    return more_at(job.level, vec2f(relief, rock), dry);
}
// At a weight near the surface, below level `ROCK_SMOOTH`, where how rocky it is changes within a brick. `land` is known there.
fn more_here(level: u32, land: vec2f) -> bool { return RULE.breaks > 0.0 && block_level(level) >= 0 && land.y > 0.0; }
