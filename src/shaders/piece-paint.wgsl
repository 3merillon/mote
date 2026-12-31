// WHY: a piece that has come loose has stores of its own, and shade.wgsl cannot bind those of all of them. So for each pixel that shows the piece this writes down what shade must know of the splat there:
// where its middle is, which way it faces, its colour and how rough it is. All of it as the eye sees it, to the right, up and ahead: those are the same whether one thinks of the piece as it lies in the world
// or, as the record of this pass does, of the eye as it lies before the piece.

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<storage, read> seen : array<vec2u>;
@group(0) @binding(2) var<storage, read> look : array<vec2u>;
@group(0) @binding(3) var<storage, read> pages : array<Page>;
@group(0) @binding(4) var<storage, read> place : array<u32>;
@group(0) @binding(5) var<storage, read> owners : array<u32>;
@group(0) @binding(6) var<storage, read> drawing : DrawingRead;
@group(0) @binding(7) var painted : texture_storage_2d<rgba32uint, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= u32(F.width) || id.y >= u32(F.height)) { return; }
    let hit = seen[id.y * u32(F.width) + id.x];
    if (hit.y == 0u || (hit.x & MARK) != F.mark) { return; }
    let splat = hit.x & NUMBER;
    let index = owners[splat / CHUNK];
    let slide = bitcast<f32>(drawing.list[index].y);
    let words = look[splat];
    var n = unpack_normal(words.x);
    var colour = unpack_colour(words.y);
    let spacing = pages[index].spacing;
    var rel = from_eye(F, pages[index].origin) + pages[index].size * unpack_place(place[splat]);
    if (slide < 1.0) {
        let elder = place[elder_from(F) + splat];
        let way = elder_normal(elder, n);
        rel += way * (unpack_slide(place[splat]) * spacing * (1.0 - slide));
        n = normalize(mix(way, n, slide));
        colour = mix(elder_colour(elder, colour), colour, slide);
    }
    // As in shade.wgsl: from this pixel's middle to the splat's, in pixels, and how far apart splats are.
    let z = dot(rel, F.ahead);
    let scale = F.focal / max(z, F.near);
    let middle = axis_of(F) + vec2f(dot(rel, F.right), -dot(rel, F.up)) * scale;
    let off = vec2u(round(clamp((middle - vec2f(id.xy) - 0.5) / 16.0 + 0.5, vec2f(0.0), vec2f(1.0)) * 4095.0));
    let size = u32(clamp(spacing * scale * 16.0, 0.0, 255.0));
    let facing = vec3f(dot(n, F.right), dot(n, F.up), dot(n, F.ahead));
    textureStore(painted, id.xy, vec4u(off.x | (off.y << 12u) | (size << 24u), pack_normal(facing, unpack_rough(words.x, slide)), pack_colour(colour), bitcast<u32>(z)));
}
