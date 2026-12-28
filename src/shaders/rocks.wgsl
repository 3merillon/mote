// WHY: what rock the ground is made of, and how that shows. A planet of one rock looks like none: a cliff of limestone, a scree of slate
// and a desert of sandstone differ in colour, in grain, in how they split and in what grows on them, and the stones at their foot are of
// the same rock. Which lies where follows from slow waves, height and dryness, and never from the brick that asks. The figures of each
// kind are the host's (src/world/rocks.ts), so they can be turned while the page runs. Who uses this file declares them:
// `var<uniform> R : Rocks`.

const GRANITE   = 0u;
const GNEISS    = 1u;
const SLATE     = 2u;
const LIMESTONE = 3u;
const SANDSTONE = 4u;
const BASALT    = 5u;
const ROCK_KINDS = 6u;

struct Rock {
    light : vec3f, speckle : f32,
    dark  : vec3f, marks   : f32,
    stain : vec3f, stained : f32,
    crust : vec3f, joints  : f32,
    edges : vec2f, thin    : vec2f,
    broad : vec2f, cut     : vec2f,
    tilt  : f32,
    small : f32,
    large : f32,
}
struct Rocks { rule : RockRule, shapes : array<Shape, STYLES>, kinds : array<Rock, ROCK_KINDS> }

// Which rock. Four provinces, in waves of 131 and 33 km: volcanoes, the roots of old mountains, folded beds, flat-lying sand. In each the
// ground is massive here and bedded there, by the same waves that say where ledges are cut (`rock_kind`), so that beds are never seen in
// granite and a limestone cliff has its steps.
fn province_in(s: Spot) -> f32 {
    let w = waves_in(s, vec4u(25u, 23u, 0u, 0u), vec4u(75u, 76u, 0u, 0u));
    return w.x + 0.5 * w.y;
}
// Deserts have more sandstone, and high mountains more of what lay deep. Where two rocks meet the line wanders, in waves of 2 km and 500 m: `province_of`, blocks.wgsl.
fn bedded_of(kind: vec3f) -> f32 { return smoothstep(0.15, 0.45, kind.x + 0.30 * kind.z); }
const BEDDED_MEAN = 0.446;
const CONTACT = 0.007;          // how wide the line between two rocks is, in the same noise: some 300 m
// On gentle ground rivers, ice and frost have carried it far and wide.
fn contact_on(relief: f32) -> f32 { return CONTACT * (1.0 + 3.0 * (1.0 - smoothstep(0.1, 0.6, relief))); }
// How far the rock itself lies open there, not its rubble: where the ground is steep, and here and there on the level.
fn bare_rock(level: f32, blotch: f32) -> f32 { return smoothstep(0.03, 0.22, 1.0 - level + 0.25 * max(blotch - 0.15, 0.0)); }
// Where the crust was folded, lime and slate lie in turns, some 200 m of each, and crop out as bands along the hills. `deep`: how deep in the
// beds a place is (`depth_at`), here in turns. Where there are ledges there is more lime. And how much there is on the whole.
const TURNS = 210.0;            // metres
fn lime_of(kind: vec3f) -> f32 { return 0.95 * smoothstep(0.0, 0.6, kind.x + 0.30 * kind.z) - 0.35; }
fn lime_at(deep: f32, kind: vec3f, soft: f32) -> f32 {
    return smoothstep(-0.12 - 2.0 * soft, 0.12 + 2.0 * soft, bed(deep / TURNS, 89u, 0.03 + soft).x + lime_of(kind));
}
const SMEARED = 0.18;           // on a gentle slope frost and rain have dragged one rock over the next, on a cliff the line is sharp
fn lime_mean(kind: vec3f) -> f32 { let b = lime_of(kind); return 0.5 + 0.26 * b + 0.19 * b * abs(b); }      // measured
struct Lies { province : f32, bedded : f32, lime : f32, soft : f32 }
fn shares_of(l: Lies) -> array<f32, ROCK_KINDS> {
    let past = smoothstep(R.rule.borders - l.soft, R.rule.borders + l.soft, vec3f(l.province));
    let roots = past.x * (1.0 - past.y);
    let folded = past.x * past.y * (1.0 - past.z);
    return array<f32, ROCK_KINDS>(roots * (1.0 - l.bedded), roots * l.bedded, folded * (1.0 - l.lime), folded * l.lime, past.x * past.y * past.z, 1.0 - past.x);
}
// Where neither rock nor sand is near, a meadow has made soil for thousands of years, and most large stones lie under it: how many are left to see.
// Up where the snow never goes hardly anything grows to make any. `size`: the class (stones.wgsl), 17 the largest. Small ones frost brings up again, but not out of the deep soil of a
// meadow (`deep`: `deep_soil`, field.wgsl), and there it reaches up over most of the rock as well.
fn above_soil(size: u32, rock: f32, sand: f32, snow: f32, deep: f32) -> f32 {
    let rich = R.rule.meadows * deep;
    let grown = (1.0 - (1.0 - 0.97 * rich) * smoothstep(0.10, 0.45, rock)) * (1.0 - sand) * (1.0 - smoothstep(0.65, 0.95, snow));
    return 1.0 - max(R.rule.buried * (1.0 - smoothstep(19.5, 22.5, f32(size))), 0.99 * rich) * grown;
}
// The rock at a place, for a stone: `dice` picks where two meet.
fn rock_at(s: Spot, high: f32, relief: f32, arid: f32, dice: f32) -> u32 {
    let there = land_there(s, WHICH_KIND | WHICH_ROCKS);
    return rock_of(s, high, relief, arid, there.kind, there.province, dice);
}
fn rock_of(s: Spot, high: f32, relief: f32, arid: f32, kind: vec3f, province_: f32, dice: f32) -> u32 {
    let province = province_of(province_, relief, arid, kind);
    let soft = contact_on(relief);
    var lime = 0.0;
    if (province > R.rule.borders.y - soft && province < R.rule.borders.z + soft) { lime = lime_at(high + folds(s, 17u, 30u), kind, SMEARED); }
    let shares = shares_of(Lies(province, bedded_of(kind), lime, soft));
    var left = dice;
    for (var k = 0u; k < ROCK_KINDS - 1u; k++) {
        if (left < shares[k]) { return k; }
        left -= shares[k];
    }
    return ROCK_KINDS - 1u;
}

// Tongues of loose rock: how far a place lies in one that runs down the slope, -1 to 1. One begins in each cell of a grid, wide or narrow, and
// follows the fall of the ground where it is asked for. On gentle ground nothing runs. `n`: the way the ground faces.
fn tongue(s: Spot, bits: u32, seed: u32, n: vec3f, up: vec3f) -> f32 {
    let down = normalize(n * dot(n, up) - up + vec3f(1e-5, 0.0, 0.0));
    let across = cross(n, down);
    let f = (vec3f(s.at & vec3i((1 << bits) - 1)) * STEP + s.rest) / (f32(1u << bits) * STEP);
    let low = floor(f - 0.5);
    let c = (s.at >> vec3u(bits)) + vec3i(low);
    var sum = 0.0;
    for (var k = 0u; k < 8u; k++) {
        let o = vec3i(vec3u(k, k >> 1u, k >> 2u) & vec3u(1u));
        let a = corner_hash(c + o, seed); let b = hash(a);
        // Its middle lies within a quarter of a cell of the cell's, so none reaches further than the eight that are asked.
        let from_ = f - low - vec3f(o) - 0.25 - 0.5 * vec3f(unit(a), unit(b), unit(hash(b)));
        let long = dot(from_, down) / 0.74;
        // Narrow where it begins, wide where it ends.
        let wide = mix(0.10, 0.24, unit(hash(b + 1u))) * (1.0 + 0.6 * long);
        let e = vec3f(long, dot(from_, across) / wide, dot(from_, n) / 0.74);
        let m = max(1.0 - e * e, vec3f(0.0));
        sum += select(-1.0, 1.0, (b & 1024u) != 0u) * m.x * m.y * m.z;
    }
    return clamp(1.6 * sum, -1.0, 1.0);
}
// How much of the ground there is a fan of rubble, 0 to 1. `lie`: how deep in a hollow of steep land, metres, and which way the ground faces (`hollow_in`, scree.wgsl). Loose rock lies up
// to 38 degrees steep and slides off anything steeper; what is gentler than 15 it has long since left. It comes down in tongues of some 90 m, and those are the fan's edge. Where it freezes or
// is dry nothing grows over it; elsewhere less of it is fresh.
fn fans_of(lie: vec4f, s: Spot, up: vec3f, arid: f32, snow: f32) -> f32 {
    if (lie.x <= FAN_DEEP.x || R.rule.fans <= 0.0) { return 0.0; }
    let n = normalize(lie.yzw);
    let level = dot(n, up);
    let much = smoothstep(FAN_DEEP.x, FAN_DEEP.y, lie.x) * smoothstep(0.77, 0.82, level) * (1.0 - smoothstep(0.93, 0.97, level)) * fresh_fans(arid, snow);
    if (much <= 0.0) { return 0.0; }
    return min(R.rule.fans, 1.0) * smoothstep(0.0, 0.2, much) * smoothstep(0.38, 0.62, much + 0.45 * tongue(s, 14u, 863u, n, up));
}
const FAN_DEEP = vec2f(1.0, 6.0);          // metres
fn fresh_fans(arid: f32, snow: f32) -> f32 { return mix(0.62, 1.0, max(arid, smoothstep(0.30, 0.62, snow))); }
// How much of it they are on the whole, as measured (`npm run check -- "Fans of rubble"`).
fn fans_on_the_whole(relief: f32, arid: f32, snow: f32) -> f32 { return 0.068 * R.rule.fans * smoothstep(0.1, 0.9, relief) * fresh_fans(arid, snow); }

// What it looks like there: the figures of the kinds, blended.
// `breaks`: how many small stones it breaks into, and how many large ones.
struct Stuff { light : vec3f, speckle : f32, dark : vec3f, marks : f32, stain : vec3f, stained : f32, crust : vec3f, joints : f32, breaks : vec2f }
fn stuff_of(l: Lies) -> Stuff {
    var all = shares_of(l);
    var r = Stuff(vec3f(0.0), 0.0, vec3f(0.0), 0.0, vec3f(0.0), 0.0, vec3f(0.0), 0.0, vec2f(0.0));
    for (var k = 0u; k < ROCK_KINDS; k++) {
        let w = all[k];
        if (w <= 0.0) { continue; }
        r.light += w * R.kinds[k].light; r.speckle += w * R.kinds[k].speckle;
        r.dark += w * R.kinds[k].dark; r.marks += w * R.kinds[k].marks;
        r.stain += w * R.kinds[k].stain; r.stained += w * R.kinds[k].stained;
        r.crust += w * R.kinds[k].crust; r.joints += w * R.kinds[k].joints;
        r.breaks += w * vec2f(R.kinds[k].small, R.kinds[k].large);
    }
    return r;
}
// The one there is most of, and how far it is alone: its marks end where two rocks meet.
struct Most { kind : u32, alone : f32 }
fn most_of(l: Lies) -> Most {
    var all = shares_of(l);
    var r = Most(0u, 0.0);
    for (var k = 0u; k < ROCK_KINDS; k++) { if (all[k] > r.alone) { r = Most(k, all[k]); } }
    return Most(r.kind, smoothstep(0.5, 0.9, r.alone));
}
// `tone`: -1 dark to 1 light. `worn`: -1 to 1, where it is stained.
fn rock_colour(r: Stuff, tone: f32, worn: f32) -> vec3f {
    let t = clamp(tone, -1.2, 1.2);
    let bare = mix(r.dark, r.light, 0.5 + 0.5 * t);
    return max(mix(bare, r.stain * (1.0 + 0.45 * t), r.stained * smoothstep(-0.5, 0.9, worn)), vec3f(0.004));
}

// How rock is split: joints, columns and layers are families of planes (`Ways`, blocks.wgsl).
fn down_to(deep: f32) -> u32 { return bitcast<u32>(i32(floor(deep * IN_A_METRE))); }
// A layer's tone, -1 to 1, with layers of about `wide` metres.
fn layer(at: u32, wide: f32, seed: u32) -> f32 {
    let w = u32(wide * IN_A_METRE);
    let i = at / w;
    let h = hash2(i, seed);
    let edge = 0.25 + 0.5 * unit(hash(h));
    return 2.0 * mix(unit(h), unit(hash2(i + 1u, seed)), smoothstep(edge - 0.14, edge + 0.14, f32(at % w) / f32(w))) - 1.0;
}
// How far the nearest split is, metres, and how much it shows, 0 to 1. `come`: a slow wave, along which it opens and closes: no crack in a
// hillside runs from end to end like a ruled line. `broken`: a quick one, which leaves gaps in it.
fn split(at: u32, wide: f32, seed: u32, come: f32, broken: f32) -> vec2f {
    let w = u32(wide * IN_A_METRE);
    let h = hash2(at / w, seed);
    return vec2f(abs(f32(at % w) / f32(w) - mix(0.22, 0.78, unit(h))) * wide, smoothstep(0.35, 1.0, unit(hash(h)) + 0.9 * come + 0.9 * broken));
}
// As dark as a line `wide` metres across makes cells of h, and of twice that.
fn line_in(split_: vec2f, wide: f32, h: f32) -> vec2f {
    let b = max(vec2f(wide), 0.8 * vec2f(h, 2.0 * h));
    return split_.y * (wide * (0.4 + 0.6 * split_.y) / b) * (1.0 - smoothstep(0.25 * b, 1.1 * b, vec2f(split_.x)));
}
fn seen(wide: f32, h: f32) -> vec2f { return kept(2.5 * wide, h); }

// What marks the rock of one kind has where it lies bare: `tone`, light and dark, and `seam`, how far a place lies in a crack.
struct Marks { tone : vec2f, seam : vec2f }
const MARKS_FROM = 0.5;         // metres: in larger cells none of them shows
// `deep`: how deep in the beds. `bent`: numbers out of waves of 4 m, 4 m, 32 m and more, and a hand's breadth, about -1 to 1. `n`: which way
// the ground faces.
fn marks_at(s: Spot, h: f32, kind: u32, deep: f32, bent: vec4f, n: vec3f, up: vec3f) -> Marks {
    var r = Marks(vec2f(0.0), vec2f(0.0));
    if (h > MARKS_FROM) { return r; }
    let ways = ways_at_(s);
    let rough = 0.035 * bent.w;         // metres: the edge of every line crumbles
    let runs_down = smoothstep(-0.10, 0.45, bent.z + 0.3 * bent.x);        // water comes over the edge of a wall here and there. All along it, its streaks were ruled lines
    switch (kind) {
        case GRANITE: {         // dark streaks down its walls; its blocks are the ground's own shape (blocks.wgsl)
            r.tone = 0.24 * seen(0.5, h) * layer(across_way(down_way(ways, n), s, 0.12 * bent.x + 0.10 * bent.y + 2.0 * rough), 0.5, 814u) * wet_face(n, up) * runs_down;
        }
        case GNEISS: {          // bands a finger to a foot wide, folded
            let at = down_to(deep + 0.9 * bent.y + 0.25 * bent.x + rough);
            r.tone = 0.75 * seen(0.045, h) * layer(at, 0.045, 821u) + 0.65 * seen(0.24, h) * layer(at, 0.24, 822u) + 0.35 * seen(1.3, h) * layer(at, 1.3, 823u);
        }
        case SLATE: {           // it splits along planes that stand steep
            let at = across_way((ways.a * 13 + ways.c * 9) / 16, s, 0.10 * bent.x + 0.22 * bent.y + 0.5 * rough);
            r.tone = 0.7 * seen(0.016, h) * layer(at, 0.016, 831u) + 0.6 * seen(0.12, h) * layer(at, 0.12, 832u) + 0.4 * seen(0.9, h) * layer(at, 0.9, 833u);
            r.seam = max(line_in(split(at, 0.30, 834u, bent.x, bent.w), 0.014, h), 0.7 * line_in(split(across_way(ways.b, s, 0.1 * bent.x + rough), 0.8, 835u, bent.y, bent.w), 0.014, h));
        }
        case LIMESTONE: {       // furrows down its slopes, dark streaks where water runs down a wall
            let level = dot(n, up);
            let faces = abs(vec2f(dot(vec3f(ways.a), n), dot(vec3f(ways.b), n))) / WAY;
            let down = across_way(down_way(ways, n), s, 0.10 * bent.x + 0.08 * bent.y + rough);
            let furrow = split(down, 0.17, 843u, bent.y, bent.w);
            let worn = seen(0.17, h) * smoothstep(0.02, 0.22, abs(faces.x - faces.y)) * smoothstep(0.10, 0.35, 1.0 - level) * (1.0 - 0.6 * smoothstep(0.55, 0.85, 1.0 - level));
            r.tone = -0.5 * worn * (1.0 - smoothstep(0.005, 0.060, furrow.x)) * furrow.y + 0.28 * seen(0.6, h) * layer(down, 0.6, 844u) * wet_face(n, up) * runs_down;
        }
        case SANDSTONE: {       // sets of thin slanting layers, each cut off by the next
            let laid = split(down_to(deep + rough), 1.1, 851u, bent.x + 0.3, bent.w);
            let i = u32(i32(floor(deep / 1.1 + 0.15 * bent.x)));
            let slant = 1.1 * (unit(hash2(i, 852u)) - 0.5);
            let aside = f32(across_way(ways.a, s, 0.0) & 0xfffffu) / IN_A_METRE;
            let at = down_to(deep + slant * aside + 0.03 * bent.x + 0.25 * rough);
            r.tone = 0.55 * seen(0.035, h) * layer(at, 0.035, 853u) + 0.6 * seen(0.14, h) * layer(at, 0.14, 854u) + 0.45 * seen(1.1, h) * (2.0 * unit(hash2(i, 855u)) - 1.0);
            r.seam = max(0.5 * line_in(laid, 0.022, h), 0.5 * line_in(split(across_way(ways.b, s, 0.5 * bent.y + rough), 4.5, 856u, bent.x, bent.w), 0.035, h));
        }
        default: {              // lava: one flow over the next. Its columns are the ground's own shape (blocks.wgsl)
            r.tone = 0.35 * seen(0.9, h) * layer(across_way(ways.c, s, 0.45 * bent.x + 0.3 * bent.z + rough), 0.9, 865u);
        }
    }
    return r;
}
// What a level breaks the rock into at a place, in its cells and outwards: as refine.wgsl does it, for those who ask for one place. `d`: how far that is from the ground, `slope`: how that lies, 1 long; `much`: how much of it is broken; `land`: how the land lies on the whole (`land_face`).
fn breaks_at(s: Spot, level: u32, d: f32, slope: vec3f, province: f32, kind: vec3f, much: f32, relief: f32, land: vec3f) -> f32 {
    let size = u32(block_level(level));
    let ways = ways_at_(s);
    let rock = style_at(R.rule.borders, province, layered(kind), level);
    if (rock.much <= 0.0) { return 0.0; }
    var turned = 0u;
    var shows = 0.0;
    if (blocks_at(level)) {
        turned = set_of(land_along(land, ways));
        shows = on_walls(tilt_of(slope, vec3f(ways.c) / WAY));
        if (level <= BANDS_AT || (level == LOW_AT && shows <= 0.0)) {
            return bands_out(s, level, d, slope, kind, ways, joints_of(ways, R.shapes[rock.kind], 0u, turned), vec3f(R.rule.bands, R.rule.gullies, R.rule.piers), rock, much, relief);
        }
    }
    var out = 0.0;
    var built = unbuilt(d);
    for (var old = min(size, 1u) + 1u; old > 0u; old--) {
        let k = size + 1u - old;
        if (k == 0u) { continue; }          // that size is bands
        if (k < BLOCKS && shows <= 0.0 && (k < COLUMNS_IN || R.shapes[rock.kind].columns <= 0.0)) { continue; }
        let whole = noise_in(s, whole_bits(k), whole_seed(k));
        var bent = 0.0;
        if (k >= COLUMNS_IN) { bent = noise_in(s, bend_bits(k), bend_seed(k)); }
        let block = k < BLOCKS && !is_column(k, bent, R.shapes[rock.kind]);
        let joints = joints_of(ways, R.shapes[rock.kind], k, select(u32(bent > 0.0), turned, block));
        if (block) { built = build(built, rock.kind, joints, R.shapes[rock.kind], s, level, k, d, slope, much * rock.much, whole, shows); continue; }
        out += much * rock.much * size_out(joints, R.shapes[rock.kind], s, level, k, bent, whole, slope);
    }
    return in_all(out + moved(d, built.want)) * far_from_turn(s.at + vec3i(floor(s.rest / STEP)), 16384.0);
}
// The crystals of the rock, as tones: near half of them pale, some grey, and one in five black. They touch each other, as they grew. From closer than two metres they are what tells stone from clay.
const CRYSTAL_BITS = 1u;        // one in each cell of 8 mm
fn crystals_at(s: Spot) -> f32 {
    let f = (vec3f(s.at & vec3i((1 << CRYSTAL_BITS) - 1)) * STEP + s.rest) / (f32(1u << CRYSTAL_BITS) * STEP);
    let low = floor(f - 0.5);
    let c = (s.at >> vec3u(CRYSTAL_BITS)) + vec3i(low);
    var near = 9.0;
    var which = 0u;
    for (var k = 0u; k < 8u; k++) {
        let o = vec3i(vec3u(k, k >> 1u, k >> 2u) & vec3u(1u));
        let h = corner_hash(c + o, 867u);
        let v = f - low - vec3f(o) - 0.25 - 0.5 * vec3f(vec3u(h, h >> 10u, h >> 20u) & vec3u(1023u)) / 1023.0;
        let off = dot(v, v);
        if (off < near) { near = off; which = h; }
    }
    let lot = unit(hash(which));
    return select(select(0.52, 0.0, lot > 0.42), -1.10, lot > 0.80);
}
// Of the two upright families the one whose planes run down the slope.
fn down_way(ways: Ways, n: vec3f) -> vec3i { return select(ways.b, ways.a, abs(dot(vec3f(ways.a), n)) < abs(dot(vec3f(ways.b), n))); }
// Where water runs down a wall and leaves it dark.
fn wet_face(n: vec3f, up: vec3f) -> f32 { return smoothstep(0.45, 0.80, 1.0 - dot(n, up)); }
