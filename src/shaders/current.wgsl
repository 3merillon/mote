// WHY: every wave has motion below its crest. Extend the eight incident
// trains through the entire sea. Directions lie in the local tangent plane.

// Project each sample into the catchment, including those across
// the river when the observer is still standing on the dry bank.
fn river_point(p: vec3f) -> vec2f {
    return sea.reach+vec2f(dot(p,sea.west),dot(p,sea.north));
}
fn downstream(p: vec3f) -> vec3f {
    if (sea.stream==0.0) { return vec3f(0); }
    let q = river_point(p);
    let r = select(HIGHLAND,LOWLAND,sea.stream==2.0);
    let course = channel(r,q.x);
    let across = (q.y-course.x)/course.z;
    let inlet = smoothstep(14200.0,19000.0,q.x)*(1.0-smoothstep(34500.0,35900.0,q.x));
    let speed = inlet*select(1.32,0.49,sea.stream==2.0)*r.z/course.z*max(0.0,1.0-across*across);
    return -sea.current*speed*(sea.west+course.y*sea.north);
}

// The fourth component is wave pressure divided by density in m²/s².
fn incident_flow(top: vec3f, up: vec3f, depth: f32, age: f32) -> vec4f {
    var velocity = vec3f(0);
    var head = 0.0;
    for (var i = 0u; i < 8u; i++) {
        let w = waves[i];
        let d = w.vector - up * dot(w.vector, up);
        let k = max(0.00001, length(d));
        let phase = dot(w.vector, top) + w.phase + age * w.omega;
        let a = w.amplitude * exp(-k * max(0.0, depth));
        let rise = a * sin(phase);
        head += rise;
        velocity += w.omega * (sea.current * rise * d / k - up * (a * cos(phase)));
    }
    return sea.swell * vec4f(velocity, 9.81 * head) + vec4f(downstream(top),0);
}
