// WHY: turf stands where the short waves of the ground are high, and the same waves make it bright, raise its tufts and turn it yellow. So close by the turf that one sees is brighter than turf is on the whole. A
// coarse cell does not show those waves, and it cannot know that: hills were a tenth darker in cells of a metre than in cells of 3 cm, and grew pale and green as one came down. What two waves have in common that a
// cell does not show can be worked out from their weights alone, and here it is.

// Of what cells of h, and of 2 h, do not show: what the place of turf has in common with its grain, with its tufts and with its yellow; and what grain and tufts have in common wherever there is turf.
struct Tied { grain : vec2f, tufts : vec2f, tint : vec2f, both : vec2f }
const TUFTS_RISE = 0.475;       // how much higher a tuft stands for each unit of its waves, on the whole: `moss_on`, whose step is not a straight line. Worked out from 2 million spots
fn tied_in(h: f32) -> Tied {
    var r = Tied(vec2f(0.0), vec2f(0.0), vec2f(0.0), vec2f(0.0));
    let drawn = tufts_show(h);
    for (var bits = 0u; bits < 10u; bits++) {
        let keep = kept(f32(1u << bits) * STEP, h);
        let seen_ = keep * keep;
        let raises = dot(TUFT_WAVES, vec4f(COUNTS[bits].x / (ONE_WAVE * A_ALL), COUNTS[bits].y / (ONE_WAVE * B_ALL), COUNTS[bits].z, GRAIN_HIGH));
        r.grain += COUNTS[bits].w * (1.0 - seen_);
        r.tufts += COUNTS[bits].w * raises * (1.0 - drawn * seen_);
        r.both += raises * (1.0 - drawn * seen_);
    }
    let mid = kept(3.0, h);
    r.grain *= ONE_WAVE * GRAIN_HIGH / TURF_ALL;
    r.tufts *= ONE_WAVE * TUFTS_RISE / TURF_ALL;
    r.both *= ONE_WAVE * ONE_WAVE * GRAIN_HIGH * TUFTS_RISE;
    r.tint = 0.5 * OF_MID * ONE_WAVE / TURF_ALL * (1.0 - mid * mid);
    return r;
}
// How much more of a thing there is for each unit of the waves that say where it lies: the slope of `lies_where`.
fn rises_by(share: f32, unseen: f32) -> f32 { return R.rule.frayed * share * (1.0 - share) * 1.702 / max(unseen, SOFTEST); }
