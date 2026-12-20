//! uses air cloud-record clouds
// WHY: builds two nested world-snapped 3D lighting caches (64 x 24 x 64 each, inner 24 km and outer 112 km)
// and their 3D mipmaps. Each voxel stores directional sun optical depth, upper sky aperture, illuminated mass
// (whose mips give cheap 3D multi-scattering from neighbouring cloud towers) and lower/side visibility.
// Inspired by Bouthors et al. (2008) and Lovis Odin's Cloud Lab (MIT).

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> C : CloudFrame;
@group(0) @binding(2) var<uniform> which : vec4u;              // x: 0 inner, 1 outer
@group(0) @binding(3) var cloud_cells : texture_3d<f32>;
@group(0) @binding(4) var cloud_repeat : sampler;
@group(0) @binding(5) var out3d : texture_storage_3d<rgba8unorm, write>;

@group(0) @binding(6) var src3d : texture_3d<f32>;

@compute @workgroup_size(4, 4, 4)
fn bake(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= CLOUD_CACHE_X || id.y >= CLOUD_CACHE_Y || id.z >= CLOUD_CACHE_X) { return; }
    let outer = which.x != 0u;
    let half_km = select(C.inner_half, C.outer_half, outer);
    let off = select(C.inner_off, C.outer_off, outer);
    let dx = ((f32(id.x) + 0.5) / f32(CLOUD_CACHE_X) - 0.5) * 2.0 * half_km;
    let dz = ((f32(id.z) + 0.5) / f32(CLOUD_CACHE_X) - 0.5) * 2.0 * half_km;
    let v = (f32(id.y) + 0.5) / f32(CLOUD_CACHE_Y);
    let h = C.base + v * C.thick;

    // Place the voxel on the curved spherical cloud shell around the world-snapped cascade centre.
    let horiz = C.c_right * dx + C.c_fwd * dz - off;
    let h0 = cloud_altitude(horiz);
    let rel = horiz + C.c_up * (h - h0);

    // Exponentially expanding cone march toward the sun (16 steps reach ~17.5 km inner / ~30 km outer,
    // covering grazing sunset rays across neighbouring towers), evaluated even in clear air.
    let ext = CLOUD_EXTINCTION * C.density;
    var tau = 0.0;
    var s = select(0.08, 0.14, outer);
    var p = rel;
    for (var i = 0u; i < 16u; i++) {
        let q = p + F.sun * (0.5 * s);
        let hq = cloud_altitude(q);
        if (hq > C.base + C.thick + 0.12 || hq < C.base - 0.5) { break; }
        tau += s * cloud_macro_density(q, hq);
        if (tau * ext > 70.0) { break; }
        p += F.sun * s;
        s *= 1.30;
    }
    tau *= ext;

    // Upper sky visibility from four widening steps overhead.
    let cover_up = 0.32 * cloud_macro_density(rel + C.c_up * 0.18, h + 0.18)
                 + 0.30 * cloud_macro_density(rel + C.c_up * 0.50, h + 0.50)
                 + 0.23 * cloud_macro_density(rel + C.c_up * 1.10, h + 1.10)
                 + 0.15 * cloud_macro_density(rel + C.c_up * 2.10, h + 2.10);
    let open_sky = exp(-3.6 * cover_up);

    // Illuminated mass: its mips supply soft 3D indirect scatter from sunlit neighbouring lobes.
    let mass = cloud_macro_density(rel, h);
    let reflected = mass * (0.67 * exp(-0.21 * tau) + 0.33 * exp(-0.047 * tau));

    // Underside and sunward-side visibility keeps cloud bellies sculpted beneath thick decks.
    let side_raw = F.sun - C.c_up * dot(F.sun, C.c_up);
    let side = normalize(side_raw + C.c_right * 1e-4);
    let lower = 0.26 * cloud_macro_density(rel - C.c_up * 0.18, h - 0.18)
              + 0.28 * cloud_macro_density(rel - C.c_up * 0.45, h - 0.45)
              + 0.24 * cloud_macro_density(rel + side * 0.55 - C.c_up * 0.22, h - 0.22)
              + 0.22 * cloud_macro_density(rel + side * 1.35 - C.c_up * 0.42, h - 0.42);
    let lower_vis = exp(-3.8 * lower);

    textureStore(out3d, id, vec4f(cloud_pack_tau(tau), open_sky, reflected, lower_vis));
}

// Box-filters a 3D mip level down by 2 x 2 x 2.
@compute @workgroup_size(4, 4, 4)
fn mip(@builtin(global_invocation_id) id: vec3u) {
    let dst_size = textureDimensions(out3d);
    if (any(id >= dst_size)) { return; }
    let src_size = vec3i(textureDimensions(src3d, 0));
    let base = vec3i(id * 2u);
    var sum = vec4f(0.0);
    for (var z = 0; z < 2; z++) {
        for (var y = 0; y < 2; y++) {
            for (var x = 0; x < 2; x++) {
                let q = min(base + vec3i(x, y, z), src_size - vec3i(1));
                sum += textureLoad(src3d, q, 0);
            }
        }
    }
    textureStore(out3d, id, sum * 0.125);
}
