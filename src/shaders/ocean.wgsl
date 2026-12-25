//! uses field forest stored sand shard rubble sea swell breaker current solid-distance ocean-cut
// WHY: unbroken swell supplies the incident flow. Near the eye, transport
// momentum and air through a volume, then remove divergence against rock.
// Velocities are in the two surf directions and upwards, in m/s.
@group(0) @binding(5) var level_: sampler;
@group(0) @binding(7) var old: texture_3d<f32>;
@group(0) @binding(8) var<storage, read_write> flow: array<vec4f>;

struct Cell { divergence: f32, walls: u32 }
@group(0) @binding(10) var<storage, read_write> cells: array<Cell>;
@group(0) @binding(11) var<storage, read_write> pressure: array<f32>;
@group(0) @binding(12) var<storage, read_write> improved: array<f32>;
@group(0) @binding(13) var output_flow: texture_storage_3d<rgba16float, write>;
@group(0) @binding(14) var output_air: texture_storage_3d<r16float, write>;

const SIZE = vec3i(64,64,28);
const X = vec3i(1,0,0);
const Y = vec3i(0,1,0);
const Z = vec3i(0,0,1);

fn voxel(id: vec3u) -> vec3i {
    return vec3i(vec3u(id.x, id.y % 64u, id.y / 64u));
}
fn index_of(q: vec3i) -> u32 { return u32(q.x + SIZE.x * (q.y + SIZE.y * q.z)); }
fn outside(q: vec3i) -> bool { return any(q < vec3i(0)) || any(q >= SIZE); }
fn frozen(q: vec3i) -> bool {
    return sea.dt == 0.0 && sea.transport_step.w == 0.0 && !outside(q + vec3i(sea.transport_step.xyz));
}

@compute @workgroup_size(8, 8)
fn transport(@builtin(global_invocation_id) id: vec3u) {
    let q = voxel(id);
    let i = index_of(q);
    let h = 2.0 * sea.cell;
    let xy = vec2f(q.xy) + 0.5 - vec2f(SIZE.xy) * 0.5 - sea.volume.xy;
    let depth = h * (f32(SIZE.z - q.z) - 0.5 - sea.volume.z);
    let up = normalize(-F.middle);
    let top = h * (xy.x * sea.across + xy.y * sea.along) - sea.height * up;
    let p = top - depth * up;
    // The same implicit surface that bends over a breaker can enclose
    // air beneath its lip. Give air atmospheric pressure, rock zero flux.
    if (depth < -sea.peak || (depth < sea.peak && depth + elevation(p, sea.swell) < 0.0)) {
        flow[i] = vec4f(0,0,0,-2);
        if (frozen(q)) { flow[i] = vec4f(textureLoad(old, q + vec3i(sea.transport_step.xyz), 0).xyz, -2.0); }
        return;
    }
    let sample_at = p - F.tread_up * sand_at(p).x;
    let leaf = leaf_at(sample_at);
    var gap = 1e6;
    if (leaf.source != NONE) {
        let cell = leaf.edge / 16.0;
        gap = cell * coarse_value(leaf, sample_at);
        if (F.breaks > 0u && abs(gap) <= 0.26) {
            gap = cell * chipped_field(sample_at, coarse(leaf, sample_at), cell).w;
        }
    }
    if (F.destroyed > 0u) { gap = rubble_gap(p, vec4f(0,0,0,gap)).w; }
    if (gap < 0.0) {
        flow[i] = vec4f(0,0,0,-1);
        return;
    }
    let dt = sea.dt;
    let previous = q + vec3i(sea.transport_step.xyz);
    let has_prev = sea.transport_step.w == 0.0 && !outside(previous);
    var last = vec4f(0.0);
    if (has_prev) {
        last = textureLoad(old, previous, 0);
        if (dt == 0.0) { flow[i] = last; return; }
    }
    let edge = min(vec3f(q), vec3f(SIZE - q - 1));
    let rim = smoothstep(0.0, 7.0, min(edge.x, edge.y)) * smoothstep(0.0, 4.0, f32(q.z));
    let below = max(0.0, depth);
    let base = incident_flow(top, up, depth, 0.0).xyz;
    var velocity = vec3f(dot(base, sea.across), dot(base, sea.along), dot(base, up));
    var air = 0.0;
    if (has_prev) {
        // Backtrace the current and entrained bubbles separately. The
        // oscillating pressure gradient drives the water even far below a wave.
        let uv = (vec3f(previous) + 0.5 - last.xyz * (dt / h)) / vec3f(SIZE);
        if (rim > 0.0) {
            let carried = textureSampleLevel(old, level_, uv, 0.0).xyz;
            let prior = incident_flow(top, up, depth, dt).xyz;
            let background = vec3f(dot(prior, sea.across), dot(prior, sea.along), dot(prior, up));
            velocity += rim * exp(-dt * 1.12) * (carried - background);
        }
        let lift = vec3f(0,0,0.31 * dt / (h * f32(SIZE.z)));
        air = textureSampleLevel(old, level_, uv - lift, 0.0).w * exp(-dt * 0.85);
    }
    let back = scattered(top);
    let impact = clamp(back.w + 0.28 * abs(back.y), 0.0, 1.0);
    let plunge = impact * exp(-1.48 * below);
    let dir = approach(up);
    let front = vec2f(dot(dir, sea.across), dot(dir, sea.along));
    velocity += dt * sea.swell * vec3f(front * (1.9 * plunge * sea.current),
        2.0 * back.y * exp(-1.7 * below) - 4.2 * plunge);
    var injection = 6.0 * plunge;
    if (sea.feedback > 0.0) {
        let rel = top - sea.patch_at;
        let uv = vec2f(dot(rel,sea.patch_x),dot(rel,sea.patch_z)) + 0.5;
        if (all(abs(uv - 0.5) < vec2f(0.5))) {
            let sheet = textureSampleLevel(wake_grid, level_, uv, 0.0);
            let fade = exp(-2.0 * below);
            velocity.z += dt * 4.0 * sheet.y * fade;
            injection += 4.0 * sheet.z * fade;
        }
    }
    let tail = p - sea.wake;
    let kick = sea.agitation * exp(-1.7 * dot(tail,tail));
    injection += kick * 1.9;
    velocity += dt * kick * vec3f(dot(tail,sea.across), dot(tail,sea.along), dot(tail,up)) * 3.0;
    air = 1.0 - (1.0 - air) * exp(-dt * max(0.0, injection));
    flow[i] = vec4f(clamp(velocity, vec3f(-4), vec3f(4)), clamp(air, 0.0, 1.0));
}

// Each cell owns its three positive faces. The incident ocean holds
// incoming boundary flux fixed. Outgoing faces see zero exterior pressure.
fn neighbour(q: vec3i) -> vec4f {
    if (outside(q)) { return vec4f(0); }
    return flow[index_of(q)];
}
const SOLID = 64u;
const AIR = 128u;

@compute @workgroup_size(8, 8)
fn divergence(@builtin(global_invocation_id) id: vec3u) {
    let q = voxel(id);
    let i = index_of(q);
    let v = flow[i];
    pressure[i] = 0.0;
    if (v.w < 0.0) { cells[i] = Cell(0.0, select(SOLID, AIR, v.w == -2.0)); return; }
    let l = neighbour(q-X); let b = neighbour(q-Y); let d = neighbour(q-Z);
    let low = vec3f(l.w, b.w, d.w) == vec3f(-1);
    let high = vec3f(neighbour(q+X).w, neighbour(q+Y).w, neighbour(q+Z).w) == vec3f(-1);
    let walls = select(0u,1u,low.x) | select(0u,2u,low.y) | select(0u,4u,low.z)
              | select(0u,8u,high.x) | select(0u,16u,high.y) | select(0u,32u,high.z);
    let incoming = select(vec3f(l.x, b.y, d.z), v.xyz, q == vec3i(0));
    let delta = select(v.xyz, vec3f(0), high) - select(incoming, vec3f(0), low);
    cells[i] = Cell(dot(delta, vec3f(1)), walls);
}

// The unknown is pressure impulse divided by density and cell width.
// Mirror pressure at solid faces for zero normal flux.
fn adjacent(q: vec3i, centre: f32, walls: u32, face: u32) -> f32 {
    if ((walls & face) != 0u || any(q < vec3i(0))) { return centre; }
    if (any(q >= SIZE)) { return 0.0; }
    return pressure[index_of(q)];
}

@compute @workgroup_size(8, 8)
fn relax(@builtin(global_invocation_id) id: vec3u) {
    let q = voxel(id);
    let i = index_of(q);
    let p = pressure[i];
    let w = cells[i].walls;
    if (w >= SOLID) { improved[i] = 0.0; return; }
    let sum = adjacent(q-X,p,w,1u) + adjacent(q-Y,p,w,2u) + adjacent(q-Z,p,w,4u)
            + adjacent(q+X,p,w,8u) + adjacent(q+Y,p,w,16u) + adjacent(q+Z,p,w,32u);
    improved[i] = (sum - cells[i].divergence) / 6.0;
}

@compute @workgroup_size(8, 8)
fn project(@builtin(global_invocation_id) id: vec3u) {
    let q = voxel(id);
    let i = index_of(q);
    let w = cells[i].walls;
    if (w == SOLID) {
        textureStore(output_flow, q, vec4f(0));
        textureStore(output_air, q, vec4f(0));
        return;
    }
    let p = pressure[i];
    // An air cell can own the lower face of an adjacent wet cell.
    // Its pressure is zero, so projection supplies that face's flux too.
    // Scrolling a paused view must not apply a second pressure impulse.
    var gradient = vec3f(0);
    if (!frozen(q)) {
        gradient = vec3f(adjacent(q+X,p,w,8u), adjacent(q+Y,p,w,16u), adjacent(q+Z,p,w,32u)) - p;
    }
    let f = flow[i];
    let blocked = (vec3u(w) & vec3u(8,16,32)) != vec3u(0);
    let velocity = select(f.xyz - gradient, vec3f(0), blocked);
    let air = max(0.0, f.w);
    textureStore(output_flow, q, vec4f(velocity, air));
    textureStore(output_air, q, vec4f(air, 0.0, 0.0, 0.0));
}

// Reference entry points for paired bench and check comparisons only.
// Compiled only when compareOcean is enabled; omitted on normal starts.
@compute @workgroup_size(8, 8)
fn transport_ref(@builtin(global_invocation_id) id: vec3u) {
    let q = voxel(id);
    let i = index_of(q);
    let h = 2.0 * sea.cell;
    let xy = vec2f(q.xy) + 0.5 - vec2f(SIZE.xy) * 0.5 - sea.volume.xy;
    let depth = h * (f32(SIZE.z - q.z) - 0.5 - sea.volume.z);
    let up = normalize(-F.middle);
    let top = h * (xy.x * sea.across + xy.y * sea.along) - sea.height * up;
    let p = top - depth * up;
    if (depth < -sea.peak || (depth < sea.peak && depth + elevation(p, sea.swell) < 0.0)) {
        flow[i] = vec4f(0,0,0,-2);
        if (frozen(q)) { flow[i] = vec4f(textureLoad(old, q + vec3i(sea.transport_step.xyz), 0).xyz, -2.0); }
        return;
    }
    let sample_at = p - F.tread_up * sand_at(p).x;
    let leaf = leaf_at(sample_at);
    var gap = 1e6;
    if (leaf.source != NONE) {
        let cell = leaf.edge / 16.0;
        gap = cell * chipped_field(sample_at, coarse(leaf, sample_at), cell).w;
    }
    if (F.destroyed > 0u) { gap = rubble_gap(p, vec4f(0,0,0,gap)).w; }
    if (gap < 0.0) {
        flow[i] = vec4f(0,0,0,-1);
        return;
    }
    let dt = sea.dt;
    let previous = q + vec3i(sea.transport_step.xyz);
    let base = incident_flow(top, up, depth, 0.0).xyz;
    var velocity = vec3f(dot(base, sea.across), dot(base, sea.along), dot(base,up));
    var air = 0.0;
    let edge = min(vec3f(q), vec3f(SIZE - q - 1));
    let rim = smoothstep(0.0, 7.0, min(edge.x, edge.y)) * smoothstep(0.0, 4.0, f32(q.z));
    if (sea.transport_step.w == 0.0 && !outside(previous)) {
        let last = textureLoad(old, previous, 0);
        if (dt == 0.0) { flow[i] = last; return; }
        let uv = (vec3f(previous) + 0.5 - last.xyz * (dt / h)) / vec3f(SIZE);
        let carried = textureSampleLevel(old, level_, uv, 0.0).xyz;
        let prior = incident_flow(top, up, depth, dt).xyz;
        let background = vec3f(dot(prior, sea.across), dot(prior, sea.along), dot(prior, up));
        velocity += rim * exp(-dt * 1.12) * (carried - background);
        let lift = vec3f(0,0,0.31 * dt / (h * f32(SIZE.z)));
        air = textureSampleLevel(old, level_, uv - lift, 0.0).w * exp(-dt * 0.85);
    }
    let back = scattered(top);
    let below = max(0.0, depth);
    let impact = clamp(back.w + 0.28 * abs(back.y), 0.0, 1.0);
    let plunge = impact * exp(-1.48 * below);
    let dir = approach(up);
    let front = vec2f(dot(dir, sea.across), dot(dir, sea.along));
    velocity += dt * sea.swell * vec3f(front * (1.9 * plunge * sea.current),
        2.0 * back.y * exp(-1.7 * below) - 4.2 * plunge);
    var injection = 6.0 * plunge;
    if (sea.feedback > 0.0) {
        let rel = top - sea.patch_at;
        let uv = vec2f(dot(rel,sea.patch_x),dot(rel,sea.patch_z)) + 0.5;
        if (all(abs(uv - 0.5) < vec2f(0.5))) {
            let sheet = textureSampleLevel(wake_grid, level_, uv, 0.0);
            velocity.z += dt * 4.0 * sheet.y * exp(-2.0 * below);
            injection += 4.0 * sheet.z * exp(-2.0 * below);
        }
    }
    let tail = p - sea.wake;
    let kick = sea.agitation * exp(-1.7 * dot(tail,tail));
    injection += kick * 1.9;
    velocity += dt * kick * vec3f(dot(tail,sea.across), dot(tail,sea.along), dot(tail,up)) * 3.0;
    air = 1.0 - (1.0 - air) * exp(-dt * max(0.0, injection));
    flow[i] = vec4f(clamp(velocity, vec3f(-4), vec3f(4)), clamp(air, 0.0, 1.0));
}

@compute @workgroup_size(8, 8)
fn project_ref(@builtin(global_invocation_id) id: vec3u) {
    let q = voxel(id);
    let i = index_of(q);
    let p = pressure[i];
    let w = cells[i].walls;
    if (w == SOLID) { textureStore(output_flow, q, vec4f(0)); return; }
    var gradient = vec3f(0);
    if (!frozen(q)) {
        gradient = vec3f(adjacent(q+X,p,w,8u), adjacent(q+Y,p,w,16u), adjacent(q+Z,p,w,32u)) - p;
    }
    let blocked = (vec3u(w) & vec3u(8,16,32)) != vec3u(0);
    let velocity = select(flow[i].xyz - gradient, vec3f(0), blocked);
    textureStore(output_flow, q, vec4f(velocity, max(0.0, flow[i].w)));
}
