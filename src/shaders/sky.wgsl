// WHY: light in the air, looked up and added along a ray. Used for the sky, for the haze before far mountains, and for
// the tables. Whoever uses this file declares `airs` (the tables of air-tables.wgsl, side by side) and `level_` (a linear sampler), and uses air-inside.wgsl too, which knows the light under the sea.

fn inset(x: vec2f, size: vec2f) -> vec2f { return (clamp(x, vec2f(0.0), vec2f(1.0)) * (size - 1.0) + 0.5) / size; }
// Where each table lies in `airs`: its corner and its size, texels. src/gpu/air.ts reads these figures here.
const AIRS = vec2f(256.0, 192.0);
const AIRS_THROUGH = vec4f(0.0, 0.0, 256.0, 64.0);          // what is left of a ray from space,
const AIRS_INSIDE = vec4f(0.0, 64.0, 128.0, 128.0);         // the same for rays that come through where there was land,
const AIRS_MANY = vec4f(128.0, 64.0, 32.0, 32.0);           // light scattered more than once, over land
const AIRS_MANY_IN = vec4f(160.0, 64.0, 32.0, 64.0);        // and inside a world that has none
fn from_airs(x: vec2f, table: vec4f) -> vec3f {
    return textureSampleLevel(airs, level_, (table.xy + clamp(x, vec2f(0.0), vec2f(1.0)) * (table.zw - 1.0) + 0.5) / AIRS, 0.0).rgb;
}

// What is left of sunlight at a height, where the sun's cosine with straight up is `mu`. The world itself is in the
// way of a sun that has set, half of its disc at a time.
fn horizon(h: f32) -> f32 { return -sqrt(h * (2.0 * SEA + h)) / (SEA + h); }
fn risen(high: f32, mu: f32) -> f32 { return smoothstep(-0.00465, 0.00465, mu - horizon(max(high, 0.0))); }
fn sun_through(high: f32, mu: f32) -> vec3f {
    let h = max(high, 0.0);
    let level = horizon(h);
    let part = risen(h, mu);
    if (part <= 0.0) { return vec3f(0.0); }
    let left = from_airs(through_place(h, max(mu, level + 1e-4)), AIRS_THROUGH);
    return left * part;
}
// What the sky gives more where the land is white, on top of its own light, over pi. The land throws nearly all of the sun back up, and clear air sends 5, 9 and 18 parts in a hundred of red,
// green and blue down once more. It falls into the shade as well, which is why shade on snow is a bright blue: without it that shade was as dark as ink. `sun`: what comes through the air.
const FROM_WHITE_LAND = vec3f(0.050, 0.085, 0.165);
fn over_white_land(sun: vec3f, mu: f32) -> vec3f { return sun * FROM_WHITE_LAND * max(mu, 0.0) / PI; }
fn many_at(high: f32, mu: f32) -> vec3f { return from_airs(vec2f(mu * 0.5 + 0.5, sqrt(clamp(high / F.air_top, 0.0, 1.0))), AIRS_MANY); }

// Sunlight that met gas and dust on its way, light that had been scattered before, and what is left of the light behind. The last three are the first three once more, for sunlight that came through
// where there was land, as if no rock were left at all: what still stands in its way is asked apart from that (gas-shade.wgsl).
struct Glow { gas : vec3f, dust : vec3f, many : vec3f, left : vec3f, in_gas : vec3f, in_dust : vec3f, in_many : vec3f }
const NO_GLOW = Glow(vec3f(0.0), vec3f(0.0), vec3f(0.0), vec3f(1.0), vec3f(0.0), vec3f(0.0), vec3f(0.0));
// What an eye sees of it: gas and dust throw the sun's light on by the angle, which is the same all along a ray.
fn light_of(r: Glow, nu: f32) -> vec3f { return SUN_POWER * (r.gas * gas_phase(nu) + r.dust * dust_phase(nu) + r.many); }
fn light_inside(r: Glow, nu: f32) -> vec3f { return SUN_POWER * (r.in_gas * gas_phase(nu) + r.in_dust * dust_phase(nu) + r.in_many); }
// One step of `long` kilometres at a height, where the sun's cosine with straight up is `sun`.
fn air_step(r: ptr<function, Glow>, h: f32, sun: f32, long: f32) {
    let m = medium(h);
    let left = exp(-m.lost * long);
    let part = (*r).left * (1.0 - left) / max(m.lost, vec3f(1e-7));
    if (only_once) { (*r).many += part * (m.gas + m.dust); }
    // On a whole world light comes past its edge or not at all. Elsewhere the rest comes through it, and deep down all does.
    var past = 1.0;
    var more = vec3f(0.0);
    if (F.great_count > 0u) {
        let over = smoothstep(-HOLLOWER, -HOLLOW, h);
        let day = over * risen(h, sun);
        // Over the sea in daylight there is ground below, or gas as bright as that above, by how much land is left.
        let inside = many_inside(h, sun);
        past = over;
        more = inside * ((1.0 - F.air_land) * day);
        // Glowing rock lights the gas between it, or a hole would be as black as if there were none where the sun does not come.
        if (h < -12.0 && !only_once) { (*r).many += part * (m.gas + m.dust) * warmth(-h) / SUN_POWER; }
        if (day < 1.0) {
            let lit = part * (1.0 - day);
            let bright = lit * sun_inside(h, sun);
            (*r).in_gas += bright * m.gas;
            (*r).in_dust += bright * m.dust;
            if (!only_once) { (*r).in_many += lit * inside * (m.gas + m.dust); }
        }
    }
    if (past > 0.0) {
        let bright = part * past * sun_through(h, sun);
        (*r).gas += bright * m.gas;
        (*r).dust += bright * m.dust;
        if (!only_once) { (*r).many += part * (past * F.air_land * many_at(h, sun) + more) * (m.gas + m.dust); }
    }
    (*r).left *= left;
}
// The air along a piece of a ray, added to what lies before it. `mu`, `sun_mu`: cosines of the ray and the sun with
// straight up where the ray begins; `nu`: of the two with each other. `close`: where the steps are short, since the air is
// thickest there: 1 at the eye, -1 at the far end, 0 nowhere.
fn air_along(high: f32, mu: f32, sun_mu: f32, nu: f32, from_: f32, to: f32, steps: u32, before: Glow, close: i32) -> Glow {
    var r = before;
    var last = from_;
    for (var i = 0u; i < steps; i++) {
        let s = f32(i + 1u) / f32(steps);
        let next = mix(from_, to, select(select(s, s * s, close > 0), 1.0 - (1.0 - s) * (1.0 - s), close < 0));
        let t = 0.5 * (last + next);
        let h = height_after(high, mu, t);
        air_step(&r, h, ((SEA + high) * sun_mu + t * nu) / max(SEA + h, 1.0), next - last);
        last = next;
    }
    return r;
}
fn between(a: Glow, b: Glow, part: f32) -> Glow {
    return Glow(mix(a.gas, b.gas, part), mix(a.dust, b.dust, part), mix(a.many, b.many, part), mix(a.left, b.left, part),
        mix(a.in_gas, b.in_gas, part), mix(a.in_dust, b.in_dust, part), mix(a.in_many, b.in_many, part));
}
// All of the air along a look, as far as `to`, from where it comes into the air. `low`: how deep it goes under the sea. A look into a great hole is added up in another way (`air_through`), and over a few
// kilometres of depth the one goes over into the other.
const TELLS = 4.0;
fn all_along(high: f32, mu: f32, sun_mu: f32, nu: f32, from_: f32, to: f32, low: f32, steps: u32, close: i32) -> Glow {
    var r = NO_GLOW;
    if (to > from_ && low < HOLLOW + TELLS) { r = air_along(high, mu, sun_mu, nu, from_, to, steps, r, close); }
    if (low > HOLLOW) { r = between(r, air_through(high, mu, sun_mu, nu, to), smoothstep(HOLLOW, HOLLOW + TELLS, low)); }
    return r;
}

// The whole sky as it looks from the eye, for a table of directions (haze.wgsl) that every pixel of sky asks. Across it: the
// way round from the sun's side, half a turn, since the other half mirrors it. Down it: the height above the edge of the world,
// with the rows closest together there, where the air is seen on edge and changes most: first what lies below the edge, down to
// straight below, then what lies above it, up to where the air ends. How strongly the angle to the sun counts is left to the
// pixel: that is sharp round the sun.
const SKY = vec2f(128.0, 256.0);
const HAZE_DEEP = 64.0;         // steps of the solid picture of the haze (haze.wgsl)
const SKY_EDGE = 64.0;          // the row of the edge
struct SkyEnds { edge : f32, up : f32, down : f32 }     // angles: of the edge over level, and from it each way to the last row
fn sky_ends(high: f32) -> SkyEnds {
    let edge = asin(horizon(max(high, 0.0)));
    var top = 0.5 * PI;
    if (high > F.air_top) { top = -asin(sqrt((high - F.air_top) * (2.0 * SEA + F.air_top + high)) / (SEA + high)); }
    return SkyEnds(edge, top - edge, 0.5 * PI + edge);
}
fn sky_place(high: f32, mu: f32, sun_mu: f32, nu: f32) -> vec2f {
    let ends = sky_ends(high);
    let above = asin(clamp(mu, -1.0, 1.0)) - ends.edge;
    let row = SKY_EDGE + select(-SKY_EDGE * sqrt(clamp(-above / ends.down, 0.0, 1.0)),
        (SKY.y - 1.0 - SKY_EDGE) * sqrt(clamp(above / ends.up, 0.0, 1.0)), above > 0.0);
    let round_ = acos(clamp((nu - mu * sun_mu) / sqrt(max((1.0 - mu * mu) * (1.0 - sun_mu * sun_mu), 1e-12)), -1.0, 1.0));
    return (vec2f(round_ / PI * (SKY.x - 1.0), row) + 0.5) / SKY;
}
