//! uses field forest stored sand shard
// WHY: split a cap into six chips or a boulder into twelve blocks. Integrate translation
// and rotation together. A corner striking the ground imparts torque.
@group(0) @binding(3) var<storage,read_write> pieces: array<Shard>;
var<workgroup> positions: array<vec4f,96>;
var<workgroup> velocities: array<vec3f,96>;

fn release_piece(i: u32) -> Shard {
    var cut = cut_at(F,i/6u);
    cut.w=abs(cut.w);
    let axis = cut_axis(F,i/6u).xyz;
    let basis = beside(axis);
    let j = i%6u;
    let b = basis*rim_point(j,cut);
    let c = basis*rim_point(j+1u,cut);
    let d = -axis*0.55*cut.w;
    // The star of cracks rarely meets in the middle of the cap.
    let a = basis*vec2f(sin(cut.x*81.0),cos(cut.z*46.0))*(cut.w*0.19);
    let centre = 0.25*(a+b+c+d);
    let seed = hash2(i,bitcast<u32>(cut.z));
    var s = Shard();
    s.centre = cut.xyz+bank_local(centre+axis*0.018);
    s.radius = cut.w*0.25;
    s.bevel = vec4f(0.08)+0.31*unpack4x8unorm(hash(seed+8u));
    s.a = a-centre;
    s.b = b-centre;
    s.c = c-centre;
    s.d = d-centre;
    let outward = normalize(b+c);
    s.speed = axis*(0.62+unit(seed)*0.74)+outward*(0.64+0.59*unit(hash(seed)))+BANK_UP*0.73;
    s.spin = cross(axis,outward)*(5.0+unit(hash(seed+1u))*13.0);
    return s;
}

// A heavy core, five shoulders and six loose pieces from the crown.
// The impact splits the crown faster than the partly buried core.
// The layers separate at different speeds, with heavier pieces carrying
// more momentum through subsequent contacts.
fn split_body(i:u32) -> Shard {
    let id=(i-48u)/12u;
    let rock=boulder(F,id);
    let a=major(F,id);
    let b=minor(F,id);
    let up=normalize(cross(a.xyz,b.xyz));
    let seed=hash2(i,bitcast<u32>(rock.x));
    let core=i%12u==0u;
    let top=i%12u>=6u;
    let angle=(f32(i%6u)+select(0.0,0.5,top)+unit(seed)*0.26)*select(1.25663706,1.04719755,top);
    let arm=a.xyz*cos(angle)+b.xyz*sin(angle);
    let outward=normalize(arm);
    let side=normalize(cross(up,outward));
    let extent=min(length(a.xyz),length(b.xyz));
    let r=extent*select(mix(0.218,0.346,unit(hash(seed)))*select(1.0,0.72,top),0.398,core);
    let y=up*a.w*select(0.32,0.82,top);
    var s=Shard();
    let reach=select(select(0.71,0.43,top)+0.093*(unit(seed)-0.5),0.0,core);
    s.centre=rock.xyz+bank_local(arm*reach+y);
    s.radius=r;
    let shape=unpack4x8unorm(hash(seed+4u));
    let x=r*outward*(0.89+shape.x*0.48);
    let z=r*side*(0.74+shape.y*0.64);
    let h=r*up*(0.65+shape.z*0.53);
    // Shearing the block gives the exposed faces different slopes.
    // Opposite displacements keep the centre of mass near the middle.
    let shear=z*(shape.w-0.5)*0.65+x*(unit(hash(seed+2u))-0.5)*0.62;
    s.a=x+z+h+shear;
    s.b=x-z-h-shear;
    s.c=-x+z-h-shear;
    s.d=-x-z+h+shear;
    s.bevel=vec4f(0.26)+unpack4x8unorm(hash(seed+37u))*0.22;
    let impulse=clamp(0.56/sqrt(r),0.52,2.1)*select(select(0.48,1.0,top),0.08,core);
    s.speed=(outward*(0.34+unit(hash(seed+1u)))+side*(shape.w-0.5)+up*unit(seed))*impulse;
    s.spin=(side+outward*(unit(seed)-0.5))*impulse*3.0;
    return s;
}

fn rotate_arm(v: vec3f, unit_axis: vec3f, sn: f32, cs: f32) -> vec3f {
    return v*cs+cross(unit_axis,v)*sn+unit_axis*dot(unit_axis,v)*(1.0-cs);
}

fn ground_gap(p: vec3f) -> vec4f {
    let track = sand_at(p);
    let base = p-BANK_UP*track.x;
    // The detailed field still contains the parent while its family
    // retires. Use the last clean ancestor for contacts in that volume.
    var limit=DEEPEST;
    for (var i=0u;i<F.destroyed;i++) {
        let rock=boulder(F,i);
        let size=u32(removed(F,i).w);
        if (F.turn-u32(rock.w)>DEEPEST-size+1u) { continue; }
        if (distance(bank_point(F,base),rock.xyz)<1.55*length(major(F,i).xyz)) {
            limit=min(limit,size-1u);
        }
    }
    let leaf = stored_to(base,limit);
    if (leaf.source==NONE) { return vec4f(BANK_UP,1.0); }
    let cell = leaf.edge/16.0;
    let bed = chipped_field(base,coarse(leaf,base),cell);
    let grad = bed.xyz-dot(bed.xyz,BANK_UP)*(BANK_X*track.y+BANK_Z*track.z);
    let len = max(0.01,length(grad));
    return vec4f(grad/len,bed.w*cell/max(0.4,len));
}

// The four tips have been hewn off. Test the lowest of the three
// points on each new facet against the local tangent plane.
fn support(corners: array<vec3f,4>, j: u32, n: vec3f, bevel: f32) -> vec3f {
    var low = corners[(j+1u)%4u];
    for (var k=2u;k<=3u;k++) {
        let v=corners[(j+k)%4u];
        if (dot(v-low,n)<0.0) { low=v; }
    }
    return mix(corners[j],low,bevel);
}

@compute @workgroup_size(96)
fn main(@builtin(local_invocation_index) i:u32) {
    var s = pieces[i];
    let live = i<F.breaks*6u || (i>=48u && i<48u+12u*F.destroyed);
    if (live && s.radius==0.0) {
        if (i<48u) { s=release_piece(i); } else { s=split_body(i); }
    }
    let eye = bank_point(F,vec3f(0));
    let steps = max(1u,u32(ceil(F.rock_dt*180.0)));
    let dt = F.rock_dt/f32(steps);
    for (var step=0u;step<steps;step++) {
        positions[i] = vec4f(s.centre,s.radius);
        velocities[i] = s.speed;
        workgroupBarrier();
        if (live && dt>0.0 && distance(eye,s.centre)<26.0) {
            var kick = vec3f(0);
            for (var k=0u;k<F.breaks*6u+F.destroyed*12u;k++) {
                let j=fragment(F,k);
                if (i==j) { continue; }
                let d = bank_vector(s.centre-positions[j].xyz);
                let len = length(d);
                let overlap = s.radius+positions[j].w-len;
                if (overlap>0.0 && len>0.0001) {
                    let n = d/len;
                    let closing = max(0.0,dot(velocities[j]-s.speed,n));
                    let ratio=s.radius/positions[j].w;
                    let share=1.0/(1.0+ratio*ratio*ratio);
                    kick += n*share*(1.18*closing+min(0.48,overlap*28.0));
                }
            }
            s.speed += kick;
            if (length(kick)>0.055) { s.sleep=0.0; }
            let here = bank_vector(s.centre-eye);
            if (s.sleep>0.18 && step==0u) {
                // Wake if the supporting sand is dug away or raised.
                let corners = array(s.a,s.b,s.c,s.d);
                var bottom = 1.0;
                for (var j=0u;j<4u;j++) {
                    let arm=support(corners,j,BANK_UP,s.bevel[j]);
                    let g=ground_gap(here+arm);
                    let foot=support(corners,j,g.xyz,s.bevel[j]);
                    bottom=min(bottom,g.w+dot(foot-arm,g.xyz));
                }
                if (abs(bottom)>0.008) { s.sleep=0.0; }
            }
            if (s.sleep<=0.18) {
                s.age += dt;
                s.speed -= BANK_UP*(9.81*dt);
                let rate = length(s.spin);
                let axis = s.spin/max(rate,0.00001);
                let sn = sin(rate*dt);
                let cs = cos(rate*dt);
                s.a=rotate_arm(s.a,axis,sn,cs);
                s.b=rotate_arm(s.b,axis,sn,cs);
                s.c=rotate_arm(s.c,axis,sn,cs);
                s.d=rotate_arm(s.d,axis,sn,cs);
                var moved=s.speed*dt;
                let inertia=1.0/(2.1*s.radius*s.radius);
                var touching=false;
                let corners = array(s.a,s.b,s.c,s.d);
                for (var j=0u;j<4u;j++) {
                    // Ask at a real vertex. The discarded tip can be
                    // buried in another stone even when the foot is clear.
                    let foot = support(corners,j,BANK_UP,s.bevel[j]);
                    let g = ground_gap(here+moved+foot);
                    let arm = support(corners,j,g.xyz,s.bevel[j]);
                    let gap = g.w+dot(arm-foot,g.xyz);
                    if (gap>=0.001) { continue; }
                    touching=true;
                    let n=g.xyz;
                    moved+=n*min(0.027,0.001-gap);
                    let v=s.speed+cross(s.spin,arm);
                    let vn=dot(v,n);
                    if (vn>=0.0) { continue; }
                    let normal_arm=cross(arm,n);
                    let impulse=-(1.0+select(0.0,0.24,vn < -0.46))*vn/(1.0+inertia*dot(normal_arm,normal_arm));
                    let tangent=v-vn*n;
                    let t=tangent/max(length(tangent),0.00001);
                    let lever=cross(arm,t);
                    let friction=min(impulse*0.68,length(tangent)/(1.0+inertia*dot(lever,lever)));
                    let push=n*impulse-t*friction;
                    s.speed+=push;
                    s.spin+=cross(arm,push)*inertia;
                }
                s.centre+=bank_local(moved);
                if (touching) {
                    s.spin*=exp(-dt*7.0);
                    s.speed*=exp(-dt*3.5);
                }
                let quiet = length(s.speed)<0.095 && length(s.spin)<2.1;
                s.sleep=select(0.0,s.sleep+dt,quiet && touching);
                if (s.sleep>0.18) { s.speed=vec3f(0); s.spin=vec3f(0); }
            }
        }
        workgroupBarrier();
    }
    if (live) { pieces[i]=s; }
}
