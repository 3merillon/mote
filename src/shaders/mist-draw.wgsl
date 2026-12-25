//! uses air sky light mist
// WHY: lays the fog over the finished picture: ground, trees, water and sky alike, each as far off as it is. The haze's own solid picture
// (haze.wgsl) has steps of hundreds of metres and a bank is thirty deep: there the ground showed the steps. Here each pixel follows its ray to what it
// shows. Between two places asked, the way through the bank is worked out and not guessed, so a level top stays level.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> mist : Mist;
@group(0) @binding(2) var picture : texture_2d<f32>;
@group(0) @binding(3) var out : texture_storage_2d<rgba16float, write>;
@group(0) @binding(4) var lies : texture_2d<f32>;
@group(0) @binding(5) var level_ : sampler;
@group(0) @binding(6) var through : texture_2d<f32>;
@group(0) @binding(7) var many : texture_2d<f32>;
@group(0) @binding(8) var whole : texture_2d_array<f32>;
@group(0) @binding(9) var added : texture_3d<f32>;
@group(0) @binding(10) var left_ : texture_3d<f32>;
@group(0) @binding(11) var wet_mask : texture_2d<u32>;

const STEPS = 18u;
const SOFT = 13.0;          // metres in which a bank thins out towards its top
const THICK = 0.0115;       // of light lost in each metre of a dense one: one sees some 250 m
const FARTHEST = 11500.0;

// How dense it is so many times `SOFT` below the top, and the sum of that from the top down.
fn sum_to(u: f32) -> f32 { return select(select(0.5 * u * u, u - 0.5, u > 1.0), 0.0, u < 0.0); }

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= u32(F.width) || id.y >= u32(F.height)) { return; }
    let seen = textureLoad(picture, id.xy, 0);
    if (mist.wet != 0u && textureLoad(wet_mask, id.xy, 0).x != 0u) { textureStore(out, id.xy, seen); return; }
    let ray = ray_of(vec2f(id.xy) + 0.5);
    let long = length(ray);
    let view = ray / long;
    let nearness = abs(seen.a) / F.deep;
    let up = normalize(-F.middle);
    let mu = dot(view, up);
    let end = min(select(FARTHEST, long / max(nearness, 1e-9), nearness > 0.0), FARTHEST);
    let from_ = vec2f(dot(mist.off, mist.x), dot(mist.off, mist.z)) / mist.half_;
    let along = vec2f(dot(view, mist.x), dot(view, mist.z)) / mist.half_;
    let sun_mu = dot(F.sun, up);

    var t0 = 0.0;
    var left = 1.0;
    var sunlit = 0.0;
    var way = 0.0;
    var m0 = textureSampleLevel(lies, level_, from_ * 0.5 + 0.5, 0.0);
    var u0 = (m0.x - (F.high * 1000.0 - mist.base)) / SOFT;
    for (var i = 1u; i <= STEPS; i++) {
        let s = f32(i) / f32(STEPS);
        let t1 = end * s * s;
        let q = from_ + along * t1;
        let rim = max(abs(q.x), abs(q.y));
        if (rim >= 1.0) { break; }
        var m1 = textureSampleLevel(lies, level_, q * 0.5 + 0.5, 0.0);
        m1.y *= 1.0 - smoothstep(0.72, 0.98, rim);
        let u1 = (m1.x - (1000.0 * height_after(F.high, mu, t1 * 0.001) - mist.base)) / SOFT;
        if (max(u0, u1) > 0.0) {
            let turn = u1 - u0;
            let much = select((sum_to(u1) - sum_to(u0)) / turn, clamp(0.5 * (u0 + u1), 0.0, 1.0), abs(turn) < 1e-3);
            let lost = THICK * 0.5 * (m0.y + m1.y) * much * (t1 - t0);
            let stays = exp(-lost);
            let here = left * (1.0 - stays);
            // The sun comes in through the top. Deep down its light has been thrown about so often that it comes from everywhere.
            let below = SOFT * max(0.5 * (u0 + u1) - 0.5, 0.0) * THICK / max(sun_mu, 0.12);
            sunlit += here * 0.5 * (m0.z + m1.z) * (0.30 + 0.70 * exp(-0.6 * below));
            way += here * 0.5 * (t0 + t1);
            left *= stays;
        }
        t0 = t1; m0 = m1; u0 = u1;
    }
    let much = 1.0 - left;
    if (much < 0.002) { textureStore(out, id.xy, seen); return; }
    way /= much;

    // Drops are far larger than a wave of light: they throw most of it on ahead, and a bank glows towards the sun.
    let nu = dot(view, F.sun);
    let g = 0.72;
    let ahead = (1.0 - g * g) / (4.0 * PI * pow(max(1.0 + g * g - 2.0 * g * nu, 1e-4), 1.5));
    let sun = SUN_POWER * sun_through(max(F.high, 0.0), sun_mu) * cloud_free(view * way) * (0.34 * ahead + 0.085 * smoothstep(-0.05, 0.35, sun_mu) + 0.045);
    let at = inset(vec2f((sun_mu + 0.3) / 1.3, sqrt(clamp(F.high / AIR, 0.0, 1.0))), vec2f(128.0, 16.0));
    let around = textureSampleLevel(whole, level_, at, 0, 0.0).rgb + 0.45 * textureSampleLevel(whole, level_, at, 1, 0.0).rgb;
    let light = sun * sunlit + (0.86 * around + NIGHT) * much;

    // The haze that lies before the bank stays before it.
    let d = sqrt(clamp((way * 0.001 - F.haze_near) / (F.haze_far - F.haze_near), 0.0, 1.0)) * 32.0;
    let w = vec3f((vec2f(id.xy) + 0.5) / vec2f(F.width, F.height), (max(d, 1.0) - 0.5) / 32.0);
    let first = min(d, 1.0);
    let air = textureSampleLevel(added, level_, w, 0.0).rgb * first;
    let clear = mix(vec3f(1.0), textureSampleLevel(left_, level_, w, 0.0).rgb, first);
    let behind = max(seen.rgb - air, vec3f(0.0));
    textureStore(out, id.xy, vec4f(behind * left + air + light * clear, seen.a));
}
