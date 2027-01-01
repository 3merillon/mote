//! uses field edits forest stones edit-table
// WHY: puts on the list of each brick that is being made what was dug out there or put in. All who make the brick, its field, its splats and their colours, read it from there, and none of
// them has to know of the table.
//
// Where many touch a brick somebody has dug there for a long time, and it goes through edit-crowd.wgsl as well.

@group(0) @binding(0) var<uniform> E : Edits;
@group(0) @binding(1) var<storage, read> shapes : array<Edit>;
@group(0) @binding(2) var<storage, read> filed : array<u32>;
@group(0) @binding(3) var<storage, read_write> lists : array<List>;
@group(0) @binding(5) var<uniform> F : Frame;                       // forest.wgsl names it. Not asked for here
@group(0) @binding(4) var<storage, read> orders : array<u32>;       // how many there are of each kind: `Plans`, choose.wgsl
// The crowded ones: `Crowd`, edit-crowd.wgsl, three of them one behind the other, for the children, the bricks that are split and the fields made again. A buffer can be bound from every 64th word on.
const CROWD_HEAD = 12u;
const CROWD_FEW = 8u;           // where the size of the dispatch for the others begins, those that only a few shapes touch: edit-few.wgsl. They lie in the same place from its end on
@group(0) @binding(6) var<storage, read_write> crowds : array<atomic<u32>>;
fn crowds_in(lists_: u32) -> u32 { return (CROWD_HEAD + lists_ + 63u) / 64u * 64u; }

fn word(i: u32) -> u32 { return filed[i]; }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let list = id.x;
    var there = list < orders[3];
    var crowd = 0u;
    let splits = lists_from(SPLITS_PART, arrayLength(&lists));
    let again = lists_from(AGAIN_PART, arrayLength(&lists));
    if (list >= again) { there = list - again < orders[12]; crowd = crowds_in(splits) + crowds_in(again - splits); }
    else if (list >= splits) { there = list - splits < orders[9]; crowd = crowds_in(splits); }
    if (!there) { return; }
    let job = lists[list].job;
    let below = select(E.shown, E.coming, (job.octant & JOB_FRESH) != 0u);
    var numbers : array<u32, ROOM_SHAPES>;      // in order
    var count = 0u;
    // The brick lies wholly within this one. Nothing that came before the first matters, and before the second only what cuts stones: a boulder is not made whole again by the ground or the finer bite that went over it.
    var cleared = 0u;
    var covered = 0u;
    var left = 0u;              // one more than the newest there was no room for
    var deepest = 0u;           // level from which on `LEVELS_IN` work them in: where one of them begins, or later, for the lift and the columns of a ruin take longer
    var begins = false;         // one of them does so at this very level. Taken from `deepest` that was never true of a shape as wide as the planet, and a brick inside one was no more than its parent, which knew only of rock:
                                // whoever was put into the hollow planet was carried out of it, three thousand kilometres up
    var moves = vec2f(0.0);     // how far the faces of all of them can still go, into the ground and out of it: the crowded ones too, that have no place here
    let h = cell_size(job.level);
    for (var levels = E.levels & ((2u << job.level) - 1u); levels != 0u; levels &= levels - 1u) {
        let level = firstTrailingBit(levels);
        let at = job.at >> vec3u(job.level - level);
        for (var part = 0u; part < PARTS; part++) {
            let cell = find_cell(at, level, part);
            if (cell == NONE) { break; }
            for (var i = 0u; i < held_in(cell); i++) {
                let n = live_in(cell, i, below);
                if (n == NONE || n < cleared) { continue; }
                let s = shapes[n];
                if (n < covered && !cuts_stones(s) && !is_ruin(s)) { continue; }
                if (!box_near(s, job.at, job.level, FIELD_HALF, TAKES_TO * h)) { continue; }
                if (box_inside(s, job.at, job.level, FIELD_HALF, shows_to(s, h))) {
                    covered = max(covered, n);
                    if (cuts_stones(s)) { cleared = n; }
                }
                let late = done_at(s) - LEVELS_IN;
                begins = begins || level == job.level || late == job.level;
                deepest = max(deepest, max(level, late));
                moves = max(moves, select(vec2f(1.0, 0.0), vec2f(0.0, 1.0), is_solid(s)) * still_moves(s, job.level));
                // A place for it among those that are there. One more than there is room for, and the oldest goes.
                var k = count;
                if (count == ROOM_SHAPES) {
                    left = max(left, 1u + min(n, numbers[0]));
                    if (n < numbers[0]) { continue; }
                    for (k = 0u; k + 1u < count && numbers[k + 1u] < n; k++) { numbers[k] = numbers[k + 1u]; }
                    numbers[k] = n;
                    continue;
                }
                for (; k > 0u && numbers[k - 1u] > n; k--) { numbers[k] = numbers[k - 1u]; }
                numbers[k] = n;
                count++;
            }
            if (filed[cell + 2u] == 0u) { break; }
        }
    }
    var kept = 0u;
    var named = 0u;             // of those the ones that have a number
    var worked = 0u;
    let back = grows_in(job.at, job.level);
    let piece = (E.flags & PIECE) != 0u;
    for (var k = 0u; k <= count; k++) {
        var s : Edit;
        if (k < count) {
            if (numbers[k] < cleared) { continue; }
            s = shapes[numbers[k]];
            if (numbers[k] < covered && !cuts_stones(s)) { continue; }
        } else {
            // Last of all the shape a piece was cut out with. Every brick has it, for all that is outside is air. But none above where the piece begins: there it lies between two weights, all of them
            // would say air, and the levels below, which begin with what these say, would know of no rock.
            if (!piece || job.level < E.begins) { break; }
            s = E.change[CUT_WITH];
            moves.x = max(moves.x, still_moves(s, job.level));
            if (kept == ROOM_SHAPES) { kept--; }
        }
        if (back || job.level <= done_at(s)) { s.role = WORKED; worked = 1u; }     // the lift moves all that was cut before it
        else if (worked != 0u) { s.role = TRIMS; }
        else {
            // Deep within a shape that the parent has already there is nothing left of it to see. But ground that was put there says what it is made of.
            if (!is_solid(s) && box_inside(s, job.at, job.level, FIELD_HALF, shows_to(s, h))) { continue; }
            s.role = SEEN;
        }
        lists[list].shapes[kept] = s;
        kept++;
        if (k < count) { numbers[named] = numbers[k]; named++; }
    }
    if ((left > cleared || kept > CROWD_FROM) && (back || job.level <= max(deepest + LEVELS_IN, LIFTED))) {
        worked = CROWDED;
        kept = select(named, NONE, left > cleared || (piece && named == ROOM_SHAPES));
        for (var k = 0u; k < named; k++) { lists[list].shapes[k].role = numbers[k]; }
        atomicStore(&crowds[crowd + CROWD_HEAD + atomicAdd(&crowds[crowd], 1u)], list);
        atomicAdd(&crowds[crowd + 5u], 1u);
    } else if (worked != 0u) {
        let part = select(select(splits, again - splits, list >= splits), arrayLength(&lists) - again, list >= again);
        atomicStore(&crowds[crowd + crowds_in(part) - 1u - atomicAdd(&crowds[crowd + CROWD_FEW], 1u)], list);
    }
    lists[list].shape_count = kept;
    lists[list].worked = worked;
    lists[list].role = 0u;
    let mark = find(mark_from(0u), MARK_WORDS, E.marks, place_in(job.at, job.level, 0u), tag_of(job.at, job.level, 0u));
    var eighths = 0u;
    if (mark != NONE) { eighths = filed[mark + 1u]; }
    // Down to where a piece begins only the way to it is there.
    if (piece && job.level <= E.begins) {
        lists[list].role = select(0u, NOTHING, job.level < E.begins);
        if (job.level < E.begins) {
            eighths = 0u;
            for (var o = 0u; o < 8u; o++) {
                if (box_near(E.change[CUT_WITH], job.at * 2 + vec3i(vec3u(o & 1u, (o >> 1u) & 1u, o >> 2u)), job.level + 1u, FIELD_HALF, 0.0)) { eighths |= 1u << o; }
            }
        }
    }
    let far = vec2u(min(ceil(moves * MOVES_IN), vec2f(255.0)));
    lists[list].eighths = eighths | (far.x << 8u) | (far.y << 16u) | select(0u, BEGINS, begins);
}
