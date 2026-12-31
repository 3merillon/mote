// WHY: the air between the eye and what a pixel shows, and the sky where it shows nothing. Used by shade.wgsl, which declares the pictures it is read from: `airs`, `let_in`, `added`, `left_` and `skies`.

// How much of the light that comes through the world is let in by the rock that is left, along a look as far as `t`; and as the fourth how much of it there is all round that place.
fn let_in_at(rel: vec3f, view: vec3f, t: f32) -> vec4f {
    let on_screen = (axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * F.focal / max(dot(rel, F.ahead), 1e-6)) / vec2f(F.width, F.height);
    let eye = look_along(view);
    let p = parts_of(eye.high, eye.mu);
    return textureSampleLevel(let_in, level_, vec3f((on_screen - F.air_box.xy) / F.air_box.zw, (let_in_step(p, p.begin + t - eye.ahead) - 0.5) / LET_IN_DEEP), 0.0);
}
// What gas round a place in a great hole gives it, from all sides, over pi.
fn gas_round(rel: vec3f, view: vec3f, high: f32, sun_mu: f32) -> vec3f {
    if (F.great_count == 0u) { return vec3f(0.0); }
    return SUN_POWER * many_inside(high, sun_mu) * (let_in_at(rel, view, 0.001 * length(rel)).a * (1.0 - 0.5 * risen(high, sun_mu) * smoothstep(-200.0, 0.0, high)));
}

// The air is kept as a solid picture (haze.wgsl) and read along a straight line from one step to the next. But
// high over the land nearly all of it lies in a thin layer just before the ground, inside a single step: from orbit the steps
// showed as rings, and from some kilometres up as bands across the shade of mountains, which stood still on the screen while
// the eye rose (3 of 255 in red at half past three from 23 km, 9 in the evening). So up there each pixel works out its own
// air, in steps that are short at the far end; between 5 and 7 km the one goes over into the other.
fn behind_air(light: vec3f, rel: vec3f, view: vec3f) -> vec3f {
    let away = length(rel) * 0.001;
    let eye = look_along(view);
    // And so it does where a look goes down into a hole deeper than any land, from whatever height, and for what stands beyond the end of that picture: only a world with great holes has any.
    let low = deepest(eye.high, eye.mu, away - eye.ahead);
    var by_itself = max(smoothstep(5.0, 7.0, abs(F.high)), smoothstep(HOLLOW, HOLLOW + 8.0, low));
    if (F.great_count > 0u) { by_itself = max(by_itself, smoothstep(0.8, 1.0, away / F.haze_far)); }
    var through_air = vec3f(0.0);
    if (by_itself > 0.0) {
        let air = in_air(eye.high, eye.mu);
        let nu = dot(view, F.sun);
        let to = max(min(away - eye.ahead, air.y), air.x);
        let r = all_along(eye.high, eye.mu, eye.sun_mu, nu, air.x, to, low, 12u, -1);
        through_air = light * r.left + light_of(r, nu) * day_on_the_way(rel);
        if (F.great_count > 0u) { through_air += light_inside(r, nu) * let_in_at(rel, view, to + eye.ahead).rgb; }
        if (by_itself >= 1.0) { return through_air; }
    }
    let s = sqrt(clamp((away - F.haze_near) / (F.haze_far - F.haze_near), 0.0, 1.0)) * HAZE_DEEP;
    let z = dot(rel, F.ahead);
    let uv = (axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * F.focal / max(z, F.near)) / vec2f(F.width, F.height);
    let w = vec3f(uv, (max(s, 1.0) - 0.5) / HAZE_DEEP);
    let first = min(s, 1.0);
    let kept = light * mix(vec3f(1.0), textureSampleLevel(left_, level_, w, 0.0).rgb, first) + textureSampleLevel(added, level_, w, 0.0).rgb * first;
    return mix(kept, through_air, by_itself);
}

fn open_sky(view: vec3f) -> vec3f {
    if ((F.flags & MAGENTA_SKY) != 0u) { return vec3f(2.0, 0.0, 2.0); }
    let up = normalize(-F.middle);
    let nu = dot(view, F.sun);
    let at = sky_place(F.high, dot(view, up), dot(F.sun, up), nu);
    let gas = textureSampleLevel(skies, level_, at, 0, 0.0);
    let dust = textureSampleLevel(skies, level_, at, 1, 0.0);
    let many_ = textureSampleLevel(skies, level_, at, 2, 0.0);
    let left = vec3f(gas.a, dust.a, many_.a);
    var r = Glow(gas.rgb, dust.rgb, many_.rgb, left, vec3f(0.0), vec3f(0.0), vec3f(0.0));
    var light = light_of(r, nu) + NIGHT * left;
    if (F.great_count > 0u) {
        r.in_gas = textureSampleLevel(skies, level_, at, 3, 0.0).rgb;
        r.in_dust = textureSampleLevel(skies, level_, at, 4, 0.0).rgb;
        r.in_many = textureSampleLevel(skies, level_, at, 5, 0.0).rgb;
        light += light_inside(r, nu) * let_in_at(view, view, 1e6).rgb;
    }
    // The sun's disc, a little darker towards its edge. Nothing but a hole lets one look past the edge of the sea.
    let off = length(view - F.sun) / SUN_WIDTH;
    let eye = look_along(view);
    if (F.great_count > 0u || deepest(eye.high, eye.mu, 1e5) > HOLLOW || to_sea(eye.high, eye.mu) < 0.0) {
        if (off < 1.0) { light += left * SUN_POWER * 14.0 * (0.4 + 0.6 * sqrt(1.0 - off * off)); }
        // And the glare it makes in any eye.
        light += left * SUN_POWER * (0.5 * exp(-0.45 * max(off - 1.0, 0.0)) + 0.03 * exp(-0.06 * off));
    }
    return light;
}
