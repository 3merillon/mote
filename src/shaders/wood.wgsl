// WHY: what the great tree is like inside. It was one rock with a bark painted on, and whoever dug into it found the beds of the hills beside it. Now every place in it knows how deep it lies under the bark as that was
// when the tree was whole, and that is its age: the years lie round every limb as they do on the branch that has fallen (`heartwood`, cover.wgsl), run out of the trunk into each fork, and wherever somebody cuts, there they
// are. Two holes that meet show the same years on either side, for all of it goes by the place alone.
//
// Colour (`rings_at`) and hardness (`firm_at`, firm.wgsl) both go by that one number, so a ledge that is left standing is a ring of its own colour.

//! tree-begin
// The limbs: src/world/fossil.ts. A header first, which says how many records there are of it and in what box they lie, then tapers from one ball to the next, all in kilometres.
struct Limb { a: vec4f, b: vec4f }
struct Skeleton { limbs: array<Limb,512> }
@group(0) @binding(17) var<uniform> fossil: Skeleton;

// How far all finer levels together can still move the face of the wood, into it and out of it, in cells of each level (`cells`, emit.wgsl; check-wood.wgsl asks a million places whether that is so). Each level works out anew
// where the wood is, and its ribs and ledges, up to 0.8 km high, come in while cells go from 600 to 60 m: far more than land ever moves. With what land is given bricks there were never made, and a rib ended straight
// at the edge of one, with the sky behind it.
const WOOD_MOVES = array<vec2f, 14>(vec2f(0.0), vec2f(0.0), vec2f(0.0), vec2f(0.0), vec2f(0.0), vec2f(0.0), vec2f(1.2, 1.2), vec2f(1.5, 1.7), vec2f(1.7, 1.9), vec2f(2.0, 3.1), vec2f(2.0, 3.74), vec2f(1.35, 1.75), vec2f(0.0), vec2f(0.0));

// The flutes round the trunk, and what the finer grain between them goes by.
struct Flutes { a : f32, off : f32, fine : f32, flute : f32, rib : f32 }
fn flutes_at(p: vec3f, r: f32, turn: f32, cell: f32) -> Flutes {
    let a = turn+0.032*p.y+0.09*sin(0.26*p.y+2.0*turn)+0.039*cos(0.47*p.y-3.0*turn);
    let knot = length(vec2f(p.x+2.1,(p.y-23.0)*0.58));
    let off = 2.2*sin(0.44*p.y+turn) + 3.1*exp(-0.088*knot*knot);
    let fine = smoothstep(3.2,14.0,r);
    let flute = 0.93*sin(8.0*a+off)*fluting(r,8.0,cell)
        + 0.53*cos(17.0*a+0.62*off)*smoothstep(2.25,11.0,r)*fluting(r,17.0,cell)
        + 0.32*sin(33.0*a+off)*fine*fluting(r,33.0,cell);
    return Flutes(a,off,fine,flute,smoothstep(0.8,7.0,r)*flute*(1.0-smoothstep(0.35,2.5,cell)));
}
// Each family of flutes has a fixed count around the trunk. As the trunk
// bends away from its axis the circumference can shrink to zero on a face.
// Lose the finer cuts first, before one groove spans fewer than a few cells.
fn fluting(r: f32, count: f32, cell: f32) -> f32 {
    let spacing = r/count; // circumference / count, in turns of 2pi
    return smoothstep(0.42*cell,1.22*cell,spacing);
}
// How much of all that the trunk has at a place, and of its halls.
fn trunk_low(p: vec3f, r: f32) -> f32 {
    return smoothstep(1.5,6.0,p.y)*(1.0-smoothstep(61.0,79.0,p.y))*(1.0-smoothstep(19.0,27.0,r));
}
// The same bends that old_tree (fossil.wgsl) gives its limbs, in full: here no level may have others than the next.
fn wood_bent(point: vec3f) -> vec3f {
    let sine = sin(0.24*point.yzx+0.17*point.zxy);
    return point + vec3f(0.86,0.39,0.85)*sine + 0.24*cos(0.84*point.zxy+0.19*point.xyz+sine);
}

struct Wood {
    deep  : f32,    // under the bark, metres. Below zero outside of it
    age   : f32,    // metres that the limb had still to grow at 3150, the size of the one that has fallen: of a thicker one the middle is older than none
    pith  : f32,    // from the middle of the limb, metres
    way   : vec3f,  // and which way from there
    alone : f32,    // 0 where two limbs meet in one another, to 1
}
const NO_WOOD = -1.0e5;
const WOOD_JOIN = 0.35;         // km: so far round a fork the years of two limbs run into each other
// From the middle line of a taper to a place, and how thick the taper is there. By the ball that comes nearest, as the ground has it.
fn in_taper(p: vec3f, a: vec4f, b: vec4f) -> vec4f {
    let to = b.xyz-a.xyz;
    let span = length(to);
    let tangent = to/span;
    let from_ = p-a.xyz;
    let height = dot(from_,tangent);
    let dr = b.w-a.w;
    let along = clamp((height+dr*inverseSqrt(max(0.00001,span*span-dr*dr))*length(from_-height*tangent))/span,0.0,1.0);
    return vec4f(from_-along*to,mix(a.w,b.w,along));
}
// `p`: metres from the foot of the tree, up, north and east.
fn wood_at(p: vec3f) -> Wood {
    let point = p.yxz*0.001;
    if (any(abs(point-vec3f(0.0,53.0,0.0))>vec3f(121.0,90.0,77.0))) { return Wood(NO_WOOD,0.0,0.0,vec3f(0.0,1.0,0.0),0.0); }
    var best = 0.001*NO_WOOD;
    var second = best;
    var from_ = vec3f(0.0,1.0,0.0);
    let bent = wood_bent(point);
    for (var i = 0u; i < 512u; ) {
        let head = fossil.limbs[i];
        if (head.a.w >= 0.0) { break; }
        let end = i+u32(-head.a.w);
        if (all(max(head.a.xyz-bent,bent-head.b.xyz)<vec3f(WOOD_JOIN))) {
            var own = 0.001*NO_WOOD;
            var near = vec3f(0.0);
            for (var j = i+1u; j < end; j++) {
                let one = in_taper(bent,fossil.limbs[j].a,fossil.limbs[j].b);
                let deep = one.w-length(one.xyz);
                if (deep > own) { own = deep; near = one.xyz; }
            }
            let other = min(own,best);
            if (own > best) { from_ = near; }
            let blend = max(0.0,1.0-abs(own-best)/WOOD_JOIN);
            best = max(own,best)+0.25*WOOD_JOIN*blend*blend;
            second = max(second,other);
        }
        i = end;
    }
    // The limb that lies on the ground.
    let q = on_fall(point);
    if (by_fall(q)) {
        let p_ = q+0.12*sin(q.zxy*1.03+q*0.69)+0.043*cos(2.68*q+q.yzx);
        for (var i = 0u; i < 36u; i++) {
            let one = in_taper(p_,cuts.fork[i].a,vec4f(cuts.fork[i].b.xyz,abs(cuts.fork[i].b.w)));
            let deep = one.w-length(one.xyz);
            if (deep > best) { from_ = one.xyz; best = deep; }
        }
    }
    // The outer years follow the flutes of the trunk, those further in are rounder.
    let r = length(point.xz);
    let low = trunk_low(point,r);
    if (low > 0.0 && best > -2.5) {
        best -= low*flutes_at(point,r,atan2(point.z,select(1.0,point.x,r>0.01)),0.0).rib*exp(-max(best,0.0)/3.4);
    }
    // And where a limb was sawn through they are those that its face shows.
    let face = crosscut(p.yxz);
    var close = 0.0;
    if (abs(face.z)<2650.0 && length(face.xy)<5900.0) {
        close = 1.0-smoothstep(180.0,2650.0,abs(face.z));
        best = mix(best,0.001*(cambium(face.xy)-length(face.xy)),close*(1.0-smoothstep(4400.0,5900.0,length(face.xy))));
    }
    let deep = grown_round(p,1000.0*best);
    // No tree grows as evenly as that: long good spells and bad ones, and every ring goes in and out.
    let uneven = 54.0*sin(0.006*deep)+12.0*sin(0.017*deep)+90.0*sin(0.00093*p.x+1.4*sin(0.00061*p.y+0.00047*p.z))
        +18.0*sin(0.005*p.y+sin(0.006*p.z+0.003*p.x))+11.0*sin(0.009*p.z-0.003*p.y+0.004*p.x);
    let age = mix(3150.0-deep+uneven*smoothstep(0.0,400.0,deep),growth_radius(face.xy),close);
    let away = length(from_);
    return Wood(1000.0*best,age,1000.0*away,from_/max(away,1e-6),smoothstep(0.0,0.7,best-second));
}
fn wood_of(s: Spot) -> vec3f { return tree_local(vec3f(s.at-TREE_ORIGIN)*STEP+s.rest); }

// How much of a place is wood, for a cut: the bark stands out by some hundred metres of what its limb measures, and where the roots go into the ground there is no bark.
fn is_wood(deep: f32, high: f32) -> f32 {
    let bark = mix(40.0,700.0,smoothstep(1500.0,6000.0,high));
    return smoothstep(-1.4*bark,-0.6*bark,deep);
}
// And for the spade. In wood it goes by the years, and none of them holds as much as rock does: the cut is clean, and no thin sheet is left between two.
const WOOD_HOLDS = 0.4;
const BARK_FROM = 2900.0;       // years, in metres as `age` has them: from there on it is bark, or will be soon

// The last place asked for, for many shapes ask the same.
var<private> wood_asked : vec3i = vec3i(0x7fffffff);
var<private> wood_there : vec2f;        // how much of it is wood, and `Wood.age`
fn wood_in(at: vec3i) -> vec2f {
    if (!near_tree_grid(at)) { return vec2f(0.0); }
    if (all(wood_asked == at)) { return wood_there; }
    let p = wood_of(Spot(at,vec3f(0.0)));
    let w = wood_at(p);
    wood_asked = at;
    wood_there = vec2f(is_wood(w.deep,p.x),w.age);
    return wood_there;
}
//! tree-end
