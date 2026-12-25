// WHY: the first crest between the eye and a rock can hide it even when mean sea level
// would miss it. Find that crest before choosing the reflected and transmitted light.

// The shore solver shares the first eight. The last five only shade distant water.
@group(0) @binding(17) var<uniform> waves : array<Wave, 13>;

@group(0) @binding(18) var scatter : texture_2d<f32>;

// A small patch fixed to the cloth trial. The channels carry metres,
// vertical speed and air entrained by impacts. Outside, use the ocean alone.
@group(0) @binding(20) var wake_grid : texture_2d<f32>;
fn patch_step(p: vec3f) -> vec2f {
    return vec2f(dot(p,sea.patch_x),dot(p,sea.patch_z));
}
fn patch_uv(p: vec3f) -> vec2f { return patch_step(p-sea.patch_at)+0.5; }
fn wake_uv(uv: vec2f) -> vec3f {
    if (any(abs(uv-0.5)>=vec2f(0.5))) { return vec3f(0); }
    return textureSampleLevel(wake_grid,level_,uv,0.0).xyz;
}
fn wake_at(p: vec3f) -> vec3f {
    if (sea.feedback==0.0) { return vec3f(0); }
    return wake_uv(patch_uv(p));
}

fn grid_step(p: vec3f) -> vec2f {
    let size = vec2f(textureDimensions(scatter));
    return vec2f(dot(p, sea.across), dot(p, sea.along)) / (sea.cell * size);
}

fn grid_at(p: vec3f) -> vec2f {
    return sea.offset / vec2f(textureDimensions(scatter)) + grid_step(p);
}

fn scattered_uv(uv: vec2f) -> vec4f {
    let r2 = dot(uv, uv);
    if (r2 >= 0.47 * 0.47) { return vec4f(0.0); }
    let weight = sea.surf * (1.0 - smoothstep(0.32, 0.47, sqrt(r2)));
    return weight * textureSampleLevel(scatter, level_, uv + 0.5, 0.0);
}

fn scattered(p: vec3f) -> vec4f {
    if (sea.surf == 0.0) { return vec4f(0.0); }
    return scattered_uv(grid_at(p));
}

struct Surface {
    gradient : vec3f, height : f32,
    drift : vec3f, speed : f32,
}

// Project each train once along the view and the direction of the curl. The
// search can then advance all eight phases with two multiply-adds per train.
struct Phases {
    at : vec4f, along : vec4f, shear : vec4f, amplitude : vec4f,
}

fn projection(p: vec3f, i: u32) -> vec4f {
    return vec4f(dot(waves[i].vector, p), dot(waves[i + 1].vector, p),
                 dot(waves[i + 2].vector, p), dot(waves[i + 3].vector, p));
}

fn amplitudes(i: u32) -> vec4f {
    return vec4f(waves[i].amplitude, waves[i + 1].amplitude, waves[i + 2].amplitude, waves[i + 3].amplitude);
}

fn wave_start(p: vec3f, i: u32) -> vec4f {
    return projection(p, i) + vec4f(waves[i].phase, waves[i + 1].phase, waves[i + 2].phase, waves[i + 3].phase);
}

fn phases(at: vec3f, view: vec3f, dir: vec3f, i: u32) -> Phases {
    return Phases(wave_start(at, i), projection(view, i), projection(dir, i), amplitudes(i));
}

fn past(p: vec3f, i: u32) -> Phases {
    let speed = vec4f(waves[i].omega, waves[i + 1].omega, waves[i + 2].omega, waves[i + 3].omega);
    return Phases(wave_start(p, i), speed, vec4f(0), amplitudes(i));
}

fn heights(w: Phases, t: f32, shift: f32) -> f32 {
    return dot(w.amplitude, sin(w.at + t * w.along - shift * w.shear));
}

// The local grid is a disc within the texture. Ask once whether any part
// of the ray can reach it. On open water neither grid lookup is needed.
struct WaveRay {
    first : Phases, last : Phases, scale : f32,
    local : bool, start : vec2f, step : vec2f, push : vec2f,
    height : f32, slope : f32, start_uv : vec2f, travel : vec2f,
}

fn wave_ray(at: vec3f, view: vec3f, scale: f32, low: f32, high: f32) -> WaveRay {
    let up = normalize(-F.middle);
    let dir = approach(up);
    var ray: WaveRay;
    ray.first = phases(at, view, dir, 0u);
    ray.last = phases(at, view, dir, 4u);
    ray.scale = scale;
    if (sea.feedback>0.0) {
        ray.start_uv = patch_uv(at);
        ray.travel = patch_step(view);
    }
    if (sea.surf > 0.0) {
        ray.start = grid_at(at);
        ray.step = grid_step(view);
        let t = clamp(-dot(ray.start, ray.step) / max(1e-16, dot(ray.step, ray.step)), low, high);
        let nearest = ray.start + t * ray.step;
        ray.local = dot(nearest, nearest) <= 0.471 * 0.471;
        ray.push = grid_step(dir);
        ray.height = sea.height + dot(at, up-sea.grade);
        ray.slope = dot(view, up-sea.grade);
    }
    return ray;
}

fn ray_elevation(ray: WaveRay, t: f32) -> f32 {
    var extra = 0.0;
    if (sea.feedback>0.0) { extra = wake_uv(ray.start_uv+t*ray.travel).x; }
    if (ray.scale <= 0.0) { return extra; }
    var shift = 0.0;
    var back = 0.0;
    if (ray.local) {
        let uv = ray.start + t * ray.step;
        let front = breaking_at(uv, ray.height + t * ray.slope, ray.scale);
        shift = front.amount;
        back = front.back.x;
        if (shift > 0.0) { back = scattered_uv(uv - ray.push * shift).x; }
    }
    let rise = heights(ray.first, t, shift) + heights(ray.last, t, shift);
    return extra + ray.scale * (rise + sea.shape * (rise * rise - sea.power) + back);
}

// Measure from the crossing of the undisturbed sphere. In this small interval the quadratic
// correction to the tangent plane is enough even where a grazing ray runs along a crest.
fn clearance(ray: WaveRay, mu: f32, delta: f32) -> f32 {
    let curve = delta * delta * (1.0 - mu * mu) / (2.0 * sea.radius);
    return curve - mu * delta - ray_elevation(ray, delta);
}

// Search front to back, then narrow the first crossing. A single correction at the
// mean surface would choose a wave behind the first one when looking across the bay.
fn crossing(at: vec3f, view: vec3f, mu: f32, scale: f32, reach: f32, hi_limit: f32) -> f32 {
    var lo = -reach;
    let ray = wave_ray(at, view, scale, -reach, reach);
    var a = clearance(ray, mu, lo);
    let near = sea.breakers * sea.surf > 0.0 && dot(at,at) < 1600.0;
    let count = clamp(ceil(2.0 * reach / select(0.30, 0.10, near)), 2.0, 64.0);
    let step = 2.0 * reach / count;
    var hi = reach;
    var b = 0.0;
    for (var i = 1u; i <= u32(count); i++) {
        if (FAST_HILIMIT && lo >= hi_limit) { return lo + 1e-4; }
        hi = step * f32(i) - reach;
        b = clearance(ray, mu, hi);
        if (b <= 0.0) { break; }
        lo = hi;
        a = b;
    }
    // No bracket left to refine when both ends reached the far side.
    if (b > 0.0) { return lo; }
    for (var j = 0; j < 4; j++) {
        let t = mix(lo, hi, clamp(a / max(a - b, 1e-8), 0.1, 0.9));
        let gap = clearance(ray, mu, t);
        if (gap > 0.0) { lo = t; a = gap; }
        else { hi = t; b = gap; }
    }
    return mix(lo, hi, clamp(a / max(a - b, 1e-8), 0.0, 1.0));
}

// Differentiate the same profile that placed the surface. The horizontal excursion
// of a parcel of water carries the lace of foam with it as a crest passes.
fn surface(point: vec3f, up: vec3f, scale: f32, front: Breaker) -> Surface {
    let p = point - front.tilt;
    var rise = 0.0;
    var grad = vec3f(0.0);
    var drift = vec3f(0.0);
    var speed = 0.0;
    for (var i = 0u; i < 8u; i++) {
        let w = waves[i];
        let a = dot(w.vector, p) + w.phase;
        let d = w.amplitude * cos(a);
        rise += w.amplitude * sin(a);
        grad += d * w.vector;
        speed -= d * w.omega;
        drift += d * normalize(w.vector);
    }
    let change = scale * (1.0 + 2.0 * sea.shape * rise);
    let back = displaced(point, front);
    if (sea.surf > 0.0 && scale > 0.0 && any(back != vec4f(0.0))) {
        if (FAST_WAVENORM) {
            let uv = grid_at(p);
            let inv = 1.0 / vec2f(textureDimensions(scatter));
            let du = scattered_uv(uv + vec2f(inv.x, 0.0)).x - scattered_uv(uv - vec2f(inv.x, 0.0)).x;
            let dv = scattered_uv(uv + vec2f(0.0, inv.y)).x - scattered_uv(uv - vec2f(0.0, inv.y)).x;
            grad += (du * sea.across + dv * sea.along) * (scale / (2.0 * sea.cell * change));
        } else {
            let u = sea.across * sea.cell;
            let v = sea.along * sea.cell;
            let du = scattered(p + u).x - scattered(p - u).x;
            let dv = scattered(p + v).x - scattered(p - v).x;
            grad += (du * sea.across + dv * sea.along) * (scale / (2.0 * sea.cell * change));
        }
    }
    var slope = (grad - up * dot(grad, up)) * change;
    var extra = vec2f(0);
    if (sea.feedback>0.0) {
        let uv = patch_uv(point);
        if (all(abs(uv-0.5)<vec2f(0.5))) {
            let size = f32(textureDimensions(wake_grid).x);
            let d = vec2f(1.0/size,0.0);
            let dx = wake_uv(uv+d).x-wake_uv(uv-d).x;
            let dz = wake_uv(uv+d.yx).x-wake_uv(uv-d.yx).x;
            slope += 0.5*size*(sea.patch_x*dx+sea.patch_z*dz);
            extra = wake_uv(uv).xy;
        }
    }
    return Surface(slope,
        extra.x + scale * (rise + sea.shape * (rise * rise - sea.power) + back.x),
        scale * (drift - up * dot(drift, up)), speed * change + scale * back.y + extra.y);
}

// Recent high water on an exposed splat. Sample the same sea a little earlier, so a
// freshly uncovered stone darkens then dries even if the camera was looking away.
// Fade each sample in time as well as in height to avoid a step at the end of a wave.
fn wetness(p: vec3f, high: f32, scale: f32) -> f32 {
    if (high >= sea.peak + 0.045) { return 0.0; }
    // Age only changes phase. Once the fade is below the current maximum,
    // even a full wash from an older crest cannot make the stone wetter.
    let first = past(p, 0u);
    let last = past(p, 4u);
    var wet = 0.0;
    for (var j = 0; j < 8; j++) {
        let age = f32(j) * 0.35;
        let fade = 1.0 - smoothstep(0.0, 2.8, age);
        if (wet >= fade) { break; }
        let rise = heights(first, age, 0.0) + heights(last, age, 0.0);
        let top = scale * (rise + sea.shape * (rise * rise - sea.power));
        let wash = smoothstep(-0.045, 0.07, top - high);
        wet = max(wet, wash * fade);
    }
    return wet * smoothstep(0.0, 0.3, scale);
}

// A dense front breaks into stretched rims and finally isolated froth.
// Warp the holes in metres and filter the smaller rims as they recede.
fn whitewater(p:vec3f, drift:vec3f, density:f32, footprint:f32) -> f32 {
    if (density<0.006 || sea.foam<=0.0) { return 0.0; }
    let rest=F.eye_rest+p-drift;
    let q=Spot(F.eye_at,rest);
    let roll=noise_in(q,8u,237u);
    let curl=noise_in(q,7u,57u);
    let at=Spot(F.eye_at,rest+0.18*vec3f(curl,roll,roll-curl));
    let eddy=noise_in(at,6u,349u);
    let fine=1.0-smoothstep(0.018,0.10,footprint);
    var film=0.0;
    if (fine>0.0) {
        film=fine*noise_in(at,4u,659u);
        if (footprint<0.022) {
            film+=0.49*noise_in(at,2u,139u)*(1.0-smoothstep(0.004,0.022,footprint));
        }
    }
    let air=smoothstep(0.0,1.0,min(1.0,density));
    let field=abs(roll+0.62*curl+0.35*eddy+0.19*film);
    let aa=clamp(0.014+0.68*footprint,0.014,0.18);
    let width=0.009+0.086*air;
    let rim=1.0-smoothstep(width-aa,width+aa,field);
    let threads=1.0-smoothstep(0.007,0.051+aa,abs(eddy+0.44*film+0.36*curl));
    let rafts=smoothstep(0.39,1.16,air+0.49*curl+0.24*film-0.52*field);
    let web=(rim+0.54*threads*fine)*(0.44+0.28*film+0.23*eddy);
    let coverage=(0.15+0.51*air+0.49*sqrt(air))*(web+0.69*rafts+0.072*air);
    return min(0.94,sea.foam*smoothstep(0.0,0.12,density)*mix(coverage,0.36*air,smoothstep(0.05,0.23,footprint)));
}

fn froth(p: vec3f, up: vec3f, wave: Surface, depth: f32, footprint: f32, front: Breaker) -> f32 {
    // Shallow wash thins behind the advancing lip. Out in open water only steep, high
    // crests break. The grid keeps the slower whitewater moving behind the lip.
    var bubbles = min(0.9,sea.foam*wake_at(p).z);
    if (bubbles>0.001) {
        let foam_at = Spot(F.eye_at,F.eye_rest+p-0.08*wave.drift);
        let pockets = noise_in(foam_at,5u,117u)+0.65*noise_in(foam_at,3u,79u);
        bubbles *= smoothstep(-0.42,0.22,pockets);
    }
    if (sea.swell == 0.0 || sea.foam == 0.0 || footprint >= 1.1) { return bubbles; }
    let activity = smoothstep(0.0, 0.65, sea.swell);
    let reach = 0.18 + 0.40 * smoothstep(-0.15, 0.25, wave.height + 0.35 * wave.speed);
    let wash = max(1.0 - smoothstep(0.0, reach, depth), 1.45 * front.back.w);
    let steep = smoothstep(0.075, 0.24, length(wave.gradient) + 0.24 * abs(wave.speed));
    var gust = 0.0;
    if (steep > 0.0 && sea.wind > 0.0) {
        gust = noise_in(Spot(F.eye_at, F.eye_rest + p - wave.drift), 12u, 71u);
    }
    let crest = smoothstep(0.24, 0.52, wave.height + 0.12 * wave.speed + sea.wind * 0.38 * gust) * steep;
    let spilling = smoothstep(0.06,0.8,length(front.tilt))
                 * smoothstep(0.04,0.21,-dot(wave.gradient,approach(up)));
    let strength = activity*(1.0-smoothstep(0.25,1.1,footprint))*
        (0.89*spilling+wash*(0.58+0.36*smoothstep(-0.12,0.27,wave.speed))+crest);
    let drift=wave.drift+0.58*front.tilt+0.45*wave.height*up;
    return max(bubbles,whitewater(p,drift,strength,footprint));
}
