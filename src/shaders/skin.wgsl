// WHY: colour and roughness of a splat, for the size of its cell. What is too small to show is not left out
// but averaged in, so a hillside keeps its colour from a hand's breadth away to orbit.

const FOOT = vec3f(0.070, 0.058, 0.040);        // the earth at the foot of a stone
struct Skin { colour : vec3f, rough : f32 }

const STONE_SHADE = 0.75;       // a bed of stones too small to see is this much darker than flat ground: they lean
const UNEVEN_SOIL = 0.0020;     // light lost to each level of waves too fine to show
const UNEVEN_ROCK = 0.0100;
const UNEVEN_BROKEN = 0.051;    // and to each level of broken pieces (blocks.wgsl), which are steep and shade each other. Those that show do that by themselves, so without this a cliff became a tenth darker
const COSTS = vec2f(0.45, 0.80);  // so steep (57 and 78 degrees). On a slope of 45 degrees broken rock shows as many bright treads as it has dark walls: with the same loss there, the desert's mountains were a fifth darker from 13 km off than from 400 m
const EVEN_AT = 20.0;           // for each 16 times that one came closer. The level whose colours stay as they are given: finer ones are lighter by as much as coarser ones are darker
const UNEVEN_LAND = 0.82;       // the same for hills and mountains, times the square of their steepness
const UNEVEN_VALLEYS = 0.0080;  // and to each level that cuts valleys into mountains (`channel_at`, refine.wgsl), on top of its waves. Without this ranges became lighter by 3 parts in a hundred from cells of 256 m to those of 8 km
const VALLEYS_TO = 10u;
const UNEVEN_BANDS = 0.06;      // and to the walls and benches of a mountainside (bands.wgsl), which one level makes all at once, under snow as in bare rock. By the blocks' rule, for much steeper ground, the desert's mountains
                                // became 4 parts in a hundred darker as one came near, and those of the pole 5
fn bands_lose(drawn: u32, relief: f32, holds: f32, slopes: f32) -> f32 { return select(0.0, UNEVEN_BANDS * banded_there(relief, holds) * slopes, drawn < BANDS_AT); }
// `shows`: how far rock is broken where it is bare: on walls, and not under deep soil.
fn light_lost(drawn: u32, relief: f32, rock: f32, shows: f32) -> f32 {
    var lost = f32(DEEPEST - max(drawn, 13u)) * mix(UNEVEN_SOIL, UNEVEN_ROCK, rock) + R.rule.breaks * UNEVEN_BROKEN * shows * max(rock - 0.18, 0.0) * (EVEN_AT - f32(clamp(drawn, BLOCKS_FROM, BLOCKS_TO)));
    for (var k = drawn + 1u; k <= 13u; k++) {
        let steep = steepness(k, relief, 0.0, 1500.0).x;
        lost += UNEVEN_LAND * steep * steep + select(0.0, UNEVEN_VALLEYS * relief, k <= VALLEYS_TO);
    }
    return lost;
}

// Of the stones too small to show, for the brick's level and for its parent's: how much of the ground is bare of them, how many of them have lain there for long, and how far moss grows on them. The last two go by their size.
struct Strewn { bare : vec2f, lain : vec2f, green : vec2f }
fn lain_by(size: u32) -> f32 { return 1.0 - smoothstep(21.0, 24.5, f32(size)); }
fn green_by(size: u32) -> f32 { return 1.0 - smoothstep(20.0, 23.0, f32(size)); }
fn strewn_in(place: Place, breaks: vec4f, spot: Spot, land: Land, level: u32) -> Strewn {
    var r = Strewn(vec2f(1.0), vec2f(0.0), vec2f(0.0));
    var all = vec2f(1e-4);
    // Too small to see, the larger ones too tell little of the spots they lie in: `rock_for`.
    let own = stone_grounds(calm_rock(place.rock.x, place.bare), place.sand, place.snow.x);
    let elder = stone_grounds(calm_rock(place.rock.y, place.bare), place.sand, place.snow.y);
    let on_fan = place.fans;
    for (var size = max(BIGGEST, level); size <= SMALLEST; size++) {
        let kinds = stone_kinds(size);
        let soil = mix(vec2f(above_soil(size, place.rock.x, place.sand, place.snow.x, place.deep), above_soil(size, place.rock.y, place.sand, place.snow.y, place.deep)), vec2f(1.0), on_fan);
        var share = vec2f(on_fans(dot(kinds, own), size, on_fan.x, 0.87), on_fans(dot(kinds, elder), size, on_fan.y, 0.87)) * vec2f(often(breaks.x, breaks.y, size), often(breaks.z, breaks.w, size)) * soil;
        // Their patches are wider than they are, and show a little longer.
        let keep = kept(64.0 * cell_size(size), cell_size(level));
        if (keep.x > 0.0) { share *= mix(vec2f(1.0), vec2f(patch_of(select(0.0, land.patch_, size == level) + rest(spot, land, PATCH_BITS - size, 400u + size))), keep); }
        let covers = COVERS * min(share, vec2f(1.0)) * vec2f(f32(size > level), 1.0);
        r.bare *= 1.0 - covers;
        r.lain += lain_by(size) * covers;
        r.green += green_by(size) * covers;
        all += covers;
    }
    r.lain /= all;
    r.green /= all;
    return r;
}
fn look_of(s: Strewn, k: u32) -> vec3f { return vec3f(s.bare[k], s.lain[k], s.green[k]); }

// The colour of a bed of them: what `paint` gives to one of them, on the whole. As bare dark rock they were darker than those that show, which have gone grey, and carry crusts and moss: with each size of stones that went
// out of sight the hills lost one part in a hundred of their light, and 4 in all.
const TOPS = 0.5;               // of a stone lies level enough for moss
fn strewn_look(place: Place, stuff: Stuff, k: u32, of_them: vec3f, old: f32, mossy: f32) -> vec3f {
    let grain = place.grain[k];
    let tone = 0.6 * grain;
    let lain = 0.5 * of_them.y * (1.0 - stuff.ferric);
    var far = place.lichen[k];
    far.shown = vec2f(0.0);     // each disc by itself is for stones that show
    var own = rock_colour(stuff, tone, 0.8 * grain);
    own = mix(own, PATINA * (1.0 + 0.5 * tone), min(1.4 * R.rule.patina, 1.0) * lain);
    own = with_crusts(own, stuff.crust, old * lain, far);
    let top = clamp(TOPS + grain, 0.0, 1.0) * mossy * of_them.z * (1.0 - stuff.ferric);
    return STONE_SHADE * mix(own, mix(STONE_MOSS, stuff.turf.xyz * (1.0 + 0.54 * grain), stuff.turf.w), MOSS_GOES * top);
}
const STONE_MOSS = vec3f(0.103, 0.131, 0.047);
const MOSS_GOES = 0.73;         // so far it covers them there


// The ground alone. For a splat itself `k` is 0, for its parent's look 1. Classes up to `drawn` are shapes of their own.
// `mossy`: how much moss there is on stones, and how the ground lies, for `skin`.
struct Lie { colour : vec3f, mossy : f32, up : vec3f, grain : f32, level : f32, speck : f32, old : f32, lichen : Lichen, surrounding : vec3f }
// Of ground whose slopes come from many waves, the squares of the slopes that a quarter each of it has, in parts of their mean.
const HIDDEN_SLOPES = 4u;
const SLOPE_AT = array<f32, HIDDEN_SLOPES>(0.137, 0.477, 0.986, 2.400);
const SLOPES_FROM = 0.03;
fn lie_of(place: Place, stuff: Stuff, k: u32, strewn: vec3f, n: vec3f, drawn: u32) -> Lie {
    let rock = place.rock[k];
    let level = dot(n, place.up);
    // Moss on stones: not among rocks, nor in the snow, the desert or the thin air.
    let mossy = (1.0 - place.fresh[k]) * (1.0 - rock) * (1.0 - place.alpine[k]) * (1.0 - 0.8 * place.sand) * (1.0 - smoothstep(0.80, 1.05, place.snow[k]));
    let old = (1.0 - 0.85 * place.fans[k]) * lichen_there(place, k, 0.4 + 0.6 * level);
    let bed = strewn_look(place, stuff, k, strewn, old, mossy);
    // In a large cell lie gentle ground and steep, and one is green and the other bare. So it is asked for at some of the slopes that are in it, and the mean of those is its colour.
    // By the mean slope alone a mountain range turned to meadow as one flew away.
    let hidden = place.slopes[k];
    let turns = select(1u, HIDDEN_SLOPES, hidden > SLOPES_FROM);
    var colour = vec3f(0.0);
    var banded = 0.0;       // how much of it is steep enough for bands: `need` in `layout_of`
    for (var q = 0u; q < turns; q++) {
        let leans = select(level, inverseSqrt(1.0 / max(level * level, 0.01) + hidden * hidden * SLOPE_AT[q]), turns > 1u && level > 0.1);
        banded += smoothstep(0.03, 0.36, 1.0 - leans);
        colour += mix(bed, ground_colour(place, stuff, n, leans, k), mix(1.0, strewn.x, smoothstep(0.55, 0.75, leans)));
    }
    colour /= f32(turns);
    // Waves too fine to show tilt the ground this way and that, which costs a little light at every level. Rock loses more of it, but that is told
    // softly: else its outline stood on the turf from afar, in dark round spots of 16 m, where close by there is none.
    let tilt = 1.0 - level;
    let holds = soil_holds(R.rule.meadows * place.deep, tilt);
    colour *= exp(-light_lost(drawn, place.relief, mix(place.bare, rock, 0.3), smoothstep(COSTS.x, COSTS.y, tilt) * (1.0 - holds)) - bands_lose(drawn, place.relief, holds, banded / f32(turns)));
    return Lie(colour, mossy, place.up, place.grain[k], level, place.speck[k], old, place.lichen[k], 0.5*(stuff.light+stuff.dark));
}

// And what stones it has. q in cells of the brick. `on` is the stone this splat belongs to; `some`, the bits of those that may
// lie near: `touching`, stones.wgsl. The ground's colour is worked out before: all it depends on would lie idle here.
fn skin(list: u32, some: vec2u, ground: Lie, q: vec3f, n: vec3f, drawn: u32, on: i32) -> Skin {
    var r = Skin(ground.colour, 0.93);
    // Which stone is this? One with a shape of its own is known. Those the ground has swallowed are asked
    // whether they lie close by and face the same way. A large one says so of all that stands on it, so the
    // smaller stone always goes over the larger: else a rock on a boulder would take on the boulder's colour.
    var over = vec2i(on, -1);   // the smallest that says yes, and the next
    var weight = vec2f(1.0, 0.0);
    var size = vec2u(0u);
    var foot = 0.0;
    // Steep ground close to a stone is its flank, where the lattice has drawn it down to the ground. Taken for bare rock of the hill it was a white band round each boulder on sand.
    let leans = 1.0 - smoothstep(0.70, 0.92, ground.level);
    for (var part = 0u; part < 2u && on < 0; part++) {
        let count = select(lists[list].near, lists[list].far, part == 1u);
        var bits = some[part];
        var next = 32u;         // past these there are seldom any
        while (bits != 0u || next < count) {
            var k = next;
            if (bits != 0u) { k = firstTrailingBit(bits); bits &= bits - 1u; } else { next++; }
            if (part == 1u) { k = ROOM_ - 1u - k; }
            let class_ = lists[list].stones[k].size;
            if (class_ + SWALLOWED > drawn) { continue; }
            let off = q - lists[list].stones[k].at;
            let bound = lists[list].stones[k].bound;
            if (dot(off, off) > bound * bound * 1.5) { continue; }
            let d = stone_at(lists[list].stones[k], q);
            // Finer waves have moved its surface a little, inwards and outwards. Further out is the ground at its foot. That has the stone's colour
            // only while it still follows the stone's face, or a stone with gentle flanks wore a skirt of its colour on the level ground.
            let off_by = d.w / bound;
            let along = dot(n, d.xyz);
            let out = smoothstep(0.004, 0.025, off_by) * (1.0 - leans);
            let w = (1.0 - smoothstep(0.02, 0.05, off_by - 0.45 * leans)) * (1.0 - smoothstep(0.05, 0.10, -off_by - 0.35 * leans)) * smoothstep(mix(0.35 - 0.35 * leans, 0.86, out), mix(0.65 - 0.35 * leans, 0.98, out), along);
            // Where the two meet the lattice has laid a small round corner. In the stone's colour that was a bright fringe with teeth along its foot, for it faces the sky. It is earth, and damp.
            foot = max(foot, (1.0 - smoothstep(0.01, 0.07, off_by)) * (1.0 - smoothstep(0.55, 0.97, along)) * smoothstep(-0.30, 0.10, along));
            if (w <= 0.0) { continue; }
            if (class_ > size.x || (class_ == size.x && w > weight.x)) {
                over = vec2i(i32(k), over.x); weight = vec2f(w, weight.x); size = vec2u(class_, size.x);
            } else if (class_ > size.y || (class_ == size.y && w > weight.y)) {
                over.y = i32(k); weight.y = w; size.y = class_;
            }
        }
    }
    r.colour = mix(r.colour, FOOT, 0.6 * foot);
    // The larger first. In turn, so that `paint`, which is long, stands in a program once and not three times.
    for (var turn = 0u; turn < 2u; turn++) {
        if (over.y >= 0) { r = paint(r, list, over.y, weight.y, ground, q, drawn); }
        over.y = over.x; weight.y = weight.x;
    }
    return r;
}

// A stone's own colour: that of its rock, some lighter and some darker, with the bands it had where it broke off. Then what has come over
// it since: rust, lichen on those that have lain long, and moss.
fn paint(under: Skin, list: u32, which: i32, weight: f32, ground: Lie, q: vec3f, drawn: u32) -> Skin {
    let look = lists[list].stones[which].look;
    let size = lists[list].stones[which].size;
    let kind = rock_in(look);
    let tint = shade_in(look);
    var tone = 0.6 * (2.0 * tint - 1.0) + 0.6 * ground.grain + (0.14 + 0.84*R.kinds[kind].speckle) * ground.speck;
    let pattern = R.kinds[kind].pattern;
    // Mineral grains break up the broad value patches on granitic boulders.
    if (pattern == GRANITE) {
        tone = 0.43 * (2.0*tint-1.0) + 0.33*ground.grain + (0.18+R.kinds[kind].speckle)*ground.speck;
    }
    if (has_layers(pattern)) {
        let z = lists[list].stones[which].z;
        let h = cell_size(lists[list].job.level);
        let wide = clamp(0.16 * lists[list].stones[which].bound * h, 0.010, 0.055);
        let shown = seen(wide, cell_size(drawn)).x;
        if (shown > 0.0) {
            let across = dot(z, q - lists[list].stones[which].at) / length(z) * h + 0.25 * wide * ground.grain * 4.0;
            tone += R.kinds[kind].marks * shown * layer(u32(across * IN_A_METRE + 1048576.0), wide, look >> 8u);
        }
    }
    let rock = Stuff(R.kinds[kind].light, 0.0, R.kinds[kind].dark, 0.0, R.kinds[kind].stain, R.kinds[kind].stained, vec3f(0.0), 0.0, vec2f(0.0), 0.0, vec4f(0.0), 0.0);
    var own = rock_colour(rock, tone, 1.3 * fract(tint * 53.0) - 0.65 + 0.8 * ground.grain);
    // A thin local dust coating subdues erratics, especially at a contact. Keep value variation.
    let source = 0.5*(rock.light+rock.dark);
    let contrast = length(source-ground.surrounding);
    let dust = smoothstep(0.036,0.19,contrast);
    let luma = vec3f(0.28,0.59,0.13);
    let subdued = mix(vec3f(dot(own,luma)), ground.surrounding*(0.91+0.27*tone), 0.48);
    let weather = select(0.0,0.38*smoothstep(0.36,0.93,tint),pattern==VEINED);
    if (pattern == FERRIC) {
        own = oxidised(own, ground.lichen, ground.grain);
        own = mix(own,subdued,0.67*dust);
        return Skin(mix(under.colour, own, weight), mix(under.rough, 0.82, weight));
    }
    own = mix(own,subdued,max(weather,0.54*dust));
    let lain = smoothstep(0.15, 0.85, fract(tint * 17.0)) * lain_by(size);
    // It has gone grey, as all rock does that lies open to the sky: pale boulders that ice had left on lava shone like soap.
    own = mix(own, PATINA * (1.0 + 0.5 * tone), min(1.4 * R.rule.patina, 1.0) * lain * smoothstep(-0.3, 0.6, ground.level));
    own = with_crusts(own, R.kinds[kind].crust, ground.old * lain, ground.lichen);
    let top = smoothstep(0.6, 0.9, ground.level + 0.5 * ground.grain) * ground.mossy * green_by(size);
    let turf = R.kinds[kind].turf;
    if (top > 0.005) {
        let l = ground.lichen;
        let tuft = smoothstep(-0.46,0.48,0.59*l.b+0.29*l.a+0.44*l.speck+0.31*ground.grain);
        let growth = top * mix(MOSS_GOES,0.12+1.01*tuft,kept(0.24,l.h).x);
        let cushion = moss_on(STONE_MOSS,l,ground.grain,0.0);
        own = mix(own,mix(cushion,turf.xyz*(1.0+0.54*ground.grain),turf.w),min(0.94,growth));
    }
    if (lists[list].stones[which].cuts.x == 0u) {
        own = vec3f(0.013,0.015,0.023) * (1.0 + 0.12 * ground.grain);
    }
    return Skin(mix(under.colour, own, weight), mix(under.rough, mix(0.72, 0.93, top), weight));
}
