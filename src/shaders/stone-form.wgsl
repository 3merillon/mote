// WHY: the body of one stone, from where it stands (`Stand`, stones.wgsl) and the numbers of its grid cell.
// Both gather.wgsl and the contact checks use the same rock figures and the same body.

// The stone itself, as a brick `times` finer sees it, its place from the corner of its grid cell. All but that and its size follow
// from the cell's numbers, within what its rock allows: a plate of slate, a block of granite.
const MOST_BOUND = 1.25;        // radii: none reaches further from its middle. A block with sharp corners is made smaller for it
const BLOCKY = 7.0;
const SUNK = 0.5;               // of half its height: how far its middle lies above the ground or below it at most
fn stone_of(on: Stand, c: vec3i, size: u32, times: f32) -> Stone {
    let kind = on.sort & 255u;
    let fresh = f32(on.sort >> 8u) / 255.0;
    let f = hash(hash(hash(hash(hash(corner_hash(c, 700u + size))))));
    let i = hash(f); let j = hash(i); let k = hash(j); let m = hash(k);
    // Only small ones are worn as round as eggs. What is as tall as a man has come a short way, and is a block with its corners off at the most: rounder, it looked like a loaf.
    let worn = mix(max(R.kinds[kind].edges.x, BLOCKY), R.kinds[kind].edges.x, smoothstep(18.0, 21.5, f32(size)));
    let edges = mix(worn, R.kinds[kind].edges.y, fresh);
    let half_ = vec3f(1.0, mix(R.kinds[kind].broad.x, R.kinds[kind].broad.y, unit(j)), mix(R.kinds[kind].thin.x, R.kinds[kind].thin.y, unit(i)));
    // How far its corners lie out, exactly.
    let far = 2.0 * edges / max(edges - 2.0, 0.05);
    let out = pow(dot(pow(half_, vec3f(far)), vec3f(1.0)), 1.0 / far);
    let r = on.r * min(1.0, MOST_BOUND / out);
    // Most lie nearly flat, a few stand on edge.
    let side = beside(on.n);
    let askew = 2.0 * vec2f(unit(k), unit(m)) - 1.0;
    let n = normalize(on.n + side * askew * (length(askew) * R.kinds[kind].tilt));
    let frame = beside(n);
    let angle = unit(hash(m)) * 6.2831853;
    let along_ = frame[0] * cos(angle) + frame[1] * sin(angle);
    let across = cross(n, along_);
    // Half sunk, more or less, and never so high that it would stand out of the bricks above the ground. `high`: from its middle to its top.
    let dual = edges / (edges - 1.0);
    let high = r * pow(dot(pow(abs(vec3f(dot(along_, on.n), dot(across, on.n), dot(n, on.n))) * half_ + 1e-4, vec3f(dual)), vec3f(1.0)), 1.0 / dual);
    let sunk = min(mix(-SUNK, mix(SUNK, 0.1, half_.z), unit(hash(m + 3u))), 1.7 / high - 1.0);

    var s : Stone;
    let scale = 1.0 / (r * times);
    s.at = (on.at + on.n * (high * max(sunk, -SUNK))) * times;
    s.bound = r * times * out;
    s.x = along_ * scale;
    s.y = across * scale / half_.y;
    s.z = n * scale / half_.z;
    s.power = edges;
    s.look = kind | (hash(m + 4u) & 0xffffff00u);
    s.size = size;
    let deep = mix(R.kinds[kind].cut.x, R.kinds[kind].cut.y, fresh);
    for (var w = 0u; w < 4u; w++) {
        let a = hash(m + 5u + w); let b = hash(a);
        let rise = 1.1 * unit(a) - 0.55;
        let turn = unit(b) * 6.2831853;
        let level = sqrt(1.0 - rise * rise);
        s.cuts[w] = pack4x8snorm(vec4f(level * cos(turn), level * sin(turn), rise, 0.5 / mix(1.25, 0.50, deep * unit(hash(b)))));
    }
    if (R.shapes[kind].form == 1u && size <= 18u && on.r > 1.2 && unit(hash(m+51u)) < 0.26) {
        let height = min(on.r * 1.04, 1.60);
        let axis = beside(on.n);
        let line = axis[0] * cos(angle) + axis[1] * sin(angle);
        s.at = on.at * times;
        s.x = line / (0.31*height*times);
        s.y = cross(on.n,line) / (0.185*height*times);
        s.z = on.n / (height*times);
        s.bound = 1.07 * height * times;
        s.power = 18.0;
        s.cuts = vec4u(0u);
    }
    return s;
}
