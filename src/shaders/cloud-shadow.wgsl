// WHY: how much direct sunlight gets past the clouds onto a point of ground, read from the bottom slice
// (or matching altitude for high peaks) of the nested 3D light caches, fading smoothly into the analytic
// planetary cloud layer further out and from orbit. Whoever uses this file declares `C`, `cloud_cells`,
// `cloud_light0`, `cloud_light1`, `cloud_repeat` and `level_`.

fn cloud_edge_weight(uv: vec2f) -> f32 {
    let m = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    return smoothstep(0.01, 0.10, m);
}

fn cloud_shadow_from_r(r: f32) -> f32 {
    let tau = cloud_unpack_tau(r);
    return mix(0.10, 1.0, exp(-tau * 0.48));
}

// `rel` is seen from the eye, in metres. Returns 0.1..1.0 transmittance of direct sunlight through clouds.
fn cloud_shadow(rel: vec3f) -> f32 {
    if (C.cover <= 0.001) { return 1.0; }
    let rel_km = rel * 0.001;
    let h_km = cloud_altitude(rel_km);
    if (h_km >= C.base + C.thick) { return 1.0; }
    if ((C.flags & CLOUD_FLAG_CACHED) == 0u) { return cloud_shadow_analytic(rel_km, h_km); }

    let up = normalize(rel - F.middle);
    let sun_mu = dot(F.sun, up);
    if (sun_mu <= 0.01) { return 1.0; }

    // Below the deck, follow the sun ray up to the cloud base; peaks poking into the deck sample at their own height.
    var hit_km = rel_km;
    var hit_h = h_km;
    if (h_km < C.base + 0.06) {
        let hit = in_shell_sphere(h_km, sun_mu, C.base + 0.06);
        if (hit.x >= hit.y) { return 1.0; }
        hit_km = rel_km + F.sun * hit.y;
        hit_h = C.base + 0.06;
    }

    let uv0 = cloud_cascade_uv(hit_km, C.inner_off, C.inner_half, hit_h);
    let share = cloud_cache_share();
    let w0 = cloud_edge_weight(uv0.xz) * share;
    var sh0 = 1.0;
    if (w0 > 0.0) {
        sh0 = cloud_shadow_from_r(textureSampleLevel(cloud_light0, level_, clamp(uv0, vec3f(0.005), vec3f(0.995)), 0.0).r);
    }
    if (w0 >= 0.999) { return sh0; }

    let uv1 = cloud_cascade_uv(hit_km, C.outer_off, C.outer_half, hit_h);
    let w1 = cloud_edge_weight(uv1.xz) * share;
    var sh1 = 1.0;
    if (w1 > 0.0) {
        sh1 = cloud_shadow_from_r(textureSampleLevel(cloud_light1, level_, clamp(uv1, vec3f(0.005), vec3f(0.995)), 0.0).r);
    }
    if (w1 >= 0.999) { return mix(sh1, sh0, w0); }

    let sh_far = cloud_shadow_analytic(rel_km, h_km);
    let outer = mix(sh_far, sh1, w1);
    return mix(outer, sh0, w0);
}
