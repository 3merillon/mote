//! uses field forest stones stored sand owner shard rubble
// WHY: the ground exists only on the card, so this tells the host where it is: under the eye, and around the
// way it is going, and how high the land is there. The host lays out the same points: see src/world/walker.ts.

// Four numbers for each: a ray down leaves its height, a point its way out and how far. The points' heights come last, behind the trunks (branches.wgsl).
@group(0) @binding(3) var<storage, read_write> answers : array<f32>;

@group(0) @binding(4) var surface: texture_2d<f32>;
@group(0) @binding(5) var<storage,read> hits: array<vec2u>;
@group(0) @binding(6) var<storage,read> colours: array<u32>;
@group(0) @binding(7) var<storage,read> stock: array<Stock>;

const UNDER = 25u;      // 5 x 5 rays down, a quarter of a metre apart
const ALONG = 39u;      // points along the way, closer together near the eye
const TOPS = 64u * 4u + ALONG * 8u;
const SECONDS = 0.8;    // as far as the eye gets in this time
const OVER = 8.0;       // metres: a point in rock is told where the open air begins above it, up to here

const PATIENCE = 700u;  // steps a ray may take

// The parent's field is near enough for a foot: what it lacks is a few pixels high.
fn exact(leaf: Leaf, p: vec3f) -> vec4f {
    return chipped_field(p,coarse(leaf,p),leaf.edge/16.0);
}
// Its value alone: a slope is more work, and only a broken edge asks for one.
fn value_at(leaf: Leaf, p: vec3f) -> f32 {
    let rough = coarse_value(leaf,p);
    if (F.breaks==0u || abs(rough*leaf.edge/16.0)>0.26) { return rough; }
    return exact(leaf,p).w;
}

// A box in the store, drawn in by a hair, so that rounding never puts a point in the wrong neighbour.
fn holds(leaf: Leaf, p: vec3f) -> bool {
    let hair = leaf.edge*1e-5;
    return leaf.edge>0.0 && all(p>=leaf.low+hair) && all(p<=leaf.low+leaf.edge-hair);
}
// The brick at p: the last one, or found from `above`, a brick that holds the whole piece of ground the ray is
// likely to meet, or from the top of the world.
fn next_leaf(last: Leaf, above: Leaf, p: vec3f) -> Leaf {
    if (holds(last,p)) { return last; }
    if (holds(above,p)) { return descend(above,p,DEEPEST,false,p); }
    return leaf_at(p);
}

// How far along a ray the ground lies, below zero for never. The same steps as `march`, which the checks use, but it
// keeps the brick it stands in, starts further down the tree and asks for no slope, in about half the time.
fn to_ground(from_: vec3f, ray: vec3f, last: f32) -> f32 {
    let speed = length(ray);
    let inverse = 1.0/select(ray,vec3f(1e-9),abs(ray)<vec3f(1e-9));
    let a = (vec3f(ROOT_LOW)*ROOT_CELL*16.0+F.middle-from_)*inverse;
    let b = (vec3f(ROOT_LOW+ROOTS)*ROOT_CELL*16.0+F.middle-from_)*inverse;
    let enter = max(max(min(a.x,b.x),min(a.y,b.y)),min(a.z,b.z));
    let leave = min(min(max(a.x,b.x),max(a.y,b.y)),max(a.z,b.z));
    if (enter>leave) { return -1.0; }
    var t = max(0.0,enter+1e-3);
    let end = min(last,leave);
    if (t>=end) { return -1.0; }
    let start = from_+ray*t;
    let above = descend(tree_root(start),start,DEEPEST,true,from_+ray*min(end,t+6.0));
    var leaf = Leaf(NONE,0u,0u,1.0,vec3i(0),vec3f(0.0),0.0,NONE);
    var old = t;
    for (var step = 0u; step<PATIENCE && t<end; step++) {
        let p = from_+ray*t;
        leaf = next_leaf(leaf,above,p);
        if (leaf.edge==0.0) { break; }
        let h = leaf.edge/16.0;
        let d = value_at(leaf,p);
        if (d<=0.0) {
            var lo = old; var hi = t;
            for (var k = 0u; k<9u; k++) {
                let mid = 0.5*(lo+hi);
                let m = from_+ray*mid;
                leaf = next_leaf(leaf,above,m);
                if (value_at(leaf,m)<=0.0) { hi = mid; } else { lo = mid; }
            }
            return hi;
        }
        old = t;
        // Never further than the brick's far side plus a little, where the ground may be finer.
        let x = (leaf.low-from_)*inverse;
        let y = (leaf.low+leaf.edge-from_)*inverse;
        let out = min(min(max(x.x,y.x),max(x.y,y.y)),max(x.z,y.z));
        t = min(t+max(d*0.42,0.05)*h/speed,max(out,t)+0.02*h/speed);
    }
    return -1.0;
}

// How far the nearest rock is, below zero inside it, and the way out. The field grows about as fast as the
// distance does; where it grows slower or faster its slope says so.
fn rock_at(p: vec3f) -> vec4f {
    let edit = sand_at(p);
    let base = p-F.tread_up*edit.x;
    let leaf = leaf_at(base);
    let world = p - F.middle;
    if (leaf.edge == 0.0) { return vec4f(normalize(world), base_height(world)); }
    let bed = exact(leaf, base);
    let v = vec4f(tread_slope(F,bed.xyz,edit),bed.w);
    let steep = max(length(v.xyz), 1e-3);
    return rubble_gap(p,vec4f(v.xyz / steep, v.w * leaf.edge / 16.0 / max(steep, 0.4)));
}

const FOR_SPLITS=false;
var<workgroup> matches: array<Stone,48>;
var<workgroup> cells: array<vec3i,48>;
var<workgroup> scores: array<f32,48>;
var<workgroup> winner: u32;

// Eight nearest owner cells in each of the six rigid classes. Ask the
// uncut surface. The nearest face with the right slope owns the hit.
fn find_owner(i:u32) {
    if (i<48u) {
        scores[i]=1e6;
        let pixel=vec2u(vec2f(F.width,F.height))/2u;
        let hit=hits[pixel.x+pixel.y*u32(F.width)];
        let number=hit.x&NUMBER;
        let depth=bitcast<f32>(hit.y);
        if (number<FRAGMENT && depth>0.2 && (colours[number]&STONE_BIT)!=0u) {
            let p=F.ahead/depth;
            let size=17u+i/8u;
            let bits=vec3u(ROOT_BITS-1u-size);
            let home=F.eye_at>>bits;
            let span=cell_size(size)*8.0;
            let lower=home+vec3i(floor((p-from_eye(F,home<<bits))/span-0.5));
            let c=lower+vec3i(vec3u(i&1u,(i>>1u)&1u,(i>>2u)&1u));
            var s=candidate(size,c);
            if (s.size!=0u) {
                let h=cell_size(size);
                let base=from_eye(F,c<<bits);
                let d=stone_at(s,(p-base)/h);
                let normal=normalize(coarse(leaf_at(p),p).xyz);
                let error=abs(d.w)*h+0.08*(1.0-clamp(dot(d.xyz,normal),-1.0,1.0));
                if (error<0.032+0.07*s.bound*h) {
                    scores[i]=error;
                    cells[i]=c;
                    s.at=bank_point(F,base+s.at*h);
                    matches[i]=s;
                }
            }
        }
    }
    workgroupBarrier();
    if (i==0u) {
        winner=48u;
        var best=1e6;
        for (var j=0u;j<48u;j++) {
            if (scores[j]<best) { winner=j; best=scores[j]; }
        }
    }
    workgroupBarrier();
}

fn write_(i: u32, answer: vec4f) {
    for (var k = 0u; k < 4u; k++) { answers[i * 4u + k] = answer[k]; }
}

// How high the ground lies under a point in the open, seen from there, so below zero; 1e9 where the point is in rock.
fn ground_from(at: vec3f, down: vec3f) -> f32 {
    if (rock_at(at).w <= 0.0) { return 1e9; }
    let far = to_ground(at, down, 1e8);
    return select(1e9, -far, far >= 0.0);
}

// What every frame asks: the ground under the eye, or how far the rock is along the way.
fn probe(i: u32) -> vec4f {
    let down = F.down;
    if (i < UNDER) {
        let side = normalize(cross(down, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(down.x) > 0.8)));
        let other = cross(down, side);
        let at = F.feet + (side * (f32(i % 5u) - 2.0) + other * (f32(i / 5u) - 2.0)) * 0.25;
        // The answer is the height of the ground above the ray's start, so it is below zero over open ground. A
        // ray that starts in rock knows nothing: what is above may be an arch, and no place to stand.
        var height = 1e9;
        if (rock_at(at).w > 0.0) {
            // Shift the start back to the stored surface. This also
            // works while kneeling below the old lip of a deep hollow.
            let far = to_ground(at-F.tread_up*sand_at(at).x, down, 1e8);
            height = select(1e9, -far, far >= 0.0);
            if (F.destroyed>0u && far>=0.0) {
                let q=bank_point(F,at);
                // The rubble and its empty-column sentinel are local to
                // the bay. On another continent the tangent plane is far overhead.
                if (abs(q.y)<100000.0) { height=max(height,rubble_top(q)-q.y); }
            }
        }
        var extra = vec3f(0);
        if (i==12u && height<0.0 && height > -3.0) {
            let foot = bank_point(F,at-down*height);
            if (sand_cover(foot)>0.5) { extra = foot; }
        }
        // What lies under the walker, away from the bay.
        if (i==24u && height<0.0 && height > -3.0) { extra.z = soil_at(Spot(F.eye_at,F.eye_rest+F.feet-down*height)); }
        return vec4f(height,extra);
    }
    // Round the world, as seen from the eye. Written so that no large number is taken from another.
    let seconds = SECONDS * pow(f32(i - UNDER) / f32(ALONG - 1u), 1.5);
    let angle = F.arc * seconds;
    let rise = F.rise * seconds;
    let away = length(F.middle);
    let half_ = sin(0.5 * angle);
    let p = -down * (rise * cos(angle) - 2.0 * away * half_ * half_) + F.course * ((away + rise) * sin(angle));
    let rock = rock_at(p);
    // A stone in the way has a top, and a flight goes over it; a wall has none.
    if ((F.flags & ASK_TOPS) != 0u) {
        let lift = select(0.0, OVER, rock.w <= 0.0);
        let straight = normalize(F.middle - p);
        let high = ground_from(p - straight * lift, straight);
        answers[TOPS + i - UNDER] = select(high + lift, 1e9, high > 1e8);
    }
    return rock;
}

// Each probe is a group of its own, or the card runs all 64 in step and every one waits for the longest ray.
@compute @workgroup_size(1)
fn walk(@builtin(workgroup_id) id: vec3u) { write_(id.x, probe(id.x)); }

// With the shovel in hand the same, and what it would dig. The search for the stone's owner is shared by one group.
@compute @workgroup_size(64)
fn main(@builtin(local_invocation_index) i: u32) {
    if (F.deposit.w>0.0) { find_owner(i); }
    let answer = probe(i);
    var extra = answer.yzw;
    if (F.deposit.w>0.0 && i<UNDER && i!=12u) {
        let pixel = vec2u(vec2f(F.width,F.height))/2u;
        let hit = hits[pixel.x+pixel.y*u32(F.width)];
        let number = hit.x&NUMBER;
        let depth = bitcast<f32>(hit.y);
        if (number<FRAGMENT && depth>0.2 && abs(textureLoad(surface,pixel,0).w)>0.0) {
            let material = colours[number];
            let p = F.ahead/depth;
            let base = p-F.tread_up*loose_at(p,material).x;
            let local = tread_point(F,base);
            let bay = sand_cover(bank_point(F,base))>0.5;
            let stone = (material & STONE_BIT)!=0u;
            var soil = 1.0;
            if (!bay) { soil = select(soil_at(Spot(F.eye_at,F.eye_rest+base)),0.0,stone); }
            if (soil>0.0) {
                if (stone) {
                    if (i==0u) { extra = local; }
                    if (i==1u) { extra.z = -1.0; }
                    if (i==3u) { extra = unpack_colour(material); }
                    if (winner<48u) {
                        let s=matches[winner];
                        let h=cell_size(s.size);
                        let inv=h/dot(s.x,cross(s.y,s.z));
                        if (i==4u) { extra=vec3f(cells[winner]); }
                        if (i==5u) { extra=s.at; }
                        if (i==6u) { extra=inv*cross(s.y,s.z); }
                        if (i==7u) { extra=inv*cross(s.z,s.x); }
                        if (i==8u) { extra=vec3f(f32(s.size),length(inv*cross(s.x,s.y)),scores[winner]); }
                    }
                    if (i==2u) { extra = normalize(coarse(leaf_at(base),base).xyz-F.ahead*0.001); }
                } else if (i<=1u) {
                    let n = normalize(coarse(leaf_at(base),base).xyz);
                    let steep = dot(n,F.tread_up);
                    if (steep>0.84 && (!bay || unpack_colour(material).r>1.32*unpack_colour(material).b)) {
                        extra = select(local,vec3f(-dot(n,F.tread_x)/steep,-dot(n,F.tread_z)/steep,soil),i==1u);
                    }
                } else {
                    // Survey the unedited rim on a fixed 20 cm grid. The
                    // other 22 ground rays have 66 unused components. It leaves the
                    // last one free, where `probe` says what lies underfoot.
                    let first = floor(local.xz*5.0)-3.0;
                    let slot = select(i-2u,i-3u,i>12u);
                    for (var k=0u; k<3u; k++) {
                        let j = 3u*slot+k;
                        if (j>=64u) { break; }
                        let shift = (first+vec2f(f32(j%8u),f32(j/8u)))*0.2-local.xz;
                        let start = base+shift.x*F.tread_x+shift.y*F.tread_z+0.75*F.tread_up;
                        let bed = to_ground(start,-F.tread_up,1.5);
                        extra[k] = local.y+0.75-select(1.5,bed,bed>=0.0);
                    }
                }
            }
        }
    }
    write_(i, vec4f(answer.x,extra));
}
