//! uses light cloud-record
// WHY: extracts per-2x2-pixel minimum and maximum ground distance in kilometres from the filtered picture.
// Lets the half-res cloud march skip ground-occluded tiles completely and lets the full-res composite keep
// mountain silhouettes sharp with zero cloud halo.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> C : CloudFrame;
@group(0) @binding(2) var src_pic : texture_2d<f32>;
@group(0) @binding(3) var depth_mm : texture_storage_2d<rg32float, write>;

const FAR_KM = 1e9;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let hw = u32(C.half_width);
    let hh = u32(C.half_height);
    if (id.x >= hw || id.y >= hh) { return; }
    let last = vec2i(i32(F.width), i32(F.height)) - vec2i(1);
    let base = vec2i(id.xy * 2u);
    var lo = FAR_KM;
    var hi = 0.0;
    for (var y = 0; y < 2; y++) {
        for (var x = 0; x < 2; x++) {
            let p = min(base + vec2i(x, y), last);
            let w = textureLoad(src_pic, p, 0).w;
            var t_km = FAR_KM;
            if (w > 0.0) {
                let ray_len = length(ray_of(vec2f(p) + 0.5));
                t_km = ray_len * (F.deep / w) * 0.001;
            }
            lo = min(lo, t_km);
            hi = max(hi, t_km);
        }
    }
    textureStore(depth_mm, id.xy, vec4f(lo, hi, 0.0, 0.0));
}
