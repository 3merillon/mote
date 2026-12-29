// WHY: the weather and season determine how much of the ground is white. The same rule applies to a pixel in
// snow-find.wgsl and to a texel on a chart of reflected colour. Uses field.wgsl and the date from src/world/snow.ts.
//
// A place has a number for how cold it is on the whole (`snow_on`, field.wgsl), and the seasons swing round it. While that is over a line it snows, always as much; while it is
// under, snow thaws, by how far under. So on low land snow comes late and goes early, up a mountain it lies deep and long, and from some height on more falls in a year than
// thaws: that is where glaciers are. Both sums can be written down at once (`piled`), and with them the line itself for any date.
//
// Where the edge runs on a slope the ground draws. In a photograph of a mountain in May snow fills gullies and lies on terraces in long strips, stays on the side that turns from the
// noon sun, and leaves knolls and steep faces bare. A hollow counts for several hundred metres of height, in waves from
// 128 to 16 m. In autumn the cover is even and in spring it is patchy, even after the same amount of snow.

const SNOW_FROM = 0.90;         // the line where there are no seasons
const LEAST_SWING = 0.12;       // near the middle of the world: from one half of it to the other nothing may jump
const NO_SEASON = 2.6;          // and the time of year that always is there: `snow_date`
const LINE_THERE = 0.05;
const THAWS = 3.0;              // how fast it thaws, against how fast it falls, where it is as far under the line as it can be over it
const YEARS = 6.0;              // of what is left over from year to year, so many lie on each other. The rest flows down into the valleys
const DEEPEST_SNOW = 1.6;       // metres
const IN_HOLLOWS = 0.07;        // so much colder a hollow is, times its depth in parts of their spread
const IN_SHADE = 0.13;          // and a steep slope that turns from the noon sun: 420 m
const FIRST = 5.0;              // metres of snow for each step of the climate's number just above the line,
const BELOW = 4.0;              // and how fast it is less than none under it

// What has piled up by the time `date`, in units of what falls in the sixth part of a year. `x`: how far a place is over the line, in parts of the seasons' swing.
// The first third of the thaw takes the sparkle out of the snow. Its date depends on the local climate.
struct Heap { lies : f32, thaws : f32 }
const THAWED_BY = 0.33;
fn piled(x: f32, date: f32) -> Heap {
    let turns = acos(clamp(-x, -1.0, 1.0));          // it snows from -turns to turns
    let all = 2.0 * turns - THAWS * (2.0 * sin(turns) - x * (6.2831853 - 2.0 * turns));       // left at the end of a year
    let since = select(date, date + 6.2831853, date < -turns) + turns;
    let fell = min(since, 2.0 * turns);
    let t = since - turns;
    let went = select(0.0, THAWS * max(-x * (t - turns) - (sin(t) - sin(turns)), 0.0), t > turns);
    var thaws = smoothstep(0.0, THAWED_BY, went / max(2.0 * turns, 1e-3));
    // What summer has left over is still bare when the first new snow comes, and white under a little of it.
    if (t <= turns) { thaws = smoothstep(0.0, THAWED_BY, 1.0 - all / max(2.0 * turns, 1e-3)) * clamp(all / 0.2, 0.0, 1.0) * (1.0 - smoothstep(0.0, 0.3, since)); }
    // A glacier flows, all the year.
    return Heap(max(fell - went + max(all, 0.0) * (YEARS - since / 6.2831853), 0.0), thaws);
}
fn metres_of(piled_: f32) -> f32 { return DEEPEST_SNOW * (1.0 - exp(-piled_ * F.snow_deep / DEEPEST_SNOW)); }

// What the place on the globe has to say: how cold it is there at the height of the sea, and how much the seasons move that.
struct Globe { cold : f32, swing : f32 }
fn globe_at(up: vec3f) -> Globe {
    let front = front_at(up);
    return Globe(polar(up, front), swing_at(up, front));
}
fn swing_at(up: vec3f, front: f32) -> f32 {
    let lat = abs(up.y);
    // The equatorial divide used to sit entirely inside the no-season belt.
    // A short mountain winter still leaves the lowlands warm. Taper to zero
    // at the equator where the two hemispheres exchange their dates.
    let highland = 0.37 * smoothstep(0.0,0.095,lat);
    let winter = smoothstep(0.24,0.62,lat + front);
    return F.snow_swing * max(highland,winter);
}

// `over`: how far a place lies over the line, in steps of 3200 m. `full`: metres that lie in a hollow there now. `thaws`: `Heap`.
struct Winter { over : f32, full : f32, thaws : f32 }
// A place so far from the eye. From far out the eye itself is further away than whole steps count.
fn spot_at(rel: vec3f) -> Spot {
    var from_ = F.eye_at;
    var p = rel + F.eye_rest;
    if (dot(rel, rel) > 1e10) { from_ = vec3i(0); p = rel - F.middle; }
    let steps = floor(p / STEP);
    return Spot(from_ + vec3i(steps), p - steps * STEP);
}

// Its line wanders by some hundred metres of height from one valley to the next, in waves from 32 km to 512 m; with one or two of them flat land was full of round white islands, all of
// one size. `by`: for a picture whose pixels are `h` wide; `unseen`: the spread of those too short for it.
struct Wanders { by : f32, unseen : f32 }
const WANDERS_BY = array<f32, 4>(0.10, 0.085, 0.07, 0.055);
fn wanders_at(s: Spot, h: f32) -> Wanders {
    var sum = 0.0;
    var left = 0.0;
    for (var k = 0u; k < 4u; k++) {
        let bits = 23u - 2u * k;
        let keep = kept(f32(1u << bits) * STEP, h).x;
        if (keep > 0.0 && F.snow_deep > 0.0) { sum += WANDERS_BY[k] * keep * shifted_snow(s, bits, 551u + k, k); }
        left += (1.0 - keep * keep) * WANDERS_BY[k] * WANDERS_BY[k];
    }
    return Wanders(sum, SWELL_SPREAD * sqrt(left));
}
// Near the eye we can rule out snow below the line even allowing for hollows and shade.
// Up to the latitude where polar depends on the front, a bound on the seasonal swing often
// suffices. That saves the 24 sines of front_at on warm ground. A close call gets the full test.
const BELOW_LINE = -0.6;
fn clear_for_any_front(up: vec3f, high: f32) -> bool {
    if (F.snow_more > 0.0 || abs(up.y) > 0.71) { return false; }
    let lowest = max(F.snow_swing, LEAST_SWING) * min(F.snow_line[u32(up.y < 0.0)], 0.0);
    return climate_height(up, high) / 3200.0 + polar(up, 0.0) - SNOW_FROM - lowest < BELOW_LINE - 0.001;
}
fn is_far_from_snow(g: Globe, up: vec3f, high: f32) -> bool {
    if (F.snow_more > 0.0) { return false; }
    let south = u32(up.y < 0.0);
    let line = max(g.swing, LEAST_SWING) * mix(LINE_THERE, F.snow_line[south], smoothstep(0.0, LEAST_SWING, g.swing));
    return climate_height(up, high) / 3200.0 + g.cold - SNOW_FROM - line < BELOW_LINE;
}
fn winter_on(g: Globe, up: vec3f, high: f32, wanders: f32) -> Winter {
    if (F.snow_deep <= 0.0) { return Winter(-9.0, 0.0, 0.0); }
    let south = u32(up.y < 0.0);
    let much = smoothstep(0.0, LEAST_SWING, g.swing);
    let wide = max(g.swing, LEAST_SWING);
    let cold = climate_height(up, high) / 3200.0 + g.cold + wanders - SNOW_FROM;
    let over = cold - wide * mix(LINE_THERE, F.snow_line[south], much);
    if (over + 3.0 * IN_HOLLOWS + IN_SHADE < -0.5) { return Winter(over, 0.0, 0.0); }
    // 'over' controls what fraction is white, with slope, hollows and
    // unresolved terrain still to come. Evaluate the snow *on that
    // fraction* at least as cold as the seasonal line. Sampling only
    // the centre made every colder hollow vanish when it first thawed.
    let covered = cold - min(over,0.0);
    let x = (covered + IN_HOLLOWS) / wide;
    var full = 0.0;
    var thaws = 0.0;
    if (much > 0.0) { let heap = piled(x, F.snow_date[south]); full = much * metres_of(heap.lies); thaws = much * heap.thaws; }
    if (much < 1.0) { full += (1.0 - much) * metres_of(piled(x, NO_SEASON).lies); }
    // What has been laid over it is new.
    let laid = max(F.snow_more, 0.0);
    if (laid > 0.0) { thaws *= full / (full + laid); }
    return Winter(over, full, thaws);
}

// Snow on open ground hides the smallest stone faces first (unseen_walls in snow-far.wgsl).
fn on_open_ground(w: Winter) -> f32 {
    let own = select(BELOW * w.over, min(FIRST * w.over, w.full * exp(-0.3)), w.over > 0.0);
    if (F.snow_more == 0.0) { return own; }
    let laid = max(F.snow_more, 0.0);
    return max(own + laid, laid - 0.6 * exp(-laid / 0.03)) + min(F.snow_more, 0.0);
}

// The waves of the ground's own shape that a snowfield fills, 128, 64, 32 and 16 m long: how deep a place lies in them, in parts of their spread, for a
// picture whose pixels are h wide there, and the spread of those too short for it. They are the ground's (`octave`, field.wgsl), level by level from 14 on.
const SWELLS = array<f32, 4>(1.15, 1.10, 0.95, 0.72);
const SWELLS_ALL = 1.985;       // the root of the sum of their squares
const SWELL_SPREAD = 0.243;     // of one
struct Hollow { deep : f32, unseen : f32 }
fn hollow_at(s: Spot, h: f32) -> Hollow {
    var sum = 0.0;
    var left = 1.0;
    for (var k = 0u; k < 4u; k++) {
        let bits = 15u - k;
        let keep = kept(f32(1u << bits) * STEP, h).x;
        if (keep <= 0.0) { break; }
        let f = (vec3f(s.at & vec3i((1 << bits) - 1)) * STEP + s.rest) / (f32(1u << bits) * STEP);
        let whole = floor(f);
        sum += SWELLS[k] * keep * 0.9 * snow_noise((s.at >> vec3u(bits)) + vec3i(whole), f - whole, 214u + k, 4u + k);
        left -= keep * keep * SWELLS[k] * SWELLS[k] / (SWELLS_ALL * SWELLS_ALL);
    }
    return Hollow(sum / (SWELLS_ALL * SWELL_SPREAD), sqrt(max(left, 0.0)));
}

// Is ground that faces `level` (1: up) flat enough to hold it?
const HOLDS = vec2f(0.55, 0.79);        // from 57 to 38 degrees
fn holds_at(level: f32) -> f32 { return smoothstep(HOLDS.x, HOLDS.y, level); }
// How much of it is, where it is uneven by `spread` more than can be seen: the slopes of all waves too short to show, as one number (`unseen_in`). Without that a large cell in the mountains
// took its walls for a gentle hillside, and lost its rock.
fn share_held(level: f32, spread: f32) -> f32 {
    if (spread <= 0.012 || level <= 0.0) { return holds_at(level); }
    let seen = max(0.0,1.0 / max(level * level, 0.01) - 1.0);
    let half_ = 0.5 * spread * spread;
    let broad = 1.0 / (1.0 + exp(-1.7 * (1.10 - sqrt(seen + half_)) / sqrt(0.029 + half_)));
    return mix(holds_at(level),broad,smoothstep(0.012,0.104,spread));
}
// What large cells do not show of the land, as spreads: the slopes of all waves too short for cells of `h`, and how far peaks and valleys too small for pixels of that width stand out of the
// land, metres. Both come from the waves that the land is made of, level by level (`steepness`), so what goes out of the picture comes back here.
const A_WAVE = 0.87;            // the slope of a wave, for one so steep,
const ITS_HEIGHT = 1.76;        // and its height in cells: 8 waves of noise, whose spread is 0.22
struct Unseen { slopes : f32, metres : f32 }
fn unseen_in(relief: f32, high: f32, h: f32, pixel: f32) -> Unseen {
    var slopes = 0.0;
    var metres = 0.0;
    // Each wave already resolved in both dimensions contributes zero to both sums.
    let resolved = 7.0 * max(h, pixel);
    for (var level = 4u; level < 14u; level++) {
        let cell = cell_size(level);
        if (8.0 * cell >= resolved) { continue; }
        let steep = steepness(level, relief, 0.0, high).x;
        let slope = steep * (1.0 - smoothstep(3.0, 7.0, 8.0 * cell / h));
        let up = steep * cell * (1.0 - smoothstep(3.0, 7.0, 8.0 * cell / pixel));
        slopes += slope * slope;
        metres += up * up;
    }
    // And the slopes of those of 128 m down to 2 m, of which the snow itself fills the shorter ones.
    let rocky = mix(0.034, 0.088, rocky_on_the_whole(relief));
    slopes += rocky * rocky * 6.0 * smoothstep(1.0, 30.0, h);
    return Unseen(A_WAVE * sqrt(slopes), ITS_HEIGHT * sqrt(metres));
}

// The share of a wide stretch of ground that is white. `spread`: how far what cannot be seen moves its line up and down, in steps of 3200 m.
fn white_on(w: Winter, z: f32, spread: f32) -> f32 {
    let over = w.over + IN_HOLLOWS * z;
    var share = 1.0 / (1.0 + exp(-1.7 * over / max(spread, 0.012)));
    // A dusting whitens the ground only here and there while it goes.
    share *= 1.0 - exp(-max(w.full, 0.0) / mix(0.01, 0.08, w.thaws));
    if (F.snow_more > 0.0) {
        let laid = F.snow_more;
        let near_line = (1.0 / (1.0 + exp(-1.7 * (over + laid / BELOW) / max(spread, 0.012)))) * (1.0 - exp(-(max(w.full, 0.0) + laid) / mix(0.01, 0.08, w.thaws)));
        let z_laid = (log(0.6 / max(laid, 1e-4)) - laid / 0.03) / 0.3;
        let blanket = (1.0 / (1.0 + exp(-1.7 * (z - z_laid) / max(spread / IN_HOLLOWS, 0.18)))) * (1.0 - exp(-laid / 0.015));
        share = max(share, max(near_line, blanket));
    } else if (F.snow_more < 0.0) {
        share = min(share, (1.0 / (1.0 + exp(-1.7 * (over + F.snow_more / FIRST) / max(spread, 0.012)))) * smoothstep(0.0, 0.05, max(w.full, 0.0) + F.snow_more));
    }
    return share;
}

// Wind takes it off the treads of steep ground, and warmth does, here and not there. With all of them white alike a broken slope was drawn over with thin level lines from top to bottom, like a map. So where the land is steep some
// stretches have lost theirs, in waves of 32, 16 and 8 m. What fills pits stays. What comes out is the share within a pixel `h` wide, whatever size of cells draws it. `level`: how the ground faces on the whole.
const SWEPT = vec2f(0.88, 0.70);    // from 28 to 45 degrees
const SWEPT_OFF = 0.45;             // the share of such treads
fn left_by_wind(s: Spot, level: f32, h: f32) -> f32 {
    let steep = smoothstep(SWEPT.x, SWEPT.y, level);
    if (steep <= 0.0 || F.snow_swept <= 0.0) { return 1.0; }
    var sum = 0.0;
    var left = 1.0;
    for (var bits = 13u; bits > 10u; bits--) {
        let keep = kept(f32(1u << bits) * STEP, h).x;
        if (keep <= 0.0) { break; }
        sum += keep * noise_in(s, bits, 561u + bits);
        left -= keep * keep / 3.0;
    }
    return mix(1.0, parted(1.0 - SWEPT_OFF * F.snow_swept, sum / (sqrt(3.0) * SWELL_SPREAD), sqrt(max(left, 0.0)), 0.2), steep);
}
