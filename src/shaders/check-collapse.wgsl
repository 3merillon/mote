//! uses field forest
// WHY: for `npm run check` only. A coarse splat must stand for what the finer ones under it show together. Every brick that has children is still there with its own splats, so nothing has to be drawn to ask: here each
// brick is summed up in eighths, as many as it has children, by its own looks, and as a whole by the looks its splats have of their parent. src/check/collapse.ts holds children and parents side by side.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> nodes : array<Node>;
@group(0) @binding(2) var<storage, read> pages : array<Page>;
@group(0) @binding(3) var<storage, read> place : array<u32>;
@group(0) @binding(4) var<storage, read> look : array<vec2u>;
@group(0) @binding(5) var<storage, read> table : array<u32>;
struct Some { colour : vec3f, rough : f32, way : vec3f, count : f32 }
struct Summed { eighths : array<Some, 8>, elder : Some }
@group(0) @binding(6) var<storage, read_write> summed : array<Summed>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x;
    if (e >= arrayLength(&summed)) { return; }
    var r : Summed;
    let n = nodes[e];
    if ((n.state & BUILT) != 0u && (n.spare & PENDING) == 0u) {
        let count = pages[e].count;
        for (var i = 0u; i < count; i++) {
            let splat = table[chunks_from(F) + PER_PAGE * e + i / CHUNK] * CHUNK + i % CHUNK;
            let word = look[splat];
            let p = unpack_place(place[splat]);
            let o = dot(select(vec3u(0u), vec3u(1u, 2u, 4u), p >= vec3f(0.5)), vec3u(1u));
            let way = unpack_normal(word.x);
            let colour = unpack_colour(word.y);
            r.eighths[o] = Some(r.eighths[o].colour + colour, r.eighths[o].rough + unpack_rough(word.x, 1.0), r.eighths[o].way + way, r.eighths[o].count + 1.0);
            let elder = place[elder_from(F) + splat];
            r.elder = Some(r.elder.colour + elder_colour(elder, colour), r.elder.rough + unpack_rough(word.x, 0.0), r.elder.way + elder_normal(elder, way), r.elder.count + 1.0);
        }
    }
    summed[e] = r;
}
