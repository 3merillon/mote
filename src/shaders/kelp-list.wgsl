//! uses sea
// WHY: keep the wider bed affordable. Compact occupied cells in grid order.
// Atomic append would shuffle overlapping blades each frame.
@group(0) @binding(0) var<storage, read> plants : array<Column>;
@group(0) @binding(1) var<storage, read_write> live : array<u32>;
@group(0) @binding(2) var<storage, read_write> command : vec4u;
@group(0) @binding(5) var<uniform> waves : array<Wave, 8>;
var<workgroup> rows : array<u32, 64>;

@compute @workgroup_size(64)
fn main(@builtin(local_invocation_index) row: u32) {
    var count = 0u;
    var occupied = vec2u(0u);
    for (var x = 0u; x < 64u; x++) {
        if (plants[64u * row + x].seed > 0.0) {
            occupied[x >> 5u] |= 1u << (x & 31u);
            count++;
        }
    }
    rows[row] = count;
    workgroupBarrier();
    if (row == 0u) {
        var total = 0u;
        for (var i = 0u; i < 64u; i++) {
            let n = rows[i];
            rows[i] = total;
            total += n;
        }
        command = vec4u(4u, 96u * total, 0u, 0u);
    }
    workgroupBarrier();
    var at = rows[row];
    for (var i = 0u; i < 2u; i++) {
        var bits = occupied[i];
        while (bits != 0u) {
            live[at] = row * 64u + i * 32u + firstTrailingBit(bits);
            bits &= bits - 1u;
            at++;
        }
    }
}
