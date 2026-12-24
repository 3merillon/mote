// WHY: colour and roughness of a splat, for the size of its cell. What is too small to show is not left out
// but averaged in, so a hillside keeps its colour from a hand's breadth away to orbit.

struct Skin { colour : vec3f, rough : f32, solid : bool }

const STONE_MEAN = vec3f(0.262, 0.236, 0.205);      // of the tints below
const STONE_SHADE = 0.75;       // a bed of stones too small to see is this much darker than flat ground: they lean
const SHARD_SHADE = 1.25;       // the same for broken shingle, whose flat fresh faces are lighter than the black sand they lie on
const UNEVEN_SOIL = 0.0020;     // light lost to each level of waves too fine to show
const UNEVEN_ROCK = 0.0100;
const UNEVEN_LAND = 0.62;        // the same for hills and mountains, times the square of their steepness
fn light_lost(drawn: u32, relief: f32, rock: f32) -> f32 {
    var lost = f32(DEEPEST - max(drawn, 13u)) * mix(UNEVEN_SOIL, UNEVEN_ROCK, rock);
    for (var k = drawn + 1u; k <= 13u; k++) {
        let steep = steepness(k, relief, 0.0, 1500.0).x;
        lost += UNEVEN_LAND * steep * steep;
    }
    return lost;
}

// Beyond individual tufts carry cover and ripeness on the splats. xy: how much grows on ground that faces as the splat
// does, and as its parent does; z: how ripe it is. Average away the same patches of rock and soil as the ground itself.
fn growth_at(place: Place, facing: vec2f, dry: f32) -> vec3f {
    let lake = basin(place.up);
    let shore = smoothstep(mix(1.55,0.08,lake),mix(3.65,0.74,lake),place.elevation);
    let slope = smoothstep(vec2f(0.70),vec2f(0.94),facing);
    let living = (1.0-smoothstep(0.77,0.98,place.snow))*select(1.0-smoothstep(0.68,0.94,dry),grass_by(climate_of(place.up,place.elevation,dry),place.up),EARTHLIKE);
    let floor_ = (1.0-0.86*place.rock)*(1.0-0.93*place.mineral.y);
    let straw = smoothstep(0.22,0.84,dry)+0.23*place.mineral.w+0.38*(place.moss.y-0.5)-0.13*lake;
    return vec3f(shore*slope*living*floor_*(1.0-place.alpine), straw);
}
fn canopy_at(growth: vec3f, stone: vec2<bool>) -> u32 {
    let cover = vec2u(round(3.0*growth.xy*select(vec2f(1.0),vec2f(0.0),stone)));
    let pair = cover.x+4u*cover.y;
    if (pair==0u) { return 0xee000000u; }
    // Fifteen non-empty cover pairs times four straw colours fit
    // the 60 spare bytes. See the inverse in shade.wgsl.
    let tag = pair-1u + 15u*u32(round(3.0*clamp(growth.z,0.0,1.0)));
    let code = select(tag,32u+((tag-32u)/2u)*16u+(tag&1u),tag>=32u);
    return code<<24u;
}

// A river brings stones from all the hills it drains. Their mean is near that of the plain tints, or a bank would change
// colour where its stones grow too small to show.
fn river_tint(t: f32) -> vec3f {
    let kind = fract(t * 13.71);
    let light = 0.72 + 0.56 * fract(t * 5.13);
    if (kind < 0.10) { return vec3f(0.560, 0.535, 0.485) * light; }     // quartz
    if (kind < 0.30) { return vec3f(0.290, 0.158, 0.108) * light; }     // red sandstone
    if (kind < 0.54) { return vec3f(0.098, 0.106, 0.122) * light; }     // slate
    if (kind < 0.66) { return vec3f(0.150, 0.180, 0.138) * light; }     // greenstone
    if (kind < 0.80) { return vec3f(0.345, 0.262, 0.160) * light; }     // ochre
    return vec3f(0.330, 0.318, 0.300) * light;                          // granite
}

fn stone_tint(t: f32) -> vec3f {
    let grey = mix(vec3f(0.150, 0.142, 0.135), vec3f(0.370, 0.335, 0.290), t);
    return grey * mix(vec3f(1.06, 0.97, 0.88), vec3f(0.94, 1.0, 1.06), fract(t * 7.31));
}

// How much of the ground is bare of stones too small to show: for the brick's level, and for its parent's.
fn bare_of(place: Place, spot: Spot, land: Land, level: u32) -> vec2f {
    let own = stone_grounds(place.rock.x, place.sand, place.snow);
    let elder = stone_grounds(place.rock.y, place.sand, place.snow);
    let loose = vec2f(place.coat.shingle, place.coat.cover.x * select(0.0, select(1.0, 0.8, place.coat.kind == BLOCK), place.coat.kind == PLATE || place.coat.kind == BLOCK));
    var bare = vec2f(1.0);
    for (var size = max(BIGGEST, level); size <= SMALLEST; size++) {
        let kinds = stone_kinds(size);
        var share = vec2f(strewn(size, dot(kinds, own), place.beach, loose), strewn(size, dot(kinds, elder), place.beach, loose));
        // Their patches are wider than they are, and show a little longer.
        let keep = kept(64.0 * cell_size(size), cell_size(level));
        if (keep.x > 0.0) { share *= mix(vec2f(1.0), vec2f(patch_of(select(0.0, land.patch_, size == level) + rest(spot, land, PATCH_BITS - size, 400u + size))), keep); }
        let covered = 1.0 - COVERS * min(share, vec2f(1.0));
        bare *= vec2f(select(1.0, covered.x, size > level), covered.y);
    }
    return bare;
}

// The ground without its stones, and the little that the stones on it must know of the place. The search for stones is
// long, and whatever a thread carries through it is paid for by every splat.
struct Under {
    colour : vec3f, rough : f32,
    mossy : f32, grain : f32, level : f32, beach : f32,
    river : vec2f, fleck : f32,
    mineral : vec4f,
}

// For a splat itself `k_` is 0, for its parent's look 1.
fn under_at(place: Place, k_: u32, bare: f32, n: vec3f, drawn: u32) -> Under {
    let grain = place.grain[k_];
    let rock = place.rock[k_];
    // Moss on stones: not among rocks, nor in the snow, the desert or the thin air.
    let mossy = (1.0-place.alluvium) * (1.0 - rock) * (1.0 - place.alpine) * (1.0 - 0.8 * max(place.sand,place.beach)) * (1.0 - smoothstep(0.80, 1.05, place.snow));
    var colour = ground_colour(place, n, k_);
    var rough = mix(0.93, 0.84 - 0.65*place.strand[k_], place.beach);
    rough = mix(rough, 0.80 - 0.50 * place.coat.shore, select(0.0, place.coat.cover[k_], place.coat.kind == COLUMN));
    let level = dot(n, place.up);
    // paint() grows moss on upward-facing large stones. Preserve that
    // share of green when the last of their shapes joins the average.
    let large = 1.0-smoothstep(17.0,23.0,f32(drawn));
    let moss = vec3f(0.12,0.15,0.045);
    let tint = mix(stone_colour(place.mineral)*STONE_MEAN,moss,0.14*large*mossy);
    let shade = select(STONE_SHADE, mix(STONE_SHADE, SHARD_SHADE, place.coat.shingle), WITH_SHINGLE);
    colour = mix(tint*shade, colour, mix(1.0, bare, smoothstep(0.55, 0.75, level)));
    // What the water beside it wets is darker and shines.
    let river = select(vec2f(0.0), vec2f(place.lowland * (1.0 - smoothstep(0.7, 3.0, place.elevation)), place.coat.shore * (1.0 - place.beach)), WITH_PEBBLES && EARTHLIKE);
    colour *= 1.0 - 0.42 * river.y;
    rough = mix(rough, 0.42, river.y);
    // Waves too fine to show tilt the ground this way and that, which costs a little light at every level.
    colour *= exp(-light_lost(drawn, place.relief, rock));
    if (EARTHLIKE) { colour *= ridges_lost(place.up, place.snow, drawn); }
    return Under(colour, rough, mossy, grain, level, place.beach, river, place.fleck[k_], place.mineral);
}

// And what stones it has. q in cells of the brick. `on` is the stone this splat belongs to; `some`, the bits of those that may
// lie near: `touching`, stones.wgsl. The ground's colour is worked out before: all it depends on would lie idle here.
fn skin(list: u32, some: vec2u, under: Under, q: vec3f, n: vec3f, drawn: u32, on: i32) -> Skin {
    var r = Skin(under.colour, under.rough, false);
    // Which stone is this? One with a shape of its own is known. Those the ground has swallowed are asked
    // whether they lie close by and face the same way. A large one says so of all that stands on it, so the
    // smaller stone always goes over the larger: else a rock on a boulder would take on the boulder's colour.
    var over = vec2i(on, -1);   // the smallest that says yes, and the next
    var weight = vec2f(1.0, 0.0);
    if (on < 0) { weight.x = 0.0; }
    var size = vec2u(0u);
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
            // Finer waves have moved its surface a little, inwards and outwards. Further out is the ground at its foot.
            let off_by = d.w / bound;
            let w = (1.0 - smoothstep(0.02, 0.05, off_by)) * (1.0 - smoothstep(0.05, 0.10, -off_by)) * smoothstep(0.35, 0.65, dot(n, d.xyz));
            if (w <= 0.0) { continue; }
            if (class_ > size.x || (class_ == size.x && w > weight.x)) {
                over = vec2i(i32(k), over.x); weight = vec2f(w, weight.x); size = vec2u(class_, size.x);
            } else if (class_ > size.y || (class_ == size.y && w > weight.y)) {
                over.y = i32(k); weight.y = w; size.y = class_;
            }
        }
    }
    // The larger first. One call in a loop: written out for each, this long recipe was in the emission six times.
    for (var i = 0u; i < 2u; i++) {
        let which = select(over.x, over.y, i == 0u);
        if (which >= 0) { r = paint(r, list, which, select(weight.x, weight.y, i == 0u), under, q, drawn); }
    }
    return r;
}

fn paint(below_: Skin, list: u32, which: i32, weight: f32, under: Under, q: vec3f, drawn: u32) -> Skin {
    let grain = under.grain;
    let river = under.river;
    let beach = under.beach;
    let s = lists[list].stones[which];
    let top = smoothstep(0.6, 0.9, under.level + 0.5 * grain) * under.mossy * (1.0 - smoothstep(20.0, 23.0, f32(s.size)));
    var own = mix(stone_tint(s.tint) * (1.0 + 0.8 * grain), vec3f(0.12, 0.15, 0.045) * (1.0 + 0.6 * grain), 0.7 * top);
    var rough = mix(0.72, 0.93, top);
    if (river.x > 0.0) {
        own = mix(own, river_tint(s.tint) * (1.0 + 0.5 * grain), river.x * (1.0 - top));
        own *= 1.0 - 0.46 * river.y;
        rough = mix(rough, 0.24, river.y);
    }
    if (beach*OUTCROPS>0.0) {
        // Veins belong to the stone, including after it enters the field.
        // Keep the same local axes as its fracture planes. Only resolve
        // hairlines once several splats fit across the seam.
        let delta = q-s.at;
        let p = vec3f(dot(delta,s.x),dot(delta,s.y),dot(delta,s.z));
        let seed = s.tint;
        let large = 1.0-smoothstep(20.0,24.0,f32(s.size));
        let fine = smoothstep(3.0,7.0,f32(drawn)-f32(s.size));
        let kind = fract(seed*9.7);
        let dark = mix(vec3f(0.065,0.074,0.087),vec3f(0.22,0.204,0.174),seed);
        let warm = mix(vec3f(0.18,0.115,0.078),vec3f(0.49,0.395,0.292),seed);
        let pale = mix(vec3f(0.26,0.25,0.235),vec3f(0.49,0.48,0.44),seed);
        let mineral = select(select(dark,warm,kind>0.33),pale,kind>0.70);
        let chips = unit(corner_hash(vec3i(floor(p*79.0+grain*2.0)),903u))-0.5;
        let grains = chips*smoothstep(4.5,7.5,f32(drawn)-f32(s.size));
        let fold = dot(p,vec3f(0.59-seed,0.23,1.0)) + seed*9.0
                 + 0.047*sin(8.0*p.x+4.0*p.y)+0.018*sin(16.0*p.y)+0.096*grain+grains*0.012;
        let band = sin(fold*30.0+0.9*sin(13.0*fold));
        let vein = abs(fract(fold*1.8)-0.5);
        let joint = abs(fract(1.4*(p.y+0.35*p.z)+seed+0.036*sin(13.0*p.x)+0.083*grain+grains*0.014)-0.5);
        let quartz = (1.0-smoothstep(0.006,0.027,vein))*fine;
        let cleft = (1.0-smoothstep(0.002,0.021,joint))*fine*large;
        let mottled = mineral * max(0.23,1.0+grain*(1.0+kind)+0.23*band*fine*large+grains*(0.31+kind*0.68)+1.9*under.fleck);
        let surface = mix(mottled,vec3f(0.56,0.51,0.435),0.68*quartz)*(1.0-0.69*cleft);
        own = mix(own, surface, beach*OUTCROPS);
        rough = mix(rough,clamp(0.38+large*0.37+grain*0.37+grains*0.25-0.21*quartz+0.18*cleft,0.2,0.95),beach*OUTCROPS);
    }
    own *= stone_colour(under.mineral);
    rough = clamp(rough+0.08*under.mineral.x-0.12*under.mineral.y,0.18,1.0);
    // Hundreds of small flat faces each catch the sun as one white dot, unless they are dull.
    if (s.power < SHARD) { rough = max(rough, 0.58); }
    return Skin(mix(below_.colour, own, weight), mix(below_.rough, rough, weight),
                below_.solid || (s.size<=22u && weight>0.12));
}
