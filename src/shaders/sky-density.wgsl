//! uses field forest sky-grid
// Ask a canonical ancestor for each grid vertex. Skip display splats,
// their slide, and the scene's colour. A coarser available field gives
// a trilinear estimate where the finer ground hasn't been built yet.
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage,read> nodes : array<Node>;
@group(0) @binding(2) var<storage,read> field : array<u32>;
@group(0) @binding(3) var density : texture_storage_3d<rgba8unorm,write>;
fn weight(base:u32, q:vec3u) -> f32 {
    let o = base+q.x+q.y*19u+q.z*361u;
    return half_at(field[o>>1u],o);
}
fn sample_plane(base:u32, q:vec3u, t:vec2f) -> f32 {
    let dx=vec3u(1,0,0);
    let dy=vec3u(0,1,0);
    return mix(mix(weight(base,q),weight(base,q+dx),t.x),
               mix(weight(base,q+dy),weight(base,q+dx+dy),t.x),t.y);
}
fn field_at(at:vec3i, i:u32) -> f32 {
    let root = (at >> vec3u(ROOT_BITS)) - ROOT_LOW;
    if(any(root<vec3i(0)) || any(root>=ROOTS)){return 1.0;}
    var id = u32(root.x+4*root.y+16*root.z);
    var kept = NONE;
    var of_ = 0u;
    let requested = 22u-i;
    for(var k=0u;k<=requested;k++){
        let node = nodes[id];
        if(node.field!=NONE && (node.state&BUILT)!=0u){ kept=node.field; of_=k; }
        // No surface comes into it: it says itself what it is. The field of its parent has ground there that a large cell knows only by half, and the air over a crater would lose its sky (`leaf_on_way`, march.wgsl).
        if((node.state&(OPEN|BUILT))==BUILT && ((node.state>>8u)&255u)==0u){ return select(1.0,-1.0,(node.state&FILLED)!=0u); }
        if((node.state&OPEN)==0u || node.kids==NONE || k==requested){break;}
        let o=(at >> vec3u(ROOT_BITS-k-1u)) & vec3i(1);
        id = node.kids*8u + u32(o.x+2*o.y+4*o.z);
    }
    if(kept==NONE){return 1.0;}
    let offset = at & vec3i((1i<<(ROOT_BITS-of_))-1);
    let p=vec3f(offset)*(STEP/cell_size(of_));
    let q=vec3u(p)+1u;
    let base=kept*STRIDE;
    if (of_==requested) {return weight(base,q);}
    let t=fract(p);
    return mix(sample_plane(base,q,t.xy),sample_plane(base,q+vec3u(0,0,1),t.xy),t.z)*f32(1u<<(requested-of_));
}
@compute @workgroup_size(4,4,4)
fn main(@builtin(global_invocation_id) id:vec3u){
    let i=id.z/SKY_DENSITY;
    let v=vec3i(vec3u(id.xy,id.z%SKY_DENSITY))-SKY_ZERO;
    let anchor=F.eye_at & vec3i(-(32i<<i));
    let at=anchor+v*(16i<<i);
    let air=smoothstep(-0.72,0.46,field_at(at,i));
    textureStore(density,id,vec4f(air));
}
