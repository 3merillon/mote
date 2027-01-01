// WHY: the sum that says where the ground is, from the weights of a kept field: cubic B-splines. Stones, feet and the splats themselves all ask it, and must get the same answer.
// Uses field.wgsl; whoever uses this file declares `field`.

// Slope and value at `p`, in cells from the corner of the brick, 0 to 16. Its weights begin at `base`.
fn curve_at(base: u32, p: vec3f) -> vec4f {
    let c = min(vec3u(p), vec3u(15u));
    let t = p - vec3f(c);
    let x = spline(t.x); let y = spline(t.y); let z = spline(t.z);
    let dx = spline_slope(t.x); let dy = spline_slope(t.y); let dz = spline_slope(t.z);
    var r = vec4f(0.0);
    for (var k = 0u; k < 4u; k++) {
        for (var j = 0u; j < 4u; j++) {
            let o = base + c.x + SIDE * (c.y + j + SIDE * (c.z + k));
            let word = o >> 1u;
            let row = four_at(field[word], field[word + 1u], field[word + 2u], o);
            let s = dot(row, x);
            r += vec4f(dot(row, dx) * y[j] * z[k], s * dy[j] * z[k], s * y[j] * dz[k], s * y[j] * z[k]);
        }
    }
    return r;
}

// How far off the surface lies, cells, from what `curve_at` says. On ground that nobody has touched the value itself says so. But where hard beds lie beside soft ones in a wall that somebody dug it goes from ten cells of rock
// to fifty of air in one, and the surface is less than a cell away.
fn surface_off(there: vec4f) -> f32 { return there.w / max(length(there.xyz), 1.0); }
