//! uses field forest stones stored march sand owner shard rubble
// WHY: the ground exists only on the card, so this tells the host where it is: under the eye, and around the
// way it is going. The host lays out the same points: see src/world/walker.ts.

@group(0) @binding(3) var<storage, read_write> answers : array<vec4f>;

@group(0) @binding(4) var surface: texture_2d<f32>;
@group(0) @binding(5) var<storage,read> hits: array<vec2u>;
@group(0) @binding(6) var<storage,read> colours: array<u32>;

const UNDER = 25u;      // 5 x 5 rays down, a quarter of a metre apart
const ALONG = 39u;      // points along the way, closer together near the eye
const SECONDS = 0.8;    // as far as the eye gets in this time

// The parent's field is near enough for a foot: what it lacks is a few pixels high.
const TALLEST = 0.0;
const PATIENCE = 700u;
fn exact(leaf: Leaf, p: vec3f) -> vec4f {
    return chipped_field(p,coarse(leaf,p),leaf.edge/16.0);
}

// How far the nearest rock is, below zero inside it, and the way out. The field grows about as fast as the
// distance does; where it grows slower or faster its slope says so.
fn rock_at(p: vec3f) -> vec4f {
    let edit = sand_at(p);
    let base = p-BANK_UP*edit.x;
    let leaf = leaf_at(base);
    let world = p - F.middle;
    if (leaf.edge == 0.0) { return vec4f(normalize(world), base_height(world)); }
    let bed = exact(leaf, base);
    let v = vec4f(bed.xyz-dot(bed.xyz,BANK_UP)*(BANK_X*edit.y+BANK_Z*edit.z),bed.w);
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
        let depth=bitcast<f32>(hit.y);
        if (hit.x<0x80000000u && depth>0.2 && (colours[hit.x]&STONE_BIT)!=0u) {
            let p=F.ahead/depth;
            let size=17u+i/8u;
            let bits=vec3u(ROOT_BITS-1u-size);
            let home=F.eye_at>>bits;
            let span=cell_size(size)*8.0;
            let lower=home+vec3i(floor((p-from_eye(F,home<<bits))/span-0.5));
            let c=lower+vec3i(vec3u(i&1u,(i>>1u)&1u,(i>>2u)&1u));
            var s=candidate(size,c,c*APART,1.0);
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

@compute @workgroup_size(64)
fn main(@builtin(local_invocation_index) i: u32) {
    if (F.deposit.w>0.0) { find_owner(i); }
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
            let base = at-BANK_UP*sand_at(at).x;
            let hit = march(base, down, 0.0, 1e8, 1.0);
            height = select(1e9, -hit.t, hit.t >= 0.0);
            if (F.destroyed>0u && hit.t>=0.0) {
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
        if (F.deposit.w>0.0 && i!=12u) {
            let pixel = vec2u(vec2f(F.width,F.height))/2u;
            let hit = hits[pixel.x+pixel.y*u32(F.width)];
            let depth = bitcast<f32>(hit.y);
            if (hit.x<0x80000000u && depth>0.2 && abs(textureLoad(surface,pixel,0).w)>0.0) {
                let material = colours[hit.x];
                let p = F.ahead/depth;
                let base = p-BANK_UP*loose_at(p,material).x;
                let local = bank_point(F,base);
                if (sand_cover(local)>0.5) {
                    if ((material & STONE_BIT)!=0u) {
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
                        let steep = dot(n,BANK_UP);
                        if (steep>0.84 && unpack_colour(material).r>1.32*unpack_colour(material).b) {
                            extra = select(local,vec3f(-dot(n,BANK_X)/steep,-dot(n,BANK_Z)/steep,1.0),i==1u);
                        }
                    } else {
                        // Survey the unedited rim on a fixed 20 cm grid. The
                        // other 22 ground rays have 66 unused components.
                        let first = floor(local.xz*5.0)-3.0;
                        let slot = select(i-2u,i-3u,i>12u);
                        for (var k=0u; k<3u; k++) {
                            let j = 3u*slot+k;
                            if (j>=64u) { break; }
                            let shift = (first+vec2f(f32(j%8u),f32(j/8u)))*0.2-local.xz;
                            let start = base+shift.x*BANK_X+shift.y*BANK_Z+0.75*BANK_UP;
                            let bed = march(start,-BANK_UP,0.0,1.5,1.0);
                            extra[k] = local.y+0.75-select(1.5,bed.t,bed.t>=0.0);
                        }
                    }
                }
            }
        }
        answers[i] = vec4f(height,extra);
        return;
    }
    // Round the world, as seen from the eye. Written so that no large number is taken from another.
    let seconds = SECONDS * pow(f32(i - UNDER) / f32(ALONG - 1u), 1.5);
    let angle = F.arc * seconds;
    let rise = F.rise * seconds;
    let away = length(F.middle);
    let half_ = sin(0.5 * angle);
    answers[i] = rock_at(-down * (rise * cos(angle) - 2.0 * away * half_ * half_) + F.course * ((away + rise) * sin(angle)));
}
