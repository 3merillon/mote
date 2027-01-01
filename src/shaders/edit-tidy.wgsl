//! uses field edits edit-table
// WHY: what a later shape has swallowed is thrown out of the table, so that a place which was dug a thousand times holds only what still shows. Done once nobody can take the later one
// back any more, a cell to a thread. And numbers that were taken back are thrown out before they are given again.
//
// Until then `cover` writes down who swallowed it, beside its number, as soon as the later one is filed: from the frame on in which that one is in the picture nobody asks for it any more.
//
// Only what changes nothing goes: shapes wholly inside a later one, all there is in a cell that lies wholly inside one, and a hole dug where there was a hole already. What several later ones have
// swallowed together goes too, where there are many: edit-thin.wgsl says which.

@group(0) @binding(0) var<uniform> E : Edits;
@group(0) @binding(1) var<storage, read> shapes : array<Edit>;
@group(0) @binding(2) var<storage, read_write> filed : array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> used : array<atomic<u32>>;       // a bit for each shape
fn word(i: u32) -> u32 { return atomicLoad(&filed[i]); }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x > E.cells) { return; }
    let cell = cell_from(id.x);
    let count = min(atomicLoad(&filed[cell + 1u]), IN_CELL);
    if (count == 0u) { return; }
    let level = atomicLoad(&filed[cell + 4u]) & 255u;
    let at = vec3i(vec3u(atomicLoad(&filed[cell + 5u]), atomicLoad(&filed[cell + 6u]), atomicLoad(&filed[cell + 7u])));
    var numbers : array<u32, IN_CELL>;
    var gone = 0u;              // a bit for each
    for (var i = 0u; i < count; i++) {
        numbers[i] = word(cell + FROM + i);
        let until = word(cell + UNTIL + i);
        if (numbers[i] >= E.limit || until <= E.settled) { gone |= 1u << i; }
        else if (until > E.limit && until != NONE) { atomicStore(&filed[cell + UNTIL + i], NONE); }       // one that covered it was taken back
    }
    for (var n = E.settled_from; n < E.settled_to; n++) {
        let s = shapes[n];
        if (!box_near(s, at, level, FIELD_HALF, TAKES_TO * cell_size(level))) { continue; }
        // One that begins further up is not in this cell itself, but goes over what is.
        let all_ = box_inside(s, at, level, FIELD_HALF, 0.0);
        for (var i = 0u; i < count; i++) {
            if (numbers[i] < n && ((gone >> i) & 1u) == 0u && (all_ || shape_inside(shapes[numbers[i]], s)) && outdoes(s, shapes[numbers[i]])) { gone |= 1u << i; }
        }
        // Is it itself inside an earlier one of its kind, and none of the other kind has come since? Then there was nothing left to do.
        let other = select(E.last_ground, E.last_air, is_solid(s));
        for (var j = 0u; j < count; j++) {
            if (numbers[j] != n) { continue; }
            for (var i = 0u; i < count; i++) {
                if (numbers[i] >= n || numbers[i] < other || ((gone >> i) & 1u) != 0u) { continue; }
                let old = shapes[numbers[i]];
                // One that begins further down can still do something to the stones that came to lie on the floor of the other.
                if (is_solid(old) == is_solid(s) && first_of(old) == first_of(s) && shape_inside(s, old) && outdoes(old, s)) { gone |= 1u << j; break; }
            }
        }
    }
    if (gone == 0u) { return; }
    var kept = 0u;
    for (var i = 0u; i < count; i++) {
        if (((gone >> i) & 1u) != 0u) { continue; }
        if (kept < i) { atomicStore(&filed[cell + FROM + kept], numbers[i]); atomicStore(&filed[cell + UNTIL + kept], word(cell + UNTIL + i)); }
        kept++;
    }
    atomicStore(&filed[cell + 1u], kept);
    atomicSub(&filed[TOLD_HELD], count - kept);
}

// Which shapes lie wholly in one of those that have just been filed: `UNTIL`. They were left to go over each other for as long as either could be taken back, and that is not the same. A heap that a later hole
// had taken away again still made the air of its coarse bricks shallow, and the finer ones inherit that. The ground round the hole lay some millimetres off, and moved when the heap was thrown out.
// After the table was filled anew only the last of them are asked for: there can be thousands that could still be taken back, and `main` finds the others in time.
@compute @workgroup_size(64)
fn cover(@builtin(global_invocation_id) id: vec3u) {
    if (id.x > E.cells) { return; }
    let cell = cell_from(id.x);
    let count = held_in(cell);
    if (count == 0u) { return; }
    let level = word(cell + 4u) & 255u;
    let at = vec3i(vec3u(word(cell + 5u), word(cell + 6u), word(cell + 7u)));
    for (var n = max(max(E.file_from, E.settled), max(E.coming, CHANGED) - CHANGED); n < E.coming; n++) {
        let s = shapes[n];
        // Whatever holds another is no smaller, and begins no later.
        if (first_of(s) > level || !box_near(s, at, level, FIELD_HALF, TAKES_TO * cell_size(level))) { continue; }
        for (var i = 0u; i < count; i++) {
            let older = word(cell + FROM + i);
            if (older < n && word(cell + UNTIL + i) > n + 1u && shape_inside(shapes[older], s) && outdoes(s, shapes[older])) { atomicStore(&filed[cell + UNTIL + i], n + 1u); }
        }
    }
}

// Which shapes are still in the table. The rest is forgotten for good when the table is filled anew: src/world/edits.ts.
@compute @workgroup_size(64)
fn mark_used(@builtin(global_invocation_id) id: vec3u) {
    if (id.x > E.cells) { return; }
    let cell = cell_from(id.x);
    for (var i = 0u; i < held_in(cell); i++) {
        let n = word(cell + FROM + i);
        if (n < E.limit && word(cell + UNTIL + i) > E.settled) { atomicOr(&used[n >> 5u], 1u << (n & 31u)); }
    }
}
