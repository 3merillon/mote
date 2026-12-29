// WHY: the dead crown occupies a single patch of the sphere. Heights and radii are
// in km, like air.wgsl. The host emits a run of tapered segments after each box.
struct Limb { a: vec4f, b: vec4f }
struct Skeleton { limbs: array<Limb,512> }
@group(0) @binding(7) var<uniform> fossil: Skeleton;

// A crooked, flaring arch leading into a broader room. q points out
// along +Z. A cupped stone collar follows the mouth, like an old knot.
fn arch(q: vec3f, width: f32, depth: f32, rise: f32) -> vec2f {
    let y = q.y/rise;
    let x = (q.x+0.28*sin(1.3*y+0.21*q.z) - 0.23*y)/width;
    let rim = length(vec2f(x*(1.0+0.19*y),y));
    let sill = -0.78-y+0.06*x+0.026*cos(1.34*q.z+0.3*x);
    // A narrow waist, an oblique lintel and a lip which folds back on itself.
    let scallop = 0.11*sin(5.0*y+0.5*sin(q.z))+0.10*sin(q.z*1.7+0.8*x+2.4*y);
    let door = max(length(vec2f(x*(1.0+0.15*y),max(0.0,y)))-1.0+scallop,sill);
    let passage = max(door*width,depth-q.z);
    let room = max(length(vec3f(0.57*x,0.82*y,(q.z-depth)/(1.74*width)))-1.0,sill)*width;
    let ring = smoothstep(depth,depth+2.1,q.z)*(1.0-smoothstep(0.03,0.41,abs(rim-1.12)));
    let socket = 0.50+0.5*cos(24.0*rim-0.7*sin(q.z)+1.6*y);
    return vec2f(min(room,passage),ring*width*(0.54+0.56*socket));
}

// Lower cloisters. Local x measures depth into either wall, z runs down
// the hall. Each storey has its own spring line and rhythm. Recessed doors
// sometimes break through to the neighbouring passage or a smaller window.
fn arcade(n: vec3f, width: f32, start: f32, end: f32, cave: f32) -> f32 {
    let side = sign(n.x);
    let drift = 0.17*sin(1.33*n.z+side)+0.06*sin(3.1*n.z+0.72*n.y);
    let x = abs(n.x)-width+drift;
    let z = n.z+0.14*sin(1.64*n.z+0.36*n.y);
    let y = n.y + 0.13*cos(1.27*z+side)+0.09*sin(0.86*x+1.58*z);
    let overhang = 0.32*cos(2.22*y+side)+0.20*side;
    let ends = max(start-n.z+0.3*overhang,n.z-end+overhang+0.36*y);
    var d = cave;
    for (var j=0; j<3; j++) {
        let t = f32(j);
        let h = y+1.83-1.44*t+0.14*sin(3.5*t+side);
        let span = 1.56-0.22*t+0.12*side;
        let u = (z+0.51*t+0.27*side)/span;
        let bay = floor(u);
        let age = sin(bay*7.89-2.71*t+side*2.0);
        let w = (0.31+0.055*age)*span;
        let a = (fract(u)-0.50)*span + 0.042*sin(4.1*h+bay);
        let roof = length(vec2f(a,max(0.0,h-0.54+0.11*age)))-w;
        let portal = max(roof,-h);
        // A few blind alcoves interrupt the through passages.
        let inner = 1.86+0.96*age;
        let recess = max(max(portal,x-inner),-x-1.16);
        d = min(d,max(ends,recess));
        // Leave a continuous landing inside the parent rock. The ends
        // turn into the jambs and the brow rolls out below each doorway.
        let run = max(-x-0.66+0.20*min(1.0,abs(a)/w)-0.36*h,x-0.95);
        let sill = max(max(run,abs(h+0.12)-0.14),ends-0.05);
        let wall = max(max(abs(x)-0.35,h-1.50),-h-0.16);
        d = max(d,-max(ends,min(sill,max(wall,-portal))));
    }
    // Rock left under the first terrace broadens towards the floor.
    let foot = max(abs(x-0.18)-0.51-0.31*max(0.0,-y-2.1),y+1.85);
    d = max(d,-max(foot,ends));
    return d;
}

// Each family of flutes has a fixed count around the trunk. As the trunk
// bends away from its axis the circumference can shrink to zero on a face.
// Lose the finer cuts first, before one groove spans fewer than a few cells.
fn fluting(r: f32, count: f32, cell: f32) -> f32 {
    let spacing = r/count; // circumference / count, in turns of 2pi
    return smoothstep(0.42*cell,1.22*cell,spacing);
}

fn chambers(p: vec3f, d: f32, cell: f32) -> f32 {
    let r = length(p.xz);
    let turn = atan2(p.z,select(1.0,p.x,r>0.01));
    let low = smoothstep(1.5,6.0,p.y)*(1.0-smoothstep(61.0,79.0,p.y))*(1.0-smoothstep(19.0,27.0,r));
    let a = turn+0.032*p.y+0.09*sin(0.26*p.y+2.0*turn)+0.039*cos(0.47*p.y-3.0*turn);
    let knot = length(vec2f(p.x+2.1,(p.y-23.0)*0.58));
    let off = 2.2*sin(0.44*p.y+turn) + 3.1*exp(-0.088*knot*knot);
    let shape = smoothstep(0.8,7.0,r);
    let flank = smoothstep(2.25,11.0,r);
    let fine = smoothstep(3.2,14.0,r);
    let flute = 0.93*sin(8.0*a+off)*fluting(r,8.0,cell)
        + 0.53*cos(17.0*a+0.62*off)*flank*fluting(r,17.0,cell)
        + 0.32*sin(33.0*a+off)*fine*fluting(r,33.0,cell);
    let split = 0.21*sin(54.0*a+1.25*flute+off)*fluting(r,54.0,cell)
        + 0.10*cos(95.0*a+1.3*flute)*fluting(r,95.0,cell);
    let rib = shape*flute*(1.0-smoothstep(0.35,2.5,cell));
    // The grain divides around a knot. Its hollow core has two weathered rims.
    let eye = length(vec2f(p.x-3.7+0.18*sin(1.1*p.y),0.49*(p.y-15.7)));
    let burl = (0.55*cos(4.1*eye)+0.20*cos(9.7*eye)-0.18)*(1.0-smoothstep(1.2,3.1,eye))*smoothstep(4.0,10.0,p.z);
    let grain = 0.084*sin(138.0*a+1.1*flute+1.6*sin(9.0*a+off)+1.3*p.y);
    let cuts = fine*(split+grain*fluting(r,138.0,cell));
    let wood = d + low*(rib+(cuts+burl)*(1.0-smoothstep(0.085,0.39,cell)));
    if (cell>=2.0) { return wood; }
    // Seven irregular flights around the trunk. Each includes a great hall,
    // a smaller adjoining aperture, and a chamber on the opposite side.
    var cave = 90.0;
    var lip = 0.0;
    for (var j=0u; j<7u; j++) {
        let t = f32(j);
        let dz = p.y - (12.0 + 8.3*t + 1.8*sin(2.1*t));
        if (abs(dz)>7.6) { continue; }
        let angle = 1.91*(t-1.0)+0.25*sin(3.0*t);
        let dir = vec2f(sin(angle),cos(angle));
        let x = dot(p.xz,vec2f(dir.y,-dir.x));
        let z = dot(p.xz,dir);
        let w = 1.68+0.51*sin(t*1.72);
        let q = vec3f(x+1.9*sin(1.9*t),dz,z);
        let main = arch(q,w,3.6,3.24+0.40*sin(t));
        let side = arch(q-vec3f(3.7,-0.53,0.0),0.83,3.1,2.2);
        let back = arch(vec3f(1.7-x,dz-1.02,-z),1.28,2.2,2.63);
        let there = min(main.x,min(side.x,back.x));
        cave = min(cave,there);
        lip = max(lip,max(main.y,max(side.y,back.y))*(1.0-smoothstep(5.0,7.45,abs(dz))));
    }
    // The lower gallery turns across the trunk. A bridge of untouched wood
    // separates the tall nave from the gallery above. The side windows sag.
    let nave = vec3f(p.x+0.23*p.y-2.4,p.y-8.8,p.z);
    let gate = arch(nave,2.64,5.0,3.65);
    let left = arch(nave-vec3f(-4.7,1.7,0.0),1.08,6.1,2.3);
    let right = arch(nave-vec3f(4.4,0.4,0.0),1.29,4.2,2.75);
    let balcony = arch(nave-vec3f(-1.4,5.72,0.0),1.33,5.7,1.72);
    let crossing = length(vec3f((nave.x-0.48*nave.y)*0.36,nave.y-0.8,nave.z-6.13))-2.0;
    cave = min(cave,min(min(gate.x,balcony.x),min(left.x,min(right.x,crossing))));
    lip = max(lip,max(max(left.y,right.y),max(gate.y,balcony.y)));
    // Keep the main flight corridor, carve sideways into its banks.
    if (cell<0.512 && p.z>3.0 && p.z<17.5 && abs(nave.x)<7.0 && abs(nave.y)<4.7) {
        let carved = arcade(nave,2.46,7.96,15.65,cave);
        cave = mix(cave,carved,1.0-smoothstep(0.13,0.45,cell));
    }
    // Ribs left standing inside the first two halls. Widen the roots and
    // the capitals, then draw the shaft sideways like a drip of resin.
    let centre = vec3f(p.x+1.90,p.y-21.85,p.z-4.7);
    let shaft = centre.x + 0.33*sin(centre.y*1.03) - 0.23*centre.y;
    let post = length(vec2f(abs(shaft)-1.59,centre.z+0.32*sin(centre.y+shaft)));
    let radius = 0.24 + 0.095*centre.y*centre.y;
    let col = max(post-radius,abs(centre.y)-3.45);
    let arc = abs(length(vec2f(shaft*0.87,centre.y-1.27))-1.36)-0.22;
    let bow = max(max(arc,1.25-centre.y),abs(centre.z)-0.49);
    let pier = max(length(vec2f(nave.x-0.74*sin(0.79*nave.y),nave.z-8.4))-0.35-0.12*nave.y*nave.y,abs(nave.y)-3.9);
    cave = max(cave,-min(min(col,bow),pier));
    let edge = 1.0-smoothstep(0.2,2.0,cell);
    let carved = max(wood-0.60*lip,-cave);
    // Smoothly relinquish the outer roots and upper forks.
    return mix(wood,carved,edge*low);
}

// Warped, uneven planes with a broad, rounded shoulder beside the split.
fn massive(q: vec3f) -> f32 {
    let b = q+0.18*sin(q.zxy*1.84+q*1.1)+0.047*sin(q.yzx*4.6);
    let v = vec3f(dot(b,vec3f(.91,.31,.38)),dot(b,vec3f(-.29,.83,-.34)),dot(b,vec3f(.23,-.26,.98)));
    let cuts = abs(sin(2.48*v+0.64*cos(v.zxy*2.35)));
    let gap = min(cuts.x,min(cuts.y,cuts.z));
    return 1.0-smoothstep(0.01,0.48,gap);
}

// The fallen wood is an independent outcrop. Its lower extent follows
// the local terrain. Rebuild the finer surface above the bearing points.
fn fallen_limb(at: vec3i, level: u32, ground: f32) -> f32 {
    if (level<6u || !near_tree_grid(at)) { return ground; }
    let p = tree_local(vec3f(at-TREE_ORIGIN)*STEP).yxz;
    if (abs(p.y)>16000.0) { return ground; }
    var parent = ground;
    if (level>=11u && abs(ground)<4.0) {
        let sap = seepage(p);
        let ridge = 0.50*sap.x+0.52*sap.z-0.17*sap.y;
        parent -= ridge*smoothstep(10.7,12.95,f32(level));
    }
    let q = on_fall(p*0.001);
    if (!by_fall(q)) { return parent; }
    let cell = cell_size(level)*0.001;
    var d = snag_at(q,cell);
    // Give the exposed granite the same block joints as its parent.
    if (cell<0.48 && abs(d)<0.85) {
        let stone = p*0.001;
        let wear = (massive(stone*0.63)-0.38)*0.39*(1.0-smoothstep(0.08,0.48,cell))+
            (massive(stone.yzx*2.25)-0.36)*0.098*(1.0-smoothstep(0.032,0.128,cell));
        d += min(wear,max(0.048,0.13+0.41*d))*(1.0-smoothstep(0.48,0.85,abs(d)));
    }
    if (q.x<3.0) {
        let face = crosscut(p)*0.001;
        let edge = length(face.xy) - 0.001*cambium(face.xy*1000.0);
        d = mix(d,edge,1.0-smoothstep(0.14,2.5,abs(face.z)));
        d = max(d,face.z);
    }
    let t = clamp(q.x,0.0,24.0);
    let exposed = smoothstep(-3.18+0.051*t,-2.84+0.051*t,q.y);
    let surface = 1.0-smoothstep(0.62,1.95,d);
    let wood = mix(parent,min(parent,d/cell),1.0-smoothstep(1.6,4.6,cell));
    return mix(wood,min(d/cell,3.75),surface*exposed*(1.0-smoothstep(1.1,2.9,cell)));
}

// A brick shares 19³ samples. Test the 512 records once across its lanes.
// Word 16 names the nonempty words. The other bits name run headers, in
// skeleton order, so both sides of a brick face still make the same joins.
var<workgroup> limbs_here: array<atomic<u32>,17>;
fn find_limbs(middle: vec3i, level: u32, lane: u32) {
    let cell = cell_size(level)*0.001;
    // The halo extends nine cells along each axis. Convert before taking
    // the difference, since the other hemisphere is outside signed range.
    let p = tree_local((vec3f(middle)-vec3f(TREE_ORIGIN))*STEP).yxz*0.001;
    let half_width = 15.6*cell; // 9*sqrt(3), rounded up
    let halls = abs(p.y-40.25)<=38.75+half_width && length(p.xz)<=27.0+half_width;
    // old_tree starts with 3.75 cells plus 1.1 km (5 in chambers).
    // Allow 1.10 km of bending, 0.8 for the box test, 0.01 for rounding.
    let limit = half_width+3.75*cell+select(1.1,5.0,halls)+1.91;
    if (any(abs(p-vec3f(0.0,53.0,0.0))>vec3f(121.0,90.0,77.0)+limit)) { return; }
    for (var i=lane;i<512u;i+=GROUP) {
        let v = fossil.limbs[i];
        if (v.a.w>=0.0 || any(max(v.a.xyz-p,p-v.b.xyz)>vec3f(limit))) { continue; }
        let word = i >> 5u;
        atomicOr(&limbs_here[word],1u << (i & 31u));
        atomicOr(&limbs_here[16],1u << word);
    }
}

fn old_tree(at: vec3i, level: u32, parent: f32) -> f32 {
    // Even a thin twig must keep its parent brick alive above the old horizon.
    // Start at 65 km per cell. Leave the finer octaves to raise the stone grain.
    if (any(abs(vec3f(at)-vec3f(TREE_ORIGIN))>vec3f(130000000.0))) { return parent; }
    let metres_ = tree_local(vec3f(at-TREE_ORIGIN)*STEP);
    let point = vec3f(metres_.y,metres_.x,metres_.z)*0.001;
    let cell = 0.001*cell_size(level);
    let reach = 3.75*cell;
    if (any(abs(point-vec3f(0.0,53.0,0.0)) > vec3f(121.0,90.0,77.0)+reach)) { return parent; }
    // Broad, continuous bends and smaller longitudinal furrows. Domain warping
    // keeps every fork joined to its parent, even at the ends of the twigs.
    let sine = sin(0.24*point.yzx+0.17*point.zxy);
    let wave = cos(0.84*point.zxy+0.19*point.xyz+sine);
    let detail = 1.0-smoothstep(0.2,1.6,cell);
    let p = point + vec3f(0.86,0.39,0.85)*sine + detail*0.24*wave;
    let hollow = dot(point.xz,point.xz)<729.0 && point.y<79.0 && point.y>1.5;
    let reach_ = reach + select(1.1,5.0,hollow);
    let front = smoothstep(1.2,5.1,point.y)*smoothstep(0.7,2.15,point.y/cell);
    let fabric = branch_fabric(metres_);
    var best = reach_;
    for (var words = atomicLoad(&limbs_here[16]); words!=0u; words &= words-1u) {
        let word = firstTrailingBit(words);
        for (var bits = atomicLoad(&limbs_here[word]); bits!=0u; bits &= bits-1u) {
            let index = 32u*word+firstTrailingBit(bits);
            let header = fossil.limbs[index];
            let gap = max(header.a.xyz-p,p-header.b.xyz);
            if (any(gap>vec3f(max(0.0,best+0.8)))) { continue; }
            let snapped = header.b.w>15.5;
            let pipes = header.b.w==12.0;
            let end = index+u32(-header.a.w);
            var previous = reach_;
            for (var i=index+1u;i<end;i++) {
                let v = fossil.limbs[i];
                let d = v.b.xyz-v.a.xyz;
                // Closest sphere on a taper. The nearest point on the centre line
                // itself would leave a change of slope at each end of the taper.
                let span = length(d);
                let tangent = d/span;
                let delta = p-v.a.xyz;
                let height = dot(delta,tangent);
                let dr = v.b.w-v.a.w;
                let slope = dr*inverseSqrt(max(0.00001,span*span-dr*dr));
                let along = clamp((height + slope*length(delta-height*tangent))/span,0.0,1.0);
                let phase = p-mix(v.a.xyz,v.b.xyz,along);
                let width = mix(v.a.w,v.b.w,along);
                var sdf = length(phase)-width;
                if (cell<0.58 && sdf < best + 1.5 && abs(sdf)<3.0) {
                    // Two pieces of a run share a tangent and a twist at their common
                    // knot. A box or the end marker separates unrelated branches.
                    let prev = fossil.limbs[i-1u];
                    let next = fossil.limbs[min(i+1u,511u)];
                    var a = tangent;
                    var b = tangent;
                    if (prev.a.w>0.0) { a = normalize(normalize(prev.b.xyz-prev.a.xyz)+tangent); }
                    if (next.a.w>0.0 && i<511u) { b = normalize(tangent+normalize(next.b.xyz-next.a.xyz)); }
                    let axis = normalize(mix(a,b,along));
                    let across = phase-axis*dot(axis,phase);
                    let n = across / max(0.08,length(across));
                    let spin = 0.26*sin(dot(p,vec3f(0.087,0.21,0.12)))+0.10*wave.y;
                    let flow = n + spin*cross(axis,n);
                    let split = cos(dot(flow,vec3f(11.0,7.0,-14.0))+0.7*sine.z);
                    let core = sin(dot(flow,vec3f(4.4,-8.7,3.5))+0.38*wave.x);
                    let hair = sin(dot(flow,vec3f(19.0,-27.0,24.0))+1.7*split);
                    let pitch = min(0.52,0.13*width)*smoothstep(0.20,0.78,length(across)/width)*(1.0-smoothstep(1.5,3.0,abs(sdf)));
                    // Massive cross sections are broken along planes. Fluted wood
                    // keeps its narrow waists. Bedrock shelves fan out horizontally.
                    let face = abs(vec3f(dot(n,vec3f(.81,.49,.32)),dot(n,vec3f(-.49,.87,-.12)),dot(n,vec3f(-.337,-.064,.94))));
                    let angle = max(face.x,max(face.y,face.z));
                    let facet = 4.7*(angle-0.85)*fabric.x + 1.17*fabric.y*(abs(n.y)-0.6);
                    let grain = (0.78*core+0.46*split+0.23*hair)*(0.14+0.67*fabric.w+0.55*fabric.z);
                    sdf += pitch*clamp(grain+facet,-1.34,1.34)*(1.0-smoothstep(0.075,0.58,cell));
                }
                // A clean cross fracture at the end of a column, chipped at its lip.
                if (pipes && cell<0.58 && fossil.limbs[min(i+1u,511u)].a.w<=0.0) {
                    let cut = height-span+0.037*sin(7.6*p.x-3.1*p.z);
                    sdf = max(sdf,cut-v.b.w*smoothstep(0.12,0.58,cell));
                }
                if (snapped) {
                    // A ragged tensile break, stepped back between surviving splinters.
                    let q = p-vec3f(37.8,35.8,13.8);
                    let across = dot(q,vec3f(-0.56,0.0,0.83));
                    let grain = sin(3.7*across+0.71*sin(1.3*q.y))+0.44*sin(8.1*across+q.y);
                    let lip = 1.12*abs(across+0.26*q.y)-1.53+0.37*grain;
                    let end = dot(q,vec3f(0.69,-0.47,0.55))-lip-0.19*sin(5.1*q.y);
                    sdf = max(sdf,end);
                }
                // A small fillet only between neighbours, never between separate
                // fingers, never an accumulated smooth union at a crowded fork.
                let fillet = min(0.88,0.25*width);
                let blend = max(0.0,1.0-abs(previous-sdf)/fillet);
                let join = select(0.0,0.25*fillet*blend*blend,previous<reach_ && sdf<reach_);
                best = min(best,min(sdf,previous)-join);
                previous = sdf;
            }
        }
    }
    // A coarse voxel must not lift a whole continent in the finer field.
    // Only unite the foot with the ground once the roots span several cells.
    if (best>=reach_) { return mix(parent,max(parent,3.75),front); }
    if (hollow) { best = chambers(point,best,cell); }
    if (cell<0.55 && abs(best)<2.0 && point.y>1.0) {
        let weight = (1.0-0.76*spring_deposit(point))*smoothstep(1.0,8.0,point.y)*(1.0-smoothstep(0.5,2.0,abs(best)));
        // At hundreds of metres across, split the stone into knuckles
        // and overhanging shelves. This changes silhouettes and footing.
        let u = p+0.098*wave;
        let joint = massive(u*0.63);
        let bed = flagstone(u.yxz,2.8);
        let flutes = sin(4.8*u.x+2.1*u.z+1.5*wave.y)*cos(3.6*u.z-0.51*u.y);
        let weather = fabric.x*(joint-0.38)*0.51 + 0.48*fabric.y*bed + 0.19*fabric.z*flutes;
        // Protect the solid centre of the slender outer twigs.
        let wear = weight*weather*(1.0-smoothstep(0.08,0.48,cell));
        best += min(wear,max(0.07,0.24+0.56*best));
        if (cell<0.128) {
            let blocks = massive(u.yzx*2.25);
            best += weight*(0.12*fabric.x*(blocks-0.36)+0.085*fabric.y*flagstone(u.yxz,0.58))*(1.0-smoothstep(0.032,0.128,cell));
        }
    }
    // Extrude fractured ribs only from the final solid surface. Fade out
    // well before a cell spans a column. The 0.83 km maximum projection
    // fits the 1.1 km search margin even on the last twig.
    if (cell<0.42 && best<0.90) {
        let growth = lode(point,fabric,false);
        let vein = growth.strand;
        let seam = vein.x;
        if (seam>0.0) {
            let face = pipe_face(point,vein);
            let exposed = smoothstep(0.06,0.94,seam);
            let cap = (0.14+0.45*face.y*face.y)*exposed;
            let wall = (0.038-face.x)*0.83;
            let spine = 0.18*seam+0.06*seam*seam;
            let shoulder = best-spine;
            let column = min(shoulder,max(wall,shoulder-cap));
            let lip = smoothstep(0.0,0.75,seam)*(1.0-smoothstep(0.06,0.42,cell));
            let crest = vein_crests(vein);
            let beds = best-exposed*(0.12+0.24*crest.x);
            let cords = best-exposed*(0.09+0.32*crest.y*crest.y);
            best = mix(best,dot(growth.mineral,vec3f(column,beds,cords)),lip);
        }
    }
    // Cut after fluting and weathering, in physical space. Narrow the
    // shared collar into the weathered sides behind each matching face.
    let face = crosscut(metres_.yxz)*0.001;
    if (point.y>25.0 && abs(face.z)<7.0 && length(face.xy)<6.0) {
        let r = length(face.xy);
        let close = 1.0-smoothstep(0.18,2.65,abs(face.z));
        let collar = r-0.001*cambium(face.xy*1000.0);
        best = mix(best,max(collar,best-0.91),close*(1.0-smoothstep(4.4,5.9,r)));
        best = max(best,min(face.z,min(6.0-r,7.0-face.z)));
    }
    // The normal terrain bound assumes no cut deeper than 1.35 cells.
    // Until the vaulted cuts resolve, this is negative wood, but neither
    // a sealed hull nor an excuse to drop a whole eighth of the next level.
    if (hollow && cell >= 0.256) { best = max(best, -0.90*cell); }
    let tree = best/cell;
    let planted = (1.0-smoothstep(4.0,16.0,cell))*(1.0-smoothstep(2.9,3.75,tree));
    return mix(mix(parent,min(parent,tree),planted),min(tree,3.75),front);
}
