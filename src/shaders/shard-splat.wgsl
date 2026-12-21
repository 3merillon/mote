//! uses light shard
// WHY: give each chip its own depth and broken edges in the same
// nearest-splat picture as the rock it came from. Clip to a pixel first.
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage,read> pieces: array<Shard>;
@group(0) @binding(2) var<storage,read_write> seen: array<atomic<vec2u>>;

@compute @workgroup_size(8,8)
fn main(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_id) local:vec3u) {
    let index=fragment(F,group.y);
    let s=pieces[index];
    let centre=bank_vector(s.centre-bank_point(F,vec3f(0)));
    let z=dot(centre,F.ahead);
    let bound=max(max(length(s.a),length(s.b)),max(length(s.c),length(s.d)));
    if (z+bound<F.near) { return; }
    let at=axis_of(F)+vec2f(dot(centre,F.right),-dot(centre,F.up))*F.focal/max(F.near,z);
    let extent=bound*(F.focal+length(at-axis_of(F)))/max(F.near,z-bound);
    let lo=vec2u(clamp(floor(at-extent),vec2f(0),vec2f(F.width,F.height)));
    let hi=vec2u(clamp(ceil(at+extent),vec2f(0),vec2f(F.width,F.height)));
    let planes=chip_planes(s);
    let start=lo+local.xy+vec2u(group.x%4u,group.x/4u)*8u;
    for (var y=start.y;y<hi.y;y+=32u) {
        for (var x=start.x;x<hi.x;x+=32u) {
            let ray=ray_of(vec2f(f32(x),f32(y))+0.5);
            var enter=F.near;
            var leave=1e8;
            var normal=vec3f(0);
            for (var i=0u;i<8u;i++) {
                let p=planes[i];
                let cosine=dot(ray,p.xyz);
                let dist=(p.w+dot(centre,p.xyz))/select(cosine,1e-9,abs(cosine)<1e-9);
                if (cosine<0.0 && dist>enter) { enter=dist; normal=p.xyz; }
                if (cosine>=0.0) { leave=min(leave,dist); }
            }
            if (enter<leave && enter>F.near) {
                let tag=0x80000000u | (index<<24u) | pack_normal(normal);
                atomicStoreMax(&seen[x+y*u32(F.width)],vec2u(tag,bitcast<u32>(1.0/enter)));
            }
        }
    }
}
