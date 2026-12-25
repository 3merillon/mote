// WHY: the same detached solids support the walker and fabric, and
// displace water as they land. The broad phase skips distant columns.
@group(0) @binding(26) var<uniform> debris:array<Shard,96>;

fn rubble_top(q:vec3f) -> f32 {
    var high=-1e6;
    for (var i=0u;i<F.destroyed*12u;i++) {
        let s=debris[48u+i];
        let dx=q.xz-s.centre.xz;
        if (dot(dx,dx)>6.25*s.radius*s.radius) { continue; }
        let d=dx.x*BANK_X+dx.y*BANK_Z;
        let planes=chip_planes(s);
        var floor_=-1e6;
        var roof=1e6;
        for (var j=0u;j<8u;j++) {
            let n=planes[j].xyz;
            let up=dot(BANK_UP,n);
            let h=(planes[j].w-dot(n,d))/select(up,1e-7,abs(up)<1e-7);
            if (up>0.0) { roof=min(roof,h); } else { floor_=max(floor_,h); }
        }
        if (roof>=floor_ && s.centre.y+floor_<q.y) { high=max(high,s.centre.y+roof); }
    }
    return high;
}

fn rubble_gap(p:vec3f, ground:vec4f) -> vec4f {
    var best=ground;
    for (var i=0u;i<F.destroyed*12u;i++) {
        let s=debris[48u+i];
        let d=bank_vector(bank_point(F,p)-s.centre);
        if (length(d)>s.radius*2.5+0.45) { continue; }
        let planes=chip_planes(s);
        var gap=vec4f(0,0,0,-1e6);
        for (var j=0u;j<8u;j++) {
            let n=planes[j].xyz;
            let dist=dot(d,n)-planes[j].w;
            if (dist>gap.w) { gap=vec4f(n,dist); }
        }
        if (gap.w<best.w) { best=gap; }
    }
    return best;
}
