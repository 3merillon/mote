// WHY: what top-hit64.wgsl does, for cards without 64-bit atomics (Apple Silicon / `?atomics=32`).
// Shares the exact same 8-byte `(col, height)` layout as `vec2u` so `chart-top.wgsl` reads it unchanged.

struct TopHit32 { col : atomic<u32>, height : atomic<u32> }

@group(0) @binding(9) var<storage, read_write> top_hits : array<TopHit32>;

fn write_top_hit(idx: u32, col_word: u32, packed_h: u32) {
    if (atomicLoad(&top_hits[idx].height) >= packed_h) { return; }
    var held = atomicLoad(&top_hits[idx].col);
    // Data dependency on `held` (col_word < 2^24, so bit 30 is always 0) orders the load before atomicMax.
    let before = atomicMax(&top_hits[idx + (held & 0x40000000u)].height, packed_h);
    if (before >= packed_h) { return; }
    for (var tries = 0u; tries < 64u; tries++) {
        let put = atomicCompareExchangeWeak(&top_hits[idx].col, held, col_word);
        if (put.exchanged) { return; }
        held = put.old_value;
        if (atomicOr(&top_hits[idx + (held & 0x40000000u)].height, 0u) != packed_h) { return; }
    }
}
