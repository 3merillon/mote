// WHY: a shovel edge chips the rock where it hit. Keep the fracture
// plane fixed as splats change and extend the same fissures on each tap.
fn fracture(q: vec3f, n: vec3f, pixel: f32) -> vec4f {
    let sites = array(F.scar0,F.scar1,F.scar2,F.scar3);
    let faces = array(F.face0,F.face1,F.face2,F.face3);
    var result = vec4f(0,0,0,1);
    for (var i=0u; i<4u; i++) {
        let hit = sites[i];
        let radius = 0.057+0.061*hit.w;
        let d = q-hit.xyz;
        if (hit.w<=0.0 || dot(d,d)>radius*radius) { continue; }
        let axis = faces[i].xyz;
        let off = BANK_X*d.x+BANK_UP*d.y+BANK_Z*d.z;
        if (dot(axis,n)<0.28 || abs(dot(off,axis))>radius*0.32) { continue; }
        let basis = beside(axis);
        let p = transpose(basis)*off;
        let seed = dot(hit.xyz,vec3f(2.12,4.56,0.61));
        let r = length(p);
        let reach = 1.0-smoothstep(0.68*radius,radius,r);
        let width = 0.0011+0.00052*hit.w;
        let aa = max(0.00055,0.74*pixel);
        // A crushed centre and five tapering, uneven splits. Keep the
        // nearest wall and its outward direction for the chipped lip.
        var distance = r-3.5*width;
        var out = p/max(0.0001,r);
        for (var arm=0u; arm<5u; arm++) {
            let t = seed+1.25664*f32(arm);
            let a = t+0.34*sin(7.64*t);
            let along = vec2f(cos(a),sin(a));
            let side = vec2f(-along.y,along.x);
            let x = dot(p,along);
            let z = dot(p,side);
            let len = radius*(0.78+0.22*sin(t*11.0));
            let line = z+min(1.0,max(0.0,65.0*x))*(0.004*sin(117.0*x+t)+0.0018*sin(334.0*x-5.0*t));
            let main = max(max(-x,x-len),abs(line)-width*(1.0-0.8*x/len));
            let branch = line-0.47*(x-0.038);
            let fork = max(max(0.038-x,x-0.81*len),abs(branch)-0.39*width);
            if (min(main,fork)<distance) {
                distance = min(main,fork);
                out = side*sign(select(line,branch,fork<main));
            }
        }
        let inside = 1.0-smoothstep(-aa,aa,distance);
        let bevel = (1.0-inside)*(1.0-smoothstep(0.0,2.2*width+aa,distance));
        let fade = reach*min(1.0,width/aa)*min(1.0,hit.w);
        result = vec4f(result.xyz - basis*out*(0.79*bevel*fade),result.w);
        result.w *= 1.0+fade*(0.52*bevel-0.93*inside);
    }
    return result;
}
