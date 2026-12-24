// WHY: both the fine shore contact grid and the scrolling pressure
// volume must place rock, edited sand and large fragments alike.
fn solid_at(p: vec3f, reach: f32) -> vec4f {
    let edit = sand_at(p);
    let at = p-F.tread_up*edit.x;
    let leaf = leaf_at(at);
    if (leaf.source==NONE) { return vec4f(0,0,0,8); }
    let cell = leaf.edge/16.0;
    let b = chipped_field(at,coarse(leaf,at),cell);
    // First order distance near the zero crossing. Account for the shear
    // from displaced sand before normalising the derivative.
    let slope = tread_slope(F,b.xyz,edit);
    let scale = max(0.25,length(slope));
    var gap = vec4f(slope/scale,clamp(b.w*cell/scale,-reach,reach));
    if (F.destroyed>0u) { gap = rubble_gap(p,gap); }
    return gap;
}
