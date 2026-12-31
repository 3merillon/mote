// WHY: how white the ground is, over a pixel of any width and in cells of any size. The width to use for
// weather and relief is that of the pixel. Switching at a cell boundary would draw a line across the land.

// Close up use the height of the point in the picture. From far away the highest of many splats in a pixel wins.
// Using that height made the land grow whiter with distance, so over a wide pixel take the mean from the terrain waves.
// `sags`: above 0 somebody has dug or heaped something up in this brick (`remade_of`), whose cells are `cells` wide. In no other does a place go by its own height: once anybody had dug anywhere, every one was asked whether it did not stand
// over the land, and the flat splats of large cells do, by kilometres. So the whole world turned white from far off.
fn high_at(s: Spot, up: vec3f, relief: f32, pixel: f32, cells: f32, sags: f32) -> f32 {
    let far = smoothstep(LAND_FROM.x, LAND_FROM.y, pixel);
    let own = altitude(s);
    if (far <= 0.0) { return own; }
    var land = land_height(up, relief, pixel);
    if (sags > 0.0) { land = height_seen(own, land, unseen_in(relief, land, pixel, pixel).metres, cells, sags); }
    return mix(own, land, far);
}
// Ten kilometres down no snow falls, however far north.
fn falls_at(high: f32) -> f32 { return smoothstep(-12000.0, -7000.0, high); }

// Rock breaks into beds and blocks that are steeper than any wave: ledges that hold snow, and walls that hold none. The walls are 160 to 4 m high, and then come stones and splinters, so each time that cells are half as wide more of
// them come into sight, and a cell that is wider than a ledge takes the whole flight of stairs for a ramp, which holds snow. Without them the same mountain was white by 79 parts in a hundred in fine cells and by 87 in wide ones. How many there are was
// measured: eleven views in cells of ever larger size, on seven kinds of ground, and these are the figures with which each view is as white in all of them. Where the land is rugged enough goes by its relief: soil keeps rock from breaking where that is less.
// What comes out: metres of upright rock that look one way, in a metre of ground. How much of those is in sight hangs on where one looks from (`walls_seen`). `level`: how a cell of `h` metres lies, `w`: the current snow cover.
const WALLS = vec2f(0.40, 0.12);            // of beds and blocks on a slope, and of stones on bare ground
const BLOCKS_SEEN = vec2f(1.0, 100.0);      // the cells that show all of them, and none, metres,
const STONES_SEEN = vec2f(0.05, 4.0);       // and all stones
const BROKEN_FROM = vec2f(0.60, 0.75);      // relief
const NO_STAIRS = vec2f(0.80, 1.0);         // on level ground a block has nothing to stand out of: from 37 degrees down there are fewer
fn hidden_in(h: f32, seen: vec2f) -> f32 { return clamp(log2(h / seen.x) / log2(seen.y / seen.x), 0.0, 1.0); }
fn unseen_walls(relief: f32, level: f32, w: Winter, h: f32) -> f32 {
    let broken = smoothstep(BROKEN_FROM.x, BROKEN_FROM.y, relief);
    if (broken <= 0.0 || h <= STONES_SEEN.x) { return 0.0; }
    return broken * dot(WALLS, vec2f(F.rock_breaks * hidden_in(h, BLOCKS_SEEN) * (1.0 - smoothstep(NO_STAIRS.x, NO_STAIRS.y, level)), hidden_in(h, STONES_SEEN) * exp(-max(on_open_ground(w), 0.0) / 0.4)));
}
// The share of the picture of a cell that such walls take. `to_eye`: 1 long, `n`: the way it faces. From straight above none is to be seen, and across a slope one sees little else.
fn walls_seen(walls: f32, n: vec3f, up: vec3f, to_eye: vec3f) -> f32 {
    let high = dot(to_eye, up);
    let theirs = walls * sqrt(max(1.0 - high * high, 0.0));
    return theirs / (theirs + max(dot(n, to_eye), 0.1) / max(dot(n, up), 0.3));
}

// How much of the ground is white and how fresh it is for the glints. No glints are visible where less than half
// a pixel is white, nor in pixels wider than a hand (`glints`, snow-look.wgsl). From a metre on that number says how much darker the snow is for the slopes that do not show, as `light_lost` (skin.wgsl) says it of bare
// ground. Laid on without, it was as bright in wide cells as on a level field, and white mountains grew lighter by a third from 100 km up to 2,000.
struct Stretch { white : f32, fresh : f32 }
const TILT_COSTS = 1.08;
fn is_far(pixel: f32) -> bool { return pixel > 1.0; }
fn snow_over(s: Spot, up: vec3f, n: vec3f, relief: f32, high: f32, cells: f32, pixel: f32, to_eye: vec3f) -> Stretch {
    // Above the snow belt the petrified wood sheds its cover. The dry basin
    // at the foot keeps its normal weather. Both shade and bounce ask here.
    var sheds = 0.0;
//! tree-begin
    if (dot(up,TREE_UP)>0.9997) {
        let p = tree_local(vec3f(s.at-TREE_ORIGIN)*STEP+s.rest);
        sheds = smoothstep(1200.0,5500.0,p.x)*(1.0-smoothstep(39000.0,49000.0,length(p.yz)));
        sheds = max(sheds,smoothstep(12000.0,18000.0,p.x));
        if (sheds>=1.0) { return Stretch(0.0,0.0); }
    }
//! tree-end
    let level = dot(n, up);
    // For cells up to a metre wide the unseen slope is zero. A steep face holds no snow even in midwinter.
    if (cells <= 1.0 && level <= HOLDS.x) { return Stretch(0.0, 0.0); }
    var g: Globe;
    if (F.snow_deep > 0.0) { g = globe_at(up); }
    if (pixel < 1.0 && is_far_from_snow(g, up, high)) { return Stretch(0.0, 0.0); }
    let wanders = wanders_at(s, pixel);
    var w = winter_on(g, up, high, wanders.by);
    // Wider pixels can still contain snowy peaks above the mean.
    if (F.snow_more <= 0.0 && (F.snow_deep<=0.0 || w.over < BELOW_LINE-0.05-0.001*pixel)) { return Stretch(0.0, 0.0); }
    var unseen = Hidden(0.0, 0.0);
    if (cells > 1.0 || pixel > 1.0) { unseen = unseen_in(relief, high, cells, pixel); }
    let peaks = (climate_height(up, high + unseen.metres) - climate_height(up, high - unseen.metres)) / 6400.0;
    // Far above the line all is white, and far below it nothing, whichever way it faces.
    w.over += IN_SHADE * from_noon(n, up);
    let hollow = hollow_at(s, pixel);
    let hidden = vec4f(IN_HOLLOWS * hollow.unseen, peaks, 0.5 * IN_SHADE * unseen.slopes, wanders.unseen);
    let share = white_on(w, hollow.deep, length(hidden));
    let walls = unseen_walls(relief, level, w, cells);
    let held = share_held(level, unseen.slopes, walls) * left_by_wind(s, level, unseen.slopes, walls, pixel);
    let white = share * held * (1.0 - walls_seen(walls, n, up, to_eye));
    var fresh = 0.0;
    // The passes that write this and read it measure a pixel in two ways. Near a metre, where the number changes its meaning, it must be nothing, or fresh snow had a line of dark dots there.
    if (white >= 0.5 && F.snow_glints > 0.0 && pixel < 0.1) {
        // A light dusting on clear ground sparkles less. Sample the local climate without the hollow
        // under this pixel so neighbouring glints fade together as they thaw.
        var extra = F.snow_more;
        if (w.full <= 0.0 && extra > 0.0) { extra = max(extra - 0.35 * exp(-extra / 0.03), 0.35 * extra); }
        let sparkle = smoothstep(-0.02, 0.20, max(w.full, 0.0) + extra) * (1.0 - w.thaws);
        fresh = white_on(w, 0.0, length(hidden.yzw)) * sparkle;
    }
    if (is_far(pixel)) { return Stretch(white * (1.0 - sheds), 1.0 - exp(-TILT_COSTS * unseen.slopes * unseen.slopes)); }
    return Stretch(white*(1.0-sheds), fresh*(1.0-sheds));
}
