//! uses linen
// WHY: the same clipped splats cast a shadow and carry the fabric.
// The pattern is measured on the unstrained sheet, including the hem.
@group(0) @binding(3) var<uniform> L: Loom;
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage,read> cloth: array<Swatch>;
@group(0) @binding(2) var ground: texture_2d<f32>;
@group(0) @binding(4) var shade_map: texture_depth_2d;
@group(0) @binding(5) var soft: sampler_comparison;

// Follow the middle of the weave, including when carried far from the stand.
fn centre_of_sheet() -> vec3f { return cloth[(PATCHES+2u)*(PATCHES/2u)].p; }
fn sun_place(at: vec3f) -> vec3f {
    let p = at-centre_of_sheet();
    let light = local(F.sun);
    let x = normalize(cross(light,select(vec3f(0,1,0),vec3f(1,0,0),abs(light.y)>0.95)));
    return vec3f(dot(p,x),dot(p,cross(x,light)), -dot(p,light))/7.0+0.5;
}

fn corner_uv(i: u32, k: u32) -> vec2u {
    return vec2u(k%PATCHES,k/PATCHES)+vec2u(i&1u,i>>1u);
}
fn swatch(q: vec2u) -> Swatch { return cloth[q.x+q.y*(PATCHES+1u)]; }

@vertex
fn shadow(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> @builtin(position) vec4f {
    let v = sun_place(swatch(corner_uv(i,k)).p);
    return vec4f((v.xy-0.5)*vec2f(2,-2),v.z,1.0);
}

fn sunlit(p: vec3f, bias: f32) -> f32 {
    if ((F.flags & NO_SHADOWS) != 0u) { return 1.0; }
    let v = sun_place(p);
    if (any(abs(v-0.5)>vec3f(0.495))) { return 1.0; }
    var lit = 0.0;
    for (var i=0u; i<4u; i++) {
        let offset = vec2f(f32(i&1u),f32(i>>1u))-0.5;
        lit += textureSampleCompareLevel(shade_map,soft,v.xy+offset*0.00145,v.z-bias);
    }
    return 0.25*lit;
}
fn ball_shadow(p: vec3f) -> f32 {
    let d = BALL-p;
    let t = dot(d,local(F.sun));
    if (t<0.0 || L.radius<=0.0 || (F.flags & NO_SHADOWS)!=0u) { return 1.0; }
    let r = length(d-local(F.sun)*t);
    return smoothstep(L.radius-0.008,L.radius+0.008,r);
}
fn daylight() -> f32 { return smoothstep(-0.04,0.32,dot(F.sun,L.vertical)); }

struct Fibre {
    @builtin(position) pixel: vec4f,
    @location(0) p: vec3f,
    @location(1) n: vec3f,
    @location(2) uv: vec2f,
    @location(3) shade: vec2f,
    @location(4) wet: f32,
}

@vertex
fn spread(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> Fibre {
    let q = corner_uv(i,k);
    let s = swatch(q);
    let v = L.origin+world(s.p);
    let z = dot(v,F.ahead);
    let xy = vec2f(dot(v,F.right),dot(v,F.up))*F.focal + vec2f(F.shift.x,-F.shift.y)*z;
    let pixel = vec4f(xy*2.0/vec2f(F.width,F.height),0.006,z);
    return Fibre(pixel,s.p,s.n,vec2f(q)/f32(PATCHES),s.shade,s.wet);
}

fn stripe(d: f32, w: f32, f: f32) -> f32 {
    return 1.0-smoothstep(w-f,w+f,d);
}
fn plaid(x: f32, f: f32) -> vec3f {
    let d = abs(fract(x)-0.5);
    let base = mix(vec3f(0.46,0.022,0.033),vec3f(0.009,0.025,0.033),stripe(d,0.204,f));
    let rail = stripe(abs(d-0.25),0.016,f);
    let fine = stripe(abs(d-0.07),0.009,f);
    return mix(mix(base,vec3f(0.027,0.061,0.05),rail),vec3f(0.95,0.55,0.13),fine);
}

@fragment
fn yarn(s: Fibre) -> @location(0) vec4f {
    let uv = s.uv;
    let eye = -local(L.origin);
    let view = normalize(eye-s.p);
    let n = normalize(s.n)*select(-1.0,1.0,dot(s.n,view)>0.0);
    let grazing = 1.0-clamp(dot(n,view),0.0,1.0);
    let size = max(fwidth(uv),vec2f(1e-6));
    let edge = min(uv,1.0-uv);
    let seam = min(edge.x,edge.y);
    let width = max(fwidth(seam),0.00001);
    let hem = stripe(seam,0.009,width);
    let stitch = stripe(abs(seam-0.006),0.00051,width);
    // Alternating rounded yarns. Average both dyes and the highlights
    // when a pixel spans a crossing. Keep the nap fixed to the fabric.
    let repeats = 1460.0*L.weave;
    let pitch = max(size.x,size.y)*repeats;
    let clear = 1.0-smoothstep(0.16,0.62,pitch);
    let grid = uv*repeats;
    let thread_uv = grid + 0.041*sin(grid.yx*1.37)+0.052*sin(grid.yx*0.54);
    let phase = thread_uv*6.283185;
    let span = cos(phase*0.5);
    let run = cos(phase);
    let across = smoothstep(-0.32,0.32,span.x*span.y + 0.36*(run.x-run.y));
    let yarns = mix(run.y,run.x,across);
    let twist = mix(cos(phase.x+2.0*phase.y),cos(phase.y-2.0*phase.x),across);
    let ridge = 0.19*clear*(yarns-0.22) + 0.063*twist*(1.0-smoothstep(0.09,0.22,pitch));
    let grain = vec2u(uv*repeats*3.0);
    let nap = (unit(hash2(grain.x,grain.y))-0.5)*(1.0-smoothstep(0.07,0.5,pitch));
    var dye = vec3f(0.385,0.006,0.033)*(1.0+0.39*nap);
    if (L.fabric==1u) {
        let a = plaid(uv.x*7.0,size.x*6.0);
        let b = plaid(uv.y*7.0,size.y*6.0);
        dye = mix(b,a,mix(0.5,across,clear));
    } else if (L.fabric==2u) {
        dye = vec3f(0.025,0.08,0.16)*(1.0+0.32*sin(phase.x*0.5+phase.y*0.25)*clear);
    }
    let mark = 0.6+0.4*sin(1608.5*(uv.x+uv.y))*(1.0-smoothstep(0.001,0.003,width));
    dye *= (1.0+ridge+0.17*nap)*(1.0-0.24*hem+0.56*stitch*mark);
    let z = 1.0/s.pixel.w;
    let bed = textureLoad(ground,vec2i(s.pixel.xy),0).w;
    if (abs(bed)*z > F.deep || ball_hit(eye,-view) < length(eye-s.p)) { discard; }
    let sun = local(F.sun);
    let incidence = dot(n,sun);
    let lit = sunlit(s.p+0.009*n*sign(incidence),0.0008)*ball_shadow(s.p);
    let open = 1.0-select(s.shade.y,s.shade.x,dot(s.n,view)>0.0);
    let ambient = vec3f(0.21,0.24,0.31)*(0.58+0.42*n.y)*open*open;
    let direct = vec3f(1.18,1.02,0.86)*lit*(max(0.0,incidence)+0.095*max(0.0,-incidence));
    let rim = pow(grazing,2.6);
    let velvet = select(0.13,0.34,L.fabric==0u);
    // Damp pile lies flat and the water film catches a narrow highlight.
    let damp = sqrt(clamp(s.wet,0.0,1.0));
    dye *= 1.0 - 0.48*damp;
    let glint = pow(clamp(dot(reflect(-sun,n),view),0.0,1.0),36.0);
    let film = damp*(0.035*glint*lit*max(incidence,0.0)+0.012*rim*open);
    let fuzz = (1.0-0.78*damp)*L.shine * velvet * rim * sqrt(dye)*open;
    let colour = (dye+fuzz)*(ambient+direct)+fuzz*0.34+film;
    let depth = F.deep/z;
    return vec4f(colour*(0.003+daylight()),select(depth,-depth,L.moving!=0u));
}

// The sphere is a single analytic splat. Also receive the sheet's shadow
// on the actual visible terrain, leaving its signed history depth intact.
@vertex
fn cover(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    return vec4f(vec2f(f32(i&1u),f32(i>>1u))*2.0-1.0,0.0,1.0);
}
@fragment
fn under(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
    let bg = textureLoad(ground,vec2i(pixel.xy),0);
    let ray = ray_at((pixel.xy-F.shift)/vec2f(F.width,F.height));
    let eye = -local(L.origin);
    let dir = normalize(ray);
    let hit = ball_hit(eye,dir);
    let z = hit/length(ray);
    if (hit<1e5 && z*abs(bg.w)<F.deep) {
        let p = eye+dir*hit;
        let n = normalize(p-BALL);
        let mirror = reflect(dir,n);
        let stripe_ = smoothstep(-0.19,0.21,mirror.y + 0.05*sin(23.0*mirror.x+6.0*mirror.z));
        let reflected = mix(vec3f(0.10,0.079,0.051),vec3f(0.36,0.50,0.66),stripe_);
        let glint = pow(clamp(dot(mirror,local(F.sun)),0.0,1.0),320.0);
        let lit = sunlit(p,0.0007);
        let steel = (0.18+0.82*lit)*reflected*(0.38+0.32*mirror.y+0.30*pow(1.0-clamp(dot(-dir,n),0.0,1.0),3.0))
                  +lit*vec3f(3.0,2.6,2.1)*glint;
        return vec4f(steel*(daylight()+0.005),F.deep/z);
    }
    let p = eye+ray*(F.deep/max(1e-8,abs(bg.w)));
    if (distance(p,centre_of_sheet())>5.7 && (L.radius<=0.0 || dot(p,p)>32.0)) { return bg; }
    let lit = sunlit(p,0.00065)*ball_shadow(p);
    return vec4f(bg.rgb*mix(1.0,0.28+0.72*lit,daylight()),bg.w);
}
