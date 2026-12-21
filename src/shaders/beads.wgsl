//! uses field sea swell breaker linen
// WHY: draw the airborne part of the water between the ocean and the
// lens. A falling bead stretches along its projected velocity.
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage,read> beads: array<Bead>;
@group(0) @binding(2) var rock: texture_2d<f32>;
@group(0) @binding(4) var level_: sampler;
@group(0) @binding(5) var<uniform> L: Loom;

struct Falling {
    @builtin(position) pixel: vec4f,
    @location(0) uv: vec2f,
    @location(1) opacity: f32,
    @location(2) depth: f32,
    @location(3) clear: f32,
}

@vertex
fn launch(@builtin(vertex_index) corner: u32, @builtin(instance_index) k: u32) -> Falling {
    let b = beads[k];
    let none = Falling(vec4f(2,2,2,1),vec2f(0),0,0,0);
    if (b.radius<=0.0) { return none; }
    let p = L.origin+world(b.p);
    let z = dot(p,F.ahead);
    if (z<0.06) { return none; }
    let lens = normalize(p)*sea.port;
    if (sea.height+dot(lens,L.vertical)<elevation(lens,sea.swell)) { return none; }
    let at = vec2f(dot(p,F.right),-dot(p,F.up))/z;
    let v = world(b.speed);
    let delta = vec2f(dot(v,F.right),-dot(v,F.up))-at*dot(v,F.ahead);
    let speed = length(delta);
    let dir = select(vec2f(0,1),delta/max(speed,0.001),speed>0.001);
    let width = b.radius*F.focal/z;
    let length_ = max(1.0,width)+min(3.5*width,0.003*speed*F.focal/z);
    let uv = vec2f(vec2u(corner&1u,corner>>1u))*2.0-1.0;
    let pixel = axis_of(F)+F.focal*at+uv.y*dir*length_+uv.x*max(1.0,width)*vec2f(dir.y,-dir.x);
    let ndc = pixel/vec2f(F.width,F.height)*2.0-1.0;
    let alpha = min(width,1.0)*(1.0-smoothstep(0.85,1.25,b.age));
    return Falling(vec4f(ndc.x,-ndc.y,0,1),uv,alpha,z,f32(b.drip));
}

@fragment
fn mist(b: Falling) -> @location(0) vec4f {
    if (abs(textureLoad(rock,vec2i(b.pixel.xy),0).w)*b.depth>F.deep) { discard; }
    let r = dot(b.uv,b.uv);
    let spot = b.uv-vec2f(-0.27,0.34);
    let glint = exp(-14.0*dot(spot,spot));
    let rim = smoothstep(0.32,0.72,r);
    let light = 0.006+smoothstep(-0.08,0.45,dot(F.sun,L.vertical));
    let dye = mix(vec3f(0.73,0.87,0.94),vec3f(0.15,0.27,0.32),b.clear);
    let alpha = mix(0.62*exp(-3.4*r),0.25+0.48*rim,b.clear)+0.5*glint;
    return vec4f(light*(dye+glint*2.1+0.4*rim),b.opacity*min(1.0,alpha)*(1.0-smoothstep(0.58,1.0,r)));
}
