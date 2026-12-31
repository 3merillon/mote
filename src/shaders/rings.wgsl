// WHY: the colours of wood that somebody has cut open: dark bark, pale sapwood under it, gold and russet heartwood, a dark pith, and a line for every year. The branch that fell from the tree shows them on its face
// (`heartwood`, cover.wgsl), and here they are for the whole of it, by the age that wood.wgsl tells. Each wave comes in only where cells can hold it, and none of them changes the mean: from far away and from close by
// the wood has one colour.

//! tree-begin
struct Rings { part : f32, colour : array<vec3f, 2> }       // how much of the place is wood, and how a splat and its parent show it
fn rings_at(s: Spot, h: f32, grain: f32) -> Rings {
    var r : Rings;
    if (!near_tree_grid(s.at)) { return r; }
    let p = wood_of(s);
    let w = wood_at(p);
    r.part = is_wood(w.deep, p.x);
    if (r.part <= 0.0) { return r; }
    // What it grew round has a rind of its own, and the stones are bare.
    let stood = ruin_at(s.at + vec3i(round(s.rest / STEP)));
    var scar = 0.0;
    if (stood.k < RUINS) {
        let radius = ruins.all[stood.k].radius;
        let off = vec3f(max(abs(stood.q.x) - stood.half_, 0.0), stood.q.yz);
        scar = 0.75 * (1.0 - smoothstep(0.02, 0.12, length(off) - 1.0)) * kept(0.2 * radius, h).x;
    }
    for (var k = 0u; k < 2u; k++) {
        let cell = h * f32(1u + k);
        r.colour[k] = ring_colour(w, p, cell, grain);
        if (stood.k < RUINS) {
            r.colour[k] = mix(r.colour[k], vec3f(0.100, 0.056, 0.036) * (1.0 + 0.3 * grain), scar);
            r.colour[k] = mix(r.colour[k], ruin_colour(stood, cell, grain), 1.0 - smoothstep(0.3 * cell, 0.9 * cell + 0.004 * ruins.all[stood.k].radius, stood.from_));
        }
    }
    return r;
}

const RING = 0.0374;            // turns of a year to a metre: they are 168 m apart, and the finest lines within them a hand
const LATE_MEAN = 0.266;        // of the dark line of a year, and of the pale one
const EARLY_MEAN = 0.199;
fn ring_colour(w: Wood, p: vec3f, h: f32, grain: f32) -> vec3f {
    let great = kept(1100.0, h).x;
    let major = kept(354.0, h).x;
    let minor = kept(69.0, h).x;
    let thick = max(w.deep, 0.0) + w.pith;
    let small = min(1.0, thick / 3150.0);       // a twig has as much bark and sapwood as fits it
    // How many times it has turned round the middle is asked without an angle, which would have a seam: by waves across the way out from there.
    let lobes = dot(w.way, vec3f(2.1, -1.3, 1.7));
    // Ages of the world, by their iron.
    let slow = sin(0.0057 * w.age + 0.7 * cos(0.003 * w.age) + 0.4 * cos(lobes));
    let stain = 0.38 * cos(1.4 + 0.001 * p.y + 0.0017 * p.z + 0.0006 * p.x) + 0.36 * sin(0.0087 * w.age + 0.67 * slow);
    let iron = clamp(0.4 + great * (0.17 * slow + 0.22 * sin(0.012 * w.age) + stain), 0.0, 1.0);
    let era = kept(4300.0, h).x * sin(0.00146 * w.age + 1.3 * sin(0.00051 * w.age));
    var gold = mix(vec3f(0.180, 0.076, 0.038), vec3f(0.430, 0.274, 0.146), iron);
    gold *= 1.0 + era * vec3f(0.16, -0.10, -0.24);
    let heart = smoothstep(60.0, 320.0, w.pith);
    let sap = 1.0 - smoothstep(190.0 * small, 930.0 * small, w.deep);
    let wood = mix(mix(vec3f(0.106, 0.038, 0.015), gold, heart), vec3f(0.54, 0.41, 0.255), 0.64 * sap);
    // The years.
    let year = RING * w.age + 0.16 * sin(0.034 * p.y + sin(0.019 * p.z + 0.011 * p.x));
    let growth = sin(year + 0.47 * sin(year * 0.38) + 0.25 * cos(lobes));
    let late = mix(LATE_MEAN, smoothstep(0.32, 0.99, growth), major);
    let early = mix(EARLY_MEAN, smoothstep(0.6, 1.0, -growth), major);
    var band = mix(wood, vec3f(0.71, 0.55, 0.32), 0.32 * early) * (1.0 - 0.66 * late + 0.14 * minor * sin(4.0 * year + 0.7 * sin(2.1 * year)));
    // And the lines within each of them, down to a hand.
    var fine = 0.0;
    var period = 42.0;
    var age = w.age;
    for (var i = 0u; i < 5u; i++) {
        let gain = kept(period, h).x;
        if (gain <= 0.0) { break; }
        let phase = 6.283185 * fract(age / period);
        fine += gain * (0.464 - smoothstep(0.03, 0.97, sin(phase + 0.45 * cos(phase)))) * mix(0.16, 0.34, f32(i) / 6.0);
        age += 0.026 * period * sin(phase);
        period *= 0.25;
    }
    // Dry wood has split from the bark inwards, some of the cracks half way to the middle. Where two limbs have grown together nobody can say which way that is.
    let across = dot(w.way, vec3f(6.3, -8.1, 7.2));
    let crack = abs(sin(across + 0.8 * sin(dot(w.way, vec3f(2.9, 3.7, -3.1)) + 0.0011 * w.pith)));
    let from_ = 0.88 - 0.42 * (0.5 + 0.5 * cos(dot(w.way, vec3f(5.3, 6.7, -4.1))));
    let check = (1.0 - smoothstep(0.008, 0.070, crack)) * smoothstep(from_, from_ + 0.10, w.pith / max(thick, 1.0)) * smoothstep(0.55, 1.0, w.alone) * major;
    let bark = vec3f(0.079, 0.044, 0.032) * (1.0 + 0.32 * major * sin(0.021 * w.deep + 9.0 * lobes));
    let rind = smoothstep(102.0 * small, 155.0 * small, w.deep + 21.0 * small * cos(8.0 * lobes));
    return mix(bark, band, rind) * clamp(1.0 + 0.25 * grain + fine, 0.18, 1.9) * (1.0 - 0.85 * check);
}
//! tree-end
