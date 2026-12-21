// WHY: a detached chip is a convex splat. Its four arms are offsets
// from its centre in world axes. Only the centre uses bank coordinates.
struct Shard {
    centre : vec3f, age : f32,
    speed : vec3f, sleep : f32,
    spin : vec3f, radius : f32,
    bevel : vec4f, // fraction removed at each corner
    a : vec3f, b : vec3f, c : vec3f, d : vec3f,
}

// Leave chip slots fixed as more cuts arrive. Large pieces start at 48.
fn fragment(f:Frame,k:u32) -> u32 {
    return select(k,48u+k-6u*f.breaks,k>=6u*f.breaks);
}

fn face_of(a:vec3f,b:vec3f,c:vec3f) -> vec4f {
    let normal = normalize(cross(b-a,c-a));
    let n = select(-normal,normal,dot(normal,a)>0.0);
    return vec4f(n,dot(n,a));
}

// The same eight planes clip the view ray and the ray towards the sun.
fn chip_planes(s: Shard) -> array<vec4f,8> {
    let faces=array(face_of(s.b,s.c,s.d),face_of(s.c,s.a,s.d),face_of(s.a,s.b,s.d),face_of(s.a,s.b,s.c));
    let corners=array(s.a,s.b,s.c,s.d);
    var planes:array<vec4f,8>;
    for (var i=0u;i<4u;i++) {
        let face=faces[i];
        planes[i]=face;
        planes[i+4u]=vec4f(-face.xyz,-mix(dot(corners[i],face.xyz),face.w,s.bevel[i]));
    }
    return planes;
}
