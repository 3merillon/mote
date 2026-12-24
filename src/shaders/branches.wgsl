//! uses woodland
// WHY: integrate the loaded boughs near the player. One writer per joint,
// indexed by its permanent cell. Skipped frames and changed cells reset it.
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage,read> trees: array<Tree>;
@group(0) @binding(2) var<storage,read> offsets: array<vec4u>;
@group(0) @binding(4) var<storage,read> levers: array<Lever>;
@group(0) @binding(5) var<storage,read_write> springs: array<Spring>;
@group(0) @binding(6) var<storage,read_write> answers: array<vec4f>;

fn move_branch(key: u32, index: u32) {
    let tree = trees[key];
    if (tree.size<=0.0 || dot(tree.root,tree.root)>22.0*22.0) { return; }
    let pine = tree.model/4u==1u;
    if (index>=select(9u,HINGES,pine)) { return; }
    let span = offsets[tree.model*3u];
    let id = span.z+span.w+index;
    let lever = levers[id];
    let pivot = bend(tree,lever.a.xyz);
    let tip = bend(tree,lever.b.xyz);
    let arm = tip-pivot;
    let len = max(0.01,length(arm));
    let cell = wood.cell+vec2u(key%GROVE,key/GROVE)-GROVE/2u;
    let seed = hash2(cell.x,cell.y^wood.seed);
    let slot = slot_for(key)+index;
    var s = springs[slot];
    if (s.seed!=seed || s.frame+1u!=wood.frame) {
        s = Spring(vec3f(0),seed,vec3f(0),0u,pivot,1.0/len);
    }
    s.frame = wood.frame;
    s.pivot = pivot;
    s.reach = 1.0/len;
    let direction = arm/len;
    let stiff = clamp(lever.a.w*tree.size/len*17.0,0.12,1.0);
    let frequency = 5.0+6.0*stiff+2.0/max(0.8,len);
    let gust = breeze()*(tree.sway+0.056*wood.wind*sin(wood.time*2.1+f32(index)*1.77));
    let wind = (gust-direction*dot(direction,gust))*(0.13*len*(1.2-stiff));
    // Load the bough where the body touches the curved wood. Take the
    // deepest contact only, so adding bends does not increase stiffness.
    var pressure = vec3f(0);
    if (length(pivot)<len+wood.body+3.0) {
        let end = u32(levers[id+1u].b.w);
        for (var j=u32(lever.b.w); j<end; j++) {
            let part = levers[j];
            let a = bend(tree,part.a.xyz);
            let d = bend(tree,part.b.xyz)-a;
            let flat = d-wood.up*dot(d,wood.up);
            let t = clamp(-dot(a,flat)/max(1e-8,dot(flat,flat)),0.0,1.0);
            let body = -wood.up*clamp(-dot(a+d*t,wood.up),0.0,wood.body);
            let v = clamp(dot(body-a,d)/max(1e-8,dot(d,d)),0.0,1.0);
            let point = a+v*d;
            let u = min(1.0,length(point-pivot)/len);
            let delta = point+s.shift*u*u-body;
            let distance_ = length(delta);
            let normal = delta/max(0.001,distance_);
            let radius = mix(part.a.w,part.b.w,v)*tree.size;
            let load = max(0.0,0.29+radius+0.38*u*u-distance_);
            let force = (normal-direction*dot(normal,direction))*load*u;
            if (dot(force,force)>dot(pressure,pressure)) { pressure = force; }
        }
    }
    let dt = wood.dt/4.0;
    for (var i=0u;i<4u;i++) {
        let accel = (wind-s.shift)*frequency*frequency - s.velocity*(0.63*frequency) + pressure*215.0;
        s.velocity += dt*accel;
        s.shift += dt*s.velocity;
        s.shift *= min(1.0,0.42*len/max(0.001,length(s.shift)));
    }
    springs[slot] = s;
}

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) id: vec3u,@builtin(local_invocation_index) i: u32) {
    let xy = id.xy+GROVE/2u-RING/2u;
    let key = xy.x+xy.y*GROVE;
    move_branch(key,i);
    if (i+64u<HINGES) { move_branch(key,i+64u); }
}

// Return the actual taper under each probe, so the walker can sweep the
// remaining motion against it while the next set of answers is in flight.
@compute @workgroup_size(64)
fn trunks(@builtin(global_invocation_id) id: vec3u) {
    if (id.x>=39u) { return; }
    let t = 0.8*pow(f32(id.x)/38.0,1.5);
    let p = t*(F.course*(F.arc*length(F.middle))-F.down*F.rise);
    // Interleave the head, waist and feet. Picking just the nearest end
    // of a leaning stem can leave the middle of the body inside a bend.
    let point = p+F.down*(wood.body*0.5*f32(id.x%3u));
    let dx = cross(wood.dz,wood.up);
    let dz = cross(wood.up,wood.dx);
    let shift = vec2i(floor(wood.rest+vec2f(dot(p,dx)/dot(wood.dx,dx),dot(p,dz)/dot(wood.dz,dz))));
    var closest = 4.0;
    var result: Lever;
    if (length(p)<72.0 && all(abs(shift)<=vec2i(11))) {
        for (var i=0;i<9;i++) {
            let cell = vec2u(shift+vec2i(i%3-1,i/3-1)+i32(GROVE/2u));
            let tree = trees[cell.x+cell.y*GROVE];
            if (tree.size<=0.0) { continue; }
            let span = offsets[tree.model*3u];
            for (var j=0u;j<span.w;j++) {
                let part = levers[span.z+j];
                let a = bend(tree,part.a.xyz);
                let b = bend(tree,part.b.xyz);
                let d = b-a;
                let f = clamp(dot(point-a,d)/max(1e-6,dot(d,d)),0.0,1.0);
                let dist = length(a+f*d-point)-tree.size*mix(part.a.w,part.b.w,f);
                if (dist<closest) {
                    closest = dist;
                    result = Lever(vec4f(a,part.a.w*tree.size),vec4f(b,part.b.w*tree.size));
                }
            }
        }
    }
    answers[64u+2u*id.x]=result.a;
    answers[65u+2u*id.x]=result.b;
}
