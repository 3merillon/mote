//! uses field sea swell breaker current linen volume
// WHY: a fold can be above the crest while its hem is in the wash.
// Sample the same breaking surface the eye sees, once per knot per frame.
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read_write> knots: array<Knot>;
@group(0) @binding(2) var<uniform> L: Loom;
@group(0) @binding(4) var level_: sampler;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let k = id.x;
    let p = L.origin + world(knots[k].p);
    let up = normalize(-F.middle);
    let high = sea.height + dot(up-sea.grade,p);
    let front = breaker(p,up,sea.swell);
    let depth = elevation(p,sea.swell) - high;
    knots[k].depth = depth;
    var flow = vec3f(0);
    if (sea.moving != 0u && depth > -0.25) {
        // Orbital velocity, attenuated by wavelength as in swimming().
        let q = p - front.tilt;
        var rise = 0.0;
        var speed = 0.0;
        var orbital = vec3f(0);
        for (var i=0u;i<8u;i++) {
            let w = waves[i];
            let phase = dot(q,w.vector) + w.phase;
            let a = w.amplitude * sin(phase);
            let rate = w.omega * exp(-length(w.vector)*max(depth,0.0));
            rise += a;
            speed -= rate*w.amplitude*cos(phase);
            orbital += rate*a*normalize(w.vector);
        }
        let back = displaced(p,front);
        let vertical = speed*(1.0+2.0*sea.shape*rise)+back.y;
        let surge = orbital - up*dot(up,orbital) + approach(up)*(back.y+0.15*front.amount);
        flow = current_at(p, up, downstream(p)+sea.swell*(vertical*up+sea.current*surge));
    }
    // The cloth reads the previous patch. It cannot react to its own
    // pressure until the disturbance has advanced at least one step.
    flow += up*wake_at(p).y;
    knots[k].flow = local(flow);
}
