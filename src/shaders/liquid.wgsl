//! uses sea parcels
// WHY: one height per square cannot represent a falling stream, an
// overhang or water passing above other water. Transfer the free part
// of the flow to equal-volume particles in the beach's tangent frame.
// The column only gives up water when the particle has a place to go.
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(4) var<uniform> waves: array<Wave,8>;
@group(0) @binding(16) var solids: texture_3d<f32>;
@group(0) @binding(17) var linear_solid: sampler;
struct StreamHead {
    count: atomic<u32>, pad0:u32, pad1:u32, pad2:u32,
}
struct Stream {
    header:StreamHead,
    parcels: array<Parcel>,
}
struct Landing {
    count: atomic<u32>, x: atomic<i32>, z: atomic<i32>, fall: atomic<u32>,
}
@group(0) @binding(1) var<storage,read_write> src: Stream;
@group(0) @binding(2) var<storage,read_write> dst: Stream;
@group(0) @binding(5) var<storage,read_write> columns: array<vec4f>;
@group(0) @binding(6) var<storage,read_write> flow: array<vec4f>;
@group(0) @binding(7) var field: texture_2d<f32>;
@group(0) @binding(8) var<storage,read_write> hits: array<Landing>;
@group(0) @binding(9) var<storage,read_write> bins: array<atomic<u32>>;
@group(0) @binding(10) var<storage,read_write> links: array<u32>;
@group(0) @binding(11) var<storage,read_write> densities: array<f32>;
@group(0) @binding(12) var wash: texture_storage_2d<rgba16float,write>;
@group(0) @binding(13) var<storage,read_write> draw: array<u32>;

const VOLUME = 0.000008; // 2 cm spacing, eight millilitres
const RANGE = 0.046;
fn depth_per_drop() -> f32 { return VOLUME/(sea.grid.x*sea.grid.x); }
fn wet_at(cell:vec2i) -> vec4f { return textureLoad(field,cell,0); }

@compute @workgroup_size(8,8)
fn detach(@builtin(global_invocation_id) id:vec3u) {
    let side=u32(sea.grid.y);
    if (any(id.xy<vec2u(3)) || any(id.xy>=vec2u(side-3u))) { return; }
    let i=id.x+side*id.y;
    let a=columns[i];
    if (a.y<0.022 || a.y>0.65 || sea.flow.z<=0.0) { return; }
    let q=flow[i].xy;
    let rear=vec2f(flow[i-1u].x,flow[i-side].y);
    let velocity=(q+rear)*0.5/max(0.035,a.y);
    let speed=length(velocity);
    if (speed<0.28) { return; }
    let dir=velocity/speed;
    let cell=vec2i(id.xy);
    let ahead=wet_at(cell+vec2i(round(dir*1.6)));
    let head=a.x+a.y;
    let step=ahead.x-ahead.y-a.x;
    let wall=smoothstep(0.029,0.14,step)*smoothstep(-0.09,0.095,step-a.y);
    let fall=smoothstep(0.024,0.12,-step)*smoothstep(0.036,0.13,head-ahead.x);
    let rise=dot(rear-q,vec2f(1.0))/sea.grid.x;
    let bore=smoothstep(0.55,2.3,rise)*smoothstep(0.57,1.6,speed);
    let energy=max(max(wall,fall)*smoothstep(0.35,1.55,speed),bore*0.33);
    // Release neighbouring strips together. Offset the blocks on each
    // step so the departing front cannot lock to the grid.
    let tick=hash(bitcast<u32>(sea.clock));
    let block=(id.xy+vec2u(tick&3u,(tick>>2u)&3u))/4u;
    let seed=hash2(block.x+block.y*side,tick);
    if (unit(seed)>=sea.flow.x*sea.flow.z*energy*30.0) { return; }
    // Reserve a small square or cube. Overflow stays in the donor.
    let count=select(4u,8u,a.y>0.064 && energy>0.55);
    let first=atomicAdd(&src.header.count,count);
    let n=min(count,arrayLength(&src.parcels)-min(first,arrayLength(&src.parcels)));
    if (n==0u) { return; }
    columns[i].y-=f32(n)*depth_per_drop();
    // Remove the horizontal momentum of the departing volume. The
    // landing pass adds the arriving impulse to its destination.
    atomicSub(&hits[i].x,i32(velocity.x*1024.0*f32(n)));
    atomicSub(&hits[i].z,i32(velocity.y*1024.0*f32(n)));
    let centre=F.deposit.xy+vec2f(id.xy)*sea.grid.x;
    let sideway=vec2f(-dir.y,dir.x);
    // With a 3D surface, carry the incident momentum into the obstacle.
    // The height step only tells us when to release the sheet.
    let front=solid_grid(F,vec3f(centre.x,head,centre.y));
    let resolved=sea.solid_contact!=0u && all(front>vec3f(1.5)) &&
        all(front<vec3f(textureDimensions(solids))-1.5);
    let rebound=select(wall,0.0,resolved);
    let drift=dir*(1.0-1.36*rebound)+sideway*(unit(hash(seed))-0.5)*rebound;
    let kick=min(speed,3.5);
    let lift=kick*(0.04+0.83*rebound+0.31*bore)*(1.0-0.84*fall);
    for (var j=0u;j<n;j++) {
        let rnd=unpack4x8unorm(hash2(seed,i*8u+j))-0.5;
        let offset=vec3f(vec3u(j&1u,j>>2u,(j>>1u)&1u))+rnd.xyz*0.28;
        let p=vec3f(centre.x,head,centre.y)+0.02*(offset+vec3f(-0.5,0.38,-0.5));
        let u=kick*(drift+0.23*rnd.xz);
        let v=vec3f(u.x,lift*(1.0+0.56*rnd.y),u.y);
        src.parcels[first+j]=Parcel(p,0.0,v,1.0);
    }
}

// One writer per particle. The chain is complete before any queries.
// Hash collisions cost a distance test and never displace another cell.
fn bucket(c:vec3i) -> u32 {
    let k=bitcast<vec3u>(c);
    return ((k.x*73856093u) ^ (k.y*19349663u) ^ (k.z*83492791u)) % arrayLength(&bins);
}
fn cell_of(p:vec3f) -> vec3i { return vec3i(floor(p/RANGE)); }
@compute @workgroup_size(128)
fn clear_bins(@builtin(global_invocation_id) id:vec3u) {
    atomicStore(&bins[id.x],0u);
    if (id.x==0u) { atomicStore(&dst.header.count,0u); }
}
@compute @workgroup_size(128)
fn scatter(@builtin(global_invocation_id) id:vec3u) {
    let i=id.x;
    if (i>=atomicLoad(&src.header.count)) { return; }
    let key=bucket(cell_of(src.parcels[i].at));
    links[i]=atomicExchange(&bins[key],i+1u);
}

// Smoothed particle hydrodynamics. The poly6 kernel integrates to
// one in three dimensions. Pressure is zero at the rest density.
const WEIGHT = 1.56668147*VOLUME/(RANGE*RANGE*RANGE);
fn neighbours(i:u32, forces:bool) -> vec4f {
    let a=src.parcels[i];
    let here=cell_of(a.at);
    var sum=vec4f(0);
    for (var k=0u;k<27u;k++) {
        let c=here+vec3i(vec3u(k%3u,(k/3u)%3u,k/9u))-1;
        var link=atomicLoad(&bins[bucket(c)]);
        while (link!=0u) {
            let j=link-1u;
            link=links[j];
            let b=src.parcels[j];
            let diff=a.at-b.at;
            let r2=dot(diff,diff)/(RANGE*RANGE);
            if (r2>=1.0 || any(cell_of(b.at)!=c)) { continue; }
            if (!forces) {
                let w=1.0-r2;
                sum.w+=WEIGHT*w*w*w;
            } else if (j!=i) {
                let d=sqrt(max(1e-8,r2));
                let w=1.0-d;
                let pressure=max(0.0,densities[i]-1.0)+max(0.0,densities[j]-1.0);
                // Symmetric pressure, short-range repulsion, surface
                // cohesion and viscosity. Equal masses share each push.
                let force=210.0*pressure*w*w+158.0*max(0.0,0.42-d)-2.1*d*w;
                sum+=vec4f(force*diff/(RANGE*d)+6.8*w*w*(b.velocity-a.velocity),0.0);
            }
        }
    }
    return sum;
}
@compute @workgroup_size(128)
fn density(@builtin(global_invocation_id) id:vec3u) {
    if (id.x<atomicLoad(&src.header.count)) { densities[id.x]=neighbours(id.x,false).w; }
}

@compute @workgroup_size(128)
fn advance(@builtin(global_invocation_id) id:vec3u) {
    let i=id.x;
    if (i>=atomicLoad(&src.header.count)) { return; }
    var a=src.parcels[i];
    let dt=sea.liquid_dt;
    let accel=neighbours(i,true).xyz;
    a.velocity+=dt*(accel/max(1.0,length(accel)/115.0)-vec3f(0,9.81,0));
    a.velocity*=exp(-dt*0.19)/max(1.0,length(a.velocity)/MAX_SPEED);
    a.density=densities[i];
    let prior=a.at;
    a.age+=select(dt,-dt,a.age<0.0);
    a.at+=a.velocity*dt;
    // Each substep travels at most 25 mm, less than a quarter voxel.
    // Resolve the incoming normal speed and let the rest run along the face.
    var solid=false;
    var floor_hit=false;
    if (sea.solid_contact!=0u) {
        let q=solid_grid(F,a.at);
        let size=vec3f(textureDimensions(solids));
        if (all(q>=vec3f(0.5)) && all(q<=size-0.5)) {
            let gap=textureSampleLevel(solids,linear_solid,q/size,0.0);
            // Opposing normals cancel halfway through a tunnel. The open
            // distance there remains valid and must suppress the roof column.
            solid=gap.w<1.0;
            if (solid && gap.w<0.010 && dot(gap.xyz,gap.xyz)>0.01) {
                let n=normalize(gap.xyz);
                let speed=max(0.0,-dot(n,a.velocity));
                let slide=a.velocity+speed*n;
                a.at+=n*min(MAX_PUSH,0.010-gap.w);
                // Turn a fraction of the impact into a climbing sheet on
                // steep faces. A ceiling sends it down. Limit the result
                // to the incoming kinetic energy even on a glancing hit.
                let wall=1.0-smoothstep(0.42,0.84,abs(n.y));
                let upright=vec3f(0,1,0)-n*n.y;
                let lift=wall*speed*smoothstep(0.4,2.4,speed)*0.68;
                let outgoing=slide*(1.0-0.08*min(1.0,speed))+n*(0.19*speed)+upright*lift;
                a.velocity=outgoing*min(1.0,length(a.velocity)/max(1e-6,length(outgoing)));
                floor_hit=n.y>0.53 && speed>0.0;
            }
        }
    }
    let last=vec2i(i32(sea.grid.y))-1;
    let at=vec2i(round((a.at.xz-F.deposit.xy)/sea.grid.x));
    var cell=clamp(at,vec2i(0),last);
    var index=u32(cell.x)+u32(cell.y)*u32(sea.grid.y);
    var bed=columns[index];
    // Reflect off the steep side of a rock rather than depositing
    // water on top of it. A shorter ledge lets the stream pass over.
    if (!solid && a.at.y+0.009<bed.x && prior.y<bed.x) {
        let old=clamp(vec2i(round((prior.xz-F.deposit.xy)/sea.grid.x)),vec2i(0),last);
        if (any(old!=cell)) {
            let normal=normalize(vec2f(old-cell));
            let n=vec3f(normal.x,0,normal.y);
            let speed=min(0.0,dot(n,a.velocity));
            a.velocity-=1.29*speed*n+vec3f(0,0.39*speed,0);
            a.at=prior;
            cell=old;
            index=u32(cell.x)+u32(cell.y)*u32(sea.grid.y);
            bed=columns[index];
        }
    }
    if (any(at!=cell) && all(at>=vec2i(0)) && all(at<=last)) {
        // When crossing the edge of the volume, stay inside the halo
        // reserved by mark even if the last column is much taller.
        let raised=max(a.at.y,bed.x+0.01);
        a.at.y=select(raised,min(raised,prior.y+MAX_PUSH),sea.solid_contact!=0u);
    }
    // A plunging jet keeps its own vertical momentum below the
    // interface until bed contact or entrainment into the bulk flow.
    // A height column represents the upper surface. Below an overhang it
    // cannot receive the parcel or apply drag through the rock overhead.
    let roof=solid && bed.x>a.at.y+0.018;
    let immersed=select(bed.x+bed.y-a.at.y,-1.0,roof);
    if (immersed>0.0) {
        a.velocity*=exp(-dt*(5.0+120.0*immersed));
        a.age=-abs(a.age);
    }
    let mixed=immersed>=0.065 || (immersed>=0.0 && (a.age< -0.8 || abs(a.velocity.y)<0.23));
    let landed=select(a.at.y<=bed.x,floor_hit && !roof && a.at.y<=bed.x+0.045,solid);
    if (mixed || landed || any(at<vec2i(0)) || any(at>last)) {
        atomicAdd(&hits[index].count,1u);
        atomicAdd(&hits[index].x,i32(a.velocity.x*1024.0));
        atomicAdd(&hits[index].z,i32(a.velocity.z*1024.0));
        atomicAdd(&hits[index].fall,u32(max(0.0,-a.velocity.y)*1024.0));
    } else {
        let j=atomicAdd(&dst.header.count,1u);
        dst.parcels[j]=a;
    }
}

@compute @workgroup_size(8,8)
fn collect(@builtin(global_invocation_id) id:vec3u) {
    let i=id.x+id.y*u32(sea.grid.y);
    if (i==0u) {
        draw[0]=4u;
        draw[1]=atomicLoad(&src.header.count);
        draw[2]=0u;
        draw[3]=0u;
    }
    var a=columns[i];
    let n=atomicExchange(&hits[i].count,0u);
    let impulse=vec2f(f32(atomicExchange(&hits[i].x,0)),f32(atomicExchange(&hits[i].z,0)))/1024.0;
    if (any(impulse!=vec2f(0))) {
        let q=flow[i];
        flow[i]=vec4f(q.xy+impulse*depth_per_drop(),q.zw);
    }
    if (n>0u) {
        let returning=f32(n)*depth_per_drop();
        let fall=f32(atomicExchange(&hits[i].fall,0u))/1024.0;
        let air=min(1.0,fall/f32(n)*0.63);
        a.z=(a.z*a.y+air*returning)/(a.y+returning);
        a.y+=returning;
        a.w=1.0;
        columns[i]=a;
    }
    textureStore(wash,id.xy,vec4f(a.x+a.y,a.y,a.z,a.w));
}

// Accumulate optical thickness and its slope before lighting. Adjacent
// splats form one surface and isolated drops lose contrast with size.
@group(0) @binding(14) var<storage,read> visible:ViewStream;
@group(0) @binding(15) var opaque:texture_2d<f32>;
struct Projected {
    @builtin(position) position: vec4f,
    @location(0) local:vec2f,
    @location(1) info:vec2f,
}
@vertex
fn project(@builtin(vertex_index) corner:u32,@builtin(instance_index) id:u32) -> Projected {
    let a=visible.parcels[id];
    let p=bank_vector(a.at-bank_point(F,vec3f(0)));
    let z=dot(p,F.ahead);
    if (z<0.09 || a.age<0.0) { return Projected(vec4f(2,2,2,1),vec2f(0),vec2f(0)); }
    let uv=vec2f(vec2u(corner&1u,corner>>1u))*2.0-1.0;
    let axis=vec2f(dot(p,F.right),-dot(p,F.up))/z;
    let v=bank_vector(a.velocity);
    let motion=vec2f(dot(v,F.right),-dot(v,F.up))-axis*dot(v,F.ahead);
    let dir=motion/max(0.00001,length(motion));
    let radius=mix(0.005,0.027,smoothstep(0.16,0.81,a.density))*F.focal/z;
    let stretch=0.003*length(motion)*F.focal/z;
    let pixel=axis_of(F)+axis*F.focal+uv*max(0.78,radius)+dir*dot(uv,dir)*stretch;
    let ndc=pixel/vec2f(F.width,F.height)*2.0-1.0;
    let alpha=min(1.0,radius)*radius/(radius+stretch)*smoothstep(0.0,0.019,a.age);
    return Projected(vec4f(ndc.x,-ndc.y,0,1),uv,vec2f(alpha,1.0/z));
}
@fragment
fn thickness(p:Projected) -> @location(0) vec4f {
    let ground=textureLoad(opaque,vec2i(p.position.xy),0);
    if (abs(ground.w)>F.deep*p.info.y) { discard; }
    let w=max(0.0,1.0-dot(p.local,p.local));
    let weight=w*w*p.info.x;
    return weight*vec4f(p.local,1.0,p.info.y);
}
