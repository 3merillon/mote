// WHY: what grows on a hill too far away to draw it plant by plant. The ground takes on the colour of the wood that stands on it,
// by the rule the trees themselves follow (stand.wgsl): a little where trees are drawn, whose crowns shade the ground
// between them, and all of it where they are too small to draw. `cell` is the width of a splat there, metres.
const WOOD_FROM = 650.0;
const SCRUB_FROM = 260.0;

fn ripe_from(rel: vec3f, away: f32, cell: f32) -> f32 {
    let near_ = smoothstep(9.0,48.0,away);
    if (!EARTHLIKE || near_<=0.0) { return 0.0; }
    return near_*ripe_at(Spot(F.eye_at,F.eye_rest+rel),cell);
}

fn wooded(colour: vec3f, rel: vec3f, n: vec3f, cell: f32) -> vec3f {
    let away = length(rel);
    if (!EARTHLIKE || away<=SCRUB_FROM) { return colour; }
    let up = normalize(rel-F.middle);
    let slope = smoothstep(0.66,0.80,dot(n,up));
    if (slope<=0.0) { return colour; }
    let land = Spot(F.eye_at,F.eye_rest+rel);
    let y = altitude(land)-lake_level(up);
    if (y<=1.25 || y>2850.0) { return colour; }
    let sed = 1.0-smoothstep(0.08,0.62,sediment(up,y));
    if (sed<=0.0) { return colour; }
    // Trees stand up: the flatter one looks across them, the more ground each hides. So do bushes.
    let slant = max(0.05,-dot(rel,up)/away);
    let across = sqrt(1.0-slant*slant)/slant;
    // Bushes thin out from here on, a quarter left in each ring (flora-sow.wgsl): the ground takes on what is gone.
    let dry = arid_at(land);
    let brush = F.woods.w*scrub_at(land,cell)*slope*sed*(1.0-smoothstep(0.80,0.98,dry))*smoothstep(SCRUB_FROM,1100.0,away);
    let bushy = mix(colour,vec3f(0.058,0.063,0.027),1.0-exp(-brush*(0.6+0.35*min(6.0,across))));
    if (away<=WOOD_FROM) { return bushy; }
    let s = stand_at(land,up,y,cell);
    let cover = min(1.0,F.woods.x*s.cover)*slope*sed;
    if (cover<=0.0) { return bushy; }
    // The mean of the crowns with the dark between them, as bright under the same sun as the trees that are drawn.
    let cold = cold_at(s,up);
    let maple = mix(vec3f(0.036,0.055,0.016),vec3f(0.150,0.040,0.012),smoothstep(0.29,0.82,F.woods.y));
    var wood = mix(maple,vec3f(0.024,0.043,0.018),cold);
    if (MAPPED) { wood = mix(wood,vec3f(0.031,0.052,0.018),closed_by(climate_of(up,y,s.dry),up)); }
    if (s.dry>0.38 && poleward(up)<0.48) { wood = vec3f(0.130,0.115,0.034); }
    let hidden = 1.0-exp(-cover*(0.8+0.55*min(12.0,across)));
    // Where the trees themselves are drawn only what they leave free is seen, and it lies in their shade. The colour has come in
    // whole before the last of them go (far-plant.wgsl), or bare green would show between those and end in a line.
    let alone = smoothstep(0.10,0.45,away/F.woods.z);
    return mix(bushy,wood,mix(0.45*cover*smoothstep(WOOD_FROM,2400.0,away),hidden,alone));
}
