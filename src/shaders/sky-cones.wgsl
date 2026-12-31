//! uses sky-grid
// Every light probe looks out through the same nested density grids.
// Combine visibility with a minimum so more levels never darken a plane.
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var density : texture_3d<f32>;
@group(0) @binding(2) var linear_ : sampler;
@group(0) @binding(3) var access_ : texture_storage_3d<rgba8unorm,write>;

fn air_at(p:vec3f,k:u32)->f32 {
    let sample_ = clamp(p+f32(SKY_ZERO)+0.5,vec3f(0.5),vec3f(f32(SKY_DENSITY)-0.5)) + vec3f(0,0,f32(k*SKY_DENSITY));
    return textureSampleLevel(density,linear_,sample_/vec3f(vec3u(SKY_DENSITY,SKY_DENSITY,SKY_DENSITY*SKY_SCALES)),0.0).x;
}
@compute @workgroup_size(4,4,4)
fn main(@builtin(global_invocation_id) id:vec3u){
    let i=id.z/SKY_PROBES;
    let pos=vec3f(vec3u(id.x%SKY_PROBES,id.y,id.z%SKY_PROBES))-f32(SKY_PROBES/2u);
    let rel=pos*(2.0*sky_step(i))-grid_shift(i);
    let frame=sky_frame(normalize(rel-F.middle));
    let start=4u*(id.x/SKY_PROBES);
    var light=vec4f(1.0);
    for(var k=i;k<sky_scales();k++){
        let p=(rel+grid_shift(k))/sky_step(k);
        for(var j=0u;j<4u;j++){
            let v=frame*CONES[start+j];
            light[j]=min(light[j], min(air_at(p+v*2.0,k),air_at(p+v*3.1,k)));
        }
        if(all(light<vec4f(0.002))){break;}
    }
    textureStore(access_,id,light);
}
