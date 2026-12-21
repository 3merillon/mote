//! uses field forest stored chart sun air sky meadow
// WHY: sample the local terrain once per tuft. A height from the overhead
// charts includes pebbles and edits. The older field underneath tells us when
// that height belongs to a boulder. Never seed the top of a high rock.
@group(0) @binding(4) var<storage, read_write> tufts: array<Tuft>;
@group(0) @binding(5) var<storage, read_write> visible: array<u32>;
@group(0) @binding(6) var<storage, read_write> draws: array<TuftDraw,4>;
@group(0) @binding(7) var<storage, read_write> trail: array<vec4u>;
@group(0) @binding(8) var<uniform> charts: array<Chart, ON_HAND>;
@group(0) @binding(9) var depths: texture_depth_2d_array;
@group(0) @binding(10) var tiles: texture_2d_array<f32>;
@group(0) @binding(11) var tops: texture_2d_array<f32>;
@group(0) @binding(12) var level_: sampler;
@group(0) @binding(13) var nearer: sampler_comparison;
@group(0) @binding(14) var through: texture_2d<f32>;
@group(0) @binding(15) var whole: texture_2d_array<f32>;
@group(0) @binding(16) var many: texture_2d<f32>;

fn ground_height(p: vec3f, distance_: f32) -> f32 {
    let want = max(f32(max(4u, F.charts_from)), log2(3.4*max(1.0,distance_)));
    var weight = 0.0;
    var sum = 0.0;
    for (var k=u32(want); k<=12u; k++) {
        let c = charts[SUN_CHARTS+k];
        if (c.half_==0.0 || c.level!=k) { continue; }
        let q = on_chart(c,p);
        if (any(abs(q.xy-0.5)>vec2f(0.48))) { continue; }
        let hit = textureSampleLevel(tops,level_,q.xy,k,0.0).xy;
        if (hit.y<0.65) { continue; }
        var rise = (hit.x/hit.y+0.5-q.z)*2.0*c.half_;
        // Follow the same transition as the light as new charts arrive.
        if (c.shown < 1.0) {
            let old = charts[ALL_CHARTS+SUN_CHARTS+k];
            if (old.half_>0.0 && old.level==k) {
                let prev = on_chart(old,p);
                if (all(abs(prev.xy-0.5)<=vec2f(0.48))) {
                    let was = textureSampleLevel(tops,level_,prev.xy,old.room,0.0).xy;
                    if (was.y>=0.65) {
                        rise = mix((was.x/was.y+0.5-prev.z)*2.0*old.half_,rise,c.shown);
                    }
                }
            }
        }
        let w = select(1.0-weight,1.0-fract(want),k==u32(want));
        sum += rise*w;
        weight += w;
        if (weight>=0.999) { break; }
    }
    return select(-1e6,sum/max(weight,0.001),weight>0.001);
}

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) groups: vec3u) {
    // A fourfold and a twelvefold grid share the same origin as the
    // blade grid. Jitter and wind belong to the cell, never the camera.
    let outer = groups.z>1u;
    let stride = select(1,select(4,12,id.z==1u),outer);
    let side = select(PLOT,BAND,outer);
    let anchor = vec2i(grass.cell);
    let origin = (anchor - select(vec2i(0),vec2i(stride-1),anchor<vec2i(0)))/stride;
    let cell = vec2u(origin)+id.xy-side/2u;
    let ring = cell & vec2u(PLOT-1u);
    var key = select(id.x+id.y*PLOT,ring.x+ring.y*PLOT,EARTHLIKE);
    if (outer) { key=PLOT*PLOT+(id.z*BAND+id.y)*BAND+id.x; }
    let identity = select(key,identity_of(cell)^hash(u32(stride)-1u),EARTHLIKE);
    let seed = unpack4x8unorm(hash(identity+177u));
    let offset = vec2f(id.xy)+0.5+0.86*(seed.xy-0.5)-f32(side)/2.0;
    let shift = offset*f32(stride)-vec2f(anchor-origin*stride)-grass.rest;
    var plane = shift.x*grass.dx + shift.y*grass.dz;
    let radial = length(shift);
    var edge = 1.0-smoothstep(178.0,254.0,radial);
    if (outer) {
        let middle = 1.0-smoothstep(304.0,408.0,radial);
        edge = select((1.0-edge)*middle,(1.0-middle)*(1.0-smoothstep(840.0,1220.0,radial)),id.z==1u);
    }
    var eye_height = grass.altitude;
    if (!EARTHLIKE) {
        let origin = bank_point(F,vec3f(0));
        plane = bank_vector(vec3f(offset.x*0.25+16.0-origin.x,0,offset.y*0.25-14.0-origin.z));
        edge = 1.0-smoothstep(46.0,63.5,length(offset)*0.25);
        eye_height = origin.y;
    }
    let range = length(plane);
    if (edge<=0.0 || range>=grass.reach) { return; }
    let step = ground_height(plane,range);
    let y = step+eye_height;
    let shore = mix(1.55,0.08,grass.lake);
    if (step == -1e6 || y<shore || y>3200.0) { return; }
    let rel = plane+grass.up*step;
    let dist = length(rel);
    let z = dot(rel,F.ahead);
    let half_view = (0.5*vec2f(F.width,F.height)+1.0)/F.focal;
    let across = abs(vec2f(dot(rel,F.right),dot(rel,F.up)));
    // Leave room for the tallest seed head and for footsteps behind the eye.
    if (dist>grass.reach || z < -2.0 || any(across>half_view*(z+2.0)+2.0)) { return; }
    let land = Spot(F.eye_at,F.eye_rest+rel);
    let beach = max(sand_cover(bay_local(land)),sediment(grass.up,y));
    let rocky = noise_in(land,12u,91u) + 0.4*noise_in(land,11u,92u);
    let tuft = noise_in(land,9u,45u);
    let soil = smoothstep(shore,mix(3.65,0.74,grass.lake),y+0.48*tuft)*(1.0-smoothstep(0.16,0.78,beach));
    let shelter = 1.0-smoothstep(0.07,0.53,rocky+0.24*tuft);
    let dryland = select(0.0,arid_at(land),EARTHLIKE);
    let drybelt = smoothstep(0.22,0.84,dryland);
    let live = (1.0-smoothstep(0.77,0.98,snow_on(grass.up,y)))*(1.0-region(grass.up,SITE_BASALT)*0.93);
    let growth = 1.0-0.61*drybelt-0.25*grass.cold;
    let reeds = reed_cover(y);
    let gaps = 1.0-reeds*0.69*smoothstep(-0.18,0.17,tuft+0.4*rocky);
    let cover = gaps*soil*(0.20+0.80*shelter)*live*growth*(1.0-smoothstep(0.68,0.94,dryland));
    if (cover*grass.density <= 0.54*seed.z) { return; }

    // Level 19 is the last field before any boulder is swallowed.
    let leaf = stored_to(rel,20u);
    if (leaf.source==NONE) { return; }
    let bed = coarse(leaf,rel);
    let rise = bed.w*leaf.edge/16.0;
    let slope = -grass_local(bed.xyz).xz/max(0.3,dot(bed.xyz,grass.up));
    let firm = (1.0-smoothstep(0.065,0.21+min(0.21,0.5*leaf.edge/16.0),abs(rise))) * smoothstep(0.73,0.94,dot(normalize(bed.xyz),grass.up));
    let fade = 1.0-smoothstep(0.65*grass.reach,grass.reach,dist);
    let vigour = smoothstep(0.0,0.7,grass.density*cover-0.54*seed.z)*firm*fade*edge;
    if (vigour < 0.035) { return; }

    // A moving foot parts the blades on both sides. Each cell remembers the
    // last push, so the trail recovers even if the walker is looking away.
    var old = vec4u(0);
    if (!outer) { old = trail[key]; }
    var mark = vec4f(unpack2x16float(old.x),bitcast<f32>(old.y),bitcast<f32>(old.z));
    if (old.w!=identity) { mark = vec4f(0); }
    if (!outer && grass.foot>0.0 && range<0.46 && abs(step+grass.foot)<0.38) {
        let push = grass_local(plane).xz/max(range,0.02);
        let weight = 1.0-smoothstep(0.09,0.46,range);
        if (weight >= mark.z*exp(-0.84*(grass.time-mark.w))) {
            mark = vec4f(push,weight,grass.time);
            trail[key] = vec4u(pack2x16float(push),bitcast<u32>(weight),bitcast<u32>(grass.time),identity);
        }
    }
    let pressed = mark.z*exp(-0.84*(grass.time-mark.w));
    // Travel with the offshore band in wind.wgsl. The short gust lags
    // behind the broad one and rustles each seed head independently.
    let drift = vec3f(-0.36,0.83,0.41);
    let time = grass.time;
    let front = noise_in(Spot(land.at,land.rest-drift*time*5.0),12u,113u);
    let curl = noise_in(Spot(land.at,land.rest-drift*time*2.5),10u,184u);
    let breeze = normalize(grass_local(drift).xz);
    let crosswind = vec2f(-breeze.y,breeze.x);
    let wetland = reeds;
    let bend = (1.0-0.72*wetland-0.43*grass.cold)*grass.wind*(breeze*(0.53+0.99*front+0.32*curl)+crosswind*(0.33*curl+0.11*tuft));
    let dry = clamp(grass.season+0.96*drybelt+0.23*grass.cold-0.13*grass.lake+0.42*noise_in(land,11u,65u)+0.19*tuft+0.095*seed.w+0.21*beach,0.0,1.0);
    let height = grass.height*(1.0+0.95*wetland+0.47*drybelt-0.49*grass.cold)*(0.43+0.31*vigour+0.08*tuft)*(0.81+0.28*seed.w)*sqrt(vigour);
    let base = rel-grass.up*(0.053+0.62*max(0.0,rise));
    let mu = dot(F.sun,grass.up);
    let high = max(0.0,y+lake_level(grass.up))*0.001;
    var sun = SUN_POWER*sun_through(high,mu);
    if (sun.x>0.0 && (F.flags & NO_SHADOWS)==0u) {
        sun *= sun_free(rel+grass.up*height*0.65,grass.up,0.012,3u);
    }
    let at = inset(vec2f((mu+0.3)/1.3,sqrt(high/AIR)),vec2f(128,16));
    let ambient = textureSampleLevel(whole,level_,at,0,0.0).rgb+vec3f(0.0013,0.0019,0.0034);
    let back = pow(clamp(dot(rel/max(dist,0.01),F.sun),0.0,1.0),4.0);
    let light = ambient + sun*(0.10+0.14*max(0.0,mu)+0.19*back);

    // Thin smoothly before changing draw size. The surviving leaves widen
    // into small bundles as the gaps between them become subpixel.
    let count = 3.0+9.0*(1.0-smoothstep(12.0,34.0,dist))+36.0*(1.0-smoothstep(3.0,12.0,dist));
    let lod = u32(dist>=12.0)+u32(dist>=34.0);
    let blades = LEAVES[lod];
    let slot = atomicAdd(&draws[lod].instances,blades)/blades;
    visible[lod*CELLS_PER_PLOT+slot] = key;
    tufts[key] = Tuft(base,height,mix(bend,mark.xy*1.5,pressed),count,dry,light,pressed,slope,sun.y,identity);
    if (dist<36.0 && (F.flags & NO_SHADOWS)==0u) {
        let i = atomicAdd(&draws[3].instances,1u);
        visible[3u*CELLS_PER_PLOT+i] = key;
    }
}
