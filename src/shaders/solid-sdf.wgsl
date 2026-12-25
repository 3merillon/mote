//! uses field forest stored sand shard rubble sea parcels solid-distance
// WHY: a column can give the top of a boulder but misses its sides and
// underside. Only visit blocks within a frame's reach of airborne water.
// Regenerate those blocks from this frame's field, edits and moving rubble.
@group(0) @binding(4) var<uniform> waves: array<Wave,8>;
@group(0) @binding(5) var<storage,read> drops: ViewStream;
@group(0) @binding(6) var<storage,read_write> wanted: array<atomic<u32>>;
@group(0) @binding(7) var volume_out: texture_storage_3d<rgba16float,write>;

const BLOCKS = vec3u(64,64,8);
fn tile_index(q: vec3u) -> u32 { return q.x+BLOCKS.x*(q.y+BLOCKS.y*q.z); }

@compute @workgroup_size(128)
fn clear(@builtin(global_invocation_id) id: vec3u) {
    atomicStore(&wanted[id.x],0u);
}

@compute @workgroup_size(128)
fn mark(@builtin(global_invocation_id) id: vec3u) {
    if (id.x>=drops.header.x || id.x>=arrayLength(&drops.parcels)) { return; }
    // Include every substep's largest possible push and interpolation halo.
    let steps = round(sea.flow.x/sea.liquid_dt);
    let pad = 0.51+steps*(MAX_SPEED*sea.liquid_dt+MAX_PUSH)/SOLID_STEP;
    let q = solid_grid(F,drops.parcels[id.x].at);
    let lo = max(vec3i(0),vec3i(floor((q-pad)/4.0)));
    let hi = min(vec3i(BLOCKS)-1,vec3i(floor((q+pad)/4.0)));
    for (var z=lo.z; z<=hi.z; z++) {
        for (var y=lo.y; y<=hi.y; y++) {
            for (var x=lo.x; x<=hi.x; x++) {
                atomicStore(&wanted[tile_index(vec3u(vec3i(x,y,z)))],1u);
            }
        }
    }
}

@compute @workgroup_size(4,4,4)
fn bake(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_id) lane: vec3u) {
    let tile = vec3u(group.x,group.y%BLOCKS.y,group.y/BLOCKS.y);
    if (atomicLoad(&wanted[tile_index(tile)])==0u) { return; }
    let id = tile*4u+lane;
    let q = solid_origin(F)+(vec3f(id)+0.5)*SOLID_STEP;
    let p = bank_vector(q.xzy-bank_point(F,vec3f(0)));
    let gap = solid_at(p,0.5);
    textureStore(volume_out,id,vec4f(bank_local(gap.xyz),gap.w));
}
