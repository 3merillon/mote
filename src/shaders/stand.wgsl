// WHY: where trees stand, said once. The trees close by, the pictures of trees farther out and the colour of hills too far
// for either all ask here, so a wood keeps its edge from a hand's breadth to the horizon.
// `cell` is the width of what is drawn, in metres: waves finer than that leave their mean behind.
struct Stand { cover: f32, soil: f32, grove: f32, dry: f32, high: f32 }

fn wave_in(land: Spot, bits: u32, seed: u32, cell: f32) -> f32 {
    let keep = 1.0-smoothstep(0.25,1.0,cell/(f32(1u<<bits)*STEP));
    if (keep<=0.0) { return 0.0; }
    return keep*noise_in(land,bits,seed);
}

fn stand_at(land: Spot, up: vec3f, y: f32, cell: f32) -> Stand {
    let dry = arid_at(land);
    let c = climate_of(up,y,dry);
    var bare = region(up,SITE_BASALT);
    if (!MAPPED) { bare = max(max(region(up,SITE_TUNDRA),bare),snow_on(up,y)); }
    let soil = smoothstep(1.25,4.4,y)*trees_by(c);
    if (bare >= 1.0 || soil <= 0.0) { return Stand(0.0, soil, 0.0, dry, y); }
    let closed = closed_by(c,up);
    let grove = wave_in(land,15u,771u,cell)+0.56*wave_in(land,13u,772u,cell);
    // Open country between the woods, a few hundred metres to a few kilometres wide.
    let open = smoothstep(0.06,0.34,wave_in(land,20u,773u,cell)+0.55*wave_in(land,18u,774u,cell)+0.10*grove)*(1.0-closed);
    let cover = max((0.09+0.86*smoothstep(-0.31,0.35,grove))*(1.0-0.93*open),0.97*closed)*max(0.0,1.0-bare);
    return Stand(cover*soil,soil,grove,dry,y);
}

// 0 maple, 1 pine, 2 thorn: how many of the trees are pines, and which kind one of them is.
fn cold_at(s: Stand, up: vec3f) -> f32 {
    // On the real Earth: leaves in France at 12 degrees, mixed woods at 7, needles alone near 0.
    if (MAPPED) { return smoothstep(RULE_NEEDLES.x,RULE_NEEDLES.y,earth_climate(up).y-0.0065*max(0.0,s.high)-4.0*s.grove); }
    return smoothstep(0.30,0.78,poleward(up)+s.high*0.00023+0.22*s.grove);
}
fn tree_kind(s: Stand, up: vec3f, dice: f32) -> u32 {
    return select(u32(dice<cold_at(s,up)),2u,s.dry>0.38 && poleward(up)<0.48);
}

// How much of open land bushes cover, 0 to 1, as flora-sow.wgsl plants them.
fn scrub_at(land: Spot, cell: f32) -> f32 {
    return 0.16*smoothstep(0.02,0.36,wave_in(land,14u,915u,cell)+0.5*wave_in(land,11u,916u,cell)+0.10*smoothstep(4.0,24.0,cell));
}

// Meadows ripen in patches: added to how dry the grass is, on the blades and on the hills beyond them.
fn ripe_at(land: Spot, cell: f32) -> f32 {
    return 0.24*wave_in(land,16u,775u,cell)+0.30*wave_in(land,18u,776u,cell)+0.12*wave_in(land,13u,777u,cell);
}
