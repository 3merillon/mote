//! uses field forest stored chart linen sand shard rubble
// WHY: solve a small woven sheet in place. Separate dispatches exchange
// the two thread directions. A workgroup owns a complete row or column.
@group(0) @binding(3) var<uniform> L: Loom;
struct Grip { index: u32, distance: f32, delta: vec3f }
@group(0) @binding(4) var<storage, read_write> knots: array<Knot>;
@group(0) @binding(5) var<storage, read_write> hand: Grip;
@group(0) @binding(6) var<storage, read_write> bins: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read_write> cloth: array<Swatch>;
@group(0) @binding(8) var opaque: texture_2d<f32>;
const DT = 0.005;
const SKIN = 0.009;

@compute @workgroup_size(64)
fn unfold(@builtin(global_invocation_id) id: vec3u) {
    let k = id.x;
    let uv = (vec2f(f32(k%64u), f32(k/64u)) - 31.5) * PITCH;
    let xz = vec2f(dot(uv,vec2f(0.96,0.28)), dot(uv,vec2f(-0.28,0.96)));
    let lift = 0.016*sin(14.0*uv.x+6.0*uv.y) + 0.019*cos(11.0*uv.y-uv.x) + 0.04*uv.x;
    let p = vec3f(xz.x+0.035, 1.13+lift, xz.y-0.02);
    knots[k] = Knot();
    knots[k].p = p;
    knots[k].next = NONE;
    if (k == 0u) { hand.index = NONE; }
}

var<workgroup> scores: array<f32,64>;
var<workgroup> picks: array<u32,64>;
// One reduction on press. Keep the offset to the chosen knot on a plane
// parallel to the screen, so grabbing between knots never snaps a fold.
@compute @workgroup_size(64)
fn pick(@builtin(local_invocation_index) lane: u32) {
    let ray = ray_at(L.start);
    let eye = -local(L.origin);
    var best = 1e8;
    var which = NONE;
    for (var k = lane; k < 4096u; k += 64u) {
        let v = knots[k].p - eye;
        let z = dot(v,local(F.ahead));
        let away = length(v - ray*z);
        let cost = z + 2.0*away;
        if (z<=0.0 || away>=0.045 || cost>=best) { continue; }
        // Test each candidate on its own ray. At a grazing angle a
        // neighbouring knot can be behind the pointer's sphere hit.
        let rel = world(v);
        let pixel = axis_of(F) + vec2f(dot(rel,F.right),-dot(rel,F.up))*(F.focal/z);
        if (any(pixel<vec2f(0)) || any(pixel>=vec2f(F.width,F.height))) { continue; }
        let depth = abs(textureLoad(opaque,vec2i(pixel),0).w);
        if (depth*z>F.deep || ball_hit(eye,normalize(v))<length(v)) { continue; }
        best = cost;
        which = k;
    }
    scores[lane] = best;
    picks[lane] = which;
    workgroupBarrier();
    if (lane == 0u) {
        for (var i=1u; i<64u; i++) {
            if (scores[i] < best) { best = scores[i]; which = picks[i]; }
        }
        hand.index = which;
        if (which != NONE) {
            let v = knots[which].p - eye;
            hand.distance = dot(v,local(F.ahead));
            hand.delta = v - ray*hand.distance;
        }
    }
}

// The stored parent field misses loose stones. On this exposed beach
// borrow the nearest overhead chart for small stones between the knots.
// Reject high roofs and keep the field for walls and undersides.
@group(0) @binding(9) var<uniform> charts: array<Chart, ON_HAND>;
@group(0) @binding(10) var tops: texture_2d_array<f32>;
fn pebble(q: vec3f) -> f32 {
    for (var level=F.charts_from; level<=4u; level++) {
        let c = charts[SUN_CHARTS+level];
        if (c.level!=level || c.half_==0.0) { continue; }
        let uv = on_chart(c,q);
        if (any(abs(uv.xy-0.5)>vec2f(0.45))) { continue; }
        let span = 2.0*c.half_;
        let base_xy = uv.xy*f32(TOP_SIZE);
        let step_xy = 0.011*f32(TOP_SIZE)/span;
        let base_z = 0.5 - uv.z;
        var top = -1.0;
        for (var j=-2; j<=2; j++) {
            for (var i=-2; i<=2; i++) {
                let xy = vec2i(base_xy + vec2f(f32(i),f32(j))*step_xy);
                let h = textureLoad(tops,xy,level,0);
                let rise = (h.x + base_z)*span;
                if (h.y>0.5 && rise < 0.15) {
                    top = max(top,rise - (0.21*0.011)*sqrt(f32(i*i+j*j)));
                }
            }
        }
        if (top > -0.5) { return top; }
    }
    return -1.0;
}

// Query the actual stored field once a frame. Its gradient gives a local
// contact plane for the small steps to come, including under ledges.
@compute @workgroup_size(64)
fn contact(@builtin(global_invocation_id) id: vec3u) {
    let p = knots[id.x].p;
    let q = L.origin + world(p);
    let edit = sand_at(q);
    let base = q-BANK_UP*edit.x;
    let node = leaf_at(base);
    var plane = vec4f(0,0,0,-1e6);
    if (node.source != NONE && node.edge < 2.0) {
        let bed = chipped_field(base,coarse(node,base),node.edge/16.0);
        let v = vec4f(bed.xyz-dot(bed.xyz,BANK_UP)*(BANK_X*edit.y+BANK_Z*edit.z),bed.w);
        let g = max(length(v.xyz),0.001);
        let n = local(v.xyz/g);
        let gap = v.w*(node.edge/16.0)/max(g,0.4);
        if (gap < 0.16 && g > 0.1) { plane = vec4f(n,dot(p,n)-gap+SKIN); }
    }
    if (edit.w==0.0 && (plane.y>0.45 || plane.w == -1e6)) {
        let rise = pebble(q);
        if (rise > -0.11 && rise+0.012 > plane.w-dot(plane.xyz,p)) {
            plane = vec4f(0,1,0,p.y+rise+0.012);
        }
    }
    if (F.destroyed>0u) {
        let gap=rubble_gap(q,vec4f(0,0,0,1));
        if (gap.w<0.16 && SKIN-gap.w>plane.w-dot(plane.xyz,p)) {
            let n=local(gap.xyz);
            plane=vec4f(n,dot(p,n)-gap.w+SKIN);
        }
    }
    knots[id.x].plane = plane;
}

fn bucket(cell: vec3i) -> u32 {
    let c = vec3u(cell);
    return ((c.x*73856093u) ^ (c.y*19349663u) ^ (c.z*83492791u)) & 32767u;
}
@compute @workgroup_size(128)
fn empty_bins(@builtin(global_invocation_id) id: vec3u) { atomicStore(&bins[id.x], NONE); }

@compute @workgroup_size(64)
fn predict(@builtin(global_invocation_id) id: vec3u) {
    let k = id.x;
    let p = knots[k].p;
    // Water spreads between adjacent yarns. Commit uptake in finish_step
    // so all four neighbours are read from the same instant.
    let wet = knots[k].wet;
    let depth = select(-1.0,knots[k].depth,L.bathing!=0u);
    let immersed = smoothstep(-0.016,0.016,depth);
    let col = k & 63u;
    var spread = 0.0;
    if (col!=0u) { spread += knots[k-1u].wet-wet; }
    if (col!=63u) { spread += knots[k+1u].wet-wet; }
    if (k>=64u) { spread += knots[k-64u].wet-wet; }
    if (k<4032u) { spread += knots[k+64u].wet-wet; }
    let uptake = immersed*L.soak*(1.0-wet) - (1.0-immersed)*L.drain*wet;
    knots[k].uptake = clamp(wet+DT*(uptake+1.6*spread),0.0,1.0);
    let load = 1.0+L.capacity*wet;
    let weight = L.mass*load;
    var gust = vec3f(0.0);
    var n = vec3f(0.0);
    if (L.wind>0.0 || immersed>0.0) {
        let a = knots[select(k,k+1u,col<63u)].p-knots[select(k,k-1u,col>0u)].p;
        let b = knots[min(k+64u,4032u+col)].p-knots[max(k,64u+col)-64u].p;
        let face = cross(a,b);
        n = face*inverseSqrt(max(1e-16,dot(face,face)));
    }
    if (L.wind>0.0) {
        let wave = sin(4.7*L.clock + 5.6*p.z - 2.2*p.x);
        let air = vec3f(0.94+0.35*wave,0.32*wave,0.17*cos(3.4*L.clock+p.x));
        let pressure = dot(air,n);
        gust = (1.0-immersed)*L.wind*(0.32/weight)*(n*pressure*abs(pressure)+0.13*air);
    }
    // Internal damping removes high frequency spring motion without
    // damping the translation of the whole sheet by the same amount.
    let v = knots[k].speed;
    var lap = vec3f(0.0);
    if (col!=0u) { lap += knots[k-1u].speed-v; }
    if (col!=63u) { lap += knots[k+1u].speed-v; }
    if (k>=64u) { lap += knots[k-64u].speed-v; }
    if (k<4032u) { lap += knots[k+64u].speed-v; }
    // The retained water adds inertia. Under water its weight is
    // balanced by displacement. Trapped air drains as the cloth fills.
    let buoyancy = (0.68 + (load-1.0) + 1.8*(1.0-wet))/load;
    let gravity = 9.81*(1.0-immersed*buoyancy);
    var velocity = (1.0-0.013*L.damping/load)*v + 0.09*L.damping*lap
                 + DT*(gust-vec3f(0,gravity,0));
    if (immersed > 0.0) {
        // Implicit drag stays bounded even in a strong breaker.
        let rel = knots[k].flow-velocity;
        let resistance = DT*immersed*L.drag*(0.32/weight)*(1.0+length(rel));
        // Water can run along the yarns more easily than through them.
        let normal = n*dot(n,rel);
        let slide = rel-normal;
        velocity += normal*(resistance/(1.0+resistance)) + slide*(resistance/(2.8+resistance));
    }
    var q = p + DT*velocity;
    if (L.press != 0u && hand.index == k) {
        let aim = hand.delta + ray_at(L.pointer)*max(0.15,hand.distance+L.reach) - local(L.origin);
        let pull = aim - p;
        q = p + pull * min(1.0, 0.024/max(length(pull),1e-6));
    }
    knots[k].predicted = q;
    let bucket_ = bucket(vec3i(floor(q/PITCH)));
    knots[k].next = atomicExchange(&bins[bucket_], k);
}

fn strain(d: vec3f, rest: f32) -> vec3f {
    return d * (1.0 - rest*inverseSqrt(max(dot(d,d),1e-10)));
}

// Resist diagonal shear. Separate non-neighbours in the same fold using
// the predicted positions. No thread reads another thread's correction.
const DIAG_PITCH = PITCH * 1.41421356;
@compute @workgroup_size(64)
fn folds_apart(@builtin(global_invocation_id) id: vec3u) {
    let k = id.x;
    let p = knots[k].predicted;
    if (L.press!=0u && k==hand.index) {
        knots[k].trial = p;
        return;
    }
    let a = vec2i(i32(k & 63u),i32(k >> 6u));
    var shear = vec3f(0.0);
    for (var j=0u;j<4u;j++) {
        let b = a+vec2i(i32(j&1u)*2-1,i32(j>>1u)*2-1);
        if (all(b>=vec2i(0)) && all(b<vec2i(64))) {
            shear += strain(knots[b.x+64*b.y].predicted-p,DIAG_PITCH);
        }
    }
    var push = vec3f(0.0);
    let cell = vec3i(floor(p/PITCH));
    // Skip neighbour cells whose closest point lies outside the contact radius.
    let base = vec3f(cell)*PITCH;
    let lo = max(vec3f(0.0), p - base);
    let hi = max(vec3f(0.0), base + PITCH - p);
    let r2 = 0.028 * 0.028;
    let r2_pad = 0.0281 * 0.0281;
    for (var dz = -1; dz <= 1; dz++) {
        let gz = select(select(0.0, hi.z, dz > 0), lo.z, dz < 0);
        let gz2 = gz * gz;
        if (gz2 >= r2_pad) { continue; }
        for (var dy = -1; dy <= 1; dy++) {
            let gy = select(select(0.0, hi.y, dy > 0), lo.y, dy < 0);
            let gyz2 = gz2 + gy * gy;
            if (gyz2 >= r2_pad) { continue; }
            for (var dx = -1; dx <= 1; dx++) {
                let gx = select(select(0.0, hi.x, dx > 0), lo.x, dx < 0);
                if (gyz2 + gx * gx >= r2_pad) { continue; }
                let c = cell + vec3i(dx, dy, dz);
                var j = atomicLoad(&bins[bucket(c)]);
                for (var n=0u; j!=NONE && n<32u; n++) {
                    let next = knots[j].next;
                    let b = vec2i(i32(j & 63u),i32(j >> 6u));
                    if (any(abs(a-b)>vec2i(1))) {
                        let q = knots[j].predicted;
                        let delta = p - q;
                        let d2 = dot(delta, delta);
                        if (d2 < r2 && all(vec3i(floor(q/PITCH))==c)) {
                            let dist = sqrt(d2);
                            push += delta * ((0.028-dist)/max(dist,0.0001));
                        }
                    }
                    j = next;
                }
            }
        }
    }
    knots[k].trial = p + L.shear*shear + 0.32*push;
}

var<workgroup> thread: array<vec3f,128>;
var<workgroup> loads: array<f32,64>;
fn solve_line(k: u32, i: u32, stiffness: f32) {
    let pin = L.press != 0u && k==hand.index;
    var p = knots[k].trial;
    let plane = knots[k].plane;
    // The heavier end of a wet/dry pair takes less of the correction.
    let load = 1.0+L.capacity*knots[k].wet;
    thread[i] = p;
    loads[i] = load;
    workgroupBarrier();
    let prev = max(i,1u)-1u;
    let next = min(i+1u,63u);
    let pair = vec2f(loads[prev], loads[next]);
    let share = 2.0*stiffness*pair/(pair+load);
    let bend = select(0.0, min(0.12,L.bend*L.flex)/load, i>0u && i<63u);
    let has_ball = L.radius > 0.0;
    let ball_r = L.radius + SKIN;
    let ball_r2 = ball_r * ball_r;
    for (var j=0u;j<8u;j++) {
        let cur = (j & 1u) * 64u;
        let a = thread[cur + prev]-p;
        let b = thread[cur + next]-p;
        if (!pin) {
            p += share.x*strain(a,PITCH)+share.y*strain(b,PITCH);
            if (j==0u) { p += bend * (a+b); }
        }
        p += plane.xyz * clamp(plane.w-dot(plane.xyz,p),0.0,0.006);
        if (has_ball) {
            let d = p-BALL;
            let d2 = dot(d,d);
            if (d2 < ball_r2) {
                p = BALL + d * (ball_r * inverseSqrt(max(d2,1e-8)));
            }
        }
        if (j < 7u) {
            thread[(64u - cur) + i] = p;
            workgroupBarrier();
        }
    }
    knots[k].trial = p;
}
@compute @workgroup_size(64)
fn warp(@builtin(global_invocation_id) id: vec3u) { solve_line(id.x,id.x & 63u,L.stretch.x); }
@compute @workgroup_size(64)
fn weft(@builtin(global_invocation_id) id: vec3u) { solve_line((id.x & 63u)*64u+(id.x >> 6u),id.x & 63u,L.stretch.y); }

@compute @workgroup_size(64)
fn finish_step(@builtin(global_invocation_id) id: vec3u) {
    let k = id.x;
    var p = knots[k].trial;
    let plane = knots[k].plane;
    var speed = (p-knots[k].p)/DT;
    let d = p - BALL;
    let d2 = dot(d,d);
    let br = L.radius + SKIN + 0.0002;
    let ball = L.radius>0.0 && d2 < br*br;
    if (ball || dot(plane.xyz,p)<plane.w+0.0002) {
        let n = select(plane.xyz,d*inverseSqrt(max(d2,1e-12)),ball);
        let slide = speed-n*dot(n,speed);
        // Static friction must stop the displacement itself. Damping
        // velocity alone lets gravity walk a resting fold off the sphere.
        let friction = select(0.074,0.16,ball)*L.grip*(1.0+0.48*knots[k].wet);
        let stuck = min(1.0,friction*inverseSqrt(max(dot(slide,slide),1e-8)));
        p -= DT*stuck*slide;
        speed = slide*(1.0-stuck)*0.98;
    }
    knots[k].wet = knots[k].uptake;
    knots[k].speed = speed * min(1.0,5.5*inverseSqrt(max(dot(speed,speed),1e-6)));
    knots[k].p = p;
}

// Subdivide the cloth into clipped splats. Shared corners keep the edges
// sealed. The two derivatives of the same spline give a smooth normal.
var<workgroup> tile_p: array<vec3f,49>;
var<workgroup> tile_w: array<f32,49>;
const SPLINE_0 = vec4f(1.0, 4.0, 1.0, 0.0) / 6.0;
const SPLINE_5 = vec4f(1.0, 23.0, 23.0, 1.0) / 48.0;
const SLOPE_0 = vec4f(-0.5, 0.0, 0.5, 0.0);
const SLOPE_5 = vec4f(-0.125, -0.625, 0.625, 0.125);
@compute @workgroup_size(8,8)
fn tailor(@builtin(global_invocation_id) id: vec3u,
          @builtin(workgroup_id) wg: vec3u,
          @builtin(local_invocation_id) lid: vec3u,
          @builtin(local_invocation_index) lane: u32) {
    // All 64 threads in an 8x8 workgroup read from a single 7x7 tile of knots.
    if (lane < 49u) {
        let base = vec2i(wg.xy * 4u) - 1;
        let q = clamp(base + vec2i(i32(lane % 7u), i32(lane / 7u)), vec2i(0), vec2i(63));
        let idx = q.x + 64 * q.y;
        tile_p[lane] = knots[idx].p;
        tile_w[lane] = knots[idx].wet;
    }
    workgroupBarrier();
    if (any(id.xy>vec2u(PATCHES))) { return; }
    let uv = vec2f(id.xy)*0.5;
    let x = select(SPLINE_5, SPLINE_0, (id.x & 1u) == 0u);
    let y = select(SPLINE_5, SPLINE_0, (id.y & 1u) == 0u);
    let dx = select(SLOPE_5, SLOPE_0, (id.x & 1u) == 0u);
    let dy = select(SLOPE_5, SLOPE_0, (id.y & 1u) == 0u);
    let lx = i32(lid.x >> 1u);
    let ly = i32(lid.y >> 1u);
    var wet = 0.0;
    var p = vec3f(0.0);
    var a = p;
    var b = p;
    for (var j=0;j<4;j++) {
        let row = (ly + j) * 7 + lx;
        var rw = 0.0;
        var rp = vec3f(0.0);
        var ra = vec3f(0.0);
        for (var i=0;i<4;i++) {
            let idx = row + i;
            let v = tile_p[idx];
            let xi = x[i];
            rw += tile_w[idx]*xi;
            rp += v*xi;
            ra += v*dx[i];
        }
        let yj = y[j];
        wet += rw*yj;
        p += rp*yj;
        a += ra*yj;
        b += rp*dy[j];
    }
    let n = cross(b,a);
    let normal = n*inverseSqrt(max(dot(n,n),1e-18));
    // Estimate how much of each side's sky is closed by nearby folds.
    let centre = vec2i(round(uv));
    var shade = vec2f(0.0);
    for (var i=0; i<4; i++) {
        let axis = select(vec2i(1,0),vec2i(0,1),i>=2)*select(1,-1,i%2==1);
        var ridge = vec2f(0.0);
        for (var j=3; j<=12; j*=2) {
            let q = clamp(centre+j*axis,vec2i(0),vec2i(63));
            let v = knots[q.x+64*q.y].p-p;
            let slope = dot(normal,v)*inverseSqrt(max(0.0025,dot(v,v)));
            ridge = max(ridge,vec2f(slope,-slope));
        }
        shade += ridge;
    }
    cloth[id.y*(PATCHES+1u)+id.x] = Swatch(p,wet,normal,0.25*shade);
}
