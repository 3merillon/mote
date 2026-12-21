// WHY: colour and roughness of a splat, for the size of its cell. What is too small to show is not left out
// but averaged in, so a hillside keeps its colour from a hand's breadth away to orbit.

struct Skin { colour : vec3f, rough : f32, solid : bool }

const STONE_MEAN = vec3f(0.262, 0.236, 0.205);      // of the tints below
const STONE_SHADE = 0.75;       // a bed of stones too small to see is this much darker than flat ground: they lean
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

// Beyond individual tufts carry cover and ripeness on the splats.
// Average away the same patches of rock and soil as the ground itself.
fn canopy_at(place: Place, facing: vec2f, dry: f32) -> u32 {
    let lake = basin(place.up);
    let shore = smoothstep(mix(1.55,0.08,lake),mix(3.65,0.74,lake),place.elevation);
    let slope = smoothstep(vec2f(0.70),vec2f(0.94),facing);
    let living = (1.0-smoothstep(0.77,0.98,place.snow))*(1.0-smoothstep(0.68,0.94,dry));
    let floor_ = (1.0-0.86*place.rock)*(1.0-0.93*place.mineral.y);
    let cover = vec2u(round(3.0*shore*slope*living*floor_*(1.0-place.alpine)));
    let pair = cover.x+4u*cover.y;
    if (pair==0u) { return 0xee000000u; }
    let straw = smoothstep(0.22,0.84,dry)+0.23*place.mineral.w+0.38*(place.moss.y-0.5)-0.13*lake;
    // Fifteen non-empty cover pairs times four straw colours fit
    // the 60 spare bytes. See the inverse in shade.wgsl.
    let tag = pair-1u + 15u*u32(round(3.0*clamp(straw,0.0,1.0)));
    let code = select(tag,32u+((tag-32u)/2u)*16u+(tag&1u),tag>=32u);
    return code<<24u;
}

fn stone_tint(t: f32) -> vec3f {
    let grey = mix(vec3f(0.150, 0.142, 0.135), vec3f(0.370, 0.335, 0.290), t);
    return grey * mix(vec3f(1.06, 0.97, 0.88), vec3f(0.94, 1.0, 1.06), fract(t * 7.31));
}

// How much of the ground is bare of stones too small to show: for the brick's level, and for its parent's.
fn bare_of(place: Place, spot: Spot, level: u32) -> vec2f {
    var bare = vec2f(1.0);
    for (var size = max(BIGGEST, level); size <= SMALLEST; size++) {
        var share = vec2f(stone_share(size, place.rock.x, place.sand, place.snow, place.beach), stone_share(size, place.rock.y, place.sand, place.snow, place.beach));
        // Their patches are wider than they are, and show a little longer.
        let keep = kept(64.0 * cell_size(size), cell_size(level));
        if (keep.x > 0.0) { share *= mix(vec2f(1.0), vec2f(stone_patch(spot, size)), keep); }
        let covered = 1.0 - COVERS * min(share, vec2f(1.0));
        bare *= vec2f(select(1.0, covered.x, size > level), covered.y);
    }
    return bare;
}

// For a splat itself `k_` is 0, for its parent's look 1. q in cells of the brick. Classes up to `drawn` are
// shapes of their own; `on` is the one this splat belongs to.
fn skin(list: u32, place: Place, k_: u32, bare: f32, q: vec3f, n: vec3f, drawn: u32, on: i32) -> Skin {
    let grain = place.grain[k_];
    let rock = place.rock[k_];
    // Moss on stones: not among rocks, nor in the snow, the desert or the thin air.
    let mossy = (1.0-place.alluvium) * (1.0 - rock) * (1.0 - place.alpine) * (1.0 - 0.8 * max(place.sand,place.beach)) * (1.0 - smoothstep(0.80, 1.05, place.snow));
    var colour = ground_colour(place, n, k_);
    var rough = mix(0.93, 0.84 - 0.65*place.strand[k_], place.beach);
    let level = dot(n, place.up);
    // paint() grows moss on upward-facing large stones. Preserve that
    // share of green when the last of their shapes joins the average.
    let large = 1.0-smoothstep(17.0,23.0,f32(drawn));
    let moss = vec3f(0.12,0.15,0.045);
    let tint = mix(stone_colour(place.mineral)*STONE_MEAN,moss,0.14*large*mossy);
    colour = mix(tint*STONE_SHADE, colour, mix(1.0, bare, smoothstep(0.55, 0.75, level)));
    // Waves too fine to show tilt the ground this way and that, which costs a little light at every level.
    colour *= exp(-light_lost(drawn, place.relief, rock));

    // Which stone is this? One with a shape of its own is known. Those the ground has swallowed are asked
    // whether they lie close by and face the same way. A large one says so of all that stands on it, so the
    // smaller stone always goes over the larger: else a rock on a boulder would take on the boulder's colour.
    if (on >= 0) { return paint(Skin(colour, rough, false), list, on, 1.0, mossy, grain, level, q, drawn, place.beach, place.fleck[k_], place.mineral); }
    var over = vec2i(-1);       // the smallest that says yes, and the next
    var weight = vec2f(0.0);
    var size = vec2u(0u);
    let near_ = lists[list].near;
    let far_ = lists[list].far;
    for (var i = 0u; i < near_ + far_; i++) {
        let k = select(ROOM_ - 1u - (i - near_), i, i < near_);
        let s = lists[list].stones[k];
        if (s.size + SWALLOWED > drawn) { continue; }
        let off = q - s.at;
        if (dot(off, off) > s.bound * s.bound * 1.5) { continue; }
        let d = stone_at(s, q);
        // Finer waves have moved its surface a little, inwards and outwards. Further out is the ground at its foot.
        let off_by = d.w / s.bound;
        let w = (1.0 - smoothstep(0.02, 0.05, off_by)) * (1.0 - smoothstep(0.05, 0.10, -off_by)) * smoothstep(0.35, 0.65, dot(n, d.xyz));
        if (w <= 0.0) { continue; }
        if (s.size > size.x || (s.size == size.x && w > weight.x)) {
            over = vec2i(i32(k), over.x); weight = vec2f(w, weight.x); size = vec2u(s.size, size.x);
        } else if (s.size > size.y || (s.size == size.y && w > weight.y)) {
            over.y = i32(k); weight.y = w; size.y = s.size;
        }
    }
    var r = Skin(colour, rough, false);
    if (over.y >= 0) { r = paint(r, list, over.y, weight.y, mossy, grain, level, q, drawn, place.beach, place.fleck[k_], place.mineral); }
    if (over.x >= 0) { r = paint(r, list, over.x, weight.x, mossy, grain, level, q, drawn, place.beach, place.fleck[k_], place.mineral); }
    return r;
}

fn paint(under: Skin, list: u32, which: i32, weight: f32, mossy: f32, grain: f32, level: f32, q: vec3f, drawn: u32, beach: f32, fleck: f32, mineral_mix: vec4f) -> Skin {
    let s = lists[list].stones[which];
    let top = smoothstep(0.6, 0.9, level + 0.5 * grain) * mossy * (1.0 - smoothstep(20.0, 23.0, f32(s.size)));
    var own = mix(stone_tint(s.tint) * (1.0 + 0.8 * grain), vec3f(0.12, 0.15, 0.045) * (1.0 + 0.6 * grain), 0.7 * top);
    var rough = mix(0.72, 0.93, top);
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
        let mottled = mineral * max(0.23,1.0+grain*(1.0+kind)+0.23*band*fine*large+grains*(0.31+kind*0.68)+1.9*fleck);
        let surface = mix(mottled,vec3f(0.56,0.51,0.435),0.68*quartz)*(1.0-0.69*cleft);
        own = mix(own, surface, beach*OUTCROPS);
        rough = mix(rough,clamp(0.38+large*0.37+grain*0.37+grains*0.25-0.21*quartz+0.18*cleft,0.2,0.95),beach*OUTCROPS);
    }
    own *= stone_colour(mineral_mix);
    rough = clamp(rough+0.08*mineral_mix.x-0.12*mineral_mix.y,0.18,1.0);
    return Skin(mix(under.colour, own, weight), mix(under.rough, rough, weight),
                under.solid || (s.size<=22u && weight>0.12));
}
