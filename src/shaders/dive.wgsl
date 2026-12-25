// WHY: a moving wave can cross the lens even with a stationary eye. Near the surface
// start on each lens point's side of the actual wave and find the first change of medium.
// A ray below water can reach the bed without ever meeting the surface.

fn relief(port: Port, distance: f32) -> f32 {
    return port.ripple * (1.0 - smoothstep(0.0, 0.12, distance - port.start));
}

// First interface, in metres from the eye. Skip the part below all possible troughs.
// The tiny steps by the eye also catch the side of a wave above the geometric horizon.
fn waterline(view: vec3f, up: vec3f, port: Port, limit: f32) -> f32 {
    let gap = port.gap;
    let y = dot(view, up-sea.grade);
    let side = select(-1.0, 1.0, gap >= 0.0);
    let toward = -side * y;
    let start = side * sea.height - sea.peak;
    if (start > 0.0 && toward <= 0.0) { return 1e9; }
    var lo = max(port.start, start / max(0.00001, toward) - 0.02);
    if (lo > 250.0 || lo >= limit) { return 1e9; }
    let ray = wave_ray(vec3f(0.0), view, sea.swell, lo, limit);
    var a = abs(gap);
    if (lo > port.start) { a = side * (above_sea(lo * view, up) - ray_elevation(ray, lo)); }
    let folding = sea.breakers * sea.surf > 0.0;
    for (var i = 0; i < 64; i++) {
        let step = clamp(0.035 + lo * 0.11 + a * 0.64, 0.035, 0.62 + 0.015 * lo);
        let lip = folding && lo < 37.0 && abs(sea.height + y * lo - 0.17 * sea.swell) < 0.20 * sea.swell;
        let hi = lo + select(step, min(step, 0.10 / max(0.28, abs(y))), lip);
        let h = above_sea(hi * view, up);
        if (toward <= 0.0 && side * h > sea.peak) { break; }
        var b = side * (h - ray_elevation(ray, hi) - relief(port, hi));
        if (b <= 0.0) {
            var end = hi;
            for (var j = 0; j < 4; j++) {
                let t = mix(lo, end, clamp(a / max(a - b, 1e-8), 0.08, 0.92));
                let f = side * (above_sea(t * view, up) - ray_elevation(ray, t) - relief(port, t));
                if (f > 0.0) { lo = t; a = f; }
                else { end = t; b = f; }
            }
            return max(0.001, mix(lo, end, clamp(a / max(a - b, 1e-8), 0.0, 1.0)));
        }
        a = b;
        lo = hi;
        if (lo >= limit) { return 1e9; }
    }
    if (toward > 0.0 && side * sea.height > 0.0) { return max(lo, side * sea.height / toward); }
    return 1e9;
}

// Approximate focusing of sunlight by neighbouring ripples. Project a point on the
// bed back along the refracted sun direction, keeping the pattern attached to the world.
fn caustic(p: vec3f, up: vec3f, light: vec3f, depth: f32, footprint: f32) -> f32 {
    let power = sea.caustics * min(1.0, sea.waves) * smoothstep(0.0, 0.7, depth)
              * (1.0 - smoothstep(0.035, 0.18, footprint)) * exp(-0.14 * depth);
    if (power <= 0.0) { return 1.0; }
    let top = p + light * (depth / max(0.6, dot(light, up)));
    let wave = surface(top, up, sea.swell, breaker(top, up, sea.swell));
    let parcel = top - wave.drift - wave.gradient * min(1.7, depth * 0.55);
    let place = Spot(F.eye_at, F.eye_rest + parcel);
    let wz = noise_in(place, 7u, 43u);
    let mask = smoothstep(-0.60, 0.30, wz);
    if (mask <= 0.0) { return 1.0 - 0.09 * power; }
    let bend = slopes(top, up, 0.05).xyz;
    let warp = vec3f(noise_in(place, 8u, 61u), noise_in(place, 8u, 73u), wz);
    let q = parcel - bend * 0.54 + warp * 0.23;
    var lens = vec3f(0.0);
    for (var i = 3u; i < 9u; i++) {
        let t = trains[i];
        let d = t.direction - up * dot(t.direction, up);
        let curve = sin(t.phase + dot(q, t.direction) * t.k) * (0.25 + 0.035 * f32(i));
        lens += curve * d * d;
    }
    let fold = 0.36 - dot(lens, vec3f(1.0));
    let bright = exp(-fold * fold * 22.0) * mask;
    return 1.0 + power * (0.78 * bright - 0.09);
}

// Follow a sight line through the light from a moving patch of water.
// Points on the same refracted sun ray meet at the same patch. Spread
// the samples over the part of the ray that still carries light.
fn shafts(view: vec3f, up: vec3f, light: vec3f, path: f32) -> f32 {
    let slope = light / max(0.6, dot(light, up));
    let start = F.eye_rest - sea.height * slope - sea.clock * vec3f(-0.13, 0.29, 0.09);
    let reach = 18.0 * sea.clarity;
    let span = (view - slope * dot(view, up)) * (reach * (1.0 - exp(-path / reach)));
    var glow = 0.0;
    for (var i = 0; i < 6; i++) {
        let t = (f32(i) + 0.5) / 6.0;
        let p = Spot(F.eye_at, start + span * t);
        let fold = noise_in(p, 10u, 203u) + 0.48 * noise_in(p, 9u, 51u);
        glow += smoothstep(-0.13, 0.42, fold);
    }
    return glow / 6.0;
}

// Evaluate a complete water path before mixing a partially covered
// pixel. A nearby blade sees only the sediment between it and the eye.
fn underwater(colour: vec3f, path: f32, view: vec3f, up: vec3f, depth: f32,
              haze: vec3f, local_light: vec3f) -> vec3f {
    // Smaller suspended grains tint a whole path. Rebound and breaking
    // foam add short-lived veils of entrained air below the moving surface.
    var rgb = mix(haze, colour, exp(-water_loss() * path));
    if (sea.lagoon > 0.0 && sea.swell > 0.0) {
        let reach = min(12.0, path);
        let grains = sea.silt * (0.021 * sea.swell + 0.032 * sea.agitation) * exp(-0.085 * depth);
        let scatter = vec3f(0.021, 0.117, 0.179) * local_light;
        rgb = mix(rgb, scatter, sea.lagoon * (1.0 - exp(-grains * reach / sea.clarity)));
        // Integrate along the visible part of the ray. Bubbles penetrate
        // down from an impact, while suspended sand lifts from the bed.
        let flow=approach(up)*sea.current;
        var air=0.0;
        var mud=0.0;
        let ocean_on = FAST_AIR && sea.volume.w > 0.0 && sea.bubbles > 0.0;
        var ocean_uv0 = vec3f(0.0);
        var ocean_duv = vec3f(0.0);
        if (ocean_on) {
            ocean_uv0 = current_uv(vec3f(0.0), up);
            ocean_duv = current_uv_step(view, up);
        }
        let grid_uv0 = grid_at(vec3f(0.0));
        let grid_duv = grid_step(view);
        for (var i=0u;i<9u;i++) {
            let start=f32(i)*(12.0/9.0);
            if (start>=reach) { break; }
            let width=min(reach-start,12.0/9.0);
            let dist=start+0.5*width;
            let p=view*dist;
            // Integrate only to the first visible leaf, rock or surface.
            // Air can have travelled well away from the crest that made it.
            let atten = width * exp(-0.11*dist);
            if (FAST_AIR) {
                if (ocean_on) { air += air_in_water_uv(ocean_uv0 + dist * ocean_duv) * atten; }
            } else {
                air += air_in_water(p,up) * atten;
            }
            let uv = select(grid_at(p), grid_uv0 + dist * grid_duv, FAST_AIR);
            let back=scattered_uv(uv);
            let energy=clamp(back.w+0.38*abs(back.y),0.0,1.0);
            if (energy<0.003) { continue; }
            let below=max(0.0,-above_sea(p,up)+sea.swell*back.x);
            let bottom=max(0.0,back.z-below);
            let air_scale = 0.14 + 1.12 * energy;
            let mud_scale = 0.16 + 0.54 * energy;
            let shallow_mud = 1.0 - smoothstep(1.65, 2.24, back.z);
            if (FAST_AIR) {
                // Skip 3D noise and side taps where both surface bubbles and
                // seabed silt have already decayed below 1e-7 (< 0.002 f16 ULP).
                let has_air = sea.bubbles > 0.0 && below < 16.0 * air_scale;
                let has_mud = sea.silt > 0.0 && shallow_mud > 0.0 && bottom < 16.0 * mud_scale;
                if (!has_air && !has_mud) { continue; }
            }
            let drift=flow*(0.52*sea.clock+0.36*below)+up*(0.23*sea.clock);
            let curl=noise_in(Spot(F.eye_at,F.eye_rest+p-drift),7u,135u);
            let wisp=noise_in(Spot(F.eye_at,F.eye_rest+p-0.78*drift+0.16*curl*up),5u,171u);
            let folds=smoothstep(-0.37,0.41,curl+0.5*wisp+energy*0.24);
            // An older eddy is wider and further down-current.
            let spread=grid_step((0.28+0.29*below)*cross(up,flow));
            let upstream=uv-grid_step((0.19+0.35*below)*flow);
            let sides=scattered_uv(upstream+spread)+scattered_uv(upstream-spread);
            let mixed=0.48*energy+0.26*min(2.0,sides.w+0.28*abs(sides.y));
            let weight=mixed*smoothstep(0.003,0.095,energy)*folds*atten;
            air+=(1.0-0.65*sea.volume.w)*weight*exp(-below/air_scale);
            mud+=weight*exp(-bottom/mud_scale)*shallow_mud;
        }
        let silt=sea.silt*sea.lagoon*0.48*mud;
        let bubbles=sea.bubbles*sea.lagoon*0.94*air;
        rgb=mix(rgb,local_light*vec3f(0.105,0.155,0.148),1.0-exp(-silt));
        rgb=mix(rgb,local_light*vec3f(0.21,0.43,0.49),1.0-exp(-bubbles));
    }
    return rgb;
}

fn submerged(bed: vec4f, view: vec3f, up: vec3f, exit: f32, depth: f32, at: vec2f) -> vec4f {
    let forward = dot(view, F.ahead);
    let rock = F.deep / max(1e-12, bed.w * forward);
    let mu = dot(up, F.sun);
    let sunlight = SUN_POWER * sun_through(0.0, mu) * cloud_free(vec3f(0.0));
    let uv = inset(vec2f((mu + 0.3) / 1.3, 0.0), vec2f(128.0, 16.0));
    let horizon = textureSampleLevel(whole, level_, uv, 0, 0.0).rgb + NIGHT;
    let zenith = textureSampleLevel(whole, level_, uv, 1, 0.0).rgb;
    let light = -refract(-F.sun, up, 0.75);
    let lagoon = sea.lagoon;
    let extinction = water_loss();
    let path = min(rock, exit);
    let p = view * min(path, 500.0);
    let scatter_light = horizon + 0.55 * zenith + sunlight * max(mu, 0.0) / PI;
    let beam = pow(clamp(dot(view, light), 0.0, 1.0), 8.0);
    // Broad shafts follow the path of the refracted sun, fading as the ray cuts across them.
    var shaft = 0.0;
    if (lagoon < 1.0 && sea.caustics > 0.0 && sea.waves > 0.0 && mu > 0.0) {
        let middle = view * (6.0 * (1.0 - exp(-0.06 * path)));
        let entry = middle + light * (max(0.0, -above_sea(middle, up)) / max(0.6, dot(light, up)));
        let ripple = noise_in(Spot(F.eye_at, F.eye_rest + entry - sea.clock * vec3f(-0.13, 0.29, 0.09)), 9u, 61u);
        shaft = sea.caustics * min(sea.waves, 1.0) * smoothstep(0.0, 0.4, mu) * (0.6 + ripple);
    }
    let coastal = sea.tint * scatter_light * (1.04 + 0.37 * dot(view, up) + 1.6 * beam + (0.34 + 1.9 * beam) * shaft)
             * exp(-extinction * 0.62 * depth);
    // The blue part of the incident light travels furthest. Towards the
    // overhead window a shorter green path gives the water its cyan fringe.
    let lift = smoothstep(-0.48, 1.0, dot(view, up));
    let clear = exp(-vec3f(0.33, 0.103, 0.057) * depth / sea.clarity);
    var columns = 0.0;
    if (lagoon > 0.0 && mu > 0.0 && sea.caustics * sea.waves > 0.0) {
        columns = shafts(view, up, light, path) * smoothstep(0.0, 0.35, mu)
                * min(1.0, sea.waves) * sea.caustics * exp(-0.045 * depth / sea.clarity);
    }
    let water = sea.tint * scatter_light * clear;
    let blue = water * (vec3f(0.47, 0.36, 1.62) + vec3f(0.64, 2.35, 2.65) * lift
             + vec3f(0.65, 2.15, 2.05) * columns * (0.30 + lift + 2.6 * beam)
             + vec3f(3.0, 1.82, 1.24) * beam);
    let haze = mix(coastal, blue, lagoon);
    var plant = vec4f(0.0);
    if (sea.kelp > 0.0) {
        plant = leaves(at / vec2f(F.width, F.height));
        plant.z /= forward;
        if (plant.z >= path) { plant.w = 0.0; }
    }
    let local_light = scatter_light * clear;
    var foliage = vec3f(0.0);
    if (plant.w > 0.0) {
        let focus = caustic(view * plant.z, up, light, plant.y, plant.z / F.focal);
        let lit = mix(1.0, focus, smoothstep(0.0, 0.28, mu));
        let leaf = blade_light(plant, scatter_light) * lit;
        foliage = underwater(leaf, plant.z, view, up, depth, haze, local_light);
    }
    var colour = vec3f(0.0);
    var nearness = bed.w;
    let surface_first = exit < min(rock, 1e9);
    // Keep the same signed depth for history even under a solid leaf.
    if (surface_first) { nearness = min(60000.0, F.deep / (exit * forward)); }
    let history = select(nearness, -nearness, surface_first && sea.moving != 0u);
    if (plant.w >= 1.0) { return vec4f(foliage, history); }
    if (surface_first) {
        let footprint = exit / (F.focal * sqrt(max(abs(dot(view, up)), 0.025)));
        let front = breaker(p, up, sea.swell);
        let wave = surface(p, up, sea.swell, front);
        let n = wave_normal(p, up, sea.swell, wave, slopes(p, up, footprint).xyz, front.tilt);
        let cosine = clamp(dot(view, n), 0.0, 1.0);
        let k = 1.0 - (1.0 - cosine * cosine) / (0.75 * 0.75);
        // Outside Snell's window the underside reflects the submerged scene.
        let mirror = reflect(view, n);
        let sideways = dot(mirror, F.ahead);
        colour = haze * (0.48 + 0.55 * max(-dot(mirror, up), 0.0));
        if (sideways > 0.0) {
            let q = axis_of(F) + vec2f(dot(mirror, F.right), -dot(mirror, F.up)) * (F.focal / sideways);
            if (all(q >= vec2f(0.0)) && all(q < vec2f(F.width, F.height))) {
                let hit = textureLoad(ground, vec2i(q), 0);
                let travel = F.deep / max(1e-9, abs(hit.w) * sideways);
                if (hit.w != 0.0 && travel < 80.0 && above_sea(mirror * travel, up) < 0.0) {
                    colour = mix(colour, hit.rgb, 0.7 * exp(-extinction * travel));
                }
            }
        }
        // Surface facets that face the sun catch light even outside the window.
        let edge = clamp(dot(n - up, view), -0.4, 0.4);
        colour += lagoon * water * vec3f(0.45, 1.62, 1.55) * lift
                * (0.20 + 0.7 * columns + smoothstep(-0.12, 0.26, edge));
        if (k > 0.0) {
            let ray = refract(view, -n, 1.0 / 0.75);
            let sky_mu = max(dot(ray, up), 0.0);
            let facing = clamp(dot(ray, F.sun), 0.0, 1.0);
            let sky = max(vec3f(0.0), horizon + zenith * sky_mu)
                    + sunlight * (0.16 * pow(facing, 20.0) + 7.0 * pow(facing, 2000.0));
            let fresnel = 0.0204 + 0.9796 * pow(1.0 - sqrt(min(k, 1.0)), 5.0);
            let window = sky * mix(vec3f(1.0), vec3f(0.68, 1.38, 1.48), lagoon);
            let through = mix(1.0, smoothstep(0.0, 0.24, k), lagoon);
            colour = mix(colour, window, through * (1.0 - fresnel));
        }
        let foam = froth(p, up, wave, max(0.0, rock - exit) * abs(dot(view, up)), footprint, front);
        colour = mix(colour, 0.62 * scatter_light, foam);
    } else if (rock < 250.0 * sea.clarity) {
        let below = max(0.0, -above_sea(p, up));
        var lit = 1.0;
        if (mu > 0.0) {
            let focus = caustic(p, up, light, below, rock / F.focal);
            lit = mix(1.0, focus, smoothstep(0.0, 0.28, mu));
        }
        let behind = mist(at / vec2f(F.width, F.height), rock);
        let clean_bed = max(vec3f(0.0), bed.rgb - behind.light) / max(behind.left, vec3f(0.001));
        let rock_light = clean_bed * downlight(below);
        // Broad pools and narrow caustic folds ride over the existing shadows.
        let strength = smoothstep(0.0, 1.8, below);
        let pool = max(0.32, 1.0 + 1.4 * (columns - 0.26 * min(1.0, sea.caustics * sea.waves) * smoothstep(0.0, 0.35, mu)));
        let focused = pool * (0.84 * lit + 5.3 * max(0.0, lit - 1.0));
        let aqua = vec3f(rock_light.r * 0.82, rock_light.g * 1.31,
                         rock_light.b * 1.21 + rock_light.g * 0.73);
        // Mottling stays on the rock when the light moves over it. Average
        // the smallest patches out as their projected size falls below a pixel.
        var film = vec3f(1.0);
        if (lagoon > 0.0 && rock < 32.0) {
            let stone = Spot(F.eye_at, F.eye_rest + p);
            let cover = noise_in(stone, 7u, 271u) + 0.73 * noise_in(stone, 5u, 311u);
            let grain = noise_in(stone, 3u, 173u) * (1.0 - smoothstep(0.009, 0.03, rock / F.focal));
            let growth = smoothstep(-0.23, 0.32, cover + 0.53 * grain);
            let stains = mix(vec3f(0.35, 0.49, 0.36), vec3f(1.53, 1.38, 1.46), growth);
            film = mix(stains * (1.0 + 0.54 * grain), film, smoothstep(12.0, 32.0, rock));
        }
        colour = mix(rock_light * lit, aqua * focused * film, lagoon * strength);
    }
    let background = underwater(colour, path, view, up, depth, haze, local_light);
    return vec4f(mix(background, foliage, plant.w), history);
}
