//! uses field forest stored sea swell breaker linen
// WHY: knots push water as they enter or tow a fold through it. Give
// each knot one airborne drop slot. Spray and drainage share gravity,
// rock contact and the same surface test on landing.
@group(0) @binding(4) var level_: sampler;
@group(0) @binding(5) var<uniform> L: Loom;
@group(0) @binding(6) var<storage,read> knots: array<Knot>;
@group(0) @binding(7) var<storage,read_write> beads: array<Bead>;
@group(0) @binding(8) var<storage,read_write> taps: array<Tap>;

fn deposit(q: vec2i, side: i32, rate: f32, air: f32) {
    if (any(q<vec2i(1)) || any(q>=vec2i(side-1))) { return; }
    let i = q.x+q.y*side;
    atomicAdd(&taps[i].rate,i32(round(rate*65536.0)));
    atomicAdd(&taps[i].air,i32(round(air*65536.0)));
}

fn strike(p: vec3f, rate: f32, air: f32) {
    let side = i32(textureDimensions(wake_grid).x);
    let uv = patch_uv(p)*f32(side)-0.5;
    let q = vec2i(floor(uv));
    let t = fract(uv);
    let a = vec2f(rate,air)*L.wakes;
    for (var i=0; i<4; i++) {
        let d = vec2i(i%2,i/2);
        let w = select(1.0-t,t,d>vec2i(0));
        let b = a*(w.x*w.y);
        deposit(q+d,side,b.x,b.y);
    }
}

fn clearance_at(p: vec3f) -> f32 {
    return sea.height + dot(p,L.vertical) - elevation(p,sea.swell);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let k = id.x;
    var bead = beads[k];
    let dt = L.dt;
    if (bead.radius > 0.0) {
        bead.age += dt;
        bead.speed.y -= 9.81*dt;
        bead.p += dt*bead.speed;
        let at = L.origin+world(bead.p);
        let leaf = leaf_at(at);
        var solid = L.radius>0.0 && distance(bead.p,BALL)<L.radius;
        if (leaf.source!=NONE) { solid = solid || coarse(leaf,at).w<0.0; }
        if (solid || bead.age>1.25) { bead.radius = 0.0; }
        else if (clearance_at(at)<=0.0) {
            // Returning droplets throw a small ring of their own.
            let hit = min(1.0,abs(bead.speed.y)*0.28);
            strike(at,-0.19*hit,0.16*hit);
            bead.radius = 0.0;
        }
    }

    let knot = knots[k];
    let p = L.origin+world(knot.p);
    let col = k%64u;
    let edge = col==0u || col==63u || k<64u || k>=4032u;
    let relative = knot.speed-knot.flow;
    let gap = clearance_at(p);
    let touch = 1.0-smoothstep(0.01,0.085,abs(gap));
    let fast = length(relative.xz);
    if (touch>0.0) {
        // A downward strike digs a trough. Horizontal motion raises a
        // bow and leaves a matching depression behind the fold.
        let gain = touch*dt*L.mass/0.32;
        let vy = clamp(relative.y,-3.0,3.0);
        let air = smoothstep(0.55,2.8,-vy+0.42*fast);
        // Give displaced water back around the contact. A broad flat
        // sheet then sends its largest wave out from the moving hem.
        let impulse = 1.25*gain*vy;
        strike(p,impulse,gain*air*select(1.2,5.0,edge));
        if (abs(impulse)>0.0001) {
            let x = 0.13*L.across;
            let z = 0.13*L.along;
            strike(p+x,-0.25*impulse,0.0);
            strike(p-x,-0.25*impulse,0.0);
            strike(p+z,-0.25*impulse,0.0);
            strike(p-z,-0.25*impulse,0.0);
        }
        if (fast>0.05) {
            let offset = world(vec3f(relative.x,0.0,relative.z))*(0.078/fast);
            let drive = 1.8*gain*min(fast,3.0);
            strike(p+offset,drive,air*gain);
            strike(p-offset,-drive,0.0);
        }
    }
    if (bead.radius<=0.0) {
        let seed = hash2(k,u32(round(L.clock*200.0)));
        let toss = unit(seed);
        let power = clamp((-relative.y+0.42*fast-0.58)*0.44,0.0,1.0);
        let angle = unit(hash(seed+1u))*6.283185;
        let side = vec3f(cos(angle),0.0,sin(angle));
        let size = unit(hash(seed+2u));
        if (toss<dt*select(1.45,23.0,edge)*power*touch*L.splash) {
            let launch = 0.44+power*(0.54+1.86*unit(hash(seed+3u)));
            bead.p = knot.p+vec3f(0.0,0.016-gap,0.0);
            bead.speed = side*(0.28+1.34*power)+vec3f(0,launch,0)+0.32*vec3f(knot.speed.x,0,knot.speed.z);
            bead.age = 0.0;
            bead.radius = 0.002+0.0055*size;
            bead.drip = 0u;
        } else if (gap>0.045 && knot.wet>0.025) {
            // Sample the water already leaving the fibres in predict.
            // Favour hems and the low points where water gathers.
            let a = knots[select(k,k-1u,col>0u)].p.y + knots[select(k,k+1u,col<63u)].p.y;
            let b = knots[select(k,k-64u,k>=64u)].p.y + knots[select(k,k+64u,k<4032u)].p.y;
            let pool = smoothstep(0.002,0.024,a+b-4.0*knot.p.y);
            let drain = L.mass*L.capacity*L.drain*knot.wet*L.drips;
            if (toss<dt*drain*(select(0.18,22.0,edge)+15.0*pool)) {
                bead.p = knot.p-vec3f(0,0.006,0);
                bead.speed = 0.66*knot.speed-vec3f(0,0.17,0);
                bead.age = 0.0;
                bead.radius = 0.0026+0.003*size;
                bead.drip = 1u;
            }
        }
    }
    beads[k] = bead;
}
