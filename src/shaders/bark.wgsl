// WHY: keep furrows attached to the wood as the eye moves. The splat
// bounds the work, then a ray finds the taper and its rounded ends.
// Return the outward normal and the distance along the viewing ray.
fn wood_hit(ray: vec3f, a: vec4f, b: vec4f) -> vec4f {
    let span = b.xyz-a.xyz;
    let len = max(0.00001,length(span));
    let axis = span/len;
    let slope = (b.w-a.w)/len;
    let x = -dot(a.xyz,axis);
    let y = dot(ray,axis);
    let origin = -a.xyz-axis*x;
    let dir = ray-axis*y;
    let r = a.w+x*slope;
    let aa = dot(dir,dir)-y*y*slope*slope;
    let bb = dot(origin,dir)-y*slope*r;
    let cc = dot(origin,origin)-r*r;
    let disc = bb*bb-aa*cc;
    var hit = vec4f(0,0,0,1e6);
    if (disc>0.0 && abs(aa)>0.000001) {
        let near = (-bb-sqrt(disc))/aa;
        let u = x+y*near;
        if (near>0.0 && u>=0.0 && u<=len) {
            let normal = normalize(origin+dir*near-axis*(slope*(a.w+slope*u)));
            hit = vec4f(normal,near);
        }
    }
    for (var i=0;i<2;i++) {
        let sphere = select(a,b,i==1);
        let centre = dot(ray,sphere.xyz);
        let off = sphere.xyz-centre*ray;
        let d = sphere.w*sphere.w-dot(off,off);
        if (d>0.0) {
            let z = centre-sqrt(d);
            if (z>0.0 && z<hit.w) { hit = vec4f((z*ray-sphere.xyz)/sphere.w,z); }
        }
    }
    return hit;
}

// Directional value noise with a derivative across the fibres. One sample
// gives both the stain in a crevice and the tilt of its sunlit lip.
fn fibre(p: vec2f) -> vec2f {
    let a = vec2u(vec2i(floor(p)));
    let t = fract(p);
    let f = t*t*(3.0-2.0*t);
    let h = vec4f(vec4u(hash2(a.x,a.y),hash2(a.x+1u,a.y),hash2(a.x,a.y+1u),hash2(a.x+1u,a.y+1u))&vec4u(65535u))/65535.0;
    let pair = mix(h.xy,h.zw,f.y);
    return vec2f(mix(pair.x,pair.y,f.x),6.0*t.x*(1.0-t.x)*(pair.y-pair.x));
}

fn rind(p: vec3f, normal: vec3f, encoded: vec2f, tree: Tree, distance_: f32, light: vec3f) -> vec3f {
    let kind = tree.model/4u;
    let pine = kind==1u;
    let thorn = kind==2u;
    let warm = select(vec3f(0.143,0.109,0.082),vec3f(0.155,0.083,0.047),pine);
    var dye = mix(warm,vec3f(0.106,0.086,0.068),0.46*tree.tint+0.41*f32(thorn));
    var n = normal;
    let height = dot(p,wood.up);
    let close = (1.0-smoothstep(12.0,64.0,distance_))*wood.grain;
    if (close>0.0) {
        // Project in two directions around the stem, with a shared vertical
        // coordinate. Use the branch axis along the spreading limbs.
        let radial = mat2x2f(tree.turn,vec2f(-tree.turn.y,tree.turn.x))*encoded;
        let d = dot(encoded,encoded);
        let grain = (2.0*(wood.side*radial.x+wood.forward*radial.y)+wood.up*(1.0-d))/(1.0+d);
        let x = normalize(cross(grain,select(wood.side,wood.forward,abs(dot(grain,wood.side))>0.9)));
        let z = cross(grain,x);
        let base = vec2f(dot(p,x),dot(p,z));
        let along = dot(p,grain);
        let scale = select(34.0,19.0,pine);
        let blend = smoothstep(0.23,0.78,abs(dot(normal,z)));
        let mottle = fibre(vec2f(dot(p,wood.side)+dot(p,wood.forward)*0.76,height)*4.7+tree.tint*15.0).x;
        let uv = vec3f(base*scale,along*select(5.1,7.2,pine));
        let warp = 1.3*mottle+0.34*fibre(vec2f(uv.x-uv.y,uv.z)*0.85).x;
        let a = uv.xz+vec2f(warp,mottle*0.81+uv.x*0.17);
        let b = uv.yz+vec2f(warp,mottle*0.81-uv.y*0.17);
        let g = fibre(a);
        let h = fibre(b);
        let ridges = mix(h.x,g.x,blend);
        let fissure = 1.0-smoothstep(0.14,0.4,ridges);
        let fine = 1.0-smoothstep(4.0,21.0,distance_);
        let detail = mix(fibre(b*vec2f(5.7,3.8)),fibre(a*vec2f(5.7,3.8)),blend);
        let tilt = mix(z*h.y,x*g.y,blend)*(0.42+0.39*fissure)+mix(z,x,blend)*detail.y*0.24*fine;
        n = normalize(normal-close*(tilt-normal*dot(normal,tilt)));
        let fleck = fibre(vec2f(base.x*0.77+base.y+along*0.47,along-base.y*0.64)*184.0).x;
        let relief = 0.66+0.41*ridges+0.29*mottle-0.28*fissure+fine*(0.55*(detail.x-0.5)+0.46*(fleck-0.5));
        dye *= max(0.15,1.0+close*(relief-1.0));
        let lichen = smoothstep(0.83,1.04,mottle+0.29*(detail.x-0.5)+0.16*fleck);
        let moss = (1.0-smoothstep(0.1,1.45,height))*smoothstep(0.29,0.69,mottle);
        dye = mix(dye,vec3f(0.092,0.102,0.039),0.57*close*moss);
        dye = mix(dye,vec3f(0.235,0.229,0.148),0.52*close*lichen);
    }
    let contact = 0.42+0.58*smoothstep(0.0,1.5,height);
    return dye*contact*(tree.sky*0.82+light*max(0.0,dot(n,F.sun))*0.318);
}
