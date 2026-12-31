// WHY: what a world is made of below its turf, for whoever opens it. In a hole of ten kilometres one grey went all the way down, and in one of a thousand a few plain rings. Now the rock lies in formations of every size,
// from a cliff's to a continent's (layers.wgsl), each with a colour of its own. Digging leaves the hard ones standing (firm.wgsl), and it is by the same numbers that they are light here: so a ledge has a colour of its own, all
// the way round. And it all goes by the place alone, not by the hole: two holes that meet show the same on either side.
//
// Nor are its great parts the skins of an onion. The crust is thick under the land and thin under the sea, by the same waves that make them (`range_waves`, field.wgsl), and bodies of granite have risen into it. Below lies green
// rock, and at 410 and 520 km the teal and the blue that the weight makes of it; under 660 km it is brown and red, and from 2890 km on it is molten iron. But all of that flows: its borders heave by a hundred kilometres and
// more, cold sheets of old sea floor sink through them, and hot rock wells up from the iron in columns that spread under the crust.

const ZONES = 9u;
const ZONE_FROM = array<f32, 9>(0.0, 0.0, 0.0, 0.0, 410.0e3, 520.0e3, 660.0e3, 2890.0e3, 5150.0e3);         // metres under the sea. The first of them hang on the land above: `strata_at`
const GRANITE_BODY = 9u;
const COLD_SHEET = 10u;
const HOT_ROCK = 11u;
// Two dark and soft ones of each, and two light and hard ones; then what fills its cracks, and how much of that there is.
const LOOKS = array<vec3f, 48>(
    vec3f(0.300, 0.112, 0.064), vec3f(0.105, 0.104, 0.110), vec3f(0.500, 0.415, 0.282), vec3f(0.420, 0.262, 0.112),     // red beds and shale, limestone and sandstone
    vec3f(0.128, 0.124, 0.126), vec3f(0.066, 0.074, 0.068), vec3f(0.345, 0.318, 0.300), vec3f(0.392, 0.232, 0.176),     // gneiss
    vec3f(0.050, 0.051, 0.058), vec3f(0.140, 0.058, 0.054), vec3f(0.300, 0.300, 0.312), vec3f(0.118, 0.128, 0.104),     // the lower crust: gabbro and garnet
    vec3f(0.070, 0.098, 0.042), vec3f(0.094, 0.066, 0.044), vec3f(0.186, 0.212, 0.088), vec3f(0.128, 0.166, 0.066),     // olivine, and garnet in it
    vec3f(0.026, 0.108, 0.104), vec3f(0.044, 0.074, 0.050), vec3f(0.066, 0.208, 0.182), vec3f(0.110, 0.196, 0.104),
    vec3f(0.018, 0.040, 0.150), vec3f(0.060, 0.034, 0.112), vec3f(0.046, 0.104, 0.286), vec3f(0.060, 0.168, 0.226),
    vec3f(0.112, 0.036, 0.022), vec3f(0.066, 0.027, 0.022), vec3f(0.206, 0.088, 0.042), vec3f(0.330, 0.092, 0.032),     // brown, and red where it is hot
    vec3f(0.260, 0.096, 0.034), vec3f(0.128, 0.048, 0.024), vec3f(0.480, 0.232, 0.076), vec3f(0.380, 0.150, 0.046),     // iron
    vec3f(0.420, 0.226, 0.086), vec3f(0.320, 0.150, 0.054), vec3f(0.540, 0.350, 0.166), vec3f(0.480, 0.284, 0.118),
    vec3f(0.330, 0.226, 0.190), vec3f(0.270, 0.236, 0.222), vec3f(0.430, 0.330, 0.288), vec3f(0.400, 0.372, 0.350),
    vec3f(0.034, 0.050, 0.052), vec3f(0.058, 0.088, 0.070), vec3f(0.150, 0.216, 0.176), vec3f(0.094, 0.140, 0.120),
    vec3f(0.300, 0.080, 0.028), vec3f(0.200, 0.044, 0.020), vec3f(0.520, 0.200, 0.056), vec3f(0.420, 0.128, 0.036));
const VEINS = array<vec4f, 12>(vec4f(0.480, 0.440, 0.390, 0.35), vec4f(0.560, 0.520, 0.470, 0.80), vec4f(0.420, 0.400, 0.390, 0.45), vec4f(0.052, 0.082, 0.030, 0.60), vec4f(0.022, 0.060, 0.060, 0.60),
    vec4f(0.190, 0.300, 0.420, 0.60), vec4f(0.0), vec4f(0.0), vec4f(0.0), vec4f(0.600, 0.560, 0.520, 0.70), vec4f(0.240, 0.320, 0.300, 0.50), vec4f(0.0));     // none where all of it flows

// The great parts, by waves at the place itself, or at the place in the land right above it: then what they make goes straight down. Bits and seeds; those of the land are `range_waves`.
const PARTS = 11u;
const PART_WAVES = array<vec2u, 11>(vec2u(25u, 75u), vec2u(23u, 76u), vec2u(27u, 8417u), vec2u(24u, 8419u), vec2u(30u, 9101u), vec2u(28u, 9102u), vec2u(26u, 9103u), vec2u(24u, 9104u), vec2u(30u, 9105u), vec2u(29u, 9106u), vec2u(29u, 9107u));
const PART_ABOVE = 0x070fu;     // a bit for each that is asked of the land above
const HEAVES = vec3f(300.0e3, 150.0e3, 45.0e3);     // metres, of the borders in the green rock and below
const SINKS = 3.4e-7;           // how far along its wave a cold sheet has got a metre further down: it goes down at some fifty degrees
const SHEET = 0.024;            // half as thick as it is, in that wave: a hundred kilometres
const WELLS_UP = 0.40;           // and hot rock rises where another wave is higher than that

// For a splat and for its parent, whose cells are twice as large. `tint`: for the rock of the place above.
struct Strata { colour : array<vec3f, 2>, tint : array<vec3f, 2> }
const LAYER_COUNTS = 0.62;      // how far each size of layer takes the colour to its own
const FEWEST = 1500.0;          // layers thinner than that part of the depth are left out: there are five sizes above them already
const VEIN = 0.017;             // of the wave that breaks the layers: how wide a vein is
const VEINS_WIDE = 0.1;         // of a layer: about that much
const VEINS_IN = 0.16;          // of the way down: no vein is wider than one in layers so thick
const MELTED = 0.24;            // layers: how wide the line between two is where rock flows. In the crust it is sharp
const GREY = vec3f(0.30, 0.55, 0.15);
fn strata_at(s: Spot, h: f32) -> Strata {
    let high = altitude(s);
    let deep = max(-high, 1000.0);
    let way = metres(s);
    let above = way * (RADIUS / max(length(way), 1.0));
    // All waves go through one loop, for `noise_in` is long: those of the great parts, and three for every size of layer that counts here.
    var part : array<f32, PARTS>;
    var bends : array<vec3f, 9>;
    let in_crust = deep < 1.3e5;
    var first = 9;
    var last = 0;
    for (var k = 0u; k < PARTS + 24u; k++) {
        var wave : vec2u;
        var at = s;
        var j = 0;
        if (k < PARTS) {
            if ((k < 4u && !in_crust) || (k >= 4u && k != 7u && deep < 2.5e4) || (k == 7u && deep > 8.0e4) || (k > 7u && deep > 3.1e6)) { continue; }
            wave = PART_WAVES[k];
            if (((PART_ABOVE >> k) & 1u) != 0u) {
                // The columns waver on their way up.
                let to = above + select(vec3f(0.0), 7.0e5 * vec3f(part[5], part[6], -part[5]), k == 10u);
                at = Spot(vec3i(to / STEP), vec3f(0.0));
            }
        } else {
            j = i32((k - PARTS) / 3u) + 1;
            let wide = layer_size(j);
            if (!(1.6 * wide > KEEP * h && wide > deep / FEWEST && (j == 1 || wide < 0.9 * deep))) { continue; }
            first = min(first, j);
            last = j;
            wave = great_wave(j, (k - PARTS) % 3u);
        }
        let n = noise_in(at, wave.x, wave.y);
        if (k < PARTS) { part[k] = n; } else { bends[j][(k - PARTS) % 3u] = n; }
    }
    // Which part it is.
    let heaved = deep + dot(HEAVES, vec3f(part[4], part[5], part[6])) * smoothstep(1.0e5, 6.0e5, deep);
    var which = 0u;
    if (in_crust) {
        let lifted = 1.0 - smoothstep(-0.11, 0.30, 0.14 - part[2] - 0.35 * part[0] - 0.15 * part[3] - 0.12 * part[1]);      // land, and not sea: `range_lift`
        let ends = mix(9.0e3, 34.0e3 + 34.0e3 * (part[0] + 0.5 * part[2]), lifted) + 3.0e3 * part[7];
        let bedded = mix(1.8e3, 3.2e3 + 9.0e3 * max(0.0, part[3] - 0.4 * part[0]), lifted);
        which = u32(deep > bedded) + u32(deep > 0.52 * ends) + u32(deep > ends);
        // Bodies of granite are wide below and have a round head.
        if (which > 0u && which < 3u && part[7] > 0.10 + 0.24 * smoothstep(1.0, 0.1, deep / ends)) { which = GRANITE_BODY; }
    } else {
        which = 3u;
        while (which + 1u < ZONES && heaved > ZONE_FROM[which + 1u]) { which++; }
    }
    if (deep > 6.0e4 && which >= 3u && which < 7u) {
        let along = part[8] + 0.5 * part[9];
        let end_ = 1.15e6 + 2.4e6 * part[4];
        let sheet = abs(along - SINKS * deep + 0.03 * part[6]) - SHEET * (1.0 - 0.6 * smoothstep(0.6 * end_, end_, deep));
        if (sheet < 0.0 && deep < end_ && part[10] < 0.18) { which = COLD_SHEET; }
        // Hot rock lies in heaps on the iron, goes up in columns, and spreads where it meets the cold rock above.
        let wide = 0.24 * smoothstep(2.0e6, 2.85e6, deep) + 0.13 * (1.0 - smoothstep(1.6e5, 5.2e5, deep));
        if (part[10] > WELLS_UP - wide + 0.05 * part[5]) { which = HOT_ROCK; }
    }
    let of_ = 4u * which;
    let mean = 0.25 * (LOOKS[of_] + LOOKS[of_ + 1u] + LOOKS[of_ + 2u] + LOOKS[of_ + 3u]);
    let counts = LAYER_COUNTS * select(1.0, 0.45, which == GRANITE_BODY);
    var sum : array<vec3f, 2>;
    var vein = vec2f(0.0);
    for (var j = first; j <= last; j++) {
        let wide = layer_size(j);
        let keep = kept(1.6 * wide, h);
        let one = layer_at(high / wide + great_bend(bends[j], j, deep), j, mix(0.03, MELTED, flows_at(deep, wide)));
        let own = mix(mix(LOOKS[of_], LOOKS[of_ + 1u], smoothstep(0.35, 0.65, one.y)), mix(LOOKS[of_ + 2u], LOOKS[of_ + 3u], smoothstep(0.35, 0.65, one.y)), 0.5 + 0.5 * one.x) - mean;
        // Cracks open along the faults, but not all the way.
        let open = smoothstep(0.0, 0.22, bends[j].z + 0.4 * bends[j].x) * (1.0 - smoothstep(VEINS_IN, 2.0 * VEINS_IN, wide / deep));
        vein = max(vein, open * kept(4.0 * VEINS_WIDE * wide, h) * (1.0 - smoothstep(0.35, 1.0, abs(bends[j].y) / (VEIN * max(open, 0.2)))));
        for (var k = 0u; k < 2u; k++) { sum[k] += counts * keep[k] * own; }
    }
    var r : Strata;
    let filled = VEINS[which];
    for (var k = 0u; k < 2u; k++) {
        let c = mix(max(mean + sum[k], 0.22 * mean), filled.xyz, filled.w * vein[k]);
        r.colour[k] = c;
        // Against the mean of its own channel grey shale would turn red beds blue.
        r.tint[k] = mix(vec3f(dot(GREY, c)), c, 0.6) / dot(GREY, mean);
    }
    return r;
}
