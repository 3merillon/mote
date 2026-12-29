// WHY: what one sees of the ground: rock, soil, turf and sand, and how they share it. Snow comes over it when it is drawn, for it comes and goes (snow-find.wgsl). In a photograph of a hillside no two of them
// part along a smooth line. Turf stands in tussocks, loose rock runs down over what lies below it in tongues, and where two rocks
// meet their pieces lie mixed. A threshold on a wide wave gives none of that: it gives round islands of one size, like the spots on a cloth.
// So the wide waves say only how MUCH there is of a thing (its share), and the short ones where it lies. Which rock it is: rocks.wgsl.

// `parted`, field.wgsl, as far as it is wanted: `frayed`.
fn lies_where(share: f32, z: f32, unseen: f32) -> f32 { return mix(share, parted(share, z, unseen, SOFTEST), R.rule.frayed); }
const SOFTEST = 0.16;
// The spread of the waves of three fields too short for cells of h, in parts of the whole: where turf stands, where the bits of two rocks lie,
// and where stone lies bare. Turf and stone have waves from 128 m down to 3 cm, and none of them leads. Each stretch of ground is ragged at every
// size then, as it is in a photograph: with one wave alone there are spots, and with short ones alone there is a cloth.
struct Unseen { turf : vec2f, a : vec2f, b : vec2f, stone : vec2f, clump : vec2f }
fn unseen_of(h: f32) -> Unseen {
    var clump = vec2f(0.0); var a = vec2f(0.0); var b = vec2f(0.0);
    for (var bits = 3u; bits < 10u; bits++) {
        let keep = kept(f32(1u << bits) * STEP, h);
        let hidden = 1.0 - keep * keep;
        let c = COUNTS[bits] * COUNTS[bits];
        clump += c.w * hidden; a += c.x * hidden; b += c.y * hidden;
    }
    let wide = 1.36 * (1.0 - kept(32.0, h) * kept(32.0, h));
    let rock = 1.0 - kept(16.0, h) * kept(16.0, h);
    let mid = 1.0 - kept(3.0, h) * kept(3.0, h);
    let turf = clump + OF_WIDE * OF_WIDE * wide + OF_ROCK * OF_ROCK * rock + OF_MID * OF_MID * mid;
    let stone = b + 0.36 * OF_WIDE * OF_WIDE * wide + OF_ROCK * OF_ROCK * rock;
    return Unseen(sqrt(turf) / TURF_ALL, sqrt(a) / A_ALL, sqrt(b) / B_ALL, sqrt(stone) / STONE_ALL, sqrt(clump) / CLUMP_ALL);
}
// What the waves of 128 and 32 m count for in it, those of 16 and 8 m that say where rock comes through, and that of 4 m. The rest is in `COUNTS`.
const OF_WIDE = 0.80;
const OF_ROCK = 0.60;
const OF_MID = 0.70;
const TURF_ALL = 2.022;         // the root of the sum of all their squares
const A_ALL = 1.260;
const B_ALL = 1.191;
const STONE_ALL = 1.446;
const CLUMP_ALL = 1.535;
const ONE_WAVE = 0.270;         // the spread of `noise`, measured

// Of 16 m and of 4 m, for the splat and for its parent.
fn tongues_at(s: Spot, h: f32, n: vec3f, up: vec3f) -> vec2f {
    let level = dot(n, up);
    let runs = R.rule.runs * smoothstep(0.985, 0.90, level) * smoothstep(0.35, 0.60, level);       // on a wall nothing lies
    let far = kept(7.0, h);
    if (runs <= 0.0 || far.x <= 0.0) { return vec2f(0.0); }
    var sum = far * tongue(s, 12u, 861u, n, up);
    let near = kept(1.8, h);
    if (near.x > 0.0) { sum += 0.6 * near * tongue(s, 10u, 862u, n, up); }
    return runs * sum;
}

// All that a colour depends on but the slope. A splat and its parent's look share it: the noise is what costs.
// Where there are two numbers, the second is for the parent.
struct Place {
    up     : vec3f,
    relief : f32,
    dry    : f32,       // `arid_at`
    sand   : f32,       // the same less in the mountains, for stones, which know the two longest waves of it only
    sanded : vec2f,     // for the eye: `sanded_in`
    deep   : f32, meadow : vec2f,       // where turf closes: `deep_soil`
    snow   : vec2f,     // how cold it is: `snow_on`, field.wgsl
    alpine : vec2f,     // too high or too deep for moss
    abyss : vec2f,      // shelf sediment gives way to dark silt
    province : f32, climate : f32, strata : f32,
    bedded : vec2f,
    lime   : vec2f,     // of folded beds, how much is lime and not slate
    contact : vec2f,    // how wide the lines between rocks are
    mixed  : vec2f,     // and how far their pieces have been carried over it, in the same noise
    rock   : vec2f,
    crops  : vec2f,     // how far the rock itself crops out there, and not what has broken off it
    gravel : Gravel,    // which is this (gravel.wgsl)
    bare   : f32,       // how much of the ground is bare rock on the whole
    steep  : vec2f,     // are cells small enough to show each side of a rise?
    beds   : vec2f,     // layers in the rock, dark to light, -1 to 1
    rust   : vec2f,     // and where it is stained
    moss   : vec2f,     // light or dark
    grain  : vec2f,
    speck  : vec2f,     // of the grain, what is as fine as crystals
    wander : vec2f,     // the wide waves of the grain
    tone   : vec2f,     // the marks of the rock
    seam   : vec2f,
    lichen : array<Lichen, 2>,
    tongue : vec2f,     // where loose rock has run down: `tongues_at`
    clump  : vec2f,     // where turf stands, in parts of the field's spread
    loose  : vec2f,     // and how much of that these cells cannot show: `lies_where`
    shard  : vec2f,     // the same two for bare stone among soil
    grit   : vec2f,
    fans   : vec2f,     // how much of it is a fan of rubble (rocks.wgsl)
    clay   : Clay,      // dried mud (pans.wgsl)
}

// The same place with the parent's numbers first: so one piece of a program does for both, one after the other. All parts are named, for one left out would go unseen.
fn for_parent(p: Place) -> Place {
    return Place(p.up, p.relief, p.dry, p.sand, p.sanded.yx, p.deep, p.meadow.yx, p.snow.yx, p.alpine.yx, p.abyss.yx, p.province, p.climate, p.strata, p.bedded.yx, p.lime.yx, p.contact.yx, p.mixed.yx, p.rock.yx, p.crops.yx,
        Gravel(p.gravel.tone.yx, p.gravel.gap.yx), p.bare,
        p.steep.yx, p.beds.yx, p.rust.yx, p.moss.yx, p.grain.yx, p.speck.yx, p.wander.yx, p.tone.yx, p.seam.yx, array<Lichen, 2>(p.lichen[1], p.lichen[0]), p.tongue.yx,
        p.clump.yx, p.loose.yx, p.shard.yx, p.grit.yx, p.fans.yx, Clay(p.clay.share.yx, p.clay.light.yx, p.clay.level.yx));
}

// Of the rock at the spot, for cells of h: `Lies` for the splat and for its parent. Where a wave is too short to show, there is as much of
// each rock as there is on the whole.
fn lies_in(p: Place, k: u32) -> Lies {
    // World-locked ribbons of one material penetrate the next. The two scales
    // of the splat get the same fields, each filtered for its own footprint.
    let wave = p.wander[k]*R.rule.frayed;
    let carried = p.mixed[k];
    return Lies(p.province + 0.032*wave + carried, p.bedded[k], p.lime[k],
        p.contact[k], p.climate - 0.106*wave + 1.38*carried);
}
fn contact_of(h: f32, relief: f32) -> vec2f { return contact_on(relief) + 0.019 * (1.0 - kept(384.0, h)) + 0.072 * (1.0 - kept(4096.0, h)) + 0.20 * (1.0 - kept(32768.0, h)) + 0.35 * (1.0 - kept(131072.0, h)); }
fn bedded_in(kind: vec3f, h: f32) -> vec2f { return mix(vec2f(BEDDED_MEAN), vec2f(bedded_of(kind)), 0.54*kept(640.0,h) + 0.46*kept(2048.0,h)); }
// `bent`: metres, how far other waves than the folds' bend the line. Each by less than it is long: bent by 90 m in waves of 16 m, as it was once,
// a line folds back on itself, and there is no line any more but islands of one rock in the other.
fn lime_in(province: f32, kind: vec3f, deep: f32, bent: vec2f, level: f32, h: f32) -> vec2f {
    // Asked for where there are folded beds only.
    if (h < 512.0 && (province < R.rule.borders.y - 0.26 || province > R.rule.borders.z + 0.26)) { return vec2f(0.5); }
    let keep = kept(LIME_SHOWS, h);
    let mean = mix(vec2f(0.5), vec2f(lime_mean(kind)), kept(2048.0, h));
    if (keep.x <= 0.0) { return mean; }
    let soft = mix(0.115, SMEARED, smoothstep(0.70, 0.95, level));
    let own = lime_at(deep + bent.x, kind, soft);
    var parent = own;
    if (h > 0.12) { parent = lime_at(deep + bent.y, kind, soft); }
    return mix(mean, vec2f(own, parent), keep*(0.28+0.72*kept(96.0,h)));
}
const LIME_SHOWS = 512.0;       // metres: `kept`. What a band of them is wide on a hillside

// How much of the ground sand covers. Its two waves are 1000 and 65 km long, and where they alone drew the edge a desert seen from orbit was a heap of round worms. So
// the waves that make one stretch of land differ from the next, from 16 km down, push that edge to and fro. Those of them that these cells cannot show make it softer instead, by as much
// as they would have moved it: so there is as much sand on the whole from any height. Where they make the land greener sand draws back.
fn sanded_in(arid: f32, wander: vec2f, h: f32) -> vec2f {
    var soft = vec2f(0.29);
    if (h > 32.0) {
        let a = kept(16384.0, h); let b = kept(4096.0, h); let c = kept(1024.0, h);
        soft = sqrt(0.0841 + (SAND_WANDERS * SAND_WANDERS * 0.36) * (2.0 - a * a - b * b + 0.5 * (1.0 - c * c)));
    }
    return smoothstep(0.15 - soft, 0.15 + soft, arid - SAND_WANDERS * wander);
}
const SAND_WANDERS = 0.29;
// The rest of a place, from what the waves came to. `highs`: how high the ground lies at the spot, in metres, for the splat and for its parent (`high_in`, field.wgsl). Not the spot itself, which may
// miss the ground by a part of its cell: from orbit that is kilometres, and such splats shone white, in dotted rings where bricks meet.
fn place_of(s: Spot, h: f32, land: Land, highs: vec2f, n: vec3f, g: Grains, waves: f32, rock: vec2f, moss: vec2f, beds: Beds) -> Place {
    var r : Place;
    r.up = normalize(metres(s));
    r.relief = land.relief;
    r.grain = g.grain; r.speck = g.speck; r.wander = g.wander;
    let grown = kept(CRYSTAL_SHOWS, h);
    if (grown.x > 0.0) { r.speck = mix(r.speck, 0.89 * r.speck + 0.74 * crystals_at(s), grown); }
    r.rock = rock;
    r.bare = bare_on_the_whole(land.relief);
    r.steep = kept(16.0, h);
    r.moss = moss;
    r.beds = beds.tone * (1.0 - 0.27 * smoothstep(vec2f(1600.0), vec2f(4500.0), highs));
    r.rust = beds.rust;
    r.dry = sand_from(land.arid);
    r.deep = deep_soil(land.relief, land.arid);
    // The visual soil margin follows drainage over several scales. Keep the
    // structural soil depth unchanged for the stone and footing decisions.
    let broad = 1.0-kept(2048.0,h);
    let spread = vec2f(0.16) + 0.14*broad;
    let water = 0.092*g.wander - 0.042*land.kind.y + 0.087*g.crust_a;
    // Apply to both footprints so the deposit is continuous through a slide.
    let footprint = vec2f(h,2.0*h);
    let spread_h = sqrt(vec2f(31.0*31.0) + 0.25*footprint*footprint);
    let seafloor = 1.0-smoothstep(-spread_h,spread_h,highs+19.5+7.0*g.wander);
    r.abyss = 1.0-smoothstep(-2180.0-spread_h,-180.0+spread_h,highs+130.0*g.wander);
    r.beds *= 1.0-0.55*r.abyss*(1.0-kept(90.0,h));
    r.meadow = (1.0-seafloor) * (1.0-smoothstep(0.35,0.89,land.relief)) *
        (1.0-smoothstep(-0.04-spread,-0.04+spread,vec2f(land.arid)-water));
    // Tree line follows the valleys. Drainage offsets the turf limit at both
    // footprints, while the local surface normal keeps cliff faces bare.
    let pasture = upland_soil(land.relief,land.arid,highs-1080.0*water-260.0*land.kind.y);
    r.meadow = max(r.meadow, (1.0-seafloor)*pasture*
        (0.77+0.23*smoothstep(vec2f(-0.14),vec2f(0.09),water-0.38*land.arid)));
    let lies = 1.0 - 0.8 * land.relief;
    r.sand = lies * r.dry;
    // Where soil lies deep enough for a meadow no sand does: green country a day's walk from a desert was one half dunes.
    r.sanded = lies * sanded_in(land.arid, g.wander, h) * (1.0 - R.rule.meadows * r.meadow);
    r.province = province_of(land.province, land.relief, r.dry, land.kind);
    r.strata = layered(land.kind);
    r.climate = district(land.relief,land.arid,land.kind,r.province);
    let exposed = headland_share(land.relief,r.province,r.climate);
    let cliff = exposed * (1.0-smoothstep(vec2f(38.0),190.0+spread_h,abs(highs)));
    let bank = clamp(0.86+0.26*g.wander,vec2f(0.54),vec2f(1.0));
    r.sanded = mix(r.sanded,bank,seafloor)*(1.0-0.85*cliff);
    r.snow = vec2f(climate_height(r.up, highs.x), climate_height(r.up, highs.y)) / 3200.0 + polar_at(r.up);       // `snow_on`, for both
    r.alpine = max(seafloor,smoothstep(vec2f(1300.0), vec2f(2600.0), highs));

    let unseen = unseen_of(h);
    // Their pieces lie mixed where they are loose. On a wall rock is in its place, and one bed is of this kind and the next of that: there it was the hide of a giraffe.
    let level = dot(n, r.up);
    let loose = vec2f(1.0 / (ONE_WAVE * A_ALL)) * g.crust_a;
    let z = mix(0.12 * loose + 0.9 * beds.tone, loose, smoothstep(0.45, 0.85, level));
    let wide = OF_WIDE * beds.blotch * kept(32.0, h);
    let comes = OF_ROCK / 1.08 * waves * kept(16.0, h);          // the waves, not the rock they make: that has an outline already
    r.clump = (g.clump + wide - comes + 2.0 * OF_MID * (moss - 0.5)) / (ONE_WAVE * TURF_ALL); r.loose = unseen.turf;
    r.shard = (g.crust_b - 0.6 * wide + comes) / (ONE_WAVE * STONE_ALL); r.grit = unseen.stone;
    r.tongue = tongues_at(s, h, n, r.up);
    // A rock's rubble lies below it, over the next one: there the line reaches down in fingers.
    let bent = R.rule.frayed * (60.0 * g.wander + 9.0 * beds.blotch) + 9.0 * max(r.tongue, vec2f(0.0));
    let bedded = bedded_in(land.kind, h);
    let lime = lime_in(r.province, land.kind, beds.deep, bent, level, h);
    for (var k = 0u; k < 2u; k++) {
        r.bedded[k] = mix(bedded[k], lies_where(bedded[k], 0.55*z[k] + 1.35*g.wander[k] + 0.7*r.tongue[k], unseen.a[k]), 0.46);
        r.lime[k] = mix(lime[k], lies_where(lime[k], 0.64*z[k] - 1.3*g.wander[k] + 0.51*r.tongue[k], unseen.a[k]), 0.46);
    }
    let line = contact_of(h, land.relief);
    r.mixed = R.rule.frayed * min(vec2f(0.032),0.37*line) * (0.67*z + 1.35*r.tongue);
    r.contact = line * mix(vec2f(1.0), max(unseen.a, vec2f(0.82)), R.rule.frayed);
    // Discs of lichen are too small to see in cells of more than a centimetre.
    let b = vec2f(1.0 / (ONE_WAVE * B_ALL)) * g.crust_b;
    let shown = kept(0.042, h); let fine = kept(0.030, h);
    var grey = Disc(9.0, 9.0, 0.0); var bright = grey;
    if (shown.x > 0.0) { grey = discs_at(s, GREY_BITS, 871u); }
    if (fine.x > 0.0) { bright = discs_at(s, BRIGHT_BITS, 872u); }
    for (var k = 0u; k < 2u; k++) { r.lichen[k] = Lichen(s, grey, bright, loose[k], b[k], vec2f(unseen.a[k], unseen.b[k]), vec2f(shown[k], fine[k]), h * f32(k + 1u), g.speck[k]); }
    r.clay = clay_at(s, R.rule.pans * pans_in(r.dry, land.relief), h);
    // Where rock comes through is told by two waves, 16 and 8 m long, and for the shape of the ground they do. As a line between two colours they were smooth-edged islands on every bare mountain, like the
    // spots of a camouflage cloth. So they only say how much rock crops out there, never all or none, and the short waves where: a ledge here, a slab there, and debris round it. From further off, where the short ones cannot be seen,
    // it is debris running down over the ledges that keeps those two from drawing an outline.
    for (var k = 0u; k < 2u; k++) { r.crops[k] = lies_where(mix(r.bare, rock[k], CROPS) - 0.30 * r.tongue[k], -g.clump[k] / (ONE_WAVE * CLUMP_ALL), unseen.clump[k]); }
    r.gravel = Gravel(vec2f(0.0), vec2f(GAPS));
    if (r.crops.x < 0.98 && r.sanded.x < 0.98) { r.gravel = gravel_at(s, h); }
    r.fans = fans_on_the_whole(land.relief, r.dry, r.snow.y) * (1.0 - kept(FANS_SHOW, h));
    let bends = vec4f(beds.ripple / RIPPLE, 2.0 * (moss.x - 0.5), beds.blotch, g.crust_b.x);
    if (h < MARKS_FROM) {
        let most = most_of(lies_in(r, 0u));
        let bare = most.alone * r.crops.x * bare_rock(dot(n, r.up), beds.blotch);
        if (bare <= 0.0) { return r; }
        let marks = marks_at(s, h, most.kind, beds.deep, bends, n, r.up);
        // They go little by little. Ended at once, basalt was a twentieth lighter from one size of cells to the next.
        let still = bare * (1.0 - smoothstep(vec2f(0.03), vec2f(MARKS_FROM), vec2f(h, 2.0 * h)));
        r.tone = still * marks.tone;
        r.seam = still * marks.seam;
        // Where splinters have come off (`whole_bits`, blocks.wgsl) the rock is fresh and pale, and the faces that have stood for long are rusty and dull. The shape says it first, and this only goes along with it.
        let shows = kept(1.0, h);
        if (shows.x > 0.0) {
            let broken = still * shows * noise_in(s, whole_bits(BLOCKS), whole_seed(BLOCKS));
            let pattern = R.kinds[most.kind].pattern;
            r.beds += select(0.70, 0.25, pattern == GRANITE) * broken;
            r.rust -= 1.6 * broken;
        }
    }
    return r;
}
// Fans of rubble are asked of the ground itself, not of waves: who has it adds them (`lie`: `hollow_in`, scree.wgsl). In large cells there is as much as there is on the whole.
const CROPS = 0.45;             // how much those two waves have to say
const FANS_SHOW = 32.0;         // metres: `kept`
fn fans_shown(p: Place, lie: vec4f, s: Spot, h: f32) -> vec2f { return kept(FANS_SHOW, h) * fans_of(lie, s, p.up, p.dry, p.snow.x); }
// The land from the waves themselves: `Land`, field.wgsl.
fn land_at(s: Spot) -> Land { return Land(relief_at(s), arid_of(s, vec2f(noise_in(s, 28u, 13u), noise_in(s, 24u, 14u))), rock_kind(s), 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, province_in(s), vec2f(0.0), 0.0, 0.0, 99u, 99u); }
// All of it, from the waves themselves.
// For cells that are not large: in those the height is another.
fn place_at(s: Spot, h: f32, high: f32, n: vec3f) -> Place {
    let land = land_at(s);
    let waves = rock_waves(s, land);
    return place_of(s, h, land, vec2f(high), n, grain_at(s, h, land), waves, bareness_at(waves, h, land), moss_at(s, h, land), beds_at(s, high, land, h));
}

// How old and fit for lichen its rock is: cool and damp places, neither drifted over by sand nor under snow, and faces that see the sky.
fn lichen_there(s: Place, k: u32, level: f32) -> f32 {
    let cool = mix(0.30, 1.0, smoothstep(0.0, 0.42, s.snow[k]));
    return R.rule.lichen * cool * (1.0 - 0.85 * s.sanded[k]) * (1.0 - 0.6 * smoothstep(0.85, 1.05, s.snow[k])) * smoothstep(-0.25, 0.55, level) * (1.0 + 0.8 * s.wander[k]);
}

const PATINA = vec3f(0.205, 0.198, 0.182);

// How turf, bare stone and soil share the ground, for the splat itself (0) or for its parent (1): how much is turf, and how much stone. What is left is
// soil.
fn ground_shares(s: Place, level: f32, k: u32) -> vec2f {
    let grain = s.grain[k] + 0.22 * s.tongue[k];
    let low = 1.0 - smoothstep(0.08, 0.50, s.relief);
    let rich = R.rule.meadows * s.meadow[k] * smoothstep(0.60,0.86,level);
    // The pastures of the high valleys are as green as those below, up to where there is no soil.
    let flat_ = smoothstep(0.62, 0.86, level + 0.12 * grain) * (1.0 - 0.75 * s.alpine[k] * (1.0 - 0.8 * rich));
    // Meadow, and stretches of bare ground in it from a stone's throw to miles across. With the rock's own waves of 16 m alone a hillside
    // was dotted like a cloth. Where soil lies deep there is a meadow and nothing else.
    let green = mix(clamp(0.80 + 0.60 * s.wander[k], 0.0, 1.0), 1.0, 0.96 * rich);
    // Bare ground: more of it where rock comes through, on the steeper side of every rise, on some hills and not on others, and where rubble has run
    // down. No one of these may decide alone, or it draws its own outline: rock comes through in waves of 16 m, and those were the spots.
    let open = clamp(s.bare + 0.14 * (s.rock[k] - s.bare) + 0.24 * s.wander[k] + 2.0 * (0.95 - max(level, 0.70)) * s.steep[k] + 0.45 * s.tongue[k], 0.0, 1.0) * (1.0 - 0.94 * rich);
    // Of what turf leaves free, `earth - bared * open` is soil and the rest is stone.
    let earth = mix(0.35, 0.92, low * flat_);
    let bared = mix(0.35, 0.50, low * flat_);
    let turf = flat_ * green * (1.0-s.abyss[k]);
    // Hardly anything grows on fresh rubble, and there is no soil in it.
    let scree = s.fans[k]*(1.0-0.68*rich);
    let share_moss = turf * (1.0 - 0.8 * open) * (1.0 - 0.96 * scree);
    let share_stone = mix((1.0 - turf) * (1.0 - earth) + open * ((1.0 - turf) * bared + 0.8 * turf * (1.0 - earth) + 0.64 * turf * bared), 0.93, scree);
    let of_moss = lies_where(share_moss, s.clump[k], s.loose[k]);
    return vec2f(of_moss, (1.0 - of_moss) * lies_where(share_stone / max(1.0 - share_moss, 0.02), s.shard[k], s.grit[k]));
}

const CRYSTAL_SHOWS = 1.6 * f32(1u << CRYSTAL_BITS) * STEP;
const FRESH = 0.35;             // so much lighter, in tones of its rock, is what broke off lately
// Rust works out from two intersecting sets of cracks. The narrow heart stays dark, with a
// red halo and a thin amber margin where the oxide thins. Both loose pieces and walls use this.
fn oxidised(colour: vec3f, l: Lichen, grain: f32) -> vec3f {
    let h = l.h;
    if (h >= 0.50) { return colour; }
    let stone = l.spot;
    let show = kept(0.65,h).x;
    let stain = noise_in(stone, 9u, 3621u);
    let fork = noise_in(stone, 7u, 3622u);
    let ragged = 0.048 * l.b + 0.015 * grain;
    let trunk = abs(stain + 0.24 * fork + ragged);
    let thread = abs(fork - 0.44 * stain + 1.4 * ragged);
    let d = min(trunk, (2.6 + 1.1 * grain) * thread + 0.072 * smoothstep(0.04,0.38,trunk));
    let rim = 1.0 - smoothstep(0.057,0.132+h,d);
    let band = 1.0 - smoothstep(0.019,0.056+h,d);
    let heart = 1.0 - smoothstep(0.005,0.019+h,d);
    let light = clamp(0.4 + 1.7 * colour.r + 0.22 * grain + 0.15 * l.speck, 0.30, 1.40);
    var rust = mix(colour, vec3f(0.198,0.054,0.032)*light, 0.86*rim);
    rust = mix(rust, vec3f(0.407,0.171,0.069)*light, 0.87*band*kept(0.16,h).x);
    rust = mix(rust, vec3f(0.096,0.033,0.019)*light, 0.90*heart*kept(0.062,h).x);
    return mix(colour, rust, show);
}
// Colour in linear light, likewise.
// The rings and the iron veins share an axis. At a distance they converge on
// the weathered wood colour. Moss thrives on broken, upward-facing heartwood.
fn fossil_colour(base: vec3f, l: Lichen, slope: f32, grain: f32, p: Place) -> vec3f {
    // A contact can carry iron pigment onto neighbouring ground. Only
    // the structural rock can grow a trunk. Use the same land before
    // surface mixing, level, palette and form as the main lift in landmark.
    let rock = style_at(R.rule,p.climate,p.province,p.strata,BANDS_AT);
    let form = R.shapes[rock.kind].form;
    if ((form!=3u && form!=5u) || rock.much<=0.0) { return base; }
    let site = relic_at(ways_at_(l.spot),l.spot,form);
    let r = length(site.p);
    if (site.width==0.0 || r>39.0) { return base; }
    let a = atan2(site.p.y,site.p.x+0.00001);
    let bark = sin(11.0*a+site.phase)+0.5*sin(24.0*a-0.5*site.phase);
    let root = buttress_at(a,r,site);
    let spur = smoothstep(-2.3,0.87,root.x)*smoothstep(0.0,0.38,root.y);
    let radial = r/site.width;
    let held = soil_holds(R.rule.meadows*p.deep,1.0-slope);
    let raised = banded_there(p.relief,held)*R.rule.breaks*rock.much;
    let visible = kept(80.0,l.h).x * smoothstep(0.018,0.19,raised) * far_from_turn(l.spot.at+vec3i(floor(l.spot.rest/STEP)),16384.0);
    let extent = visible*max(spur,1.0-smoothstep(1.13,1.43,radial-0.04*bark));
    let rim = smoothstep(0.65,0.77,radial + 0.093*splinter(a,site.phase)+0.033*grain-0.02*bark);
    let cap = smoothstep(0.38,0.80,slope+0.08*grain)*(1.0-rim);
    let drift = r*(1.0+0.032*sin(a*4.0+site.phase)+0.01*bark);
    let knots = sin(drift*4.1+0.61*sin(1.7*drift)+0.19*grain);
    let rings = 0.24*knots*kept(1.5,l.h).x+0.11*sin(19.3*drift+knots+0.6*grain)*kept(0.32,l.h).x;
    let checks = smoothstep(0.93,1.0,cos(a*7.0+0.19*knots+site.phase))*smoothstep(0.2,0.85,r/site.width);
    let z = f32(across_way(ways_at_(l.spot).c,l.spot,0.0)&0xfffffu)/IN_A_METRE;
    let drift_ = sin(z*0.19634954+7.0*a)+0.46*sin(z*0.58904862+4.0*a);
    let line = 33.0*a+site.phase+0.88*sin(9.0*a)+1.16*drift_+1.07*grain;
    let fissure = pow(0.5+0.5*sin(line),2.6)*kept(4.0,l.h).x;
    let fibres = 0.22*sin(line*3.0+drift_)*kept(0.9,l.h).x+0.12*sin(line*9.0+2.0*grain)*kept(0.27,l.h).x;
    let plates = noise_in(l.spot,9u,4011u)*kept(2.0,l.h).x;
    let chip = 0.43*noise_in(l.spot,8u,4001u)*kept(1.0,l.h).x + 0.22*grain;
    let scar = smoothstep(0.46,0.91,fissure+0.63*plates+0.19*grain);
    let bole = mix(vec3f(0.187,0.091,0.044),vec3f(0.028,0.015,0.013),0.44*fissure+0.56*scar)*(0.88+0.16*bark+fibres+0.55*plates+chip);
    let core = vec3f(0.43,0.245,0.134)*(1.0+rings-0.51*checks);
    let wood = mix(bole,core,cap)*(1.0+0.49*grain);
    let bed = smoothstep(-0.22,0.19,noise_in(l.spot,11u,4437u)+0.14*bark+0.32*grain+0.12);
    let moss = moss_on(vec3f(0.093,0.142,0.032)*(1.0+0.32*grain),l,grain,0.0);
    return mix(base,mix(wood,moss,bed*cap),0.94*extent);
}

fn ground_colour(s: Place, stuff: Stuff, n: vec3f, k: u32) -> vec3f {
    let grain = s.grain[k] + 0.22 * s.tongue[k];
    let level = dot(n, s.up);
    // In rubble all that marks a rock lies mixed, piece by piece, and what fell lately has neither gone grey nor grown a crust.
    let whole_ = 1.0 - s.fans[k];
    let loose = R.rule.gravel * (1.0 - whole_ * s.crops[k]) * smoothstep(0.58, 0.80, level);         // on anything steeper nothing stays
    let pieces = 0.75 * loose * s.gravel.tone[k];
    let gaps = (1.0 - loose * s.gravel.gap[k]) / (1.0 - loose * GAPS);         // no darker on the whole than ground without them
    let tone = whole_ * (0.95 * s.beds[k] + stuff.marks * s.tone[k]) + pieces + (0.70 + 1.3 * s.fans[k]) * grain + stuff.speckle * s.speck[k] + FRESH * s.fans[k];
    var stone = with_crusts(rock_colour(stuff, tone, whole_ * s.rust[k] + 0.8 * grain), stuff.crust, whole_ * lichen_there(s, k, level) * mix(0.34, 0.80, s.crops[k] * smoothstep(0.03, 0.22, 1.0 - level)), s.lichen[k]);
    // What lies open to the sky goes grey, whatever it was: algae darken lime, and dust and lichen make lava pale. Walls keep their colour.
    stone = mix(stone, PATINA * (1.0 + 0.5 * tone), R.rule.patina * (1.0 - 0.84*stuff.ferric) * (0.2 + 0.8 * whole_) * smoothstep(0.70, 0.93, level));
    stone *= (1.0 - whole_ * stuff.joints * s.seam[k]) * gaps;
    // Close by a coarse rock is not one colour, but the feldspar in it is pink and the quartz a cold grey: as much one way as the other, so from further off it keeps its colour.
    let grown = kept(CRYSTAL_SHOWS, s.lichen[k].h).x;
    if (grown > 0.0) {
        let pale = smoothstep(0.10, 0.58, s.speck[k]);
        let grey = (1.0 - pale) * smoothstep(-0.80, -0.35, s.speck[k]);
        stone += whole_ * grown * max(stuff.speckle - 0.2, 0.0) * (pale - 1.105 * grey) * vec3f(0.034, -0.002, -0.031);
    }
    // Soil and sand are what is left of the rock below. In the lowlands it lies deep, and most of what is bare there is earth: without that
    // the provinces stood out from orbit like the spots of a leopard, where a photograph shows one green land with a breath of colour.
    let low = 1.0 - smoothstep(0.08, 0.50, s.relief);
    let whole = 0.5 * (stuff.light + stuff.dark);
    let soil = mix(vec3f(0.155, 0.100, 0.060), 0.62 * mix(whole, stuff.stain, 0.5), R.rule.taint * (1.0 - 0.5 * low)) * (1.0 + 0.6 * grain + 0.45 * pieces) * mix(1.0, gaps, 0.7);
    // Turf is deep green where it is moist, paler on dry rises, in stretches of any size.
    let rich = R.rule.meadows * s.meadow[k];
    let dry = clamp(0.5 + 0.8 * s.wander[k] + 0.12 * s.clump[k], 0.0, 1.0);
    let sward = mix(vec3f(0.034, 0.098, 0.026), vec3f(0.103, 0.174, 0.042), 0.45 * s.moss[k] + 0.55 * dry);
    let moss = mix(mix(vec3f(0.085, 0.130, 0.035), vec3f(0.175, 0.190, 0.060), s.moss[k]), sward, rich) * (1.0 + 0.7 * grain);
    let has = ground_shares(s, level, k);
    if (stuff.ferric > 0.0) {
        stone = mix(stone, oxidised(stone,s.lichen[k],grain), stuff.ferric);
    }
    // The same turf mask becomes a deposit on rocky shelves. Deep soil keeps its meadow.
    let thin = stuff.turf.w * (1.0 - 0.83*rich) * mix(0.67,1.0,smoothstep(0.13,0.58,s.relief));
    let deposit = mix(0.62*stone + 0.38*stuff.turf.xyz*(1.0 + 0.64*grain),
                      stone * vec3f(0.83,0.69,0.61), stuff.ferric);
    let cushion = moss_on(moss, s.lichen[k], grain, rich);
    let ground = has.y * stone + has.x * mix(cushion,deposit,thin) + (1.0-has.x-has.y)*soil;
    let own = mix(vec3f(0.41,0.323,0.216), mix(stuff.light,stuff.stain,0.35),R.rule.taint);
    // Clay is what was finest in it: paler, less red, and without its grain. It lies as flat as the water it came in.
    let clay = s.clay.share[k] * smoothstep(s.clay.level.x, s.clay.level.y, level + 0.05 * grain);
    let sand = mix(own * (1.0 + 0.25 * grain), mix(own, vec3f(0.44, 0.37, 0.27), 0.65) * (1.0 + 0.06 * grain) * s.clay.light[k], clay);
    let depth = s.abyss[k];
    let silt = mix(sand, (0.22*stone+vec3f(0.066,0.062,0.059))*(1.0+0.38*grain+0.17*s.wander[k]),depth);
    let sediment = s.sanded[k] * smoothstep(0.55+0.22*depth, 0.80+0.16*depth, level);
    var colour = mix(mix(ground,stone,0.83*depth),silt,sediment);
    if (stuff.ferric+stuff.fossil>0.0 && s.lichen[k].h<20.0) {
        colour = fossil_colour(colour,s.lichen[k],level,grain,s);
    }
    // The larger the footprint, the more weathered debris and soil share its colour.
    // The colour of distant debris is an average over several scales. A
    // one-octave cutoff bleached the blue channel in a ring at 32 and 256 m.
    let h = s.lichen[k].h;
    let haze = 0.18*h/(h+45.0) + 0.24*h/(h+520.0);
    let grey = dot(colour,vec3f(0.28,0.59,0.13));
    return clamp(mix(colour,grey*vec3f(1.09,0.99,0.88),haze),vec3f(0.0),vec3f(1.0));
}
