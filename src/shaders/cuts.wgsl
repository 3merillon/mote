// WHY: what ground looks like where somebody has dug: soil under the turf, then the rock of the place, and far down what a world has below its rock. And ground that was put there: earth, or whatever
// the place is made of, as if it had always been so. Asked splat by splat, from what the brick has on its list (edit-find.wgsl).

// `fresh`: how much of the look is that of a cut. `earth`: and of that how much is soil. `deep`: how deep it lies under the ground as it was, metres. `put`: how much of it somebody has put there.
struct Cut { fresh : f32, earth : f32, deep : f32, put : f32 }
const TOPSOIL = vec2f(0.14, 1.15);      // metres of it on bare hills and in deep meadows

// `n`: how the ground faces there. `h`: the cell it is seen in. `later`: the level it is seen at, for a shape is not there before its first. `wave`: about -1 to 1, so that no line is a circle.
fn cut_at(list: u32, s: Spot, up: vec3f, n: vec3f, h: f32, level: u32, soil: f32, wave: f32) -> Cut {
    var r = Cut(0.0, 0.0, 0.0, 0.0);
    // What there is without any of them, and how near the nearest so far is, or how deep in it this lies. One that came later and is nearer takes back what those before it lent: it may have swallowed all of them, and then
    // nobody knows of them any more the next time that ground is made (edit-thin.wgsl).
    var own = r;
    var nearest = 1e9;
    let at = s.at + vec3i(round(s.rest / STEP));
    for (var k = 0u; k < lists[list].shape_count; k++) {
        let shape = lists[list].shapes[k];
        if (first_of(shape) > level) { continue; }
        let off = from_end(shape, s.at) + s.rest;
        let axis = axis_from(shape, off);
        // Under the turf nothing but a cut is bare, so there it need not be told apart from the meadow close by.
        let deep = under_ground(shape, off);
        let reach = 1.5 * h + mix(RISEN, 0.16, smoothstep(1.2 * TOPSOIL.y, 3.0 * TOPSOIL.y, deep)) * axis.w;
        var d = shape_from(shape, off, 2.0 * reach);
        // Where the ground was too hard for it its face lies further in.
        if (d <= 2.0 * reach && hold_of(shape) > 0.0 && !is_ruin(shape)) { d += kept_back(shape, at, off, d, cell_size(level)); }
        // Outside of it there is less the further off it is.
        let lent = 1.0 - smoothstep(0.0, lent_to(axis.w, h), d);
        if (lent <= 0.0) { continue; }
        let along = turned(shape) * dot(n, axis.xyz) / max(length(axis.xyz), 1e-6);
        if (is_ruin(shape)) {
            // Nothing in there is as old as the bark, whichever way it faces.
            r = Cut(max(r.fresh, lent), r.earth, max(r.deep, deep), r.put);
            own = Cut(max(own.fresh, lent), own.earth, max(own.deep, deep), own.put);
            continue;
        }
        if (nearest > d) {
            let back = taken_back(axis.w, h, nearest - d);
            r = Cut(mix(r.fresh, own.fresh, back), mix(r.earth, own.earth, back), mix(r.deep, own.deep, back), mix(r.put, own.put, back));
            nearest = d;
        }
        if (is_solid(shape)) {
            // All that is in it, whether one sees it from outside or in a hole that was dug there later.
            let made_of = stuff_in(shape);
            let rock = made_of == BROKEN;
            r = Cut(mix(r.fresh, f32(made_of == EARTH || rock), lent), mix(r.earth, f32(!rock), lent), mix(r.deep, select(0.0, max(deep, 0.0), rock), lent), mix(r.put, 1.0, lent));
            continue;
        }
        // On its face, and turned towards its middle, or away from it where the piece itself is seen: the meadow at its rim is turned to the sky.
        let part = lent * (1.0 - smoothstep(0.8 * reach, 1.4 * reach, abs(d) + 0.4 * reach * wave)) * smoothstep(0.02, 0.40, 0.16 * wave - along);
        if (part <= 0.0) { continue; }
        let thick = mix(TOPSOIL.x, TOPSOIL.y, soil) * (1.0 + 0.6 * wave);
        // Where it lies on what was put there, that goes on.
        let earth = max(earth_in(deep, thick, h * sqrt(max(1.0 - dot(n, up) * dot(n, up), 0.0))), select(0.0, r.earth, r.earth > r.fresh));
        r.fresh = max(r.fresh, part);
        r.earth = mix(r.earth, earth, part);
        r.deep = mix(r.deep, deep, part);
    }
    return r;
}
// How much of a cell is soil: it goes `drop` metres down the wall, and of all it shows below the turf the top `thick` are soil. Asked with a line as soft as the cell is wide, cells of a kilometre had soil half a kilometre
// deep, and every large hole a brown rim from afar.
fn earth_in(deep: f32, thick: f32, drop: f32) -> f32 {
    let half_ = max(0.5 * drop, 0.3 * thick);
    let top = max(deep - half_, 0.0);
    return clamp((thick - top) / max(deep + half_ - top, 1e-3), 0.0, 1.0);
}
const EARTH = 1u;               // Edit.kind, what it is made of: bare soil. 0 is what the place is made of
const BROKEN = 2u;              // and rock from as deep as it says of itself, thrown out by a stone from the sky

// And in what rock: near the turf that of the place, in the colours of its formations, and further down those alone (strata.wgsl). `grain`: how much lighter or darker the rock is there by itself.
const TINTED = vec2f(18.0, 90.0);       // metres down
const OTHER_ROCK = vec2f(300.0, 2500.0);
fn cut_through(rock: vec3f, cut: Cut, layers: Strata, k: u32, grain: f32) -> vec3f {
    let of_ = cut.fresh * (1.0 - cut.earth) * smoothstep(TINTED.x, TINTED.y, cut.deep);
    return mix(rock, mix(rock * layers.tint[k], layers.colour[k] * grain, smoothstep(OTHER_ROCK.x, OTHER_ROCK.y, cut.deep)), of_);
}
