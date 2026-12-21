//! uses field sea swell breaker
// WHY: only fine mist from offshore breakers travels independently.
// In the shallows the particle solver carries the water itself.
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> drops : array<vec4f>;
@group(0) @binding(2) var rock : texture_2d<f32>;
@group(0) @binding(4) var level_ : sampler;
@group(0) @binding(5) var<storage,read> impacts:array<u32>;
struct Drop {
    @builtin(position) position : vec4f,
    @location(0) local : vec2f,
    @location(1) opacity : f32,
    @location(2) depth : f32,
}

@vertex
fn launch(@builtin(vertex_index) corner: u32, @builtin(instance_index) id: u32) -> Drop {
    let size=textureDimensions(scatter);
    let k=impacts[id/12u];
    let cell=vec2u(k%size.x,k/size.x);
    let birth=drops[slot_of(cell,size)];
    let seed=bitcast<u32>(birth.w);
    let j=id%12u;
    let rnd=unpack4x8unorm(hash2(seed,j));
    let t=sea.clock-birth.x-0.074*rnd.x;
    let none=Drop(vec4f(2,2,2,1),vec2f(0),0,0);
    // Even the last airborne mist has faded completely by this age.
    let cull = sea.cull_spray != 0u;
    let last = 0.63;
    if (t<=0.0 || (cull && t>=last)) { return none; }
    let up=normalize(-F.middle);
    let wind=approach(up);
    let side=cross(up,wind);
    let local=(vec2f(cell)+0.5-0.5*vec2f(size)-sea.offset)*sea.cell;
    let origin=sea.across*local.x+sea.along*local.y;
    let speed=birth.z*(0.42+0.68*rnd.y);
    let drift=wind*select(0.47,1.63,birth.w<0.0)+side*(unit(hash(seed))-0.5);
    let v=drift+side*(rnd.z-0.5)*2.3+wind*(rnd.x-0.5);
    let drag=0.16+0.32*rnd.w;
    let flight=drag*(1.0-exp(-t/drag));
    let high=birth.y+t*(speed-4.905*t);
    let offset=select(0.0,min(1.55,sea.swell)*sea.breakers*sea.surf*
        shallow(textureLoad(scatter,cell,0).z,sea.swell)*smoothstep(0.045,0.285,birth.y/max(0.001,sea.swell)),birth.w<0.0);
    let p=origin+wind*(offset+sea.wind*2.6*(t-flight))+v*flight+up*(high-sea.height);
    let z=dot(p,F.ahead);
    if (z<0.24) { return none; }
    let projected=vec2f(dot(p,F.right),-dot(p,F.up))/z;
    let velocity=mix(wind*sea.wind*2.6,v,exp(-t/drag))+up*(speed-9.81*t);
    let motion=vec2f(dot(velocity,F.right),-dot(velocity,F.up))-projected*dot(velocity,F.ahead);
    let dir=motion/max(0.001,length(motion));
    let uv=vec2f(vec2u(corner&1u,corner>>1u))*2.0-1.0;
    let scale=F.focal/z;
    let radius=scale*(0.0012+0.004*rnd.w*rnd.w)*(1.0-0.6*t);
    let span=radius+scale*length(motion)*0.0026;
    let centre = axis_of(F) + F.focal * projected;
    // A streak can cross the edge with its centre off screen. Both rotated
    // axes contribute at most their length, plus one pixel for rounding.
    if (cull) {
        let extent = max(0.84, span) + max(0.79, radius) + 1.0;
        if (any(centre < vec2f(-extent)) || any(centre > vec2f(F.width, F.height) + extent)) { return none; }
    }
    let level=elevation(p,sea.swell);
    if (high<level) { return none; }
    // Keep the full lens test until the entire port clears every crest.
    if (!cull || sea.height <= sea.peak + sea.port + 0.025) {
        let lens=normalize(p)*sea.port;
        if (sea.height+dot(lens,up)<elevation(lens,sea.swell)) { return none; }
    }
    let pixel=centre+dir*uv.y*max(0.84,span)+vec2f(-dir.y,dir.x)*uv.x*max(0.79,radius);
    let ndc=pixel/vec2f(F.width,F.height)*2.0-1.0;
    let fade=0.64*(1.0-smoothstep(0.24,last,t));
    let opacity=sea.spray*sea.surf*min(1.0,radius)*fade*smoothstep(0.0,0.024,t)*smoothstep(0.0,0.046,high-level);
    return Drop(vec4f(ndc.x,-ndc.y,0,1),uv,opacity,z);
}

@fragment
fn mist(drop:Drop) -> @location(0) vec4f {
    let bed=textureLoad(rock,vec2i(drop.position.xy),0);
    if (abs(bed.w)*drop.depth>F.deep) { discard; }
    let p=drop.local;
    let sun=0.005+smoothstep(-0.06,0.62,dot(F.sun,normalize(-F.middle)));
    let r=dot(p,p);
    let alpha=1.0-smoothstep(0.34,1.0,r);
    let glint=0.72*exp(-12.0*dot(p-vec2f(0.31,0.23),p-vec2f(0.31,0.23)));
    let colour=mix(vec3f(0.39,0.62,0.69),vec3f(0.86,0.94,0.97),0.5+0.38*p.y);
    return vec4f(sun*(colour+glint),min(0.87,alpha*drop.opacity));
}
