struct Sky { light : vec3f, share : f32, bounce : f32, ambient : f32 }
// How far the place that is asked about lies in a great hole, 0 to 1, and how much of the sky it sees where no probe reaches it: whoever asks says so before (shade.wgsl).
var<private> in_hollow : f32 = 0.0;
var<private> open_beyond : f32 = 1.0;

// Store the three rings next to one another in one 3D texture.
@group(0) @binding(28) var openings : texture_3d<f32>;
fn open_ring(rel:vec3f,level:u32,upper:f32)->vec4f {
    let p=(rel+grid_shift(level))/(2.0*sky_step(level));
    let width=f32(SKY_PROBES);
    let uv=clamp(p+0.5*(width+1.0),vec3f(0.5),vec3f(width-0.5))+vec3f(upper,0.0,f32(level))*width;
    return textureSampleLevel(openings,level_,uv/(width*vec3f(3,1,f32(SKY_SCALES))),0.0);
}
// Use a common horizon on the scale of ridges. Up close, progressively
// resolve the ledges and roofs that the landscape grid cannot see.
// The horizon is world aligned. Beyond its reach continue up the pyramid.
fn open_band(rel:vec3f,k:u32,f:f32,ring:f32)->vec4f {
    let nearby=mix(open_ring(rel,k,ring),open_ring(rel,k+1u,ring),f);
    const LANDSCAPE=12u; // 256 m density step, 512 m between sky probes
    if(k>=LANDSCAPE || k<6u){return nearby;}
    let part=smoothstep(6.0,f32(LANDSCAPE),f32(k)+f);
    return mix(nearby,open_ring(rel,LANDSCAPE,ring),part);
}
fn terrain_sky(rel:vec3f, n:vec3f, sunward:vec3f, open:OpenSky, full:vec3f, share:f32)->Sky {
    let distance=length(rel);
    let level=clamp(log2(max(distance,0.25)*2.75),0.0,f32(sky_scales()-2u));
    let k=u32(level);
    let f=fract(level);
    let low=open_band(rel,k,f,0.0);
    let top=open_band(rel,k,f,1.0);
    let high=open_band(rel,k,f,2.0);
    let frame=sky_frame(normalize(rel-F.middle));
    let face=transpose(frame)*n;
    let sun=transpose(frame)*sunward;
    var sum=vec2f(0.0);
    var sky=vec3f(0.0);
    var lit=vec3f(0.0);
    for(var i=0u;i<12u;i++){
        let dir=CONES[i];
        let access_=select(select(low[i%4u],top[i%4u],i>=4u),high[i%4u],i>=8u);
        let w=max(0.0,dot(face,dir));
        let rgb=sky_that_way(open,dir.z,dot(sun,dir))*w;
        sky+=rgb;
        lit+=rgb*access_;
        sum+=w*vec2f(1.0,access_);
    }
    // From so far on land lies open. In a great hole it does not, and there the probes are asked as far as they reach.
    let away=mix(smoothstep(54000.0,145000.0,distance),smoothstep(2200000.0,3400000.0,distance),in_hollow);
    let beyond=mix(1.0,open_beyond,in_hollow);
    let seen=mix(sum.y/max(0.001,sum.x),beyond,away);
    let tint=mix(lit/max(sky,vec3f(1e-7)),vec3f(beyond),away);
    let exposure=mix(dot(low+top+high,vec4f(1.0/12.0)),beyond,away);
    // Indirect light comes from illuminated open sides. A sealed roof
    // cannot borrow the brightness of the sunlit ground above it.
    let bounce=(1.0-share)*exposure;
    let ambient=(1.0-share*seen)*(0.32+0.68*exposure);
    return Sky(full*tint,share*seen,bounce*0.20,ambient);
}

fn sky_on(rel: vec3f, n: vec3f, sunward: vec3f, open: OpenSky) -> Sky {
    let high = dot(n, normalize(rel - F.middle));
    let share_open = high * 0.5 + 0.5;
    let light_open = sky_on_open(open, high, dot(n, sunward)) * share_open * 0.5 * 6.2831853;
    if ((F.flags & VOLUME_SKY) != 0u) {
        return terrain_sky(rel,n,sunward,open,light_open,share_open);
    }
    // With occlusion off, use only the world-space surface normal. Keep
    // the broad falloff inside the hollow trunk. Neither term reads a
    // moving height map or depends on the viewer's distance to the wall.
    var gain = 1.0;
//! tree-begin
    let p = tree_local(rel-F.middle)-vec3f(6371000.0,0.0,0.0);
    if (p.x<72000.0 && p.x > -4900.0 && abs(p.y)<18200.0 && abs(p.z)<18200.0) {
        let width = mix(18200.0,11400.0,smoothstep(6000.0,32000.0,p.x));
        let core = 1.0-smoothstep(0.56*width,width,length(p.yz));
        gain -= 0.76*core*smoothstep(-4900.0,-1400.0,p.x)*(1.0-smoothstep(48000.0,72000.0,p.x));
    }
//! tree-end
    return Sky(light_open*gain,share_open*gain,0.0,(1.0-share_open)*gain);
}
