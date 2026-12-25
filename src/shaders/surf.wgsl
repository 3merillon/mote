//! uses field forest stored sea sand
// WHY: solve the scattered part of the shallow water wave equation. The travelling
// swell supplies the incident field. Zero flux into rock sends a wave back out.
// State holds height correction, vertical velocity, effective depth and foam.
@group(0) @binding(4) var<uniform> waves : array<Wave, 8>;
@group(0) @binding(5) var prior : texture_2d<f32>;
@group(0) @binding(6) var next : texture_storage_2d<rgba16float, write>;

@group(0) @binding(7) var<storage, read_write> drops : array<vec4f>;

@group(0) @binding(8) var<storage,read_write> impacts:array<u32>;
@group(0) @binding(9) var<storage,read_write> spray_draw:array<atomic<u32>>;
@group(0) @binding(10) var ponds:texture_2d<f32>;
@group(0) @binding(11) var previous_flow: texture_3d<f32>;

// Fine offshore droplets share an impact site.
// Keep the indirect arguments separate from the indices read at draw time.
fn emit_spray(cell:vec2u, slot:u32, width:u32) {
    let drop=drops[slot];
    if (drop.z>0.0 && sea.clock-drop.x<0.85) {
        let j=atomicAdd(&spray_draw[1],12u)/12u;
        impacts[j]=cell.x+cell.y*width;
    }
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let size = vec2f(textureDimensions(prior));
    let local = vec2f(id.xy) + 0.5 - size * 0.5 - sea.offset;
    let up = normalize(-F.middle);
    let p = sea.cell * (local.x * sea.across + local.y * sea.along) - up * sea.height;
    let under = p - F.tread_up*sand_at(p).x;
    let leaf = leaf_at(under);
    // Distance to solid at the interface, also beside a wall or below an arch.
    // Limit depth to keep the fastest disturbance below the grid's stability limit.
    var depth = 2.25;
    if (leaf.source != NONE) {
        let bed = coarse(leaf, under);
        depth = clamp(bed.w * (leaf.edge / 16.0) + 0.08, 0.0, 2.25);
    }
    let slot = slot_of(id.xy, vec2u(size));
    let q = vec2i(id.xy) + vec2i(sea.scroll);
    if (any(q < vec2i(0)) || any(q >= vec2i(size))) {
        drops[slot] = vec4f(0.0);
        textureStore(next, id.xy, vec4f(0.0, 0.0, depth, 0.0));
        return;
    }
    let old = textureLoad(prior, q, 0);
    if (sea.dt == 0.0) { emit_spray(id.xy,slot,u32(size.x)); textureStore(next, id.xy, old); return; }
    if (depth<=0.0) {
        textureStore(next,id.xy,vec4f(0.0));
        return;
    }
    let l = textureLoad(prior, q - vec2i(1,0), 0);
    let r = textureLoad(prior, q + vec2i(1,0), 0);
    let b = textureLoad(prior, q - vec2i(0,1), 0);
    let t = textureLoad(prior, q + vec2i(0,1), 0);
    let d = min(vec4f(depth), vec4f(l.z, r.z, b.z, t.z));
    let flux = dot(d, vec4f(l.x, r.x, b.x, t.x) - old.x) / (sea.cell * sea.cell);
    var grad = vec3f(0.0);
    var speed = 0.0;
    var rise = 0.0;
    for (var i = 0u; i < 8u; i++) {
        let w = waves[i];
        let phase = dot(w.vector, p) + w.phase;
        let slope = w.amplitude * cos(phase);
        grad += slope * w.vector;
        rise += w.amplitude * sin(phase);
        speed -= slope * w.omega;
    }
    let change = 1.0 + 2.0 * sea.shape * rise;
    let incident = change * vec2f(dot(grad, sea.across), dot(grad, sea.along));
    let shore = vec2f(d.y - d.x, d.w - d.z) / sea.cell;
    let force = dot(shore, incident);
    // Semi-implicit step. Absorb outgoing energy near the edge of the moving patch.
    let rim = smoothstep(0.72, 0.98, length(local) * 2.0 / size.x);
    let decay = exp(-sea.dt * (0.92 + 12.0 * rim));
    // Match the top face to the free surface. Subtract the prescribed
    // motion so a travelling wave does not feed its own energy back.
    var exchange = 0.0;
    if (sea.volume.w > 0.0 && sea.volume.z >= 0.0 && sea.transport_step.w == 0.0) {
        let dim = vec3f(textureDimensions(previous_flow));
        let crest = sea.swell * (rise + sea.shape * (rise * rise - sea.power) + old.x);
        let layer = dim.z - sea.volume.z + crest / (2.0 * sea.cell) - 0.5;
        let at = vec3f(0.5 * dim.xy + 0.5 * local + sea.volume.xy, layer) + sea.transport_step.xyz;
        let fade = 1.0 - smoothstep(17.0, 29.0, length(at.xy - dim.xy * 0.5));
        if (fade > 0.0 && at.z < dim.z) {
            let top_speed = textureSampleLevel(previous_flow, grains, at / dim, 0.0).z / max(0.15,sea.swell);
            let delta = top_speed - (speed * change + old.y);
            exchange = 1.25 * sea.volume.w * fade * clamp(delta, -1.0, 1.0);
        }
    }
    let rate = clamp((old.y + sea.dt * (9.81 * (flux + force) - 0.95 * old.x + exchange)) * decay, -1.4, 1.4);
    let h = clamp((old.x + sea.dt * rate) * exp(-sea.dt * (0.16 + 8.0 * rim)), -0.26, 0.26);
    let impact = smoothstep(0.025, 0.16, abs(force) + 0.24 * abs(rate))
               * smoothstep(-0.15, 0.55, speed * change + rate + rise)
               * (1.0 - smoothstep(0.12, 1.25, depth));
    // A rising face spills when the forward shear overcomes its local slope.
    // Carry the aerated water towards shore even after the crest has passed.
    let dir = approach(up);
    let flow = vec2f(dot(dir, sea.across), dot(dir, sea.along));
    let slope = incident + vec2f(r.x - l.x, t.x - b.x) / (2.0 * sea.cell);
    let height = rise + sea.shape * (rise * rise - sea.power) + h * sea.surf;
    let steep = -dot(slope, flow) * 6.25 * sea.breakers * shallow(depth, sea.swell);
    let spill = smoothstep(0.42, 1.12, steep) * smoothstep(0.055, 0.23, height)
              * smoothstep(0.08, 0.62, sea.swell) * (1.0 - rim);
    let fresh = max(impact, spill);
    let upstream = vec2f(select(r.w, l.w, flow.x > 0.0), select(t.w, b.w, flow.y > 0.0));
    let carry = dot(abs(flow), upstream - old.w) * (sea.dt / sea.cell)
              * min(1.8, sea.breakers * (0.58 + 2.0 * max(0.0, height)));
    let foam = mix(old.w + carry, fresh, 1.0 - exp(-sea.dt * select(1.05, 9.0, fresh > old.w)));
    let seed = hash2(slot, u32(sea.clock * 120.0));
    var launch = sea.swell * fresh * (1.0 - rim);
    let top = sea.swell * height;
    let marker = select(unit(seed),-unit(seed),spill>0.18);
    // Hand the shallow front to the volume solver.
    if (sea.pools!=0u) {
        let uv=(bank_point(F,p).xz-F.deposit.xy)/sea.grid.x;
        if (all(uv>vec2f(2)) && all(uv<vec2f(sea.grid.y-2.0))) {
            let w=textureLoad(ponds,vec2i(uv),0);
            if (w.y<0.44) {
                launch*=smoothstep(0.29,0.44,w.y);
            }
        }
    }
    if (launch > 0.22 && sea.clock - drops[slot].x > 0.52 && unit(seed) < sea.dt * 9.0 * launch) {
        let velocity = min(4.0, 0.8 + (0.6 + 1.9 * unit(hash(seed))) * sqrt(launch));
        drops[slot] = vec4f(sea.clock, top, velocity, marker);
    }
    emit_spray(id.xy,slot,u32(size.x));
    textureStore(next, id.xy, vec4f(h, rate, depth, foam));
}
