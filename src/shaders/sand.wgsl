// WHY: bend the stored surface at draw time, so a changing brick or a
// different level of detail never loses an imprint. Values are metres,
// two horizontal derivatives and the share of freshly disturbed material.
@group(0) @binding(24) var tracks: texture_2d<f32>;
@group(0) @binding(25) var grains: sampler;
fn sand_at(p: vec3f) -> vec4f {
    if (F.edits.z <= F.edits.x) { return vec4f(0); }
    let q = bank_point(F,p);
    if (abs(q.y)>6.0 || any(q.xz<F.edits.xy) || any(q.xz>F.edits.zw)) { return vec4f(0); }
    let uv = ((q.xz-F.deposit.xy)*F.deposit.z+0.5)/vec2f(textureDimensions(tracks));
    return textureSampleLevel(tracks,grains,uv,0.0);
}
fn loose_at(p: vec3f, material: u32) -> vec4f {
    if ((material & STONE_BIT)!=0u) { return vec4f(0); }
    return sand_at(p);
}
fn sand_normal(n: vec3f, d: vec4f) -> vec3f {
    return normalize(n-dot(n,BANK_UP)*(BANK_X*d.y+BANK_Z*d.z));
}
fn stretch_sand(d: vec4f) -> f32 { return 1.0+0.66*length(d.yz)+0.12*d.w; }

// A fracture removes a shallow polygonal cap. Six planes meet at its
// deepest point. The detached pieces use the very same rim vertices.
fn rim_point(i: u32, cut: vec4f) -> vec2f {
    let k = i%6u;
    let seed = hash2(k,bitcast<u32>(cut.x));
    let a = f32(k)*1.04719755 + 0.26*unit(seed)+fract(cut.y*13.0);
    return vec2f(cos(a),sin(a))*cut.w*(0.86+0.21*unit(hash(seed)));
}

struct Cut { slope: vec3f, depth: f32, axis: vec3f }
// Depth is measured along the impact normal.
// Leave the edge at its original depth so no gap opens along the cut.
fn spall(p: vec3f) -> Cut {
    var best = Cut();
    let q = bank_point(F,p);
    for (var i=0u;i<F.breaks;i++) {
        let cut = cut_at(F,i);
        if (cut.w<=0.0) { continue; }
        let off = q-cut.xyz;
        if (dot(off,off)>1.55*cut.w*cut.w) { continue; }
        let axis = cut_axis(F,i).xyz;
        let d = bank_vector(off);
        let h = dot(axis,d);
        let basis = beside(axis);
        let u = transpose(basis)*d;
        var wall = vec2f(0);
        var slope = -1e5;
        var a = rim_point(0u,cut);
        for (var j=1u;j<=6u;j++) {
            let b = rim_point(j,cut);
            let edge = vec2f(b.y-a.y,a.x-b.x);
            let g = edge/dot(edge,a);
            if (dot(g,u)>slope) { slope=dot(g,u); wall=g; }
            a=b;
        }
        let depth = 0.55*cut.w;
        let retreat = (depth+min(h,0.0))*(1.0-max(0.0,slope));
        if (slope<1.0 && retreat>best.depth) { best=Cut(axis-basis*wall*depth,retreat,axis); }
    }
    return best;
}

// Move along the impact direction. The deformed normal is also used
// for shadow charts and for splats drawn with the wide pass.
struct Quarry { shift: vec3f, n: vec3f, fresh: f32 }
fn quarry(p: vec3f,n: vec3f,material: u32) -> Quarry {
    var result = Quarry(vec3f(0),n,0.0);
    if (F.breaks==0u || (material & STONE_BIT)==0u) { return result; }
    let cut = spall(p);
    if (cut.depth<=0.0 || dot(n,cut.axis)<=0.0) { return result; }
    let normal = normalize(cut.slope);
    result.shift = -cut.depth*cut.axis;
    result.fresh = smoothstep(0.0,0.013,cut.depth);
    result.n = normalize(mix(n,normal,result.fresh*0.89));
    return result;
}

// Ask the stored field where the original surface was. Test the
// displaced face there, even for a query just inside the old rock.
fn chipped_field(p: vec3f,bed: vec4f,cell: f32) -> vec4f {
    if (F.breaks==0u || abs(bed.w*cell)>0.26) { return bed; }
    let q = p-bed.xyz*(bed.w*cell/max(0.2,dot(bed.xyz,bed.xyz)));
    let cut = spall(q);
    if (cut.depth<=0.0 || dot(bed.xyz,cut.axis)<=0.0) { return bed; }
    let normal = normalize(cut.slope);
    return vec4f(normal,dot(p-q+cut.depth*cut.axis,normal)/cell);
}
