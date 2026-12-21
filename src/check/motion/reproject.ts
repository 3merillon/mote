/**
 * WHY: compare one rigid translation with the camera-only history on the real card.
 * This scene packs all moving pages last. The winning number identifies the patch,
 * so the check needs only its step, and no full-screen velocity target.
 * The live page never imports this file or binds these buffers.
 */
export function reproject(source: string): string {
    function replace(before: string, after: string): void {
        if (!source.includes(before)) throw new Error('Update the motion check for ' + before);
        source = source.replace(before, after);
    }
    replace('var nearest = 0.0;', 'var nearest = 0.0; var on_patch = false;');
    replace('nearest = max(nearest, c.w);', `
        if (c.w > nearest) {
            let p = clamp(base + vec2i(k % 3 - 1, k / 3 - 1), vec2i(0), last);
            let hit = winners[u32(p.y) * u32(F.width) + u32(p.x)];
            on_patch = hit.y != 0u && hit.x >= u32(motion.z);
            nearest = c.w;
        }`);
    replace('rel + U.moved, ground', 'rel + U.moved - select(vec3f(0), vec3f(motion.xy, 0), on_patch), ground');
    replace('let fresh = ', 'let fresh = (on_patch && motion.w > 0.0) || ');
    return source + `
@group(0) @binding(8) var<storage, read> winners : array<vec2u>;
@group(0) @binding(9) var<uniform> motion : vec4f; // step.xy, first moving splat, discard
`;
}
