// WHY: how much of the sun a place sees, read from the charts of the land. Whoever uses this file declares `sun_rows`, `shades`,
// `lands` and `level_` (a linear sampler).
//
// Ground is not asked whether something stands between it and the sun. It is told how much of the sun stands over all that lies that way,
// worked out from the same heights it is judged by (chart-land.wgsl). So it needs no lift off itself, and that lift was what cut
// shadows off from the stones that threw them, let spots of sun into them, and changed both with every level of detail. And because a chart is looked
// at from above, a texel covers the same ground however low the sun stands: in pictures taken from the sun one texel was drawn out
// to twenty along the ground at sunset, and the shadow of a mountain ended in a saw.

const TAU = 6.2831853;
const SHARP_TO = 0.62;      // of a chart's half: up to so far from the eye it is asked at all
const GIVES_WAY = 1.0;      // levels over which it gives way to the next larger one: all the way to that, for over 0.6 twice as many places changed at once on the way to orbit. Evenly over the distance's logarithm, as an eye goes that flies out to orbit: with a softer
                            // beginning and end the middle was half as steep again, and shadows went on in steps there

// How much of the sun's disc is free, 0 to 1. `rel` is seen from the eye, `n` is the way the surface faces there.
//
// Which charts are asked hangs on the distance from the eye and on nothing else, and evenly: so nothing changes at one moment while the
// eye moves. Each holds all that throws a shadow, near and far.
fn sun_free(rel: vec3f, n: vec3f, taps: u32) -> f32 {
    // On broad views keep the finer ridges until near the chart rim. At grazing
    // angles even a small peak lost in the next level lets light through a range.
    let distance = max(length(rel), 1e-3);
    let ranges = smoothstep(80000.0, 220000.0, distance) * (1.0 - smoothstep(500000.0, 1300000.0, distance));
    let reach = mix(SHARP_TO, 0.84, ranges);
    let want = log2(distance / (reach * FIRST_HALF));
    let first = max(u32(max(ceil(want), 0.0)), F.charts_from);
    let last = min(F.charts_from + SUN_CHARTS, HIGHEST_CHART + 1u);
    var part = clamp((f32(first) - want) / GIVES_WAY, 0.0, 1.0);
    var free = 0.0;
    var left = 1.0;
    for (var level = first; level < last; level++) {
        let k = level % SUN_CHARTS;
        if (((F.suns_held >> k) & 1u) != 0u) {
            let lit = lit_on(k, level, rel, n, taps);
            let counts = left * select(part, 1.0, level + 1u == last) * lit.y;
            free += counts * lit.x;
            left -= counts;
            if (left < 0.004) { break; }
        }
        part = 1.0;
    }
    let surface = select(free / max(1.0 - left,0.001), 1.0, left > 0.996);
    if (!WORLD_TREE) { return surface; }
    let k = CROWN_LAST % SUN_CHARTS;
    if (distance<100000.0 || F.charts_from> CROWN_LAST || last<=CROWN_LAST || ((F.suns_held>>k)&1u)==0u) { return surface; }
    let delta = rel-F.middle-HEART;
    let along = dot(delta,F.sun);
    if (along>124000.0 || length(delta-along*F.sun)>124000.0) { return surface; }
    // Preserve the moving sun's normal cross-fade between chart generations.
    let row = sun_row(k);
    var tree = crown_light(row,delta,n,taps);
    if (row.shown<1.0 && ((F.suns_two>>k)&1u)!=0u) {
        tree = mix(crown_light(sun_row(k+SUN_CHARTS),delta,n,taps),tree,row.shown);
    }
    return mix(surface,min(surface,tree),smoothstep(100000.0,215000.0,distance));
}

// For who wants to know how sunny it is around a place, and not whether the place itself is: over so many metres up and down a shadow ends.
var<private> sun_about : f32 = 0.0;

// `k`: a chart of the land, or with SUN_CHARTS added the one before it.
fn sun_row(k: u32) -> SunRow {
    let last = textureLoad(sun_rows, vec2u(2u, k), 0);
    return SunRow(bitcast<vec4f>(textureLoad(sun_rows, vec2u(0u, k), 0)), bitcast<vec4f>(textureLoad(sun_rows, vec2u(1u, k), 0)),
        bitcast<f32>(last.x), bitcast<f32>(last.y), bitcast<f32>(last.z), last.w);
}

fn crown_light(r: SunRow, delta: vec3f, n: vec3f, taps: u32) -> f32 {
    if ((r.layer & 128u)==0u) { return 1.0; }
    let right = r.right.xyz*(2.0*half_of(CROWN_LAST));
    let above = r.up.xyz*(2.0*half_of(CROWN_LAST));
    let normal = cross(right,above);
    let frame = vec3f(dot(delta,right),dot(delta,above),dot(delta,normal));
    let face = vec3f(dot(n,right),dot(n,above),dot(n,normal));
    // Only the texture coordinates start at the corner. The beam stores
    // signed depth about HEART, just like the ordinary charts about their centre.
    let p = beam_of(frame/CROWN_EDGE,r.steep)+vec3f(0.5,0.5,0.0);
    if (any(abs(p.xy-0.5)>vec2f(0.48)) || p.z>=1.0) { return 1.0; }
    let layer = layer_of(r)*2u+1u;
    let high = textureSampleLevel(lands,level_,p.xy,layer,0.0).w;
    var row = r;
    row.up = vec4f(above/CROWN_EDGE,0.0);
    return through_gap(row,p.xy,max(-0.85,p.z),layer,face,taps,CROWN_EDGE,0.0,high);
}

// What one chart says, and how much it may say: less and less towards its rim, and while it comes in with none before it. The chart and the one before it are asked in a loop, for the
// question is written out wherever it is asked, and it is among the longest there are.
fn lit_on(k: u32, level: u32, rel: vec3f, n: vec3f, taps: u32) -> vec2f {
    var row = sun_row(k);
    let shown = row.shown;
    var part = shown;
    var free = 0.0;
    var sure = 0.0;
    for (var before = false; ; before = true) {
        let lit = lit_by_row(row, level, rel, n, taps);
        if (shown >= 1.0) { return lit; }
        free += lit.x * (lit.y * part);
        sure += lit.y * part;
        if (before || ((F.suns_two >> k) & 1u) == 0u) { break; }
        row = sun_row(SUN_CHARTS + k);
        part = 1.0 - shown;
    }
    return vec2f(free / max(sure, 1e-6), min(sure, 1.0));
}

fn lit_by_row(row: SunRow, level: u32, rel: vec3f, n: vec3f, taps: u32) -> vec2f {
    let edge = 2.0 * half_of(level);
    let texel = edge / f32(SUN_SIZE);
    let layer = layer_of(row);
    let towards = cross(row.right.xyz, row.up.xyz) * edge;
    let p = vec3f(dot(rel, row.right.xyz), dot(rel, row.up.xyz), dot(rel, towards)) + vec3f(row.right.w, row.up.w, row.high);
    let rim = max(abs(p.x - 0.5), abs(p.y - 0.5));
    let widest = min(F.charts_from + SUN_CHARTS, HIGHEST_CHART + 1u);
    let z_sure = select(1.0, smoothstep(0.01, 0.05, p.z) * (1.0 - smoothstep(0.95, 0.99, p.z)), level + 1u < widest);
    let sure = (1.0 - smoothstep(0.47, 0.495, rim)) * z_sure;
    if (sure <= 0.0) { return vec2f(0.0); }
    // Ground is judged by the height the chart itself has there. A wall has two on one texel, its foot and its top: it is judged by its own height against the height the shade reaches to
    // just outside of it, whatever ground lies there. So is what stands well over the ground.
    let faces = vec3f(dot(n, row.right.xyz), dot(n, row.up.xyz), dot(n, towards)) * edge;
    let wall = 1.0 - smoothstep(0.30, 0.60, faces.z);
    var at = p.xy + faces.xy * (1.5 * wall / f32(SUN_SIZE));
    let half_ = 0.5 * edge;
    var height = (p.z - 0.5) * edge;
    let top_layer = layer * 2u;
    var land = textureSampleLevel(lands, level_, at, top_layer, 0.0) * half_;
    let slope = sqrt(max(0.0, 1.0 - faces.z * faces.z)) / max(faces.z, 0.2);
    // At the foot of a wall the texels are half the wall's, and those have the light on its top: a line of sun ran along the foot of stones on their shaded side. So a place
    // that lies far below what the chart has there asks a little further off from it, down the way the chart falls, if it is close enough to be the wall's foot.
    let below = (land.x + land.y - height) / texel;
    if (below < 12.0 && land.x > NONE_NEAR * half_ && below - 2.0 * slope * (1.0 - wall) > 1.0) {
        let q = textureGather(0, lands, level_, at, top_layer);
        let rises = vec2f(q.y + q.z - q.x - q.w, q.x + q.y - q.z - q.w);
        let deep = (land.x + land.y - height) / texel - 2.0 * slope * (1.0 - wall);
        at -= rises * (2.5 * (1.0 - smoothstep(6.0, 12.0, below)) * smoothstep(1.0, 3.0, deep) / (f32(SUN_SIZE) * max(length(rises), 1e-9)));
        land = textureSampleLevel(lands, level_, at, top_layer, 0.0) * half_;
    }
    var over = select(0.0, height - land.x - land.y, land.x > NONE_NEAR * half_);
    var open = 1.0;
    let low = -over / texel - 2.0 * slope * (1.0 - wall);
    // 1: it is judged by its own height, as a wall is, and is no ground that lies about where the chart has it. So is ground hardly a texel under a lip, where the chart has half of the
    // lip's lit top: it had that light too, and white flecks lay in the shade at the foot of every ledge and stone.
    var airy = max(wall, smoothstep(0.6, 1.4, low));
    // A receiver can be under a slab, or in the open with the slab between it and
    // the sun. The row treats both as solid. For deep shade ask the sun's own view.
    let excess = min(-over + max(land.z, 0.0), half_);
    var through = 0.0;
    var light = 0.0;
    var guard = 1.0;
    var clear_beam = 0.0;
    let crown = WORLD_TREE && (row.layer & 128u) != 0u;
    if (level < select(BEAM_LAST, CROWN_LAST, crown)) {
        through = smoothstep(2.0, 6.0, excess / texel) * smoothstep(0.18, 0.65, excess);
        through *= 1.0 - smoothstep(14.0, 16.0, f32(level));
        let to_sun = beam_of(p - 0.5, row.steep);
        let uv = to_sun.xy + 0.5 + vec2f(f32((row.layer >> 8u) & 255u) / (256.0 * f32(LAND_HALF)), 0.0);
        let beam = textureSampleLevel(lands, level_, uv, top_layer + 1u, 0.0);
        var far = beam.y;
        if (far > 0.0 && far < 1.0) {
            let distance = max(0.0, beam.z / max(far, 0.001) - to_sun.z);
            let shift = beam_shift(row, distance, edge);
            far = textureSampleLevel(lands, level_, uv + shift, top_layer + 1u, 0.0).y;
        }
        // A high arch can be entirely above a fine chart even when the floor is in it.
        let rim_weight = 1.0 - smoothstep(0.45, 0.49, abs(to_sun.x));
        // The row measures how much sun clears a distant ridge. Keep its
        // penumbra on the slope even where the second view sees the lip.
        let width = (land.w - max(0.0, land.z)) / texel;
        let penumbra = smoothstep(1.0, 4.0, width) * (1.0 - smoothstep(0.0, 2.0, land.z / texel))
            * (1.0 - smoothstep(1.5, 4.0, abs(over) / texel));
        // In a higher sun a single distant row may have caught the lip
        // of an arch. Its silhouette is better resolved along the light.
        // Fade back to the sweep at grazing angles and on planetary charts.
        let steep_sun = smoothstep(0.42, 0.65, row.steep) * (1.0 - smoothstep(13.0, 16.0, f32(level)));
        let weight = rim_weight * (1.0 - penumbra * (1.0 - steep_sun));
        let distant = max(smoothstep(0.0, 0.16, far), smoothstep(2.0, 6.0, width));
        through = max(max(through, far), steep_sun * distant) * weight;
        // A second surface in the light's view can close a pinhole in the sweep.
        // At a silhouette its interpolated depth cannot establish an opening.
        // Only a steep face or a break in the ground needs this. On a gentle slope
        // the light grazes the ground at dusk and sees the receiver itself as a
        // blocker. On these surfaces the row already measures the right horizon.
        let relief = max(1.0 - smoothstep(0.60, 0.85, faces.z), smoothstep(0.06, 0.36, abs(over)));
        // A long, grazing projection stretches one texel across a slope.
        // Leave ordinary distant shadow edges to the full-resolution rows.
        let contact = smoothstep(0.08, 0.21, row.steep);
        clear_beam = steep_sun * rim_weight * (1.0 - smoothstep(0.0, 0.12, far));
        let cover = contact * relief * smoothstep(1.0, 2.5, (beam.x - to_sun.z) * f32(LAND_HALF)) * weight;
        // A row treats the entire space under a limb as solid. Within the
        // possible shadow use the view along the light for open air too.
        if (crown) {
            let delta_ = rel - F.middle - HEART;
            let ray_gap = length(delta_ + F.sun * max(0.0,-dot(delta_,F.sun)));
            let here = 1.0 - smoothstep(110000.0,150000.0,ray_gap);
            let usable = 1.0 - smoothstep(19.0,21.0,f32(level));
            through = max(through, here * usable * rim_weight);
        }
        if (through + cover > 0.0) {
            light = through_gap(row, uv, to_sun.z, top_layer + 1u, faces, taps, edge, far, beam.w);
            if (through > 0.999) { return vec2f(light, sure); }
            guard = mix(1.0, light, cover);
        }
    }
    let roof = smoothstep(mix(3.0, 0.5, wall), mix(6.0, 2.0, wall), low);
    if (roof > 0.0) {
        let out = from_under(row, top_layer, at, height, over, edge, texel);
        if (out < 0.0) { open = 1.0 - roof; } else {
            at.x += out / edge;
            height += out * row.steep;
            land = textureSampleLevel(lands, level_, at, top_layer, 0.0) * half_;
            over = select(0.0, height - land.x - land.y, land.x > NONE_NEAR * half_);
            airy = 1.0;
        }
    }
    let high = mix(max(0.0, over - texel * (2.0 + 2.0 * slope)), max(0.0, over), airy);
    // The sun has gone on since: how much of it stands over a ridge follows it evenly, though the chart is drawn anew only now and then.
    let more = climbed(row);
    let raised = select(NONE_FREE, over_shade(land, high, texel), high > 0.0);

    let free = textureSampleLevel(shades, level_, at, layer, 0.0).x;
    if (taps < 4u) {
        let lit = share_of(more + mix(max(free, raised), over_shade(land, height - land.x - land.y, texel), airy));
        return vec2f(mix(min(guard, open * lit), light, through), sure);
    }
    // The shade is softer the further off its cause lies. Along the light it is so by itself; across it the look-up is spread as wide as
    // the sun is seen from there. The rows on both sides are asked too: just outside of a shadow its own row knows nothing of what throws it, and the outer half
    // of every edge was missing.
    let disc = LAND_SOFT * F.sun_wide;
    let sun_across = 2.0 * disc * (1.0 + row.steep * row.steep);
    var far = how_far(land.zw, free, sun_across, texel);
    for (var side = -6.0; side < 7.0; side += 12.0) {
        far = max(far, how_far(textureSampleLevel(lands, level_, at + vec2f(0.0, side / f32(SUN_SIZE)), top_layer, 0.0).zw * half_, 0.0, sun_across, texel));
    }
    // Across a clear opening a dark row six texels away used to enlarge
    // the filter until it picked up that same row as a straight grey line.
    let wide = mix(clamp(disc * far / texel, 0.6, 12.0), 0.6, clear_beam * smoothstep(0.9, 1.3, free));
    // 'climbed' follows elevation. Follow azimuth too, in proportion to how far away
    // the caster lies, bounded by the penumbra where that estimate is uncertain.
    let side_step = dot(F.sun, row.up.xyz) / max(dot(F.sun, row.right.xyz), 0.05 / edge);
    let drift = clamp(side_step / disc, -0.7, 0.7) * max(wide - 0.6, 0.0) / f32(SUN_SIZE);
    let along = 0.45 / f32(SUN_SIZE);
    let many = select(4u, 8u, wide > 3.0);          // further apart than they blend, they are so many copies of a hard edge
    var sum = 0.0;
    for (var i = 0u; i < 8u; i++) {
        if (i >= many) { break; }
        let o = vec2f(select(-along, along, (i & 1u) == 1u), drift + (f32(i) - 0.5 * f32(many - 1u)) * 2.0 * wide / (f32(many) * f32(SUN_SIZE)));
        var x = max(textureSampleLevel(shades, level_, at + o, layer, 0.0).x, raised);
        if (airy > 0.0) {
            let there = textureSampleLevel(lands, level_, at + o, top_layer, 0.0) * half_;
            x = mix(x, over_shade(there, height - there.x - there.y, texel), airy);
        }
        sum += share_of(x + more);
    }
    return vec2f(mix(min(guard, open * sum / f32(many)), light, through), sure);
}

// How much of the sun stands over what shades a place `high` metres over the land, by the two heights the shade reaches to. That is never too much: between them it falls off faster than evenly.
// The land and what the shade reaches to over it make up one height that goes on evenly from the top of a rock to the ground at its foot. So for what stands in the air that alone
// is asked, below the land too: how light the ground there is says nothing of it, and where a texel had half of the top there were specks of sun all over a wall in the shade.
fn over_shade(land: vec4f, high: f32, texel: f32) -> f32 {
    return clamp(0.5 + (high - 0.5 * (land.z + land.w)) / max(land.w - land.z, max(1e-5 * texel, sun_about)), NONE_FREE, ALL_FREE);
}

// Equal areas around a disc at successive golden angles. Keep the pattern
// fixed in the light's view while the eye moves.
const DISC = array<vec2f, 12>(
    vec2f(0.20412, 0.00000), vec2f(-0.26070, 0.23882),
    vec2f(0.03990, -0.45469), vec2f(0.32859, 0.42859),
    vec2f(-0.60301, -0.10666), vec2f(0.57122, -0.36337),
    vec2f(-0.19106, 0.71075), vec2f(-0.36438, -0.70159),
    vec2f(0.79056, 0.28871), vec2f(-0.82244, 0.33949),
    vec2f(0.39647, -0.84724), vec2f(0.29298, 0.93407)
);

fn beam_shift(row: SunRow, distance: f32, edge: f32) -> vec2f {
    let change = vec2f(climbed(row) * (2.0 * LAND_SOFT * F.sun_wide), dot(F.sun, row.up.xyz) * edge);
    let limit = LAND_SOFT * F.sun_wide;
    return clamp(change, vec2f(-limit), vec2f(limit)) * distance;
}

// Compare depths before filtering so the two sides of a gap stay apart.
fn through_gap(row: SunRow, uv: vec2f, z: f32, layer: u32, faces: vec3f, taps: u32, edge: f32, far: f32, high: f32) -> f32 {
    if (far >= 1.0) { return 0.0; }
    let size = f32(LAND_HALF);
    let n = beam_of(faces, row.steep);
    let plane = -n.xy / max(n.z, 0.28);
    let distance = max(0.0, high - z);
    let radius = distance * (LAND_SOFT * F.sun_wide);
    let shift = beam_shift(row, distance, edge);
    // Follow the receiver plane for the comparison. A bias of several texels in the
    // light's direction steps right through a whole ceiling seen from the next valley.
    let bias = clamp(0.46 * size / edge, 0.45, 2.0) / max(n.z, 0.55);
    let tap_width = mix(1.6,0.24,smoothstep(260000.0,1000000.0,edge));
    let blur = sqrt(radius * radius + tap_width / (size * size)) * smoothstep(1.0, 28.0, distance * size);
    let count = select(1u, 12u, taps >= 4u && blur > 0.0);
    var sum = 0.0;
    // Give the compiler a fixed limit on indexing DISC. A sharp contact still takes just the centre.
    for (var k = 0u; k < 12u; k++) {
        if (k >= count) { break; }
        let spread = select(vec2f(0.0), DISC[k] * blur, count > 1u);
        let pixel = (uv + shift + spread) * size - 0.5;
        let f = fract(pixel);
        let xy = (floor(pixel) + 1.0) / size;
        let d = textureGather(0, lands, level_, xy, layer);
        let dx = vec4f(0.0, 1.0, 1.0, 0.0) - f.x;
        let dy = vec4f(1.0, 1.0, 0.0, 0.0) - f.y;
        let rise = clamp(plane.x * dx + plane.y * dy + dot(plane, spread * size), vec4f(0.0), vec4f(4.0));
        let blocked = smoothstep(vec4f(bias), vec4f(bias + 0.65), (d - z) * size - rise);
        sum += mix(mix(blocked.w, blocked.z, f.x), mix(blocked.x, blocked.y, f.x), f.y);
    }
    return 1.0 - max(far, sum / f32(count));
}

// At the foot of small stones, look just past the lip on the high resolution chart.
const UNDERSIDE = 0.7;
fn from_under(row: SunRow, top_layer: u32, at: vec2f, height: f32, over: f32, edge: f32, texel: f32) -> f32 {
    let half_ = 0.5 * edge;
    let reach = max(min(UNDERSIDE / max(row.steep, 1e-3), 0.75) * -over, 2.0 * texel);
    var step = reach / 8.0;
    var s = step;
    var halved = 0u;
    for (var i = 0u; i < 11u && halved < 3u; i++) {
        let top = textureSampleLevel(lands, level_, at + vec2f(s / edge, 0.0), top_layer, 0.0).xy;
        let outside = (top.x + top.y) * half_ < height + s * row.steep + texel;
        if (outside || halved > 0u) {
            halved++;
            step *= 0.5;
            s += select(step, -step, outside);
        } else {
            if (i == 7u) { return -1.0; }
            s += step;
        }
    }
    return s + step + texel;
}

// How much light a disc gives of which so much stands over a straight edge.
fn share_of(free: f32) -> f32 {
    let x = clamp(free, 0.0, 1.0);
    return x * x * (3.0 - 2.0 * x);
}

const S2_WAY = 0.70710678;
const WAYS = array<vec2f, 8>(
    vec2f(1.0, 0.0), vec2f(S2_WAY, S2_WAY), vec2f(0.0, 1.0), vec2f(-S2_WAY, S2_WAY),
    vec2f(-1.0, 0.0), vec2f(-S2_WAY, -S2_WAY), vec2f(0.0, -1.0), vec2f(S2_WAY, -S2_WAY)
);

// Eight ways round, on a chart.
fn way_of(i: u32) -> vec2f { return WAYS[i & 7u]; }
