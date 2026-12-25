// WHY: writes the highest splat and its 24-bit sqrt colour into a top chart using 64-bit atomics.
// Paired with `top-hit32.wgsl` for cards without `atomic-vec2u-min-max` (e.g. Apple Silicon / `?atomics=32`).

@group(0) @binding(9) var<storage, read_write> top_hits : array<atomic<vec2u>>;

fn write_top_hit(idx: u32, col_word: u32, packed_h: u32) {
    atomicStoreMax(&top_hits[idx], vec2u(col_word, packed_h));
}
