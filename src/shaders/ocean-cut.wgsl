// WHY: the flux through a partly submerged rock face depends on its open
// area. Sample the corners on the pressure lattice, including its far rim.
// The fine parcel cache is sparse and cannot cover an underwater dive.
@group(0) @binding(9) var<storage,read_write> distances: array<f32>;
@group(0) @binding(15) var<storage,read_write> apertures: array<vec2u>;

fn corner_index(q: vec3i) -> u32 {
    return u32(q.x+(SIZE.x+1)*(q.y+(SIZE.y+1)*q.z));
}

@compute @workgroup_size(8,8)
fn corners(@builtin(global_invocation_id) id: vec3u) {
    let q = vec3i(i32(id.x),i32(id.y)%(SIZE.y+1),i32(id.y)/(SIZE.y+1));
    if (any(q>SIZE)) { return; }
    let h = 2.0*sea.cell;
    let xy = vec2f(q.xy)-0.5*vec2f(SIZE.xy)-sea.volume.xy;
    let depth = h*(f32(SIZE.z-q.z)-sea.volume.z);
    let p = h*(xy.x*sea.across+xy.y*sea.along)-(sea.height+depth)*normalize(-F.middle);
    distances[corner_index(q)] = solid_at(p,2.0*h).w;
}

// The lone corner on one side cuts off a similar triangle. Its area
// fraction is the product of the two edge fractions at the zero contour.
fn open_triangle(a: f32, b: f32, c: f32) -> f32 {
    let lo = min(a,min(b,c));
    let hi = max(a,max(b,c));
    if (lo>=0.0) { return 1.0; }
    if (hi<=0.0) { return 0.0; }
    let mid = clamp(c,min(a,b),max(a,b));
    if (mid>=0.0) { return 1.0-lo*lo/((mid-lo)*(hi-lo)); }
    return hi*hi/((hi-mid)*(hi-lo));
}

// Take the same four samples in the same order from either cell.
// Average both diagonals so a rotation cannot favour one split.
fn aperture(a: f32, b: f32, c: f32, d: f32) -> f32 {
    return 0.25*(open_triangle(a,b,c)+open_triangle(a,b,d)+open_triangle(a,c,d)+open_triangle(b,c,d));
}

@compute @workgroup_size(8,8)
fn cut_divergence(@builtin(global_invocation_id) id: vec3u) {
    let q = voxel(id);
    let i = index_of(q);
    let v = flow[i];
    pressure[i] = 0.0;
    if (v.w == -1.0) {
        cells[i] = Cell(0.0,SOLID);
        apertures[i] = vec2u(0);
        return;
    }
    let a = distances[corner_index(q)];
    let b = distances[corner_index(q+X)];
    let c = distances[corner_index(q+Y)];
    let d = distances[corner_index(q+X+Y)];
    let e = distances[corner_index(q+Z)];
    let f = distances[corner_index(q+X+Z)];
    let g = distances[corner_index(q+Y+Z)];
    let h = distances[corner_index(q+X+Y+Z)];
    var low = vec3f(1);
    var high = vec3f(1);
    if (any(vec4f(a,b,c,d)<vec4f(0)) || any(vec4f(e,f,g,h)<vec4f(0))) {
        low = vec3f(aperture(a,c,e,g),aperture(a,b,e,f),aperture(a,b,c,d));
        high = vec3f(aperture(b,d,f,h),aperture(c,d,g,h),aperture(e,f,g,h));
    }
    let l = neighbour(q-X); let back = neighbour(q-Y); let down = neighbour(q-Z);
    // A solid centre has no pressure unknown. Seal both sides of its faces.
    low = select(low,vec3f(0),vec3f(l.w,back.w,down.w)==vec3f(-1));
    high = select(high,vec3f(0),vec3f(neighbour(q+X).w,neighbour(q+Y).w,neighbour(q+Z).w)==vec3f(-1));
    // Round once before computing flux so the pressure matrix uses exactly
    // the same area. The spare byte on each side is zero.
    let packed = vec2u(pack4x8unorm(vec4f(low,0)),pack4x8unorm(vec4f(high,0)));
    apertures[i] = packed;
    low = unpack4x8unorm(packed.x).xyz;
    high = unpack4x8unorm(packed.y).xyz;
    let blocked = dot(select(vec3u(0),vec3u(1,2,4),low==vec3f(0)),vec3u(1))
                | dot(select(vec3u(0),vec3u(8,16,32),high==vec3f(0)),vec3u(1));
    // Air still owns the lower faces of the water beside it.
    let incoming = select(vec3f(l.x,back.y,down.z),v.xyz,q==vec3i(0));
    let delta = dot(high,v.xyz)-dot(low,incoming);
    cells[i] = Cell(delta,blocked | select(0u,AIR,v.w == -2.0));
}

// Store speed on the open part of each face. Its projected flux is
// area*(speed-pressure_jump), so only the pressure stencil and divergence
// carry area. Multiplying again in project would damp every passing wave.
@compute @workgroup_size(8,8)
fn cut_relax(@builtin(global_invocation_id) id: vec3u) {
    let q = voxel(id);
    let i = index_of(q);
    let w = cells[i].walls;
    if (w>=SOLID || w==63u) { improved[i]=0.0; return; }
    let p = pressure[i];
    let area = apertures[i];
    let low = unpack4x8unorm(area.x).xyz;
    let high = unpack4x8unorm(area.y).xyz;
    let left = vec3f(adjacent(q-X,p,w,1u),adjacent(q-Y,p,w,2u),adjacent(q-Z,p,w,4u));
    let right = vec3f(adjacent(q+X,p,w,8u),adjacent(q+Y,p,w,16u),adjacent(q+Z,p,w,32u));
    let residual = dot(low,left-p)+dot(high,right-p)-cells[i].divergence;
    // Under-relax narrow slivers to avoid large impulses at a closing gap.
    improved[i] = p+residual/max(2.0,dot(low+high,vec3f(1)));
}
