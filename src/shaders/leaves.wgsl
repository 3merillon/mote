// WHY: a crown drawn leaf by leaf and the small picture of it farther out must have the same colour in the same light.
fn crown_middle(kind: u32) -> f32 { return select(7.35,9.0,kind==1u); }

fn leaf_dye(kind: u32, tint: f32, place: f32, red: f32) -> vec3f {
    let green = mix(vec3f(0.037,0.074,0.025),vec3f(0.119,0.163,0.042),tint);
    var dye = select(green,mix(vec3f(0.021,0.053,0.032),vec3f(0.081,0.131,0.045),tint),kind==1u);
    if (kind==2u) { dye = mix(green,vec3f(0.192,0.19,0.047),0.39); }
    if (kind==0u) {
        let autumn = smoothstep(0.29,0.82,wood.autumn+0.51*(tint-0.53)+0.17*(place-0.5));
        let amber = mix(vec3f(0.24,0.018,0.009),vec3f(0.54,0.119,0.023),clamp(0.74*tint+0.53*red-0.13,0.0,1.0));
        dye = mix(dye,amber,autumn);
    }
    return dye;
}

// Light that has come through a leaf has the leaf's own colour twice over: what little blue there was is gone, and green turns to yellow.
fn leaf_through(dye: vec3f) -> vec3f {
    let most = max(max(dye.r,dye.g),max(dye.b,0.001));
    return dye*pow(dye/most,vec3f(0.55))*vec3f(1.30,1.16,0.70);
}

// `p` is the place on the crown, from the root, and `own` three numbers of the leaf's own: how it is turned. Far off, where
// a pixel holds many, they are 0.5 and the sheen is the mean of them all.
fn leaf_colour(kind: u32, dye: vec3f, p: vec3f, size: f32, ray: vec3f, away: f32, sky: vec3f, sun: vec3f, own: vec3f) -> vec3f {
    let centre = crown_middle(kind);
    let outer = normalize(p-wood.up*(size*centre));
    let ahead = clamp(dot(ray,F.sun),0.0,1.0);
    let open = 0.40+0.60*smoothstep(centre-4.0,centre+2.4,dot(p,wood.up)/size);
    let facing = max(0.0,dot(F.sun,outer)*0.68+0.32);
    // Coarse sprays bake in some of the shadow of their neighbours.
    let bare = mix(1.0,0.72,smoothstep(38.0,70.0,away));
    // Leaves let through nearly as much as they throw back, most of it straight on. Needles are too thick.
    let glow = select(1.0,0.45,kind==1u)*wood.glow*(0.05+0.13*ahead*ahead+0.24*pow(ahead,6.0));
    // Wax on the upper side: a little of the sky, and of the sun where the leaf happens to lie right.
    let near_ = 1.0-smoothstep(12.0,45.0,away);
    let face = normalize(0.7*outer+0.8*wood.up+1.5*near_*(own-0.5));
    let mirror = pow(clamp(dot(face,normalize(F.sun-ray)),0.0,1.0),mix(4.0,26.0,near_))*mix(0.018,0.13,near_);
    let sheen = select(1.0,0.4,kind==1u)*wood.sheen*(0.016*sky*open*(1.0+0.6*dot(face,wood.up))+sun*mirror);
    return dye*(sky*open+sun*bare*(0.040+0.25*facing))+leaf_through(dye)*sun*(bare*glow)+sheen;
}
