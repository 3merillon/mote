//! uses field forest stored light chart sun air sky sea swell breaker current wind offshore meniscus volume dive open open-draw
// WHY: water changes the light reaching the eye from the splats underneath. Intersect the sea in
// metres from the eye. Swell moves the shore. Smaller waves scatter the reflection.

struct Train { direction : vec3f, k : f32, slope : f32, phase : f32 }

@group(0) @binding(4) var<uniform> trains : array<Train, 12>;
@group(0) @binding(5) var ground : texture_2d<f32>;
@group(0) @binding(6) var result : texture_storage_2d<rgba16float, write>;
@group(0) @binding(7) var<uniform> charts : array<Chart, ON_HAND>;
@group(0) @binding(8) var depths : texture_depth_2d_array;
@group(0) @binding(9) var tiles : texture_2d_array<f32>;
@group(0) @binding(10) var level_ : sampler;
@group(0) @binding(11) var nearer : sampler_comparison;
@group(0) @binding(12) var through : texture_2d<f32>;
@group(0) @binding(13) var many : texture_2d<f32>;
@group(0) @binding(14) var whole : texture_2d_array<f32>;
@group(0) @binding(15) var added : texture_3d<f32>;
@group(0) @binding(16) var left_ : texture_3d<f32>;
@group(0) @binding(19) var canopy : texture_2d<f32>;

@group(0) @binding(21) var ponds : texture_2d<f32>;
@group(0) @binding(22) var liquid : texture_2d<f32>;
@group(0) @binding(24) var water_sun_out : texture_storage_2d<r32float, write>;
@group(0) @binding(25) var water_hit_out : texture_storage_2d<rg32uint, write>;
@group(0) @binding(26) var water_hit_in : texture_2d<u32>;
@group(0) @binding(28) var water_sun_in : texture_2d<f32>;
@group(0) @binding(29) var water_caustic_out : texture_storage_2d<r32float, write>;
@group(0) @binding(30) var water_caustic_in : texture_2d<f32>;
// What the sun's charts are looked up with, from a buffer: with the picture the others read this pass would have one picture too many.
@group(0) @binding(34) var<uniform> sun_rows : array<vec4u, 6u * SUN_CHARTS>;
fn sun_row(k: u32) -> SunRow {
    let last = sun_rows[3u * k + 2u];
    return SunRow(bitcast<vec4f>(sun_rows[3u * k]), bitcast<vec4f>(sun_rows[3u * k + 1u]), last.x, last.y, bitcast<f32>(last.z), last.w);
}

// The wet front is a moving boundary. A dry cell inside the grid
// occludes the analytic sea close up, and fades smoothly into the
// continuous shore wave across a rounded rim and as the eye pulls back.
struct WashHit { distance: f32, weight: f32, surface: f32, cover: f32, lip: f32, foam: f32, wet: f32, slope: vec3f }
fn pool_crossing(view: vec3f, bed: vec4f) -> WashHit {
    var hit = WashHit();
    let down = -dot(view,BANK_UP);
    if (sea.pools==0u || bed.w<=0.0 || down<=0.02 || sea.height<=0.02 || sea.height>=22.0) { return hit; }
    let end = F.deep/(bed.w*dot(view,F.ahead));
    if (end>=44.0) { return hit; }
    let q = bank_point(F,view*end);
    let cell = (q.xz-F.deposit.xy)/sea.grid.x;
    let edge = min(cell,sea.grid.y-1.0-cell);
    if (min(edge.x,edge.y)<4.0 || abs(q.y)>=4.8) { return hit; }
    let half_grid = 0.5*sea.grid.y;
    let from_mid = abs(cell+0.5-half_grid);
    let border = 1.0-smoothstep(0.0,118.0,length(max(from_mid-vec2f(196.0),vec2f(0.0))));
    let zoom = (1.0-smoothstep(14.0,44.0,end))*(1.0-smoothstep(7.5,22.0,sea.height))
             * (1.0-smoothstep(3.0,4.8,abs(q.y)));
    let uv = (cell+0.5)/sea.grid.y;
    let water = textureSampleLevel(ponds,level_,uv,0.0);
    // Hand deep water back to the travelling swell. While a tide
    // recedes keep any remaining water on the bank in the solver.
    let weight = border*zoom*smoothstep(0.025,0.085,down)
               * (1.0-smoothstep(0.37,0.66,min(sea.grid.z-(water.x-water.y),water.y)));
    if (weight<=0.0) { return hit; }
    hit.weight = weight;
    hit.wet = water.w*(1.0-smoothstep(0.025,0.12,q.y-water.x));
    if (water.y<0.0006 || water.x<=q.y) { return hit; }
    let travel = vec2f(dot(view,BANK_X),dot(view,BANK_Z))/(sea.grid.x*sea.grid.y);
    var path = (water.x-q.y)/down;
    // Refine along the ray. Keep a wet crossing when a high dry rim
    // occludes the next estimate.
    for (var j=0u;j<2u;j++) {
        let w = textureSampleLevel(ponds,level_,uv-path*travel,0.0);
        if (w.y>0.002) { path = mix(path,max(0.0,(w.x-q.y)/down),0.55); }
    }
    if (sea.feedback>0.0) {
        path=max(0.0,path+wake_at(view*(end-path)).x*smoothstep(0.0,0.06,water.y)/down);
    }
    hit.distance = max(0.001,end-path);
    hit.cover = smoothstep(0.0,0.007,path);
    hit.surface = weight*smoothstep(0.0,0.014,path);
    hit.lip = weight*smoothstep(0.0,0.003,path);
    let at = uv-path*travel;
    let dx = vec2f(1.0/sea.grid.y,0.0);
    let w = textureSampleLevel(ponds,level_,at,0.0);
    let l = textureSampleLevel(ponds,level_,at-dx,0.0);
    let r = textureSampleLevel(ponds,level_,at+dx,0.0);
    let b = textureSampleLevel(ponds,level_,at-dx.yx,0.0);
    let t = textureSampleLevel(ponds,level_,at+dx.yx,0.0);
    let gradient = (select(vec2f(w.x),vec2f(r.x,t.x),vec2f(r.y,t.y)>vec2f(0.001))
                  - select(vec2f(w.x),vec2f(l.x,b.x),vec2f(l.y,b.y)>vec2f(0.001)))/(2.0*sea.grid.x);
    hit.slope = (BANK_X*gradient.x+BANK_Z*gradient.y)/max(1.0,2.4*length(gradient));
    hit.foam = max(w.z,water.z*0.6);
    return hit;
}

// The canopy stores light, depth below sea level and forward depth weighted by coverage.
// Restore them after filtering. Empty texels must contribute no plant.
fn leaves(uv: vec2f) -> vec4f {
    let sample_ = textureSampleLevel(canopy, level_, uv, 0.0);
    return vec4f(sample_.xyz / max(0.0001, sample_.w), min(1.0, sample_.w));
}

fn blade_light(plant: vec4f, light: vec3f) -> vec3f {
    // Bent blades also pick up diffuse blue light on the shaded side.
    let pigment = vec3f(0.048, 0.133, 0.082);
    return (pigment * plant.x + 0.34 * sea.tint) * light * downlight(plant.y);
}

// Cloudy wash between the surface and the first object on a dry eye's ray.
fn through_wash(object: vec3f, path: f32, deep: vec3f, wash: vec3f, stirred: f32, loss: vec3f) -> vec3f {
    let clear = mix(deep, object, exp(-loss * path));
    if (stirred <= 0.0) { return clear; }
    let murk = 1.0 - exp(-stirred * min(path, 4.0) / sea.clarity);
    return mix(clear, wash, murk);
}

// Fade ripples as they shrink below two pixels. Hand their slope variance to the sun's reflection.
// Short waves travel downstream at different speeds. Their amplitude
// follows the local current. Anchor phase to the valley so steering the
// camera across the channel never pushes a moving crest sideways.
fn riffles(p: vec3f, footprint: f32) -> vec4f {
    if (sea.stream==0.0 || footprint>=0.39 || sea.waves==0.0) { return vec4f(0); }
    let q = river_point(p);
    let flow = downstream(p);
    let speed = length(flow);
    let t = sea.clock*sea.current*select(1.32,0.49,sea.stream==2.0);
    // Shallow oblique wavelets break the long crests into short runs.
    let crosswave = sin(q.y*vec3f(4.3,-2.6,1.92)+q.x*vec3f(1.42,1.81,0.73)+t*vec3f(0.88,1.45,0.57));
    let phase = q.x*vec3f(5.7,10.8,19.2)+q.y*vec3f(2.9,-3.2,7.5)+t*vec3f(3.3,10.8,22.0)+1.66*crosswave;
    let resolvable = 1.0-smoothstep(vec3f(0.7),vec3f(2.4),footprint*vec3f(6.4,11.3,20.6));
    let strength = min(speed,1.8)*min(1.0,sea.waves*3.0);
    let chop = cos(phase+0.95*sin(phase.yzx*0.32))*resolvable*strength*(0.84+0.39*crosswave.zxy);
    let slope = sea.west*dot(chop,vec3f(0.031,0.046,0.038))+sea.north*dot(chop,vec3f(0.013,-0.012,0.018));
    return vec4f(slope,0.001*strength*(1.0-resolvable.z));
}

fn slopes(rel: vec3f, up: vec3f, footprint: f32) -> vec4f {
    if (sea.waves <= 0.0) { return vec4f(0.0); }
    let r2 = dot(rel, rel);
    var fade = 0.0;
    if (sea.wind != 0.0 && (footprint > 0.10 || r2 > 4225.0)) {
        fade = max(smoothstep(0.10, 0.95, footprint), smoothstep(65.0, 280.0, sqrt(r2)));
    }
    let blend = min(sea.wind, 1.0) * fade;
    let waves2 = sea.waves * sea.waves;
    if (FAST_WIND) {
        var flat = vec3f(0.0);
        var variance = 0.0;
        if (blend >= 1.0) {
            if (trains[0].k * footprint >= PI) {
                // Every train is below two pixels; sum of all 12 slope^2 is constant.
                for (var i = 0u; i < 12u; i++) { variance += trains[i].slope * trains[i].slope; }
            } else {
                for (var i = 0u; i < 12u; i++) {
                    let t = trains[i];
                    let kf = t.k * footprint;
                    if (kf >= PI) {
                        for (var j = i; j < 12u; j++) { variance += trains[j].slope * trains[j].slope; }
                        break;
                    }
                    let resolved = 1.0 - smoothstep(0.45, 1.9, kf);
                    variance += t.slope * t.slope * (1.0 - resolved * resolved);
                }
            }
        } else {
            var slope = vec3f(0.0);
            var bend = vec2f(0.0);
            let gusts = ripples(rel, footprint);
            for (var i = 0u; i < 12u; i++) {
                let t = trains[i];
                let kf = t.k * footprint;
                if (kf >= PI) {
                    for (var j = i; j < 12u; j++) { variance += trains[j].slope * trains[j].slope; }
                    break;
                }
                let resolved = 1.0 - smoothstep(0.45, 1.9, kf);
                let angle = dot(t.direction, rel) * t.k + t.phase + dot(t.direction, gusts.drift) * min(t.k, 32.0);
                let bent = angle + dot(bend, t.direction.xy);
                let pair = vec2f(cos(bent), sin(bent));
                slope += t.direction * (resolved * t.slope * pair.x);
                bend = 0.62 * bend + resolved * pair.y * vec2f(t.direction.y, -t.direction.x) * 1.7;
                variance += t.slope * t.slope * (1.0 - resolved * resolved);
            }
            slope = (slope * gusts.gain + gusts.chop) * sea.waves;
            flat = slope - up * dot(slope, up);
        }
        variance *= waves2;
        if (fade == 0.0) { return vec4f(flat, variance); }
        let gust = wind(rel, up, footprint);
        return vec4f(flat * (1.0 - blend) + gust.xyz * fade,
                     variance + 0.003 * blend * waves2 + 0.006 * gust.w * fade);
    }
    // Where wind completely replaces the short ripple trains, only their unresolved
    // variance contributes to the sun highlight.
    if (blend >= 1.0) {
        var variance = 0.0;
        for (var i = 0u; i < 12u; i++) {
            let t = trains[i];
            let kf = t.k * footprint;
            if (kf >= PI) {
                variance += t.slope * t.slope;
            } else {
                let resolved = 1.0 - smoothstep(0.45, 1.9, kf);
                variance += t.slope * t.slope * (1.0 - resolved * resolved);
            }
        }
        let gust = wind(rel, up, footprint);
        return vec4f(gust.xyz * fade,
                     variance * waves2 + 0.003 * blend * waves2 + 0.006 * gust.w * fade);
    }
    var slope = vec3f(0.0);
    var variance = 0.0;
    var bend = vec2f(0.0);
    let gusts = ripples(rel, footprint);
    for (var i = 0u; i < 12u; i++) {
        let t = trains[i];
        let kf = t.k * footprint;
        if (kf >= PI) {
            bend *= 0.62;
            variance += t.slope * t.slope;
            continue;
        }
        let resolved = 1.0 - smoothstep(0.45, 1.9, kf);
        let angle = dot(t.direction, rel) * t.k + t.phase + dot(t.direction, gusts.drift) * min(t.k, 32.0);
        // Longer waves bend the next trains. This breaks up straight, evenly spaced crests
        // without drawing a repeating texture or anchoring any pattern to the camera.
        let bent = angle + dot(bend, t.direction.xy);
        let pair = vec2f(cos(bent), sin(bent));
        slope += t.direction * (resolved * t.slope * pair.x);
        bend = 0.62 * bend + resolved * pair.y * vec2f(t.direction.y, -t.direction.x) * 1.7;
        variance += t.slope * t.slope * (1.0 - resolved * resolved);
    }
    variance *= waves2;
    slope = (slope * gusts.gain + gusts.chop) * sea.waves;
    let flat = slope - up * dot(slope, up);
    if (fade == 0.0) { return vec4f(flat, variance); }
    let gust = wind(rel, up, footprint);
    return vec4f(flat * (1.0 - blend) + gust.xyz * fade,
                 variance + 0.003 * blend * waves2 + 0.006 * gust.w * fade);
}

// Look along the reflected ray in the opaque splat picture. A nearer bank or the edge of the picture
// can hide the answer. Fade to the sky there rather than dragging a foreground stone across the sea.
fn bank(rel: vec3f, mirror: vec3f, up: vec3f, sky_light: vec3f, rise: f32, distance: f32) -> vec3f {
    let mir_up = dot(mirror, up);
    if (mir_up <= 0.0 || sea.reflection <= 0.0) { return sky_light; }
    let size = vec2f(F.width, F.height);
    let axis = axis_of(F);
    let r0 = vec3f(dot(rel, F.right) * F.focal, -dot(rel, F.up) * F.focal, dot(rel, F.ahead));
    let m0 = vec3f(dot(mirror, F.right) * F.focal, -dot(mirror, F.up) * F.focal, dot(mirror, F.ahead));
    var step = max(0.15, distance * 0.04);
    var last = 0.0;
    for (var k = 0; k < 17; k++) {
        let z = r0.z + m0.z * step;
        if (z <= F.near) { break; }
        let pixel = axis + (r0.xy + m0.xy * step) / z;
        if (any(pixel <= vec2f(0.0)) || any(pixel >= size)) { break; }
        let hit = textureLoad(ground, vec2i(pixel), 0);
        if (abs(hit.w) * z > F.deep) {
            // Refine the crossing. Keeping the first coarse hit paints stripes across a far hill.
            let uv = pixel / size;
            let edge = min(uv, 1.0 - uv);
            var colour = hit;
            var high = step;
            for (var j = 0; j < 5; j++) {
                let mid = 0.5 * (last + high);
                let along = r0.z + m0.z * mid;
                let q = axis + (r0.xy + m0.xy * mid) / along;
                let there = textureLoad(ground, vec2i(q), 0);
                if (abs(there.w) * along > F.deep) { high = mid; colour = there; }
                else { last = mid; }
            }
            let along = r0.z + m0.z * high;
            let depth = F.deep / abs(colour.w);
            let above = (dot(rel, up) + mir_up * high) * (depth / along) + sea.height - rise;
            let trust = smoothstep(0.0, 0.09, min(edge.x, edge.y)) * smoothstep(0.0, 0.12, above)
                      * smoothstep(0.0, 0.035, mir_up)
                      * (1.0 - smoothstep(0.12, 0.45, (along - depth) / high));
            return mix(sky_light, colour.rgb, trust * sea.reflection);
        }
        last = step;
        step *= 1.75;
    }
    return sky_light;
}

// At a grazing angle a pixel spans several waves. A single mirror ray then
// switches between a dark mountain and bright sky with each subpixel shift.
// Sample a fan above the horizon. The wave tilts the weights across the fan,
// so the shore remains recognisable as the moving reflection breaks up.
fn distant_bank(view: vec3f, mirror: vec3f, up: vec3f, sky: vec3f, distance: f32) -> vec3f {
    let altitude = dot(mirror, up);
    let trust = smoothstep(-0.105, 0.092, altitude) * (1.0 - smoothstep(0.13, 0.23, altitude));
    if (sea.reflection <= 0.0 || trust <= 0.0) { return sky; }
    let horizon = normalize(view - up * dot(view, up));
    let inv_size = 1.0 / vec2f(F.width, F.height);
    let axis = axis_of(F);
    let across = cross(up, horizon);
    let lift = 0.014 * clamp(altitude * 6.0, -0.45, 1.0);
    let lean = 0.64 * dot(mirror, across);
    let base = horizon + across * lean;
    let b0 = vec3f(dot(base, F.right) * F.focal, -dot(base, F.up) * F.focal, dot(base, F.ahead));
    let u0 = vec3f(dot(up, F.right) * F.focal, -dot(up, F.up) * F.focal, dot(up, F.ahead));
    let a0 = vec3f(dot(across, F.right) * F.focal, -dot(across, F.up) * F.focal, dot(across, F.ahead));
    let inv_deep = distance / F.deep;
    var reflected = vec3f(0.0);
    var weight = 0.0;
    for (var i = 0; i < 6; i++) {
        let h = 0.008 + f32(i) * 0.029 + lift;
        let skew = (f32((i * 5 + 2) % 7) - 3.0) * 0.009;
        let q = b0 + u0 * h + a0 * skew;
        let dh = h - altitude;
        let w = exp(-190.0 * dh * dh);
        weight += w;
        if (q.z <= 0.0) { continue; }
        let uv = (axis + q.xy / max(q.z, 0.001)) * inv_size;
        let edge = min(uv, 1.0 - uv);
        if (min(edge.x, edge.y) <= 0.0) { continue; }
        let hit = textureSampleLevel(ground, level_, uv, 0.0);
        // Ignore foreground and sky. A hit beyond the water has a smaller
        // reciprocal depth than the water projected onto this direction.
        let ratio = abs(hit.w) * q.z * inv_deep;
        let behind = smoothstep(0.0, 0.008, ratio) * (1.0 - smoothstep(0.53, 0.96, ratio));
        reflected += (hit.rgb - sky) * (w * behind * smoothstep(0.0, 0.09, min(edge.x, edge.y)));
    }
    return sky + reflected * (0.85 * sea.reflection * trust / max(0.001, weight));
}

// Out at sea a pixel holds thousands of small faces, and the wind tilts them. What the eye sees at a flat angle are those that lean
// towards it: they mirror less than flat water would, and a higher part of the sky. Photographs show a windy sea clearly
// darker than the sky right up to the horizon. How far the faces tilt was measured from the air by Cox and Munk (1954), and
// what the whole lot mirrors is fitted by Bruneton, Neyret and Holzschuch (2010).
struct Faces { spread : f32, hidden : f32 }        // variance of their slope one way, and how many of the waves are too small to see
fn faces(drawn: f32, long_side: f32) -> Faces {
    let wind = 5.0 * sea.wind * min(1.0, sea.waves);      // metres a second
    // Each doubling of wavelength from a centimetre to a few metres holds about as much of the slope as the next.
    let hidden = sea.rough * clamp((log2(max(long_side, 1e-3)) + 7.0) / 9.0, 0.0, 1.0);
    return Faces(max(0.5 * drawn, hidden * 0.5 * (0.003 + 0.00512 * wind)), hidden);
}
fn mirrors(cosine: f32, tilt: Faces) -> f32 {
    let sigma = sqrt(tilt.spread) * min(1.0, sea.rough);
    return 0.0204 + 0.9796 * pow(1.0 - cosine, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5));
}
fn mirrored_way(mirror: vec3f, up: vec3f, cosine: f32, tilt: Faces) -> vec3f {
    let flat_ = 1.0 - cosine;
    return normalize(mirror + up * (2.5 * tilt.hidden * sqrt(tilt.spread) * flat_ * flat_));
}

// Haze between the surface and the eye. Subtract the corresponding haze from a shallow bed before
// absorption so the air appears only once. The same mapping as in_the_open in shade.wgsl.
struct Fog { light : vec3f, left : vec3f }      // what the air adds, and what it leaves of the light behind
fn mist(uv: vec2f, away: f32) -> Fog {
    let s = sqrt(clamp((away * 0.001 - F.haze_near) / (F.haze_far - F.haze_near), 0.0, 1.0)) * 32.0;
    let w = vec3f(uv, (max(s, 1.0) - 0.5) / 32.0);
    let first = min(s, 1.0);
    return Fog(textureSampleLevel(added, level_, w, 0.0).rgb * first,
                mix(vec3f(1.0), textureSampleLevel(left_, level_, w, 0.0).rgb, first));
}
fn sea_fog(screen_uv: vec2f, distance: f32, view: vec3f, vertical: vec3f) -> Fog {
    let high_air = smoothstep(30.0, 45.0, F.high);
    var low = Fog(vec3f(0.0), vec3f(1.0));
    if (high_air < 1.0) { low = mist(screen_uv, distance); }
    if (high_air <= 0.0) { return low; }
    let view_up = dot(view, vertical);
    let sun_up = dot(F.sun, vertical);
    let nu = dot(view, F.sun);
    let perp = ray_perp(F.high, view, vertical);
    let air = in_air_perp(F.high, view_up, perp);
    let r = air_along_at(F.high, view_up, perp, sun_up, nu, air.x, max(distance * 0.001, air.x), 12u, NO_GLOW, -1);
    var grey = vec3f(0.0);
    if (under_shut(F) > 0.0) { grey = grey_low(whole, level_, sun_up); }
    let high = Fog(light_under(r, nu, grey) + NIGHT * (1.0 - r.left), r.left);
    return Fog(mix(low.light, high.light, high_air), mix(low.left, high.left, high_air));
}

// A flat lake and its inclined approach meet at x=20 km. The higher
// of the two surfaces wins. Test both intersections even when the
// observer is looking from the lake towards a distant river bend.
fn mean_water(vertical: vec3f, view: vec3f) -> vec2f {
    let h = sea.height;
    let b = -dot(vertical-sea.grade, view) * (sea.radius+h);
    let c = h*(2.0*sea.radius+h);
    var d = b * b - c;
    if (h > sea.radius && sea.fall == 0.0) {
        let perp = (sea.radius + h) * length(view - vertical * dot(vertical, view));
        d = (sea.radius - perp) * (sea.radius + perp);
    }
    let root = sqrt(max(0.0, d));
    var hit = vec2f(1e10,0.0);
    if (b>0.0 && d>=0.0) { hit = vec2f(c/(b+root),root/sea.radius); }
    if (sea.fall>0.0) {
        let delta = sea.reach.x-20000.0;
        let slope = select(sea.fall,0.0,delta>0.0);
        let height = h+abs(delta)*sea.fall;
        let along = -dot(vertical-slope*sea.west,view)*(sea.radius+h);
        let cap = height*(2.0*(sea.radius+h)-height);
        if (along>0.0 && along*along>=cap) {
            let other = sqrt(along*along-cap);
            let distance = cap/(along+other);
            if (distance<hit.x) { hit=vec2f(distance,other/sea.radius); }
        }
    }
    return hit;
}

// Local radial height of a nearby stone, keeping centimetres in the shallows.
fn above_sea(p: vec3f, vertical: vec3f) -> f32 {
    let y = dot(vertical, p);
    var rise = 0.0;
    if (sea.fall>0.0) {
        let delta = sea.reach.x-20000.0;
        rise = sea.fall*(max(0.0,delta+dot(p,sea.west))-max(0.0,delta));
    }
    return sea.height + y - rise + 0.5 * (dot(p, p) - y * y) / sea.radius;
}

fn sea_colour(at: vec2f, view: vec3f, vertical: vec3f, bed: vec4f, port: Port) -> vec4f {
    let size = vec2f(F.width, F.height);
    // Stable near root of the sphere. Subtracting two planet-sized floats would snap the shore.
    let h = sea.height;
    let pool = pool_crossing(view,bed);
    let damp_bed = bed.rgb*(1.0-sea.damp*pool.wet*vec3f(0.37,0.34,0.29));
    if (pool.weight>=1.0 && pool.distance==0.0) { return vec4f(damp_bed,bed.w); }
    let dry_bed = vec4f(mix(bed.rgb,damp_bed,pool.weight),bed.w);
    var distance = 0.0;
    var mean_distance = 0.0;
    var visible = 1.0;
    var share_open = 0.0;      // of the open sea's height. The shore's waves have the rest of the energy
    if (h <= sea.peak + sea.port + 0.025) {
        // Below water the opaque bed hides every crossing behind it. Above water
        // a wave behind a stone can still darken the exposed rock.
        let bed_at = F.deep / max(1e-12, bed.w * dot(view, F.ahead));
        let gap = port.gap;
        distance = waterline(view, vertical, port, select(1e9, bed_at, gap < 0.0));
        if (gap < 0.0) {
            let depth = max(0.0, -gap + port.start * dot(view, vertical));
            return submerged(bed, view, vertical, distance, depth, at);
        }
        if (distance >= 1e9 && pool.distance<=0.0) { return dry_bed; }
    } else {
        let crossing_ = mean_water(vertical,view);
        if (crossing_.x>=1e9) { return dry_bed; }
        let mean = crossing_.x;
        let down = crossing_.y;
        // Near the horizon many wavelengths fit in a single pixel. Ease the displacement
        // out there, leaving the small ripples to the roughness calculation.
        visible = (1.0 - smoothstep(160.0, 420.0, mean)) * smoothstep(0.004, 0.045, down);
        let width = mean / F.focal;
        let open_ = select(open_share(view * mean, width / sqrt(max(down, 0.015))), 0.0, h > 12000.0);
        share_open = sqrt(open_);
        let scale = visible * sea.swell * sqrt(1.0 - open_);
        mean_distance = mean;
        distance = mean;
        if (scale > 0.0 || sea.feedback>0.0 || open_ > 0.0) {
            let reach = visible * (sea.peak + sqrt(open_) * open.peak) / down;
            let forward = dot(view, F.ahead);
            if (pool.distance<=0.0 && bed.w * ((mean - reach - 0.05 / max(down, 0.02)) * forward) >= F.deep) {
                return dry_bed;
            }
            var hi_limit = reach;
            if (FAST_HILIMIT && pool.distance <= 0.0 && h <= 12000.0 && bed.w > 0.0 && forward > 0.0) {
                hi_limit = min(reach, F.deep / (bed.w * forward) - mean);
            }
            if (open_ > 0.0) { if (visible > 0.0) { distance += open_crossing(view * mean, view, down, scale, visible * sqrt(open_), hi_limit, width); } }
            else { distance += crossing(view * mean, view, down, scale, reach, hi_limit); }
        }
    }
    let trapped = pool.distance>0.0;
    let pw = pool.surface;
    if (pool.weight>0.0 && (trapped || bed.w>0.0)) {
        let bed_dist = F.deep / (max(bed.w, 1e-20) * dot(view, F.ahead));
        let target_dist = select(bed_dist, pool.distance, trapped);
        let base_dist = select(distance, target_dist + 2.0, trapped && distance >= 1e7);
        distance = mix(base_dist, target_dist, pool.weight);
        mean_distance = mix(mean_distance, distance, pw);
    }
    let old = sqrt(max(0.0, 1.0 - share_open * share_open));
    let scale = visible*sea.swell*old*(1.0-pw);
    let rel = view * distance;
    let z = dot(rel, F.ahead);
    var path = (F.deep / max(bed.w, 1e-20) - z) * (distance / z);
    var share = select(0.0, 1.0, path > 0.0);
    // Far above the planet one step of half depth spans entire mountains. One field sample
    // at sea level tells which side of the coast is submerged, without rings round the eye.
    let far = smoothstep(12000.0, 60000.0, h);
    if (far > 0.0) {
        let field_wet = water_wet(rel);
        if (field_wet.y > 0.0) {
            let wet = field_wet.x;
            let width = max(0.5, min(300.0, 0.07 * z / F.focal));
            share = mix(share, smoothstep(-width, width, wet), far);
            path = mix(path, max(0.0, wet), far);
        }
    }
    if (share <= 0.0) {
        var exposed = bed.rgb;
        if (scale > 0.0 && sea.damp > 0.0) {
            let p = rel + path * view;
            let high = above_sea(p, vertical);
            let wet = sea.damp * wetness(p, high, scale);
            exposed = bed.rgb * (1.0 - wet * vec3f(0.37, 0.34, 0.29));
        }
        return vec4f(mix(exposed, damp_bed, pool.weight), bed.w);
    }
    path = max(path, 0.0);

    share *= mix(1.0, pool.cover, pool.weight);
    let up = normalize(rel - F.middle);
    let mu = clamp(-dot(view, up), 0.0, 1.0);
    let footprint = distance / (F.focal * sqrt(max(mu, 0.015)));
    // Project the length of a pixel along the water. Its width stays small
    // at the horizon, but the far end can be many metres beyond the near end.
    // At a grazing angle the closest crest can change between frames.
    // Anchor the wind to the mean surface as those crests become unresolved.
    let flat_at = select(distance, mean_distance, mean_distance > 0.0);
    let long_side = flat_at / (F.focal * max(mu, 0.001));
    let far_water = sea.offshore * min(1.0, sea.waves)
                  * smoothstep(35.0, 105.0, flat_at) * (1.0 - smoothstep(0.11, 0.23, mu))
                  * smoothstep(0.34, 1.60, long_side);
    let spread = mix(footprint, max(footprint, long_side * 0.39), far_water);
    var slope = riffles(rel, spread);
    if (old > 0.0) { slope += slopes(view * mix(distance, flat_at, far_water), up, spread) * vec4f(vec3f(old), old * old); }
    let open_ = open_water(rel, up, view, long_side, flat_at / F.focal, share_open);
    if (pw > 0.0) { slope *= mix(vec4f(1),vec4f(0.28,0.28,0.28,0.0784),pw); }
    let front = breaker(rel, up, scale);
    var wave = Surface(vec3f(0.0), 0.0, vec3f(0.0), 0.0);
    if (scale > 0.0 || sea.feedback>0.0) { wave = surface(rel, up, scale, front); }
    if (far_water > 0.0) {
        // A patch of wind bends neighbouring crests together.
        let bend = slope.xyz * min(16.0, 0.5 * long_side + 8.0);
        let filtered = offshore(view * flat_at + bend, up, view, long_side, flat_at / F.focal);
        wave.gradient = mix(wave.gradient, filtered * old, far_water);
    }
    var swell = vec4f(0.0);
    if (old > 0.0) { swell = long_swell(view, up, flat_at, mu, long_side, slope.xyz) * old; }
    slope += vec4f(open_.slope, 0.0);
    wave.gradient += mix(swell.xyz, pool.slope, pw);
    let n = wave_normal(rel, up, scale, wave, slope.xyz, front.tilt);
    let mirror = reflect(view, n);
    let cosine = clamp(-dot(n, view), 0.0, 1.0);
    var tilt = faces(max(0.00048, 0.00048 + 0.38 * slope.w + 0.004 * sea.swell * sea.swell * (1.0 - visible * visible)), long_side);
    let there = share_open * share_open;
    tilt = Faces(mix(tilt.spread, max(0.0004, 0.5 * open_.rough), there), mix(tilt.hidden, sea.rough * open_.hidden, there));
    let fresnel = mirrors(cosine, tilt);
    let skyward = mirrored_way(mirror, up, cosine, tilt);
    let sun_mu = dot(F.sun, up);
    let sunward = normalize(F.sun - up * sun_mu + up * 1e-5);
    let table = inset(vec2f((sun_mu + 0.3) / 1.3, 0.0), vec2f(128.0, 16.0));
    let horizon = textureSampleLevel(whole, level_, table, 0, 0.0).rgb + NIGHT;
    let zenith = textureSampleLevel(whole, level_, table, 1, 0.0).rgb;
    let side = textureSampleLevel(whole, level_, table, 2, 0.0).rgb;
    let sky_light = cloud_mirrored(rel, skyward, 3.4 * sqrt(tilt.spread), up, sun_mu, horizon + 0.55 * zenith,
                                   max(vec3f(0.0), horizon + zenith * max(dot(skyward, up), 0.0) + side * dot(skyward, sunward)));
    var reflected = sky_light;
    let soft = max(far_water, there);       // one ray to a facet cut the wooded shore into slivers
    if (soft < 1.0) { reflected = bank(rel, mirror, up, sky_light, mix(wave.height,above_sea(rel,vertical),pw), distance); }
    if (soft > 0.0) {
        reflected = mix(reflected, distant_bank(view, mirror, up, sky_light, distance), soft);
    }
    var sun = SUN_POWER * sun_through(0.0, sun_mu);
    if (sun.x > 0.0 && (F.flags & NO_SHADOWS) == 0u) {
        sun *= sun_free(rel, up, max(0.02, z / F.focal), 4u);
    }
    sun *= cloud_free(rel);
    let rough2 = 2.0 * tilt.spread;
    let off = 1.0 - clamp(dot(mirror, F.sun), -1.0, 1.0);
    reflected += sea.glint * sun * exp(-0.5 * off / rough2) / (16.0 * PI * rough2);

    let light = max(horizon + 0.55 * zenith, vec3f(0.0)) + sun * max(sun_mu, 0.0) / PI;
    // Light through the back of a thin crest. Let the sun charts dim it in the lee of a rock.
    let vs = clamp(dot(view, F.sun), 0.0, 1.0);
    let vs2 = vs * vs;
    let through_crest = smoothstep(0.045, 0.38, wave.height + 0.5 * open_.height) * (vs2 * vs2);
    let deep = sea.tint * (light + 0.55 * through_crest * sun);

    let screen_uv = at / size;
    let fog = sea_fog(screen_uv, distance, view, vertical);
    var drift = vec2f(0.0);
    let need_kelp = sea.kelp > 0.0 && distance < 155.0;
    let shallow_bed = far == 0.0 && path < 80.0 * sea.clarity;
    if (sea.refraction != 0.0 && (shallow_bed || need_kelp)) {
        let tilt = slope.xyz + wave.gradient;
        drift = vec2f(dot(tilt, F.right), -dot(tilt, F.up));
    }
    var colour = bed.rgb;
    if (shallow_bed) {
        // Only take a refracted neighbour if it too is below the surface and at a similar depth.
        if (sea.refraction != 0.0) {
            let offset = sea.refraction * drift * min(70.0, 0.32 * F.focal * min(path, 5.0) / z);
            let q = clamp(vec2i(at + offset), vec2i(0), vec2i(size) - 1);
            if (any(q != vec2i(at))) {
                let other = textureLoad(ground, q, 0);
                if (abs(abs(other.w) - bed.w) < 0.06 * bed.w) {
                    let ray = ray_of(vec2f(q) + 0.5);
                    let p = ray * (F.deep / abs(other.w));
                    let high = above_sea(p, vertical);
                    // A neighbour can sit in a trough even while our ray sees the crest.
                    if (select(high < -sea.peak || (high < sea.peak && high < elevation(p, scale)),dot(p-rel,up)<0.0,pw>0.5)) {
                        colour = other.rgb;
                    }
                }
            }
        }
        let sun_caustic = smoothstep(0.0, 0.28, sun_mu) * smoothstep(0.0, 0.5, sun.y);
        if (sun_caustic > 0.0 && sea.caustics > 0.0 && sea.waves > 0.0 && footprint < 0.18) {
            let bed_point = rel + view * path;
            let depth = mix(max(0.0, wave.height - above_sea(bed_point, vertical)),path*mu,pw);
            let focus = caustic(bed_point, vertical, -refract(-F.sun, vertical, 0.75), depth, footprint);
            colour *= mix(1.0, focus, sun_caustic);
        }
        let behind = mist(screen_uv, distance + path);
        colour = max(vec3f(0.0), colour - behind.light) / max(behind.left, vec3f(0.001));
    }
    // The displacement fades at grazing angles. Foam still follows the full swell.
    var white = front;
    if (visible < 1.0 && sea.surf > 0.0 && sea.breakers > 0.0 && sea.swell > 0.0 && sea.foam > 0.0 && spread < 1.1 && distance <= 80.0) {
        white = breaker(rel, up, sea.swell);
    }
    let thickness = path * max(mu, 0.08);
    var foam = max(swell.w, froth(rel, up, wave, thickness, spread, white) * old);
    foam = max(foam, open_foam(rel, open_, spread));
    if (sea.stream>0.0 && thickness<0.68 && spread<0.18) {
        let stream = downstream(rel);
        let shoal = length(stream)*smoothstep(0.02,0.12,thickness)*(1.0-smoothstep(0.13,0.68,thickness));
        foam = max(foam,whitewater(rel,0.43*stream,0.65*shoal,footprint));
    }
    if (pw > 0.0) {
        let open = foam;
        let drift=0.12*pool.slope+0.29*wave.drift+0.06*pool.foam*approach(up);
        let impact=scattered(rel).w*smoothstep(0.01,0.14,thickness)*(1.0-smoothstep(0.14,0.42,above_sea(rel,vertical)));
        let air=pool.foam*1.35+impact*0.78;
        let pool_foam=whitewater(rel,drift,air,footprint);
        foam = mix(open,max(pool_foam,sea.foam*wake_at(rel).z),pw);
    }
    // Bubbles carried by the current remain under a receding crest.
    // The fine bank solver owns its own air and the thin wet edge.
    var aeration = 0.0;
    if (sea.volume.w > 0.0 && sea.bubbles > 0.0 && distance < 60.0 && thickness > 0.0 && pw < 1.0) {
        let wet = min(2.0, min(thickness, path));
        let sample_at = rel - up * (0.32 * wet);
        aeration = (1.0 - pw) * sea.bubbles * air_in_water(sample_at, up) * smoothstep(0.0, 0.5, wet);
        let density = aeration * 0.78;
        if (density >= 0.006 && sea.foam > 0.0 && foam < 0.94) {
            foam = max(foam, whitewater(rel, wave.drift, density, footprint));
        }
    }
    let soaked = colour * (1.0 - sea.damp * mix(smoothstep(0.0, 0.3, scale),1.0,pw) * vec3f(0.37, 0.34, 0.29));
    // Measure water over the visible splat itself. A thin film at contact
    // becomes wet rock continuously. Turbulent wash clouds the bed beyond it.
    let contact = smoothstep(0.0, min(0.08, 0.012 + footprint), thickness);
    let stirred = sea.silt * scale * (0.08 + 0.72 * white.back.w + 0.19 * abs(white.back.y))
                * (1.0 - smoothstep(0.35, 3.6, thickness));
    // Suspended grains scatter light into a freshly flooded hollow.
    // The lip shades the bed even when the surface still sees the sky.
    let wash = mix(light * vec3f(0.079, 0.15, 0.155),
                   (horizon+zenith+light*0.26)*vec3f(0.30,0.52,0.46),pw);
    let loss = water_loss();
    var transmitted = through_wash(soaked, path, deep, wash, mix(stirred,sea.silt*(0.34+0.9*pool.foam+2.9*smoothstep(0.0,0.5,above_sea(rel,vertical))),pw), loss);
    if (aeration > 0.0) {
        transmitted = mix(transmitted, light * vec3f(0.16,0.32,0.34), 1.0 - exp(-0.65 * aeration));
    }
    // Only the transmitted part sees leaves. Refract before adding
    // reflections, white water, spray or the film on the camera port.
    if (need_kelp) {
        let leaf_uv = select(screen_uv, (at + drift * sea.refraction * min(30.0, 0.18 * F.focal * min(path, 2.5) / z)) / size, sea.refraction != 0.0);
        let plant = leaves(leaf_uv);
        let wet = (plant.z - z) * distance / z;
        if (plant.w > 0.0 && wet > 0.0 && wet < path) {
            let leaf = blade_light(plant, light);
            let through = through_wash(leaf, wet, deep, wash, stirred, loss);
            transmitted = mix(transmitted, through, plant.w * smoothstep(0.0, 0.14, wet));
        }
    }
    // The curved wet edge catches a sliver of sky. Fade over the
    // first few millimetres of the bed to avoid a hard dark outline.
    let lip = 0.16*pool.lip*exp(-thickness*75.0);
    reflected = mix(reflected,sky_light,lip*4.0);
    let clear = mix(soaked, mix(transmitted, reflected, min(1.0,fresnel+lip)), contact);
    let water = mix(clear, mix(light*vec3f(0.51,0.66,0.69),light*vec3f(0.88,0.94,0.96),foam), min(1.0,foam)*contact);
    let base_wet = sea.damp * mix(smoothstep(0.0, 0.3, scale), pool.wet, pool.weight);
    let under_bed = bed.rgb * (1.0 - base_wet * vec3f(0.37, 0.34, 0.29));
    let rgb = mix(under_bed, fog.light + fog.left * water, share);
    // A stone visible through water carries its own history. For deep water use the interface.
    // A negative sign asks the gather to respond quickly to moving highlights.
    let depth = select(min(F.deep / z, 60000.0), bed.w, loss.b * path < -log(0.2) && bed.w > 0.0);
    let moving = (sea.moving != 0u && (foam > 0.03 || fresnel > 0.08 || off < 8.0 * rough2))
              || (pw > 0.05 && pool.foam>0.01) || (sea.feedback>0.0 && abs(wake_at(rel).y)>0.008);
    return vec4f(rgb, select(depth, -depth, moving));
}

fn liquid_overlay(id: vec2u, view: vec3f, vertical: vec3f, shown: vec4f, raw_w: f32) -> vec4f {
    var rgb = shown.rgb;
    var depth = select(shown.w, -abs(shown.w), raw_w < 0.0);
    let high_fade = 1.0 - smoothstep(10.0, 22.0, sea.height);
    if (sea.pools!=0u && sea.spray>0.0 && sea.height>0.0 && high_fade>0.0) {
        let film=textureLoad(liquid,id,0);
        if (film.z>0.004 && film.w*F.deep>=abs(depth)*film.z*0.996) {
            // Light the combined film, so a dense stream has one
            // highlight across its rim and no rows of white dots.
            let gradient=film.xy/film.z;
            let normal=normalize(-view+(F.right*gradient.x-F.up*gradient.y)*1.76);
            let sky=clamp(0.5+0.5*dot(reflect(view,normal),vertical),0.0,1.0);
            let edge=clamp(dot(gradient,gradient),0.0,1.0);
            let light=smoothstep(-0.05,0.6,dot(F.sun,vertical));
            let glint=pow(clamp(dot(reflect(view,normal),F.sun),0.0,1.0),64.0);
            let bubbles=smoothstep(1.2,5.2,film.z)*min(1.0,sea.foam);
            let wet=mix(vec3f(0.025,0.055,0.066),vec3f(0.19,0.29,0.38),sky);
            let tint=mix(wet,vec3f(0.52,0.59,0.61),0.72*bubbles)+glint*1.2;
            let away=film.z/max(film.w,1e-6);
            let near_film=high_fade*(1.0-smoothstep(18.0,42.0,away));
            let opacity=near_film*clamp(sea.spray*(0.23+0.38*edge+0.38*bubbles)*(1.0-exp(-1.8*film.z)),0.0,0.86);
            rgb=mix(rgb,tint*(0.015+light),opacity);
            if (opacity>0.1) { depth=-abs(depth); }
        }
    }
    return vec4f(rgb, depth);
}

// Pass 1 of the split above-water path (sea.height > peak + port + 0.025, h < 12 km, F.high <= 30 km):
// intersect the surface and shade exposed/dry pixels directly; store (distance, mean_distance) in offsets.
@compute @workgroup_size(8, 8)
fn trace(@builtin(global_invocation_id) id: vec3u) {
    let size = vec2f(F.width, F.height);
    let at = vec2f(id.xy) + 0.5;
    if (any(at >= size)) { return; }
    let raw = textureLoad(ground, id.xy, 0);
    let bed = vec4f(raw.rgb, abs(raw.w));
    let view = normalize(ray_of(at));
    let vertical = normalize(-F.middle);
    let h = sea.height;
    let pool = pool_crossing(view, bed);
    let damp_bed = bed.rgb * (1.0 - sea.damp * pool.wet * vec3f(0.37, 0.34, 0.29));
    if (pool.weight >= 1.0 && pool.distance == 0.0) {
        textureStore(water_hit_out, id.xy, vec4u(0u));
        textureStore(result, id.xy, liquid_overlay(id.xy, view, vertical, vec4f(damp_bed, bed.w), raw.w));
        return;
    }
    let dry_bed = vec4f(mix(bed.rgb, damp_bed, pool.weight), bed.w);
    let crossing_ = mean_water(vertical,view);
    if (crossing_.x>=1e9) {
        textureStore(water_hit_out, id.xy, vec4u(0u));
        textureStore(result, id.xy, liquid_overlay(id.xy, view, vertical, dry_bed, raw.w));
        return;
    }
    let mean = crossing_.x;
    let down = crossing_.y;
    let visible = (1.0 - smoothstep(160.0, 420.0, mean)) * smoothstep(0.004, 0.045, down);
    let width = mean / F.focal;
    let open_ = open_share(view * mean, width / sqrt(max(down, 0.015)));
    let swell_scale = visible * sea.swell * sqrt(1.0 - open_);
    var mean_distance = mean;
    var distance = mean;
    let forward = dot(view, F.ahead);
    if (swell_scale > 0.0 || sea.feedback > 0.0 || open_ > 0.0) {
        let reach = visible * (sea.peak + sqrt(open_) * open.peak) / down;
        if (pool.distance <= 0.0 && bed.w * ((mean - reach - 0.05 / max(down, 0.02)) * forward) >= F.deep) {
            textureStore(water_hit_out, id.xy, vec4u(0u));
            textureStore(result, id.xy, liquid_overlay(id.xy, view, vertical, dry_bed, raw.w));
            return;
        }
        var hi_limit = reach;
        if (FAST_HILIMIT && pool.distance <= 0.0 && bed.w > 0.0 && forward > 0.0) {
            hi_limit = min(reach, F.deep / (bed.w * forward) - mean);
        }
        if (open_ > 0.0) { if (visible > 0.0) { distance += open_crossing(view * mean, view, down, swell_scale, visible * sqrt(open_), hi_limit, width); } }
        else { distance += crossing(view * mean, view, down, swell_scale, reach, hi_limit); }
    }
    let trapped = pool.distance > 0.0;
    let pw = pool.surface;
    if (pool.weight > 0.0 && (trapped || bed.w > 0.0)) {
        let bed_dist = F.deep / (max(bed.w, 1e-20) * forward);
        let target_dist = select(bed_dist, pool.distance, trapped);
        distance = mix(distance, target_dist, pool.weight);
        mean_distance = mix(mean_distance, distance, pw);
    }
    let scale = swell_scale * (1.0 - pw);
    let rel = view * distance;
    let z = dot(rel, F.ahead);
    let path = (F.deep / max(bed.w, 1e-20) - z) * (distance / z);
    if (path <= 0.0) {
        var exposed = bed.rgb;
        if (scale > 0.0 && sea.damp > 0.0) {
            let p = rel + path * view;
            let high = above_sea(p, vertical);
            let wet = sea.damp * wetness(p, high, scale);
            exposed = bed.rgb * (1.0 - wet * vec3f(0.37, 0.34, 0.29));
        }
        let shown_dry = vec4f(mix(exposed, damp_bed, pool.weight), bed.w);
        textureStore(water_hit_out, id.xy, vec4u(0u));
        textureStore(result, id.xy, liquid_overlay(id.xy, view, vertical, shown_dry, raw.w));
        return;
    }
    textureStore(water_hit_out, id.xy, vec4u(bitcast<u32>(distance), bitcast<u32>(mean_distance), 0u, 0u));
}

// Optional Pass 2 of a 3-pass split: evaluate sun_free() alone in a low-register kernel.
@compute @workgroup_size(8, 8)
fn sun_pass(@builtin(global_invocation_id) id: vec3u) {
    let size = vec2f(F.width, F.height);
    let at = vec2f(id.xy) + 0.5;
    if (any(at >= size)) { return; }
    let hit = textureLoad(water_hit_in, id.xy, 0);
    if (hit.x == 0u) { return; }
    let distance = bitcast<f32>(hit.x);
    let view = normalize(ray_of(at));
    let rel = view * distance;
    let up = normalize(rel - F.middle);
    let z = dot(rel, F.ahead);
    let sun_mu = dot(F.sun, up);
    var free = 1.0;
    if ((F.flags & NO_SHADOWS) == 0u && sun_through(0.0, sun_mu).x > 0.0) {
        free = sun_free(rel, up, max(0.02, z / F.focal), 4u);
    }
    if (free > 0.0) { free *= cloud_free(rel); }
    textureStore(water_sun_out, id.xy, vec4f(free, 0.0, 0.0, 0.0));
}

// Optional Pass 3 of a 4-pass split: evaluate caustics alone on shallow wet pixels.
@compute @workgroup_size(8, 8)
fn caustic_pass(@builtin(global_invocation_id) id: vec3u) {
    let size = vec2f(F.width, F.height);
    let at = vec2f(id.xy) + 0.5;
    if (any(at >= size)) { return; }
    let hit = textureLoad(water_hit_in, id.xy, 0);
    if (hit.x == 0u) { return; }
    if (sea.caustics <= 0.0 || sea.waves <= 0.0) {
        textureStore(water_caustic_out, id.xy, vec4f(1.0, 0.0, 0.0, 0.0));
        return;
    }
    let distance = bitcast<f32>(hit.x);
    let raw = textureLoad(ground, id.xy, 0);
    let bed = vec4f(raw.rgb, abs(raw.w));
    let view = normalize(ray_of(at));
    let rel = view * distance;
    let z = dot(rel, F.ahead);
    let path = max(0.0, (F.deep / max(bed.w, 1e-20) - z) * (distance / z));
    if (path >= 80.0 * sea.clarity) {
        textureStore(water_caustic_out, id.xy, vec4f(1.0, 0.0, 0.0, 0.0));
        return;
    }
    let up = normalize(rel - F.middle);
    let mu = clamp(-dot(view, up), 0.0, 1.0);
    let footprint = distance / (F.focal * sqrt(max(mu, 0.015)));
    if (footprint >= 0.18) {
        textureStore(water_caustic_out, id.xy, vec4f(1.0, 0.0, 0.0, 0.0));
        return;
    }
    let sun_mu = dot(F.sun, up);
    let sun_y = SUN_POWER.y * sun_through(0.0, sun_mu).y * textureLoad(water_sun_in, id.xy, 0).x;
    let sun_caustic = smoothstep(0.0, 0.28, sun_mu) * smoothstep(0.0, 0.5, sun_y);
    if (sun_caustic <= 0.0) {
        textureStore(water_caustic_out, id.xy, vec4f(1.0, 0.0, 0.0, 0.0));
        return;
    }
    let vertical = normalize(-F.middle);
    let pool_w = select(0.0, pool_crossing(view, bed).surface, sea.pools != 0u);
    let bed_point = rel + view * path;
    let depth = mix(max(0.0, above_sea(rel, vertical) - above_sea(bed_point, vertical)), path * mu, pool_w);
    let focus = caustic(bed_point, vertical, -refract(-F.sun, vertical, 0.75), depth, footprint);
    textureStore(water_caustic_out, id.xy, vec4f(mix(1.0, focus, sun_caustic), 0.0, 0.0, 0.0));
}

// Pass 4 of the split above-water path: shade wet pixels using the precomputed hit, sun and caustic maps.
@compute @workgroup_size(8, 8)
fn shade_split(@builtin(global_invocation_id) id: vec3u) {
    let size = vec2f(F.width, F.height);
    let at = vec2f(id.xy) + 0.5;
    if (any(at >= size)) { return; }
    let hit = textureLoad(water_hit_in, id.xy, 0);
    if (hit.x == 0u) { return; }
    let sun_factor = textureLoad(water_sun_in, id.xy, 0).x;
    let caustic_factor = textureLoad(water_caustic_in, id.xy, 0).x;
    let distance = bitcast<f32>(hit.x);
    let mean_distance = bitcast<f32>(hit.y);
    let raw = textureLoad(ground, id.xy, 0);
    let bed = vec4f(raw.rgb, abs(raw.w));
    let view = normalize(ray_of(at));
    let vertical = normalize(-F.middle);
    let h = sea.height;
    let pool = pool_crossing(view, bed);
    let pw = pool.surface;
    let crossing_ = mean_water(vertical,view);
    let mean = crossing_.x;
    let down = crossing_.y;
    let visible = (1.0 - smoothstep(160.0, 420.0, mean)) * smoothstep(0.004, 0.045, down);
    let share_open = sqrt(open_share(view * mean, mean / F.focal / sqrt(max(down, 0.015))));
    let old = sqrt(max(0.0, 1.0 - share_open * share_open));
    let scale = visible * sea.swell * old * (1.0 - pw);
    let rel = view * distance;
    let z = dot(rel, F.ahead);
    let path = max(0.0, (F.deep / max(bed.w, 1e-20) - z) * (distance / z));
    let share = mix(1.0, pool.cover, pool.weight);
    let up = normalize(rel - F.middle);
    let mu = clamp(-dot(view, up), 0.0, 1.0);
    let footprint = distance / (F.focal * sqrt(max(mu, 0.015)));
    let flat_at = select(distance, mean_distance, mean_distance > 0.0);
    let long_side = flat_at / (F.focal * max(mu, 0.001));
    let far_water = sea.offshore * min(1.0, sea.waves)
                  * smoothstep(35.0, 105.0, flat_at) * (1.0 - smoothstep(0.11, 0.23, mu))
                  * smoothstep(0.34, 1.60, long_side);
    let spread = mix(footprint, max(footprint, long_side * 0.39), far_water);
    var slope = riffles(rel, spread);
    if (old > 0.0) { slope += slopes(view * mix(distance, flat_at, far_water), up, spread) * vec4f(vec3f(old), old * old); }
    let open_ = open_water(rel, up, view, long_side, flat_at / F.focal, share_open);
    if (pw > 0.0) { slope *= mix(vec4f(1), vec4f(0.28, 0.28, 0.28, 0.0784), pw); }
    let front = breaker(rel, up, scale);
    var wave = Surface(vec3f(0.0), 0.0, vec3f(0.0), 0.0);
    if (scale > 0.0 || sea.feedback > 0.0) { wave = surface(rel, up, scale, front); }
    if (far_water > 0.0) {
        let bend = slope.xyz * min(16.0, 0.5 * long_side + 8.0);
        let filtered = offshore(view * flat_at + bend, up, view, long_side, flat_at / F.focal);
        wave.gradient = mix(wave.gradient, filtered * old, far_water);
    }
    var swell = vec4f(0.0);
    if (old > 0.0) { swell = long_swell(view, up, flat_at, mu, long_side, slope.xyz) * old; }
    slope += vec4f(open_.slope, 0.0);
    wave.gradient += mix(swell.xyz, pool.slope, pw);
    let n = wave_normal(rel, up, scale, wave, slope.xyz, front.tilt);
    let mirror = reflect(view, n);
    let cosine = clamp(-dot(n, view), 0.0, 1.0);
    var tilt = faces(max(0.00048, 0.00048 + 0.38 * slope.w + 0.004 * sea.swell * sea.swell * (1.0 - visible * visible)), long_side);
    let there = share_open * share_open;
    tilt = Faces(mix(tilt.spread, max(0.0004, 0.5 * open_.rough), there), mix(tilt.hidden, sea.rough * open_.hidden, there));
    let fresnel = mirrors(cosine, tilt);
    let skyward = mirrored_way(mirror, up, cosine, tilt);
    let sun_mu = dot(F.sun, up);
    let sunward = normalize(F.sun - up * sun_mu + up * 1e-5);
    let table = inset(vec2f((sun_mu + 0.3) / 1.3, 0.0), vec2f(128.0, 16.0));
    let horizon = textureSampleLevel(whole, level_, table, 0, 0.0).rgb + NIGHT;
    let zenith = textureSampleLevel(whole, level_, table, 1, 0.0).rgb;
    let side = textureSampleLevel(whole, level_, table, 2, 0.0).rgb;
    let sky_light = cloud_mirrored(rel, skyward, 3.4 * sqrt(tilt.spread), up, sun_mu, horizon + 0.55 * zenith,
                                   max(vec3f(0.0), horizon + zenith * max(dot(skyward, up), 0.0) + side * dot(skyward, sunward)));
    var reflected = sky_light;
    let soft = max(far_water, there);       // one ray to a facet cut the wooded shore into slivers
    if (soft < 1.0) { reflected = bank(rel, mirror, up, sky_light, mix(wave.height, above_sea(rel, vertical), pw), distance); }
    if (soft > 0.0) {
        reflected = mix(reflected, distant_bank(view, mirror, up, sky_light, distance), soft);
    }
    let sun = SUN_POWER * sun_through(0.0, sun_mu) * sun_factor;
    let rough2 = 2.0 * tilt.spread;
    let off = 1.0 - clamp(dot(mirror, F.sun), -1.0, 1.0);
    reflected += sea.glint * sun * exp(-0.5 * off / rough2) / (16.0 * PI * rough2);

    let light = max(horizon + 0.55 * zenith, vec3f(0.0)) + sun * max(sun_mu, 0.0) / PI;
    let vs = clamp(dot(view, F.sun), 0.0, 1.0);
    let vs2 = vs * vs;
    let through_crest = smoothstep(0.045, 0.38, wave.height + 0.5 * open_.height) * (vs2 * vs2);
    let deep = sea.tint * (light + 0.55 * through_crest * sun);

    let screen_uv = at / size;
    // Below 30 km sea_fog is mist alone, and this pass already binds all sixteen pictures.
    let fog = mist(screen_uv, distance);
    var drift = vec2f(0.0);
    let need_kelp = sea.kelp > 0.0 && distance < 155.0;
    let shallow_bed = path < 80.0 * sea.clarity;
    if (sea.refraction != 0.0 && (shallow_bed || need_kelp)) {
        let tilt = slope.xyz + wave.gradient;
        drift = vec2f(dot(tilt, F.right), -dot(tilt, F.up));
    }
    var colour = bed.rgb;
    if (shallow_bed) {
        if (sea.refraction != 0.0) {
            let offset = sea.refraction * drift * min(70.0, 0.32 * F.focal * min(path, 5.0) / z);
            let q = clamp(vec2i(at + offset), vec2i(0), vec2i(size) - 1);
            if (any(q != vec2i(at))) {
                let other = textureLoad(ground, q, 0);
                if (abs(abs(other.w) - bed.w) < 0.06 * bed.w) {
                    let ray = ray_of(vec2f(q) + 0.5);
                    let p = ray * (F.deep / abs(other.w));
                    let high = above_sea(p, vertical);
                    if (select(high < -sea.peak || (high < sea.peak && high < elevation(p, scale)), dot(p - rel, up) < 0.0, pw > 0.5)) {
                        colour = other.rgb;
                    }
                }
            }
        }
        colour *= caustic_factor;
        let behind = mist(screen_uv, distance + path);
        colour = max(vec3f(0.0), colour - behind.light) / max(behind.left, vec3f(0.001));
    }
    var white = front;
    if (visible < 1.0 && sea.surf > 0.0 && sea.breakers > 0.0 && sea.swell > 0.0 && sea.foam > 0.0 && spread < 1.1 && distance <= 80.0) {
        white = breaker(rel, up, sea.swell);
    }
    let thickness = path * max(mu, 0.08);
    var foam = max(swell.w, froth(rel, up, wave, thickness, spread, white) * old);
    foam = max(foam, open_foam(rel, open_, spread));
    if (sea.stream>0.0 && thickness<0.68 && spread<0.18) {
        let stream = downstream(rel);
        let shoal = length(stream)*smoothstep(0.02,0.12,thickness)*(1.0-smoothstep(0.13,0.68,thickness));
        foam = max(foam,whitewater(rel,0.43*stream,0.65*shoal,footprint));
    }
    if (pw > 0.0) {
        let open = foam;
        let drift_ = 0.12 * pool.slope + 0.29 * wave.drift + 0.06 * pool.foam * approach(up);
        let impact = scattered(rel).w * smoothstep(0.01, 0.14, thickness) * (1.0 - smoothstep(0.14, 0.42, above_sea(rel, vertical)));
        let air = pool.foam * 1.35 + impact * 0.78;
        let pool_foam = whitewater(rel, drift_, air, footprint);
        foam = mix(open, max(pool_foam, sea.foam * wake_at(rel).z), pw);
    }
    var aeration = 0.0;
    if (sea.volume.w > 0.0 && sea.bubbles > 0.0 && distance < 60.0 && thickness > 0.0 && pw < 1.0) {
        let wet = min(2.0, min(thickness, path));
        let sample_at = rel - up * (0.32 * wet);
        aeration = (1.0 - pw) * sea.bubbles * air_in_water(sample_at, up) * smoothstep(0.0, 0.5, wet);
        let density = aeration * 0.78;
        if (density >= 0.006 && sea.foam > 0.0 && foam < 0.94) {
            foam = max(foam, whitewater(rel, wave.drift, density, footprint));
        }
    }
    let soaked = colour * (1.0 - sea.damp * mix(smoothstep(0.0, 0.3, scale), 1.0, pw) * vec3f(0.37, 0.34, 0.29));
    let contact = smoothstep(0.0, min(0.08, 0.012 + footprint), thickness);
    let stirred = sea.silt * scale * (0.08 + 0.72 * white.back.w + 0.19 * abs(white.back.y))
                * (1.0 - smoothstep(0.35, 3.6, thickness));
    let wash = mix(light * vec3f(0.079, 0.15, 0.155),
                   (horizon + zenith + light * 0.26) * vec3f(0.30, 0.52, 0.46), pw);
    let loss = water_loss();
    var transmitted = through_wash(soaked, path, deep, wash, mix(stirred, sea.silt * (0.34 + 0.9 * pool.foam + 2.9 * smoothstep(0.0, 0.5, above_sea(rel, vertical))), pw), loss);
    if (aeration > 0.0) {
        transmitted = mix(transmitted, light * vec3f(0.16, 0.32, 0.34), 1.0 - exp(-0.65 * aeration));
    }
    if (need_kelp) {
        let leaf_uv = select(screen_uv, (at + drift * sea.refraction * min(30.0, 0.18 * F.focal * min(path, 2.5) / z)) / size, sea.refraction != 0.0);
        let plant = leaves(leaf_uv);
        let wet = (plant.z - z) * distance / z;
        if (plant.w > 0.0 && wet > 0.0 && wet < path) {
            let leaf = blade_light(plant, light);
            let through = through_wash(leaf, wet, deep, wash, stirred, loss);
            transmitted = mix(transmitted, through, plant.w * smoothstep(0.0, 0.14, wet));
        }
    }
    let lip = 0.16 * pool.lip * exp(-thickness * 75.0);
    reflected = mix(reflected, sky_light, lip * 4.0);
    let clear = mix(soaked, mix(transmitted, reflected, min(1.0, fresnel + lip)), contact);
    let water = mix(clear, mix(light * vec3f(0.51, 0.66, 0.69), light * vec3f(0.88, 0.94, 0.96), foam), min(1.0, foam) * contact);
    let base_wet = sea.damp * mix(smoothstep(0.0, 0.3, scale), pool.wet, pool.weight);
    let under_bed = bed.rgb * (1.0 - base_wet * vec3f(0.37, 0.34, 0.29));
    let rgb = mix(under_bed, fog.light + fog.left * water, share);
    let depth = select(min(F.deep / z, 60000.0), bed.w, loss.b * path < -log(0.2) && bed.w > 0.0);
    let moving = (sea.moving != 0u && (foam > 0.03 || fresnel > 0.08 || off < 8.0 * rough2))
              || (pw > 0.05 && pool.foam > 0.01) || (sea.feedback > 0.0 && abs(wake_at(rel).y) > 0.008);
    let shown = vec4f(rgb, select(depth, -depth, moving));
    textureStore(result, id.xy, liquid_overlay(id.xy, view, vertical, shown, raw.w));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let size = vec2f(F.width, F.height);
    let at = vec2f(id.xy) + 0.5;
    if (any(at >= size)) { return; }
    // Moving cloth marks depth negative for the upscaler. Use its
    // magnitude for visibility, then carry the sign through the water.
    let raw = textureLoad(ground, id.xy, 0);
    let bed = vec4f(raw.rgb,abs(raw.w));
    let view = normalize(ray_of(at));
    let vertical = normalize(-F.middle);
    var port: Port;
    if (sea.height <= sea.peak + sea.port + 0.025) {
        let rock = F.deep / max(1e-12, bed.w * dot(view, F.ahead));
        port = on_lens(view, vertical, rock);
        if (all(id.xy < textureDimensions(water_hit_out))) {
            textureStore(water_hit_out, id.xy, vec4u(select(0u, 1u, port.gap < 0.0), 0u, 0u, 0u));
        }
    }
    let colour = sea_colour(at, view, vertical, bed, port);
    let shown = meniscus(port, view, vertical, at, colour);
    textureStore(result, id.xy, liquid_overlay(id.xy, view, vertical, shown, raw.w));
}
