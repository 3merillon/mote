//! uses meadow
// WHY: a tapered splat follows a bent blade. Close enough to see the arc,
// three joined sections share their ends. Farther away one covers a bundle.
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage,read> tufts: array<Tuft>;
@group(0) @binding(2) var<storage,read> visible: array<u32>;
@group(0) @binding(4) var ground: texture_2d<f32>;

struct LeafTip {
    @builtin(position) p: vec4f,
    @location(0) colour: vec3f,
    @location(1) uv: vec3f,
}

@vertex
fn blade(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> LeafTip {
    let lod = vertex/8u;
    let count = LEAVES[lod];
    let key = visible[lod*CELLS_PER_PLOT+instance/count];
    let tuft = tufts[key];
    let index = instance%count;
    let seed = hash2(tuft.identity,index);
    let cluster = select(1.0,select(2.1,3.4,key>=PLOT*PLOT+BAND*BAND),key>=PLOT*PLOT);
    let a = unpack4x8unorm(seed);
    let b = unpack4x8unorm(hash(seed));
    let share = clamp(tuft.count-f32(index),0.0,1.0);
    if (share<=0.0) { return LeafTip(vec4f(2,2,2,1),vec3f(0),vec3f(0)); }

    let t = f32((vertex%8u)/2u)/select(1.0,3.0,lod==0u);
    let side = f32(vertex%2u)*2.0-1.0;
    let angle = 6.2831853*a.x;
    let fan = vec2f(cos(angle),sin(angle));
    let wetland = reed_cover(grass.altitude+dot(tuft.base,grass.up));
    let spike = index==0u && a.y>0.72-0.33*wetland;
    let root = tuft.base+grass_vector(vec3f(fan.x,dot(fan,tuft.slope),fan.y))*cluster*(0.025+0.126*sqrt(a.y));
    let reach = tuft.height*select(0.68+0.45*a.z,1.19+0.18*a.z,spike);
    let flutter = grass.wind*0.067*sin(5.0*grass.time+6.28*b.w);
    let lean = (1.0-wetland*0.69)*fan*(0.12+0.50*a.y*a.y+flutter)*select(1.0,0.26,spike)+tuft.bend*(0.77+0.42*b.x);
    let bow = grass_vector(vec3f(lean.x,0,lean.y));
    let straight = smoothstep(5.0,12.0,length(tuft.base));
    let curve = mix(t*(0.23+0.77*t),t,straight);
    let axis = grass.up*(1.0-0.69*tuft.pressed);
    let scale = reach*inverseSqrt(1.0+dot(lean,lean));
    let p = root+scale*(t*axis+curve*bow);
    let z = dot(p,F.ahead);
    let tangent = axis+bow*mix(0.23+1.54*t,1.0,straight);
    let centre = vec2f(dot(p,F.right),dot(p,F.up));
    let dir = vec2f(dot(tangent,F.right),dot(tangent,F.up))*z-centre*dot(tangent,F.ahead);
    let normal = vec2f(-dir.y,dir.x)/max(length(dir),0.00001);
    let bunch = pow(48.0/tuft.count,0.82);
    let leaf = (0.0031+0.0038*b.y)*(1.0-0.96*mix(t*t,t,straight));
    let reed = mix(0.0019,0.013,smoothstep(0.63,1.0,t));
    let plume = f32(spike)*(1.0-straight);
    let width = cluster*min(1.0,tuft.height*3.5)*mix(leaf,reed,plume)*bunch*share*(1.0+0.74*wetland);
    let shift = (axis_of(F)-0.5*vec2f(F.width,F.height))*vec2f(1,-1);
    let xy = 2.0*((centre+side*normal*width)*F.focal+shift*z)/vec2f(F.width,F.height);

    let straw = clamp(tuft.straw+0.35*(b.z-0.5)+0.11*t,0.0,1.0);
    let green = mix(vec3f(0.022,0.059,0.023),vec3f(0.135,0.225,0.071),t);
    var dye = mix(green,vec3f(0.52,0.363,0.125),straw*straw);
    dye = mix(dye,mix(vec3f(0.54,0.39,0.19),vec3f(0.23,0.086,0.03),wetland),plume*smoothstep(0.63,0.92,t));
    let incidence = dot(normalize(tangent),F.sun);
    let sheen = 1.0-0.46*incidence*incidence;
    let open = (0.12+0.88*mix(t*t,t,straight))*(0.71+0.52*b.x)*sheen;
    return LeafTip(vec4f(xy,z-0.045,z),dye*tuft.light*open,vec3f(side,t,plume));
}

@fragment
fn silk(blade_: LeafTip) -> @location(0) vec4f {
    let depth = F.deep*blade_.p.w;
    let soil = textureLoad(ground,vec2i(blade_.p.xy),0);
    if (soil.w>=depth) { discard; }
    // The seed head swells, then runs to a point. Small alternating
    // teeth break up the outline at arm's length.
    let t = blade_.uv.y;
    let edge = abs(blade_.uv.x);
    if (blade_.uv.z>0.0 && t>0.66) {
        let barb = 0.13*cos(173.0*t+2.7*blade_.uv.x);
        let outline = (1.0-smoothstep(0.88,1.0,t))*(0.84+barb);
        if (edge>mix(1.0,outline,blade_.uv.z)) { discard; }
    }
    let rib = 1.0-0.19*edge+0.13*blade_.uv.x+0.11*exp(-60.0*edge*edge);
    let grain = 1.0+blade_.uv.z*smoothstep(0.72,0.87,t)*0.16*sin(171.0*t-3.7*edge);
    // When a bundle covers less than a pixel its shadowed root and
    // sunlit tip merge with the turf. Keep blades against the sky.
    let far = smoothstep(34.0,138.0,1.0/blade_.p.w);
    let coverage = smoothstep(0.62,0.98,soil.w/depth);
    let colour = mix(blade_.colour*rib*grain,soil.rgb,0.84*far*coverage);
    return vec4f(colour,select(depth,-depth,grass.moving!=0u));
}

// One soft splat for the light intercepted by a tuft. Project the tip
// along the sun onto the local slope. Test the actual ground in that
// footprint so the shadow cannot cross a skyline or climb a boulder.
struct Shade {
    @builtin(position) p: vec4f,
    @location(0) @interpolate(flat) base: vec3f,
    @location(1) @interpolate(flat) axis: vec3f,
    @location(2) @interpolate(flat) strength: vec2f,
}

@vertex
fn shadow(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Shade {
    let tuft = tufts[visible[3u*CELLS_PER_PLOT+instance]];
    let sun = grass_local(F.sun);
    let height = tuft.height*(1.0-0.7*tuft.pressed);
    let projected = tuft.bend - sun.xz/max(0.36,sun.y-dot(sun.xz,tuft.slope));
    let path = projected*(0.57*height*inverseSqrt(1.0+dot(tuft.bend,tuft.bend)));
    let axis = grass_vector(vec3f(path.x,dot(path,tuft.slope),path.y));
    let centre = tuft.base+0.06*grass.up+0.5*axis;
    let radius = 0.37+0.5*length(axis);
    let corner = 2.0*vec2f(vec2u(vertex&1u,vertex>>1u))-1.0;
    let along = dot(centre,F.ahead);
    if (along < -radius) { return Shade(vec4f(2,2,2,1),vec3f(0),vec3f(0),vec2f(0)); }
    let z = max(0.06,along);
    let at = vec2f(dot(centre,F.right),dot(centre,F.up));
    let shift = (axis_of(F)-0.5*vec2f(F.width,F.height))*vec2f(1,-1);
    let xy = 2.0*((at+radius*corner)*F.focal/z+shift)/vec2f(F.width,F.height);
    let strength = smoothstep(0.0,0.42,tuft.height)*(1.0-smoothstep(22.0,36.0,length(tuft.base)));
    return Shade(vec4f(xy,1,1),tuft.base+0.06*grass.up,axis,vec2f(strength,min(1.0,tuft.sun)));
}

@fragment
fn contact(s: Shade) -> @location(0) vec4f {
    let near = textureLoad(ground,vec2i(s.p.xy),0).w;
    let pixel = (s.p.xy-axis_of(F))/F.focal;
    let delta = (F.ahead+pixel.x*F.right-pixel.y*F.up)*(F.deep/max(near,1e-6))-s.base;
    let t = clamp(dot(s.axis,delta)/max(0.0001,dot(s.axis,s.axis)),0.0,1.0);
    let d = delta-s.axis*t;
    let shadow_ = 0.27*s.strength.y*(1.0-0.68*t)*exp(-41.0*dot(d,d));
    let occlusion = 0.36*exp(-36.0*dot(delta,delta));
    return vec4f(0,0,0,s.strength.x*(shadow_+occlusion));
}
