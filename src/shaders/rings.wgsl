//! uses linen
// WHY: the shore grid is too coarse for a falling drop. Two semi-implicit
// steps keep the Courant number below 0.6 even at the longest cloth step.
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<uniform> L: Loom;
@group(0) @binding(2) var<storage,read_write> taps: array<Tap>;
@group(0) @binding(3) var prior: texture_2d<f32>;
@group(0) @binding(4) var next: texture_storage_2d<rgba16float,write>;

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let size = textureDimensions(prior);
    let q = vec2i(id.xy);
    let k = id.x+size.x*id.y;
    let dt = 0.5*L.dt;
    let kick = f32(atomicExchange(&taps[k].rate,0))/65536.0;
    let bubbles = f32(atomicExchange(&taps[k].air,0))/65536.0;
    if (any(id.xy==vec2u(0)) || any(id.xy+1u==size)) {
        textureStore(next,q,vec4f(0.0));
        return;
    }
    let rim = max(abs(f32(q.x)+0.5-f32(size.x)*0.5),abs(f32(q.y)+0.5-f32(size.y)*0.5));
    let sponge = smoothstep(0.36,0.5,rim/f32(size.x));
    let old = textureLoad(prior,q,0);
    let x = vec2i(1,0);
    let y = vec2i(0,1);
    let sum = textureLoad(prior,q-x,0)+textureLoad(prior,q+x,0)
            + textureLoad(prior,q-y,0)+textureLoad(prior,q+y,0);
    let lap = sum-4.0*old;
    let acceleration = 784.0*lap.x+3.8*lap.y-3.0*old.x;
    let speed = clamp(old.y+kick+dt*acceleration,-1.25,1.25)*exp(-dt*(2.0+17.0*sponge));
    let h = clamp(old.x+dt*speed,-0.065,0.065)*exp(-dt*(0.38+18.0*sponge));
    let foam = clamp(old.z+bubbles+dt*1.8*lap.z,0.0,1.0)*exp(-dt*3.3);
    textureStore(next,q,vec4f(h,speed,foam,0.0));
}
