// WHY: air and light where there was land. A whole world is solid: no look goes on under its sea, and no sunlight comes out of it. In a world with great holes both do, right through the middle if it must
// be. So here a look is added up all the way through, and there are two more tables: what is left of sunlight that came through the world, and the light that is scattered in it more than once.
// Both are for a world with no rock left. gas-shade.wgsl knows what still stands in the way. Used together with air.wgsl and sky.wgsl.

// A line through the world, by half of its length under the sea and a place on it, from the middle of that and towards the sun. The air is thickest near both ends of that length, so the places in the
// table lie closest together there: evenly in asinh of how far they are from it.
// Cards take asinh for log(x + sqrt(x * x + 1)), which has two or three digits left of a large x below zero: light looked up with it was off by up to 8 in a hundred.
fn asinh_(x: f32) -> f32 { return sign(x) * log(abs(x) + sqrt(x * x + 1.0)); }
struct Line { sea : f32, wide : f32, first : f32, last : f32 }
fn line_through(sea2: f32) -> Line {
    let skin = 2.0 * SEA * 8.0 * F.air_tall;
    let sea = sqrt(max(sea2, 0.0));
    let wide = skin / (sqrt(sea * sea + skin) + sea);
    return Line(sea, wide, asinh_(-sea / wide), asinh_((sqrt(sea * sea + F.air_top * (2.0 * SEA + F.air_top)) - sea) / wide));
}
fn sun_inside(high: f32, mu: f32) -> vec3f {
    let at = (SEA + high) * mu;
    let l = line_through(at * at - high * (2.0 * SEA + high));
    let far = clamp((asinh_((abs(at) - l.sea) / l.wide) - l.first) / (l.last - l.first), 0.0, 1.0);
    return from_airs(vec2f(l.sea / SEA, 0.5 + select(-0.5, 0.5, at >= 0.0) * far), AIRS_INSIDE);
}
// By the height: three quarters of the rows lie under the sea, closest together at it.
fn inside_row(high: f32) -> f32 {
    return select(0.75 - 0.75 * sqrt(clamp(-high / SEA, 0.0, 1.0)), 0.75 + 0.25 * sqrt(clamp(high / F.air_top, 0.0, 1.0)), high > 0.0);
}
fn inside_high(row: f32) -> f32 {
    let deep = 1.0 - row / 0.75;
    let up = (row - 0.75) / 0.25;
    return select(-SEA * deep * deep, F.air_top * up * up, up > 0.0);
}
var<private> only_once : bool = false;         // for the table itself: how much of all light a look meets and throws on, in place of what has been scattered more than once
fn many_inside(high: f32, mu: f32) -> vec3f {
    return from_airs(vec2f(mu * 0.5 + 0.5, inside_row(high)), AIRS_MANY_IN);
}
// And what a place in a hole has of the sun as far as the air goes, over the sea or under it: rock is for others to look for.
fn sun_anywhere(high: f32, mu: f32) -> vec3f {
    let past = smoothstep(-HOLLOWER, -HOLLOW, high) * risen(high, mu);
    return mix(sun_inside(high, mu), sun_through(high, max(mu, horizon(max(high, 0.0)) + 0.00465)), past);
}

// A look that goes down into a great hole, or comes out of one, or both, in five parts: from space down to the sea, through the thick air just under it, through the ball of thin gas, and the same out
// again. Places along it are kilometres from where it comes closest to the middle of the world, and in each part they lie closest together where the air changes fastest.
const THICK = vec2f(48.0, 300.0);       // kilometres under the sea to which the steps are short, times how tall the air is, and how much shorter they are at it: while the thick air has a floor, and when it has run down the holes
const THICKER = vec2f(1.6, 2.5);
struct Parts { begin : f32, off2 : f32, sea : f32, wide : f32, thick : f32, bend : f32, marks : array<f32, 6> }     // `begin`: the eye; `off2`: how far from the middle it passes, squared
fn parts_of(high: f32, mu: f32) -> Parts {
    let away = SEA + high;
    let begin = away * mu;
    let sq = begin * begin;
    // One that passes by the air has a kilometre of it where it comes closest.
    let edge = sqrt(max(sq + (F.air_top - high) * (SEA + F.air_top + away), 1.0));
    let l = line_through(sq - high * (SEA + away));
    let deep = mix(THICK.x, THICK.y, drained()) * F.air_tall;
    let core_ = sqrt(max(sq - (high + deep) * (SEA + away - deep), 0.0));
    return Parts(begin, max(away * away - sq, 0.0), l.sea, l.wide, max(l.sea - core_, 1e-3), mix(THICKER.x, THICKER.y, drained()), array<f32, 6>(-edge, -l.sea, -core_, core_, l.sea, edge));
}
fn part_place(e: f32, a: Part, p: Parts) -> f32 {
    if (a.kind == 0u) { return p.wide * sinh(e); }
    return select(e, a.near + (p.thick - a.near) * pow(e, p.bend), a.kind == 1u);
}
fn part_from(z: f32, a: Part, p: Parts) -> f32 {
    if (a.kind == 0u) { return asinh_(z / p.wide); }
    return select(z, pow(clamp((z - a.near) / max(p.thick - a.near, 1e-3), 0.0, 1.0), 1.0 / p.bend), a.kind == 1u);
}
// One part between two places: how to get from `first` to `last` in even steps, and from there to places. In the thick air the steps are short at `near`, the end closest to the sea, so far from it: at the
// eye, if that is in there. Counted from the sea in any case, the first step was 6 km long for an eye at the sea and 14 for one a kilometre under it, in air 7 km thick, and the haze jumped.
struct Part { kind : u32, sea : f32, way : f32, near : f32, first : f32, last : f32 }
fn part_of(p: Parts, k: u32, from_: f32, till: f32) -> Part {
    let kind = array<u32, 5>(0u, 1u, 2u, 1u, 0u)[k];
    let sea = select(p.sea, -p.sea, k < 2u) * f32(k != 2u);
    let way = select(-1.0, 1.0, k == 1u || k == 4u || k == 2u);     // from the sea on
    let a = way * (from_ - sea);
    let b = way * (till - sea);
    var part = Part(kind, sea, way, max(min(a, b), 0.0), 0.0, 0.0);
    part.first = part_from(a, part, p);
    part.last = part_from(b, part, p);
    return part;
}
fn place_in(p: Parts, a: Part, share: f32) -> f32 { return a.sea + a.way * part_place(mix(a.first, a.last, share), a, p); }

// The air along such a look, as far as `to`. Held against sums of 24,000 steps on worlds in every state (src/check/air.ts): the light is off by less than 1 % in the middle, and by at most 2.3 % for 98 looks of 100.
const PARTS = array<u32, 5>(5u, 5u, 8u, 5u, 5u);
fn air_through(high: f32, mu: f32, sun_mu: f32, nu: f32, to: f32) -> Glow {
    var r = NO_GLOW;
    let p = parts_of(high, mu);
    if (p.marks[5] <= 1.0) { return r; }
    for (var k = 0u; k < 5u; k++) {
        let from_ = clamp(p.marks[k], p.begin, p.begin + to);
        let till = clamp(p.marks[k + 1u], p.begin, p.begin + to);
        if (till <= from_) { continue; }
        let a = part_of(p, k, from_, till);
        var last = from_;
        for (var i = 0u; i < PARTS[k]; i++) {
            let next = place_in(p, a, f32(i + 1u) / f32(PARTS[k]));
            through_step(&r, p, high, sun_mu, nu, place_in(p, a, (f32(i) + 0.5) / f32(PARTS[k])), max(next - last, 0.0));
            last = next;
        }
    }
    return r;
}
fn through_step(r: ptr<function, Glow>, p: Parts, high: f32, sun_mu: f32, nu: f32, z: f32, long: f32) {
    let h = (z - p.sea) * (z + p.sea) / (sqrt(z * z + p.off2) + SEA);
    air_step(r, h, ((SEA + high) * sun_mu + (z - p.begin) * nu) / max(SEA + h, 1.0), long);
}

// The picture of what rock lets in (haze.wgsl) has a share of its steps for each part. With even steps it had two or three in all of the thick air under the eye, and where they fell showed as rings.
const LET_IN_DEEP = 48.0;
const LET_IN_PARTS = array<f32, 6>(0.0, 5.0, 12.0, 36.0, 43.0, 48.0);
fn let_in_step(p: Parts, z: f32) -> f32 {
    for (var k = 0u; k < 5u; k++) {
        let till = max(p.marks[k + 1u], p.begin);
        if (z >= till && k < 4u) { continue; }
        let from_ = max(p.marks[k], p.begin);
        let a = part_of(p, k, from_, till);
        let share = (part_from(a.way * (clamp(z, from_, till) - a.sea), a, p) - a.first) / select(a.last - a.first, 1.0, till <= from_);
        return mix(LET_IN_PARTS[k], LET_IN_PARTS[k + 1u], share);
    }
    return LET_IN_DEEP;
}
