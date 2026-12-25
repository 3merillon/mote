//! uses field forest stored sea sand shard rubble volume
// WHY: conserve a column of water over each 5 cm square of the bank.
// Each face has exactly one discharge, shared by the cells on either side.
// Survey, update momentum, then transfer water and entrained air.
@group(0) @binding(9) var level_: sampler;
@group(0) @binding(4) var<uniform> waves : array<Wave,8>;
@group(0) @binding(5) var<storage,read_write> columns : array<vec4f>; // bed, depth, foam, wet sand
@group(0) @binding(6) var<storage,read_write> flow : array<vec4f>; // east, north and air carried
@group(0) @binding(7) var<storage,read_write> survey : array<vec2f>; // bare height, resolution
@group(0) @binding(8) var wash : texture_storage_2d<rgba16float,write>;

fn shore_at(cell: vec2u) -> vec3f {
    let q = F.deposit.xy + vec2f(cell)*sea.grid.x - bank_point(F,vec3f(0)).xz;
    return q.x*BANK_X+q.y*BANK_Z-bank_point(F,vec3f(0)).y*BANK_UP;
}

@compute @workgroup_size(8,8)
fn bottom(@builtin(global_invocation_id) id: vec3u) {
    let side = u32(sea.grid.y);
    let i = id.x+side*id.y;
    let at = shore_at(id.xy);
    var old = survey[i];
    for (var j=0u;j<F.destroyed;j++) {
        let body=boulder(F,j);
        if (F.turn-u32(body.w)<40u && distance(bank_point(F,at).xz,body.xz)<1.55*length(major(F,j).xyz)) {
            old.y=0.0;
        }
    }
    let before = old;
    // Refine only a stripe each frame. Keep measurements made close
    // up, even when a turning camera loses the finest bricks.
    if (old.y==0.0 || (id.y & 31u)==(F.turn & 31u)) {
        var y = select(old.x,1.0,old.y==0.0);
        var cell = 1e6;
        for (var k=0u;k<4u;k++) {
            let p = at+y*BANK_UP;
            let l = leaf_at(p);
            if (l.source==NONE) { break; }
            cell = l.edge/16.0;
            let bed = chipped_field(p,coarse(l,p),cell);
            let dist = cell*bed.w;
            y = clamp(y-clamp(dist/max(0.42,dot(bed.xyz,BANK_UP)),-1.6,2.4),-3.0,5.0);
            if (abs(dist)<0.002) { break; }
        }
        if (old.y==0.0 || cell<old.y || (F.breaks>0u && cell==old.y && spall(at+old.x*BANK_UP).depth>0.0)) {
            old = vec2f(y,cell);
            survey[i] = old;
        }
    }
    let edit = sand_at(at);
    var water = columns[i];
    // Refining the stored terrain is not physical uplift. Discard
    // phantom water from a coarse bed that was too low.
    if (before.y>0.0 && old.x>before.x) {
        water.y = max(0.0,water.y-(old.x-before.x));
    }
    water.x = old.x+edit.x;
    if (F.destroyed>0u) {
        let top=rubble_top(bank_point(F,at)+(water.x+water.y+0.035)*vec3f(0,1,0));
        water.x=max(water.x,top);
    }
    // Only open water is forced. Never seed a hole from its depth.
    // Use the unedited bank so the shovel cannot create an inlet.
    let edge = min(min(id.x,id.y),side-1u-max(id.x,id.y));
    let tide = sea.grid.z;
    let offshore = smoothstep(0.38,0.76,min(0.0,tide)-old.x);
    let rim = (1.0-smoothstep(8.0,96.0,f32(edge)))*select(0.0,1.0,abs(edit.x)<0.005);
    let source = max(offshore,rim);
    if (source>0.0 && edit.w<0.001) {
        var rise = 0.0;
        for (var j=0u;j<8u;j++) {
            let w = waves[j];
            rise += w.amplitude*sin(dot(w.vector,at+tide*BANK_UP)+w.phase);
        }
        let level = tide+sea.swell*(rise+sea.shape*(rise*rise-sea.power));
        // Match horizontal discharge in the open reservoir only. Change
        // momentum here, leaving the donor limits and dry rim to discharge().
        if (sea.volume.w > 0.0 && offshore > 0.0 && water.y > 0.1) {
            let p = at + (tide - 0.31) * BANK_UP;
            let velocity = current_at(p, BANK_UP, vec3f(0));
            let drift = vec2f(dot(velocity,BANK_X), dot(velocity,BANK_Z));
            let weight = offshore * current_weight(current_uv(p, BANK_UP));
            let gain = 1.0 - exp(-4.0 * sea.flow.x);
            let prior = flow[i].xy;
            let next = prior + gain * (min(1.0,water.y) * drift - weight * prior);
            flow[i] = vec4f(next, flow[i].zw);
        }
        let gain = select(1.0-exp(-sea.flow.x*14.0*source),1.0,sea.flow.w>0.0 || edge==0u);
        water.y = mix(water.y,max(0.0,level-water.x),gain);
    }
    columns[i]=water;
}

// Staggered local inertia. Reconstruct the water above the higher bed
// at a step. Neither momentum nor pressure can push through dry rock.
fn discharge(a: vec4f, b: vec4f, prior: f32) -> f32 {
    let left = a.x+a.y;
    let right = b.x+b.y;
    let depth = clamp(max(left,right)-max(a.x,b.x),0.0,1.0);
    if (depth<0.0001) { return 0.0; }
    let dt = sea.grid.w;
    let drag = 0.36+0.022*abs(prior)/max(0.00006,depth*depth);
    let q = (prior+dt*9.81*depth*(left-right)/sea.grid.x)/(1.0+dt*drag);
    // At most a quarter of a donor per face. The neighbouring cell
    // receives exactly what this one loses, even at a waterfall.
    let limit = 0.249*sea.grid.x/dt;
    return clamp(q,-b.y*limit,a.y*limit);
}

@compute @workgroup_size(8,8)
fn momentum(@builtin(global_invocation_id) id: vec3u) {
    let side = u32(sea.grid.y);
    let i = id.x+side*id.y;
    let a = columns[i];
    let b = columns[i+select(0u,1u,id.x+1u<side)];
    let c = columns[i+select(0u,side,id.y+1u<side)];
    let u = select(0.0,discharge(a,b,flow[i].x),id.x+1u<side);
    let v = select(0.0,discharge(a,c,flow[i].y),id.y+1u<side);
    flow[i] = vec4f(u,v,u*select(b.z,a.z,u>0.0),v*select(c.z,a.z,v>0.0));
}

@compute @workgroup_size(8,8)
fn continuity(@builtin(global_invocation_id) id: vec3u) {
    let side = u32(sea.grid.y);
    let i = id.x+side*id.y;
    let a = columns[i];
    let q = flow[i];
    let l = select(vec4f(0),flow[i-1u],id.x>0u);
    let b = select(vec4f(0),flow[i-side],id.y>0u);
    let dt = sea.grid.w;
    let change = (l.xz+b.yw-q.xz-q.yw)*(dt/sea.grid.x);
    let seep = sea.flow.y*0.0018*smoothstep(-0.1,0.2,a.x-sea.grid.z);
    let depth = max(0.0,a.y+change.x-seep*dt);
    let speed = length(vec2f(l.x,b.y)+q.xy)*0.5/max(0.012,depth);
    let rush = smoothstep(0.26,1.21,speed)*(1.0-smoothstep(0.028,0.17,depth));
    let churn = smoothstep(0.05,0.52,change.x/dt)*smoothstep(0.12,0.62,speed);
    let carried = (a.z*a.y+change.y)/max(0.001,depth);
    // Aerate a fast advancing front. A uniform thin film in retreat
    // carries the old bubbles, but cannot make a blanket of new foam.
    let breaking = rush*(0.19+0.81*smoothstep(0.015,0.26,change.x/dt));
    let foam = clamp(carried*exp(-dt*0.86)+dt*(breaking*4.6+churn*1.69)*(1.0-0.78*a.z),0.0,1.0);
    let wet = max(smoothstep(0.0003,0.004,depth),a.w*exp(-0.28*dt));
    columns[i] = vec4f(a.x,depth,foam,wet);
    textureStore(wash,id.xy,vec4f(a.x+depth,depth,foam,wet));
}
