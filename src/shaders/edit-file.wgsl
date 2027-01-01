//! uses field edits edit-table
// WHY: writes new shapes into the table (edit-table.wgsl), a group of threads for each shape and a thread for each level.

@group(0) @binding(0) var<uniform> E : Edits;
@group(0) @binding(1) var<storage, read> shapes : array<Edit>;
@group(0) @binding(2) var<storage, read_write> filed : array<atomic<u32>>;
fn word(i: u32) -> u32 { return atomicLoad(&filed[i]); }

// The place of a key in one part of the table: the one it has, or one that nobody has yet. NONE: there is none left close by.
fn take(from_: u32, words: u32, last: u32, start: u32, tag: u32, told: u32) -> u32 {
    for (var i = 0u; i < TRIES; i++) {
        let at = from_ + words * ((start + i) & last);
        var there = atomicLoad(&filed[at]);
        // A try may fail for no reason at all.
        while (there == 0u) {
            let r = atomicCompareExchangeWeak(&filed[at], 0u, tag);
            if (r.exchanged) { atomicAdd(&filed[told], 1u); return at | 0x80000000u; }
            there = r.old_value;
        }
        if (there == tag) { return at; }
    }
    atomicAdd(&filed[TOLD_LOST], 1u);
    return NONE;
}

fn mark(at: vec3i, level: u32, eighths: u32) {
    let place = take(mark_from(0u), MARK_WORDS, E.marks, place_in(at, level, 0u), tag_of(at, level, 0u), TOLD_MARKS);
    if (place != NONE) { atomicOr(&filed[(place & 0x7fffffffu) + 1u], eighths); }
}
fn file(at: vec3i, level: u32, number: u32) {
    for (var part = 0u; part < PARTS; part++) {
        let place = take(cell_from(0u), CELL_WORDS, E.cells, place_in(at, level, part), tag_of(at, level, part), TOLD_CELLS);
        if (place == NONE) { return; }
        let cell = place & 0x7fffffffu;
        if (place != cell) {        // it is new
            atomicStore(&filed[cell + 4u], level | (part << 8u));
            if (part == THIN_FROM) { atomicAdd(&filed[TOLD_CROWD], 1u); }
            atomicMax(&filed[TOLD_FULL], part + 1u);
            for (var k = 0u; k < 3u; k++) { atomicStore(&filed[cell + 5u + k], u32(at[k])); }
        }
        let i = atomicAdd(&filed[cell + 1u], 1u);
        if (i < IN_CELL) { atomicStore(&filed[cell + FROM + i], number); atomicStore(&filed[cell + UNTIL + i], NONE); atomicAdd(&filed[TOLD_HELD], 1u); return; }
        atomicStore(&filed[cell + 2u], 1u);
    }
    // No hand gets here (src/world/full.ts), only a list that was made in another way. The newest must never be the one that is missing: it goes over the
    // others, so it takes the place of an older one, and that of a still older one.
    let cell = find_cell(at, level, number % PARTS);
    if (cell == NONE) { return; }
    var goes = number;
    for (var i = 0u; i < IN_CELL; i++) {
        let was = atomicMax(&filed[cell + FROM + i], goes);
        if (was < goes) { atomicStore(&filed[cell + UNTIL + i], NONE); goes = was; }
    }
}

const MOST_ROUND = 12;
@compute @workgroup_size(32)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) level: u32) {
    let number = E.file_from + group.x + 65535u * group.y;
    if (number >= E.coming) { return; }
    let s = shapes[number];
    if (level > first_of(s)) { return; }
    // The bricks of this level round it, counted from the one that its first end lies in. Counted in metres from the middle of the world they came out wrong: so far away a float knows a place to half a metre,
    // and a brick of one metre that a bite just reached was passed over. It never heard of the bite, stayed solid, and whoever looked into the hole saw the sky through its wall.
    // Within that brick in floats: a shape can be larger than the numbers go.
    let wide = 16.0 * cell_size(level);
    let home = s.at >> vec3u(ROOT_BITS - level);
    let one = vec3f(s.at - (home << vec3u(ROOT_BITS - level))) * STEP;
    let other = one + s.to;
    let more = 1.0 + rough_of(s) + LENDS;
    let margin = (FIELD_HALF - 8.0 + TAKES_TO) * cell_size(level);
    let low = max(home + vec3i(floor((min(one - s.radius * more, other - s.end * more) - margin) / wide)), ROOT_LOW << vec3u(level));
    let high = min(home + vec3i(floor((max(one + s.radius * more, other + s.end * more) + margin) / wide)), ((ROOT_LOW + ROOTS) << vec3u(level)) - 1);
    // No shape that the host lets through is so long (`LONGEST`, shapes.ts). One that was kept the card busy until the system took it away.
    if (any(high - low > vec3i(MOST_ROUND))) { return; }
    for (var z = low.z; z <= high.z; z++) { for (var y = low.y; y <= high.y; y++) { for (var x = low.x; x <= high.x; x++) {
        let at = vec3i(x, y, z);
        if (level == first_of(s)) { if (box_near(s, at, level, FIELD_HALF, TAKES_TO * cell_size(level))) { file(at, level, number); } continue; }
        if (!box_near(s, at, level, FIELD_HALF, 0.0)) { continue; }
        var eighths = 0u;
        for (var o = 0u; o < 8u; o++) {
            if (box_near(s, at * 2 + vec3i(vec3u(o & 1u, (o >> 1u) & 1u, o >> 2u)), level + 1u, FIELD_HALF, 0.0)) { eighths |= 1u << o; }
        }
        if (eighths != 0u) { mark(at, level, eighths); }
    } } }
}
